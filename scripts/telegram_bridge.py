"""Local Telegram client bridge for Unfold. JSON request on stdin, JSON result on stdout."""
import asyncio
import base64
import ctypes
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import time
from datetime import datetime

ROOT = Path(os.environ.get("LOCALAPPDATA") or Path.home()) / "Unfold" / "telegram"
ROOT.mkdir(parents=True, exist_ok=True)
PROFILES = ROOT / "profiles.json"
PRESETS = ROOT / "presets.json"


class _DataBlob(ctypes.Structure):
    _fields_ = [("cbData", ctypes.c_ulong), ("pbData", ctypes.POINTER(ctypes.c_byte))]


def _dpapi(value, protect):
    if os.name != "nt":
        return value
    raw = value.encode("utf-8") if protect else base64.b64decode(value)
    source = ctypes.create_string_buffer(raw)
    input_blob = _DataBlob(len(raw), ctypes.cast(source, ctypes.POINTER(ctypes.c_byte)))
    output_blob = _DataBlob()
    operation = ctypes.windll.crypt32.CryptProtectData if protect else ctypes.windll.crypt32.CryptUnprotectData
    operation.argtypes = [ctypes.POINTER(_DataBlob), ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_ulong, ctypes.POINTER(_DataBlob)]
    operation.restype = ctypes.c_int
    if not operation(ctypes.byref(input_blob), None, None, None, None, 0, ctypes.byref(output_blob)):
        raise OSError("Windows could not access the protected Telegram API hash.")
    try:
        result = ctypes.string_at(output_blob.pbData, output_blob.cbData)
        return base64.b64encode(result).decode("ascii") if protect else result.decode("utf-8")
    finally:
        free = ctypes.windll.kernel32.LocalFree
        free.argtypes = [ctypes.c_void_p]
        free.restype = ctypes.c_void_p
        free(output_blob.pbData)


def api_hash_for(item):
    if item.get("api_hash_protected"):
        return _dpapi(item["api_hash_protected"], False)
    return item["api_hash"]


def qr_state_path(name):
    return ROOT / f"qr_{name}.json"


def qr_state(name, value):
    path = qr_state_path(name)
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(value), encoding="utf-8")
    temp.replace(path)


async def qr_worker(name):
    client = None
    try:
        from telethon import TelegramClient
        from telethon.errors import SessionPasswordNeededError
        item = profiles()[name]
        client = TelegramClient(str(ROOT / f"session_{name}"), item["api_id"], api_hash_for(item), receive_updates=True)
        await client.connect()
        qr = await client.qr_login()
        qr_state(name, {"stage": "waiting", "url": qr.url, "expires": int(qr.expires.timestamp())})
        try:
            await qr.wait()
            data = profiles()
            data[name]["authorized"] = True
            data[name].pop("phone_code_hash", None)
            save(data)
            qr_state(name, {"stage": "ready"})
        except SessionPasswordNeededError:
            qr_state(name, {"stage": "password"})
        except asyncio.TimeoutError:
            qr_state(name, {"stage": "expired"})
    except Exception as exc:
        qr_state(name, {"stage": "error", "error": str(exc)})
    finally:
        if client:
            await client.disconnect()


def profiles():
    try:
        value = json.loads(PROFILES.read_text(encoding="utf-8"))
        if not isinstance(value, dict):
            return {}
        if os.name == "nt":
            changed = False
            for item in value.values():
                if isinstance(item, dict) and item.get("api_hash") and not item.get("api_hash_protected"):
                    item["api_hash_protected"] = _dpapi(item.pop("api_hash"), True)
                    changed = True
            if changed:
                save(value)
        return value
    except (FileNotFoundError, ValueError):
        return {}


def save(value):
    temp = PROFILES.with_suffix(".tmp")
    temp.write_text(json.dumps(value, ensure_ascii=False), encoding="utf-8")
    temp.replace(PROFILES)


