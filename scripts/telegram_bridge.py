"""Local Telegram client bridge for Unfold. JSON request on stdin, JSON result on stdout."""
import asyncio
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import time

ROOT = Path(os.environ.get("LOCALAPPDATA") or Path.home()) / "Unfold" / "telegram"
ROOT.mkdir(parents=True, exist_ok=True)
PROFILES = ROOT / "profiles.json"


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
        client = TelegramClient(str(ROOT / f"session_{name}"), item["api_id"], item["api_hash"], receive_updates=True)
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
        return value if isinstance(value, dict) else {}
    except (FileNotFoundError, ValueError):
        return {}


def save(value):
    temp = PROFILES.with_suffix(".tmp")
    temp.write_text(json.dumps(value, ensure_ascii=False), encoding="utf-8")
    temp.replace(PROFILES)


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
        data[name] = {"api_id": api_id, "api_hash": api_hash, "phone": phone, "authorized": False}
        save(data)
    item = data.get(name)
    if not item:
        raise ValueError("Profile not found.")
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
        worker = ROOT / "qr_worker.py"
        shutil.copyfile(__file__, worker)
        qr_state(name, {"stage": "starting"})
        flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        subprocess.Popen([sys.executable, "-I", "-B", str(worker), "--qr-worker", name], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=flags)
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
    client = TelegramClient(str(ROOT / f"session_{name}"), item["api_id"], item["api_hash"], receive_updates=False)
    await client.connect()
    try:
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
            chats = []
            async for dialog in client.iter_dialogs(limit=200):
                chats.append({"id": str(dialog.id), "title": dialog.name or str(dialog.id), "kind": "channel" if dialog.is_channel else "group" if dialog.is_group else "private"})
            return {"chats": chats}
        if action == "messages":
            chat_id = int(req.get("chatId", 0))
            limit = min(500, max(1, int(req.get("limit", 200))))
            await client.get_dialogs(limit=200)
            entity = await client.get_entity(chat_id)
            messages = []
            async for msg in client.iter_messages(entity, limit=limit):
                if not msg.message:
                    continue
                sender = await msg.get_sender()
                author = getattr(sender, "username", None) or getattr(sender, "first_name", None) or str(getattr(sender, "id", "Unknown"))
                messages.append({"id": msg.id, "date": msg.date.isoformat() if msg.date else "", "author": author, "text": msg.message})
            messages.reverse()
            return {"messages": messages}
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
        print(json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=True))
