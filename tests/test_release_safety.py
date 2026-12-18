"""다중 Manager 충돌, 데이터 보존, 연결 복구 회귀 검증."""

import asyncio
import os
import tempfile
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient

import main
from core import naify_cache as cache, naify_config as config, naify_server as server
from core.naify_image_fetcher import get_queue_snapshot


class ReleaseSafetyTests(unittest.TestCase):
    def setUp(self) -> None:
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.path = self.root / "config.json"
        self.enterContext(patch.object(config, "CONFIG_PATH", self.path))
        self.enterContext(patch.object(cache, "CACHE_DIR", self.root))
        self.enterContext(patch.object(cache, "TEST_CACHE_DIR", self.root / "test"))
        self.enterContext(patch.dict(cache.cache_revision, {False: 0, True: 0}))
        store = config.NaifyConfigStore()
        self.enterContext(patch.object(main, "naify_preset_store", store))
        self.enterContext(patch.object(main, "naify_config", store.active_config()))
        self.client = TestClient(main.app, base_url=main.MANAGER_ORIGIN, headers={
            "Origin": main.MANAGER_ORIGIN, "X-Naify-Action": "manage-preset"
        })
        self.addCleanup(self.client.close)

    def test_switch_rejects_stale_editor(self) -> None:
        first = self.client.get("/config")
        self.client.post("/presets", json={"name": "그림체 B"}).raise_for_status()
        self.client.post("/presets/activate", params={"name": "그림체 B"}).raise_for_status()
        self.assertNotEqual(first.headers["etag"], self.client.get("/config").headers["etag"])
        self.check_conflict(first.headers["etag"])

    def check_conflict(self, tag: str) -> None:
        before = self.path.read_bytes()
        response = self.client.put("/config", json={"generation": {"steps": 29}},
                                   headers={"If-Match": tag})
        self.assertEqual(response.status_code, 409)
        self.assertEqual(self.path.read_bytes(), before)

    def test_same_preset_rejects_stale_and_missing_revision(self) -> None:
        first = self.client.get("/config")
        tag = first.headers["etag"]
        self.client.put("/config", json={"generation": {"steps": 36}},
                        headers={"If-Match": tag}).raise_for_status()
        self.check_conflict(tag)
        self.assertEqual(self.client.put("/config", json={}).status_code, 409)
        self.assertEqual(config.load_config().generation.steps, 36)

    def test_unknown_settings_remain_untouched(self) -> None:
        for data in (b'{}', b'{"active_preset":"A","custom":"important"}',
                     b'{"generation":{"unknown":1}}', b'{"active_preset":"A","cache":{"webp_quality":70}}'):
            self.path.write_bytes(data)
            with self.assertRaises(ValueError):
                config.load_config_store()
            self.assertEqual(self.path.read_bytes(), data)
            self.assertFalse(self.path.with_suffix(".json.bak").exists())

    def test_migration_backup_and_failure(self) -> None:
        data = b'{"generation":{"steps":31}}\r\n'
        self.path.write_bytes(data)
        with patch.object(config, "write_bytes_atomically", side_effect=PermissionError):
            with self.assertRaises(PermissionError):
                config.load_config_store()
        self.assertEqual(self.path.read_bytes(), data)
        self.assertEqual(config.load_config().generation.steps, 31)
        backup = self.path.with_suffix(".json.bak")
        self.assertEqual(backup.read_bytes(), data)
        self.path.write_bytes(b'{"prompt":{"base_prompt":"other"}}')
        self.assertEqual(config.load_config().prompt.base_prompt, "other")
        self.assertEqual(backup.read_bytes(), data)
        self.assertEqual(len(list(self.root.glob("*.bak"))), 2)

    def test_foreign_files_and_independent_revisions(self) -> None:
        with patch.object(cache, "TEST_CACHE_MAX_SIZE", 1):
            for test in (False, True):
                directory = cache.TEST_CACHE_DIR if test else cache.CACHE_DIR
                directory.mkdir(exist_ok=True)
                other = directory / "my-copy.webp"
                other.write_bytes(b"keep")
                os.utime(other, (1, 1))
                key = "test_cache_revision" if test else "cache_revision"
                other_key = "cache_revision" if test else "test_cache_revision"
                before = get_queue_snapshot()
                first, second = "a" * 64, "b" * 64
                cache.save_image_to_cache(first, b"1", test=test)
                cache.save_image_to_cache(second, b"2", test=test)
                os.utime(directory / (first + ".webp"), (2, 2))
                self.assertEqual(cache.get_cache_size(test=test), 2)
                self.assertEqual(cache.get_cache_status(test=test)["image_count"], 2)
                revision = get_queue_snapshot()[key]
                for operation in (
                    lambda: cache.trim_cache(config.CacheConfig(max_cache_size=1), test=test),
                    lambda: cache.set_cache_favorite(second, True, test=test),
                    lambda: cache.set_cache_favorite(second, False, test=test),
                    lambda: cache.delete_image_from_cache(second, test=test),
                    lambda: cache.save_image_to_cache(first, b"1", test=test),
                    lambda: cache.clear_cache(test=test, include_favorites=True),
                ):
                    operation()
                    snapshot = get_queue_snapshot()
                    self.assertGreater(snapshot[key], revision)
                    self.assertEqual(snapshot[other_key], before[other_key])
                    self.assertEqual(other.read_bytes(), b"keep")
                    revision = snapshot[key]


class ReconnectTests(unittest.IsolatedAsyncioTestCase):
    async def test_unexpected_disconnect_waits_for_reconnect(self) -> None:
        tab, connection = uuid4(), object()
        state = SimpleNamespace(manager_streams={tab: connection}, shutting_down=False)
        app = SimpleNamespace(state=state)
        main.disconnect_manager(app, tab, connection)
        state.manager_disconnected_at = time.monotonic() - 3
        with patch.object(server, "MANAGER_WATCH_INTERVAL", 0.001), \
                patch.object(server, "begin_shutdown", return_value=True) as shutdown:
            task = asyncio.create_task(server.watch_manager(app))
            await asyncio.sleep(0.02)
            shutdown.assert_not_called()
            state.manager_streams[tab] = object()
            state.manager_disconnected_at = None
            await asyncio.sleep(0.02)
            shutdown.assert_not_called()
            main.disconnect_manager(app, tab, state.manager_streams[tab], explicit=True)
            state.manager_disconnected_at -= 1
            await asyncio.wait_for(task, 1)
            shutdown.assert_called_once()
