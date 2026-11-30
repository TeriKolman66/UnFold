"""Offline contract tests for the Telegram bridge; never contacts Telegram."""
import asyncio
from datetime import datetime, timezone
import importlib.util
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch


BRIDGE_PATH = Path(__file__).with_name("telegram_bridge.py")


class FakeDialog:
    def __init__(self, number):
        self.id = number
        self.name = f"Chat {number}"
        self.is_channel = False
        self.is_group = True
        self.entity = type("Entity", (), {"username": f"chat{number}"})()
        self.message = type("Message", (), {"id": number})()
        self.date = datetime(2026, 1, 1, tzinfo=timezone.utc)


class FakeMessage:
    def __init__(self, number):
        self.id = number
        self.date = datetime(2026, 1, 1, tzinfo=timezone.utc)
        self.message = f"Text {number}"
        self.media = None

    async def get_sender(self):
        return type("Sender", (), {"username": "tester"})()


class FakeClient:
    def __init__(self, *_args, **_kwargs):
        pass

    async def connect(self):
        pass

    async def disconnect(self):
        pass

    async def is_user_authorized(self):
        return True

    async def get_input_entity(self, peer_id):
        return peer_id

    async def get_entity(self, peer_id):
        return peer_id

    async def iter_dialogs(self, limit, **options):
        start = int(options.get("offset_peer", 0)) + 1
        for number in range(start, min(124, start + limit)):
            yield FakeDialog(number)

    async def iter_messages(self, _entity, limit, offset_id=0, search=None, min_id=0, reverse=False):
        if reverse:
            for number in range(min_id + 1, min(251, min_id + 1 + limit)):
                yield FakeMessage(number)
            return
        start = offset_id - 1 if offset_id else 250
        count = 0
        for number in range(start, 0, -1):
            if search and search not in f"Text {number}":
                continue
            yield FakeMessage(number)
            count += 1
            if count == limit:
                break


class TelegramBridgeTests(unittest.TestCase):
    def setUp(self):
        self.folder = TemporaryDirectory(dir=BRIDGE_PATH.parent.parent)
        self.addCleanup(self.folder.cleanup)
        with patch.dict(os.environ, {"LOCALAPPDATA": self.folder.name}):
            spec = importlib.util.spec_from_file_location("test_bridge", BRIDGE_PATH)
            self.bridge = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(self.bridge)
        import telethon
        self.patch_client = patch.object(telethon, "TelegramClient", FakeClient)
        self.patch_client.start()
        self.addCleanup(self.patch_client.stop)
        self.bridge.save({"test": {"api_id": 123, "api_hash_protected": self.bridge._dpapi("a" * 32, True), "phone": "+10000000000", "authorized": True}})

    def request(self, **request):
        return asyncio.run(self.bridge.execute({"name": "test", **request}))

    def test_dialog_pages_reach_past_first_hundred(self):
        first = self.request(action="chats", limit=50)
        second = self.request(action="chats", limit=50, cursor=first["nextCursor"])
        third = self.request(action="chats", limit=50, cursor=second["nextCursor"])
        self.assertEqual([len(first["chats"]), len(second["chats"]), len(third["chats"])], [50, 50, 23])
        self.assertFalse(third["hasMore"])
        self.assertEqual(third["chats"][-1]["title"], "Chat 123")

    def test_message_pages_and_server_search(self):
        first = self.request(action="messages", chatId=1, limit=100)
        second = self.request(action="messages", chatId=1, limit=100, beforeId=first["nextCursor"])
        self.assertEqual((first["messages"][0]["id"], first["messages"][-1]["id"]), (151, 250))
        self.assertEqual((second["messages"][0]["id"], second["messages"][-1]["id"]), (51, 150))
        self.assertTrue(first["hasMore"])
        found = self.request(action="messages", chatId=1, limit=100, search="Text 42")
        self.assertEqual([message["id"] for message in found["messages"]], [42])

    def test_presets_stay_in_app_data(self):
        presets = [{"id": "one", "name": "Example", "profile": "test"}]
        self.request(action="save_presets", presets=presets)
        self.assertEqual(self.request(action="presets")["presets"], presets)

    def test_updates_catch_up_in_order_without_duplicates(self):
        first = self.request(action="updates", chatId=1, afterId=220, limit=20)
        second = self.request(action="updates", chatId=1, afterId=first["nextCursor"], limit=20)
        self.assertEqual([message["id"] for message in first["messages"]], list(range(221, 241)))
        self.assertEqual([message["id"] for message in second["messages"]], list(range(241, 251)))
        self.assertTrue(first["hasMore"])
        self.assertFalse(second["hasMore"])

    def test_api_hash_protection_round_trip(self):
        protected = self.bridge._dpapi("b" * 32, True)
        self.assertEqual(self.bridge._dpapi(protected, False), "b" * 32)
        if os.name == "nt":
            self.assertNotEqual(protected, "b" * 32)


if __name__ == "__main__":
    unittest.main()
