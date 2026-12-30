"""Offline tests for the bundled API. Run with the runtime's Python, no model or live server needed."""

from concurrent.futures import ThreadPoolExecutor
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import Mock, patch

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[1]
RUNTIME = ROOT / "VieNeu-TTS"
BASE = RUNTIME / "apps"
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

    def test_api_finds_the_bundled_engine_without_an_editable_install(self):
        # Some Python builds skip .pth files carrying the macOS hidden bit.
        from importlib.machinery import PathFinder
        with patch.object(sys, "path", [str(RUNTIME)] + [p for p in sys.path if p != str(RUNTIME / "src")]):
            load_api()
            for name in ("vieneu", "vieneu_utils"):
                spec = PathFinder.find_spec(name, sys.path)
                self.assertIsNotNone(spec)
                self.assertEqual(Path(spec.origin).resolve(), RUNTIME / "src" / name / "__init__.py")

    def test_bundled_presets_match_the_model_pin(self):
        pin = json.loads((ROOT / "tools/share/vieneu-model.json").read_text(encoding="utf-8"))["voices"]
        data = (RUNTIME / pin["path"]).read_bytes()
        self.assertEqual(hashlib.sha256(data).hexdigest(), pin["sha256"])
        presets = json.loads(data)["presets"]
        self.assertEqual(len(presets), pin["presets"])
        self.assertTrue(set(pin["used"]).issubset(presets))

    def test_speech_and_health_keep_the_startup_revision_after_update(self):
        pin = json.loads((ROOT / "tools/share/vieneu-model.json").read_bytes())
        first, second = pin["repos"]
        expected = hashlib.sha256(
            f'{first["revision"]}\n{second["revision"]}\n{pin["voices"]["sha256"]}'.encode()
        ).hexdigest()
        with tempfile.TemporaryDirectory() as folder, patch.dict(os.environ, HF_HOME=folder):
            marker = Path(folder) / ".pinned-ok"
            marker.write_bytes("".join(f'{r["repo"]}@{r["revision"]}\r\n' for r in pin["repos"]).encode())
            self.api = load_api()
            with self.client() as client:
                marker.unlink()
                self.assertEqual(client.get("/health").json()["voice_revision"], expected)
                with (patch.object(self.api.ENGINE, "stream", return_value=iter([b"offline"])),
                      patch.object(self.api.ENGINE, "finish")):
                    response = client.post("/v1/audio/speech", json={"input": "test"})
                self.assertEqual(response.content, b"offline")
                self.assertEqual(response.headers["X-Charlie-Voice-Revision"], expected)

    def test_unpinned_or_incomplete_model_has_no_revision(self):
        self.assertEqual(self.api._VOICE_REVISION, "")
        with tempfile.TemporaryDirectory() as folder, patch.dict(os.environ, HF_HOME=folder):
            marker = Path(folder) / ".pinned-ok"
            self.assertEqual(self.api._pinned_voice_revision(), "")
            for data in (b"bad", b"author/name@" + b"a" * 40 + b"\n", b"\xff"):
                marker.write_bytes(data)
                self.assertEqual(self.api._pinned_voice_revision(), "")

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
            self.assertEqual(len(voices.json()["data"]), json.loads((ROOT / "tools/share/vieneu-model.json").read_bytes())["voices"]["presets"])
            invalid = client.post("/v1/audio/speech", json={"voice": "missing", "input": "test"})
            self.assertEqual(invalid.status_code, 400)
            self.assertIsNone(api.ENGINE.proc)

    def client(self):
        self.api.ENGINE = idle_worker.Worker()
        self.addCleanup(self.api.ENGINE.shutdown)
        return TestClient(self.api.app, base_url="http://127.0.0.1:8000")

    def test_request_checks_precede_parsing(self):
        with self.client() as client:
            url = "/v1/audio/speech"
            self.assertEqual(client.get("/health", headers={"Origin": "chrome-extension://invalid"}).status_code, 403)
            self.assertEqual(client.get("/health", headers={"Host": "[::1]:8000"}).status_code, 200)
            with patch.dict(os.environ, VIENEU_API_KEY="test-key"):
                self.assertEqual(client.post(url, content=b"").status_code, 401)
                headers = {"Authorization": "Bearer test-key"}
                self.assertEqual(client.get("/v1/voices", headers=headers).status_code, 200)
            self.assertEqual(client.post(url, headers={"Content-Length": "999999"}).status_code, 413)
            chunks = iter([b"a" * 150000, b"b" * 150000])
            self.assertEqual(client.post(url, content=chunks).status_code, 413)
            self.assertIsNone(self.api.ENGINE.proc)

    def test_nonlocal_service_requires_auth(self):
        with patch.object(self.api, "_LOOPBACK_BIND", False):
            with self.assertRaisesRegex(RuntimeError, "VIENEU_API_KEY"), self.client():
                self.fail("unprotected non-local server started")

    def test_parameter_limits_preserve_all_valid_text(self):
        text = "á" * 20000
        self.assertEqual(self.api.SpeechRequest(input=text, temperature=0).input, text)
        with self.client() as client:
            for args in ({"input": text + "á"}, {"input": "  "}, {"max_chars": 0},
                         {"top_k": -1}, {"top_p": 2}, {"repetition_penalty": 0},
                         {"temperature": float("nan")}):
                with self.subTest(field=next(iter(args))):
                    response = client.post("/v1/audio/speech", content=json.dumps({"input": "private", **args}),
                                           headers={"Content-Type": "application/json"})
                    self.assertEqual(response.status_code, 422)
                    self.assertNotIn("private", response.text)
            self.assertIsNone(self.api.ENGINE.proc)

    def test_enrollment_is_bounded_and_presets_are_immutable(self):
        with self.client() as client:
            def enroll(name, data=b"bad"):
                return client.post("/v1/voices", data={"name": name}, files={"file": ("voice.wav", data)})

            self.assertEqual(enroll("Mỹ Duyên").status_code, 409)
            self.assertEqual(enroll("Minh Quân").status_code, 409)
            with patch.object(self.api, "_MAX_CLIP_BYTES", 4):
                self.assertEqual(enroll("Test", b"12345").status_code, 413)
            with patch("soundfile.info", return_value=Mock(frames=31*48000, samplerate=48000, channels=1)):
                self.assertEqual(enroll("Test").status_code, 400)
            self.assertIsNone(self.api.ENGINE.proc)
            self.assertEqual((self.api.ENGINE.active, self.api.ENGINE.waiting), (0, 0))

    def test_zero_queue_allows_immediate_admission(self):
        engine = self.api.Engine.__new__(self.api.Engine)
        engine._lock = threading.Lock()
        engine._gate = threading.BoundedSemaphore(1)
        engine.active = engine.waiting = engine.max_queue = 0
        engine.acquire()
        with self.assertRaises(self.api.HTTPException) as error:
            engine.acquire()
        self.assertEqual(error.exception.status_code, 429)
        engine.release()
        engine.acquire()
        engine.release()
        self.assertEqual((engine.active, engine.waiting), (0, 0))

    def test_shutdown_wakes_waiters_and_closes_after_the_active_stream(self):
        worker = idle_worker.Worker()
        self.addCleanup(worker.shutdown)
        worker.acquire()
        worker.proc, worker.pipe = Mock(pid=123), Mock()
        with ThreadPoolExecutor(1) as pool:
            pending = pool.submit(worker.acquire)
            deadline = time.monotonic() + 2
            while not worker.waiting and time.monotonic() < deadline:
                time.sleep(.01)
            worker.shutdown()
            with self.assertRaises(self.api.HTTPException) as error:
                pending.result(timeout=2)
            self.assertEqual(error.exception.status_code, 503)
        worker.pipe.close.assert_not_called()
        worker.release()
        worker.pipe.close.assert_called_once()
        self.assertIsNone(worker.proc)
        self.assertEqual((worker.active, worker.waiting), (0, 0))

    def test_timeout_discards_child_and_failed_restore_does_not_respawn(self):
        worker = idle_worker.Worker()
        self.addCleanup(worker.shutdown)
        worker.acquire()
        worker.proc, worker.pipe = Mock(pid=123), Mock()
        worker.proc.poll.return_value = None
        worker.pipe.poll.return_value = False
        with self.assertRaises(self.api.HTTPException) as error:
            worker.call("next")
        self.assertEqual(error.exception.status_code, 504)
        self.assertIsNone(worker.proc)
        with patch("subprocess.Popen") as spawn, self.assertRaises(self.api.HTTPException) as error:
            worker.call("restore", {})
        self.assertEqual(error.exception.status_code, 503)
        spawn.assert_not_called()
        worker.release()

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
