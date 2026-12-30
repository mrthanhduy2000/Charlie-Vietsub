"""Offline tests for the bundled API. Run with the runtime's Python, no model or live server needed."""

import hashlib
import importlib.util
import json
import os
from pathlib import Path
import sys
import unittest
from unittest.mock import Mock, patch

sys.dont_write_bytecode = True
BASE = Path(__file__).resolve().parents[1] / "tools/share/vieneu"
RUNTIME = BASE / "runtime"
sys.path.insert(0, str(RUNTIME))

from fastapi.testclient import TestClient
from apps import idle_worker


def load_api():
    spec = importlib.util.spec_from_file_location("apps.openai_speech", BASE / "openai_speech.py")
    api = importlib.util.module_from_spec(spec)
    with patch.dict(sys.modules, {spec.name: api}):
        spec.loader.exec_module(api)
    return api


class CharlieVoiceTests(unittest.TestCase):
    def setUp(self):
        # No user settings, no inherited auth or device overrides. Never bind a port.
        env = patch.dict(os.environ, {}, clear=True)
        env.start()
        self.addCleanup(env.stop)
        self.api = load_api()

    def test_bundled_presets_match_the_model_pin(self):
        pin = json.loads((BASE.parent / "vieneu-model.json").read_text(encoding="utf-8"))["voices"]
        data = (RUNTIME / pin["path"]).read_bytes()
        self.assertEqual(hashlib.sha256(data).hexdigest(), pin["sha256"])
        presets = json.loads(data)["presets"]
        self.assertEqual(len(presets), pin["presets"])
        self.assertTrue(set(pin["used"]).issubset(presets))

    def test_apple_default_and_opt_out(self):
        with (patch.object(self.api.sys, "platform", "darwin"),
              patch.object(self.api.platform, "machine", return_value="arm64"),
              patch.object(self.api.os, "name", "posix")):
            self.assertTrue(self.api._use_worker())
            for name, value in (("VIENEU_LAZY", "0"), ("VIENEU_BACKEND", "pytorch"),
                                ("VIENEU_DEVICE", "cuda"), ("VIENEU_MAX_STREAMS", "2")):
                with self.subTest(name=name), patch.dict(os.environ, {name: value}):
                    self.assertFalse(self.api._use_worker())
            with patch.object(self.api.platform, "machine", return_value="x86_64"):
                self.assertFalse(self.api._use_worker())
                with patch.dict(os.environ, VIENEU_LAZY="1"):
                    self.assertTrue(self.api._use_worker())
        with patch.object(self.api.os, "name", "nt"), patch.dict(os.environ, VIENEU_LAZY="1"):
            self.assertFalse(self.api._use_worker())

    def test_partial_update_falls_back_to_the_eager_engine(self):
        for module in (None, Mock(CHARLIE_VOICE="other-version")):
            with (self.subTest(module=module), patch.dict(sys.modules, {"apps.idle_worker": module}),
                  patch.dict(os.environ, VIENEU_LAZY="1")):
                api = load_api()
                self.assertFalse(api._use_worker())
                with patch.object(api, "Engine") as eager:
                    self.assertIs(api.engine(), eager.return_value)
                    self.assertEqual(api.health()["charlie_voice"], "legacy")
                    self.assertFalse(api.health()["lazy"])

    def test_local_browser_restrictions_and_cold_catalog(self):
        api = self.api
        api.ENGINE = idle_worker.Worker()
        self.addCleanup(api.ENGINE.shutdown)
        with TestClient(api.app, base_url="http://127.0.0.1:8000") as client:
            health = client.get("/health").json()
            self.assertEqual(health["charlie_voice"], "optimized-v1")
            self.assertTrue(health["lazy"])
            self.assertEqual(client.get("/health", headers={"Origin": "https://example.org"}).status_code, 403)
            self.assertEqual(client.get("/health", headers={"Host": "example.org"}).status_code, 403)
            voices = client.get("/v1/voices", headers={"Origin": "chrome-extension://" + "a" * 32})
            self.assertEqual(len(voices.json()["data"]), 25)
            invalid = client.post("/v1/audio/speech", json={"voice": "missing", "input": "test"})
            self.assertEqual(invalid.status_code, 400)
            self.assertIsNone(api.ENGINE.proc)

    def test_idle_pressure_and_queue(self):
        with patch.dict(os.environ, VIENEU_QUEUE_TIMEOUT="0"):
            worker = idle_worker.Worker()
        self.addCleanup(worker.shutdown)
        self.assertEqual((worker.max_queue, worker.queue_timeout), (4, 0))
        with patch.object(idle_worker, "pressure", return_value=1):
            worker.requests = 1
            self.assertEqual(worker.idle_limit(), 15)
            worker.requests = 2
            self.assertEqual(worker.idle_limit(), 60)
        with patch.object(idle_worker, "pressure", return_value=4):
            self.assertEqual(worker.idle_limit(), 8)
        worker.acquire()
        with self.assertRaises(self.api.HTTPException) as error:
            worker.acquire()
        self.assertEqual(error.exception.status_code, 429)
        self.assertEqual((worker.active, worker.waiting), (1, 0))
        worker.release()
        self.assertIsNone(worker.proc)


if __name__ == "__main__":
    unittest.main()