def read_presets():
    try:
        value = json.loads(PRESETS.read_text(encoding="utf-8"))
        return value if isinstance(value, list) else []
    except (FileNotFoundError, ValueError):
        return []


def save_presets(value):
    if not isinstance(value, list) or len(value) > 200 or len(json.dumps(value)) > 100_000:
        raise ValueError("Too many or too large presets.")
    temp = PRESETS.with_suffix(".tmp")
    temp.write_text(json.dumps(value, ensure_ascii=False), encoding="utf-8")
    temp.replace(PRESETS)


def public_profiles(value):
    return [{"name": name, "phone": item.get("phone", ""), "authorized": bool(item.get("authorized")), "pending": bool(item.get("phone_code_hash")), "delivery": item.get("delivery", ""), "next_delivery": item.get("next_delivery", ""), "resend_after": item.get("resend_after", 0)} for name, item in value.items()]


def delivery_name(value):
    kind = type(value).__name__ if value is not None else ""
    if "App" in kind: return "Telegram app - open the verified Telegram service chat on another signed-in device"
    if "Sms" in kind: return "SMS"
    if "Email" in kind: return "Email"
    if "Call" in kind: return "Phone call"
    if "Fragment" in kind: return "Fragment"
    return kind or "Telegram-selected method"


def record_code(item, sent):
    item["phone_code_hash"] = sent.phone_code_hash
    item["delivery"] = delivery_name(getattr(sent, "type", None))
    item["next_delivery"] = delivery_name(getattr(sent, "next_type", None)) if getattr(sent, "next_type", None) else ""
    item["resend_after"] = int(time.time()) + int(getattr(sent, "timeout", None) or 0)


async def execute(req):
    action = req.get("action")
    data = profiles()
    if action == "diagnostics":
        import telethon
        return {"worker": "bundled" if getattr(sys, "frozen", False) else "python", "telethonVersion": telethon.__version__}
    if action == "presets":
        return {"presets": read_presets()}
    if action == "save_presets":
        value = req.get("presets")
        if not isinstance(value, list) or any(not isinstance(p, dict) or not isinstance(p.get("id"), str) or not isinstance(p.get("name"), str) for p in value):
            raise ValueError("Invalid presets.")
        save_presets(value)
        return {"presets": value}
    if action == "profiles":
        return {"profiles": public_profiles(data)}
    name = str(req.get("name", "")).strip()
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,40}", name):
        raise ValueError("Profile name must use 1–40 letters, numbers, _ or -.")
    if action == "start":
        api_id = int(req.get("apiId", 0))
        api_hash = str(req.get("apiHash", "")).strip()
        phone = str(req.get("phone", "")).strip()
        if api_id <= 0 or not re.fullmatch(r"[a-fA-F0-9]{32}", api_hash) or not re.fullmatch(r"\+?[0-9]{7,15}", phone):
            raise ValueError("Enter a valid API ID, 32-character API hash, and phone number with country code.")
        data[name] = {"api_id": api_id, "api_hash_protected": _dpapi(api_hash, True) if os.name == "nt" else api_hash, "phone": phone, "authorized": False}
        save(data)
    item = data.get(name)
    if not item:
        raise ValueError("Profile not found.")
    if action == "remove_profile":
        session = ROOT / f"session_{name}.session"
        if session.exists():
            session.unlink()
        state = qr_state_path(name)
        if state.exists():
            state.unlink()
        data.pop(name)
        save(data)
        return {"profiles": public_profiles(data)}
    if action == "qr_status":
        try:
            return json.loads(qr_state_path(name).read_text(encoding="utf-8"))
        except FileNotFoundError:
            return {"stage": "expired"}
    if action == "qr_start":
        try:
            current = json.loads(qr_state_path(name).read_text(encoding="utf-8"))
            if current.get("stage") == "waiting" and current.get("expires", 0) > time.time():
                return current
        except (FileNotFoundError, ValueError):
            pass
        qr_state(name, {"stage": "starting"})
        flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        if getattr(sys, "frozen", False):
            worker_command = [sys.executable, "--qr-worker", name]
        else:
            worker = ROOT / "qr_worker.py"
            shutil.copyfile(__file__, worker)
            worker_command = [sys.executable, "-I", "-B", str(worker), "--qr-worker", name]
        subprocess.Popen(worker_command, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=flags)
        for _ in range(200):
            await asyncio.sleep(0.1)
            state = json.loads(qr_state_path(name).read_text(encoding="utf-8"))
            if state.get("stage") != "starting":
                return state
        raise RuntimeError("QR login did not start. Check Python and Telethon installation.")
    try:
        from telethon import TelegramClient
        from telethon.errors import SessionPasswordNeededError
    except ImportError as exc:
        raise RuntimeError("Telethon is missing. Install Python 3 and run: py -3 -m pip install telethon") from exc
    client = TelegramClient(str(ROOT / f"session_{name}"), item["api_id"], api_hash_for(item), receive_updates=False)
    await client.connect()
    try:
        if action == "verify":
            authorized = await client.is_user_authorized()
            item["authorized"] = authorized
            save(data)
            return {"authorized": authorized, "profiles": public_profiles(data)}
        if action in ("start", "restart"):
            if await client.is_user_authorized():
                item["authorized"] = True
                save(data)
                return {"stage": "ready", "profiles": public_profiles(data)}
            sent = await client.send_code_request(item["phone"])
            record_code(item, sent)
            save(data)
            return {"stage": "code", "delivery": item["delivery"], "nextDelivery": item["next_delivery"], "resendAfter": item["resend_after"], "profiles": public_profiles(data)}
        if action == "resend":
            if not item.get("phone_code_hash") or not item.get("next_delivery"):
                raise ValueError("Telegram has not offered another delivery method yet.")
            if time.time() < item.get("resend_after", 0):
                raise ValueError("Wait for Telegram's resend timer before requesting another code.")
            from telethon.tl.functions.auth import ResendCodeRequest
            sent = await client(ResendCodeRequest(phone_number=item["phone"], phone_code_hash=item["phone_code_hash"]))
            record_code(item, sent)
            save(data)
            return {"stage": "code", "delivery": item["delivery"], "nextDelivery": item["next_delivery"], "resendAfter": item["resend_after"], "profiles": public_profiles(data)}
        if action == "finish":
            code = str(req.get("code", "")).strip()
            password = str(req.get("password", ""))
            try:
                if password:
                    await client.sign_in(password=password)
                elif code:
                    await client.sign_in(phone=item["phone"], code=code, phone_code_hash=item.get("phone_code_hash"))
                else:
                    raise ValueError("Enter the Telegram code or two-step password.")
            except SessionPasswordNeededError:
                return {"stage": "password"}
            item.pop("phone_code_hash", None)
            item.pop("delivery", None)
            item.pop("next_delivery", None)
            item.pop("resend_after", None)
            item["authorized"] = True
            save(data)
            return {"stage": "ready", "profiles": public_profiles(data)}
        if not await client.is_user_authorized():
            raise ValueError("This profile needs sign-in.")
        if action == "chats":
            page_size = min(100, max(1, int(req.get("limit", 50))))
            cursor = req.get("cursor")
            options = {}
            if isinstance(cursor, dict):
                peer_id = int(cursor.get("peerId", 0))
                if peer_id:
                    options["offset_peer"] = await client.get_input_entity(peer_id)
                    options["offset_id"] = int(cursor.get("messageId", 0))
                    if cursor.get("date"):
                        options["offset_date"] = datetime.fromisoformat(cursor["date"])
            chats = []
            last = None
            has_more = False
            async for dialog in client.iter_dialogs(limit=page_size + 1, **options):
                if len(chats) == page_size:
                    has_more = True
                    break
                chats.append({"id": str(dialog.id), "title": dialog.name or str(dialog.id), "kind": "group" if dialog.is_group else "channel" if dialog.is_channel else "private", "username": getattr(dialog.entity, "username", None)})
                last = dialog
            next_cursor = None
            if has_more:
                next_cursor = {"peerId": str(last.id), "messageId": last.message.id if last.message else 0, "date": last.date.isoformat() if last.date else ""}
            return {"chats": chats, "nextCursor": next_cursor, "hasMore": has_more}
        if action == "resolve_chat":
            target = str(req.get("target", "")).strip()
            target = re.sub(r"^https?://(?:t\.me|telegram\.me)/", "", target, flags=re.I).split("?")[0].strip("/@")
            if not re.fullmatch(r"[A-Za-z][A-Za-z0-9_]{4,31}", target):
                raise ValueError("Enter a public @username or t.me link.")
            entity = await client.get_entity(target)
            from telethon import utils
            peer_id = utils.get_peer_id(entity)
            kind = "channel" if getattr(entity, "broadcast", False) else "group" if getattr(entity, "megagroup", False) else "private"
            return {"chat": {"id": str(peer_id), "title": getattr(entity, "title", None) or getattr(entity, "first_name", None) or target, "kind": kind, "username": getattr(entity, "username", None)}}
        if action == "messages":
            chat_id = int(req.get("chatId", 0))
            limit = min(200, max(1, int(req.get("limit", 100))))
            before_id = max(0, int(req.get("beforeId", 0)))
            search = str(req.get("search", "")).strip()[:200]
            entity = await client.get_entity(chat_id)
            messages = []
            last_id = None
            has_more = False
            async for msg in client.iter_messages(entity, limit=limit + 1, offset_id=before_id, search=search or None):
                if len(messages) == limit:
                    has_more = True
                    break
                last_id = msg.id
                sender = await msg.get_sender()
                author = getattr(sender, "username", None) or getattr(sender, "first_name", None) or str(getattr(sender, "id", "Unknown"))
                media = type(msg.media).__name__ if msg.media else None
                messages.append({"id": msg.id, "date": msg.date.isoformat() if msg.date else "", "author": author, "text": msg.message or "", "media": media})
            messages.reverse()
            return {"messages": messages, "nextCursor": last_id if has_more else None, "hasMore": has_more}
        if action == "updates":
            chat_id = int(req.get("chatId", 0))
            after_id = max(0, int(req.get("afterId", 0)))
            limit = min(200, max(1, int(req.get("limit", 100))))
            entity = await client.get_entity(chat_id)
            messages = []
            has_more = False
            async for msg in client.iter_messages(entity, limit=limit + 1, min_id=after_id, reverse=True):
                if len(messages) == limit:
                    has_more = True
                    break
                sender = await msg.get_sender()
                author = getattr(sender, "username", None) or getattr(sender, "first_name", None) or str(getattr(sender, "id", "Unknown"))
                messages.append({"id": msg.id, "date": msg.date.isoformat() if msg.date else "", "author": author, "text": msg.message or "", "media": type(msg.media).__name__ if msg.media else None})
            return {"messages": messages, "nextCursor": messages[-1]["id"] if messages else after_id, "hasMore": has_more}
        raise ValueError("Unknown action.")
    finally:
        await client.disconnect()


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "--qr-worker":
        asyncio.run(qr_worker(sys.argv[2]))
        raise SystemExit(0)
    try:
        request = json.load(sys.stdin)
        print(json.dumps({"ok": True, **asyncio.run(execute(request))}, ensure_ascii=True))
    except Exception as exc:
        retry_after = getattr(exc, "seconds", None)
        if isinstance(retry_after, int) and retry_after > 0:
            print(json.dumps({"ok": False, "error": f"Telegram rate limit: retry in {retry_after} seconds.", "retryAfter": retry_after}, ensure_ascii=True))
        else:
            print(json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=True))
