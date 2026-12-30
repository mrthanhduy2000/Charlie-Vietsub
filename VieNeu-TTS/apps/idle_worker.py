"""One private, demand-driven ONNX subprocess for the single-stream CPU server."""

import ctypes
import json
import logging
import math
import os
from multiprocessing.connection import Connection
from pathlib import Path
import socket
import subprocess
import sys
import threading
import time

from fastapi import HTTPException

# Charlie Vietsub uses this version to avoid activating incompatible worker code
# when the speech API and the rest of the runtime are upgraded separately.
CHARLIE_VOICE = "optimized-v1"

log = logging.getLogger("vieneu.worker")


def _seconds(name, default):
    try:
        value = float(os.getenv(name, str(default)))
    except ValueError:
        return default
    return min(86400, max(0, value)) if math.isfinite(value) else default


def pressure():
    if sys.platform == "darwin":
        value = ctypes.c_int()
        size = ctypes.c_size_t(ctypes.sizeof(value))
        if (
            ctypes.CDLL(None).sysctlbyname(
                b"kern.memorystatus_vm_pressure_level",
                ctypes.byref(value),
                ctypes.byref(size),
                None,
                0,
            )
            == 0
        ):
            return value.value
    return 1


def timeout(normal, adaptive):
    level = pressure() if adaptive else 1
    return min(normal, {2: 30, 4: 8}.get(level, normal))


class Worker:
    backend = "onnx"
    max_streams = 1

    def __init__(self):
        self._lock = threading.Condition()
        self._ipc = threading.RLock()
        self.active = self.waiting = 0
        try:
            self.max_queue = min(32, max(0, int(os.getenv("VIENEU_QUEUE", "4"))))
        except ValueError:
            self.max_queue = 4
        self.queue_timeout = min(300, _seconds("VIENEU_QUEUE_TIMEOUT", 20))
        self.reply_timeout = max(1, _seconds("VIENEU_WORKER_TIMEOUT", 90))
        self.idle = _seconds("VIENEU_IDLE_SECONDS", 60)
        self.adaptive = os.getenv("VIENEU_ADAPTIVE", "1") == "1"
        self.single_idle = _seconds("VIENEU_SINGLE_IDLE_SECONDS", 15)
        self.requests = 0
        self.last = time.monotonic()
        self.proc = None
        self.custom = {}
        self.stopped = threading.Event()
        asset = (
            Path(__file__).resolve().parents[1]
            / "src/vieneu/assets/voices_v3_turbo.json"
        )
        if not asset.is_file():  # wheel installation instead of an editable checkout
            asset = Path(__file__).resolve().parents[1] / "vieneu/assets/voices_v3_turbo.json"
        presets = json.loads(asset.read_text(encoding="utf-8"))["presets"]
        self.catalog = {
            name: dict(
                id=name,
                name=name,
                description=v.get("description", ""),
                gender=v.get("gender", ""),
                featured=v.get("featured"),
                aliases=list(v.get("aliases") or []),
            )
            for name, v in presets.items()
        }
        self.aliases = {a for v in self.catalog.values() for a in v["aliases"]}
        threading.Thread(target=self._watch, daemon=True).start()

    def voices(self):
        with self._lock:
            return list(self.catalog.values())

    def known(self, name):
        with self._lock:
            return name in self.catalog or name in self.aliases

    def acquire(self):
        with self._lock:
            if self.stopped.is_set():
                raise HTTPException(503, "speech service is shutting down")
            if self.active and self.waiting >= self.max_queue:
                raise HTTPException(
                    429, "server busy: queue full", headers={"Retry-After": "1"}
                )
            self.waiting += 1
            try:
                if not self._lock.wait_for(
                    lambda: not self.active or self.stopped.is_set(), self.queue_timeout
                ):
                    raise HTTPException(
                        429,
                        "server busy: timed out waiting for a stream slot",
                        headers={"Retry-After": "2"},
                    )
                if self.stopped.is_set():
                    raise HTTPException(503, "speech service is shutting down")
                self.active = 1
            finally:
                self.waiting -= 1

    def release(self):
        with self._lock:
            self.last = time.monotonic()
            self.active = 0
            self._lock.notify_all()
            if self.stopped.is_set():
                self._stop()

    def idle_limit(self):
        # A single preview rarely benefits from keeping the whole worker hot.
        # Preserve fixed timing when adaptive management is disabled.
        limit = self.idle
        if self.adaptive and self.requests == 1:
            limit = min(limit, self.single_idle)
        return timeout(limit, self.adaptive)

    def _watch(self):
        while not self.stopped.wait(1):
            with self._lock:
                if self.proc and not (self.active or self.waiting):
                    if time.monotonic() - self.last >= self.idle_limit():
                        self._stop()

    def shutdown(self):
        with self._lock:
            self.stopped.set()
            self._lock.notify_all()
            # The active response still owns its IPC channel. Its release()
            # closes the process after the last in-flight chunk has finished.
            if not self.active:
                self._stop()

    def _stop(self):
        if self.proc:
            self.pipe.close()
            try:
                self.proc.wait(timeout=3)
            except subprocess.TimeoutExpired:
                self.proc.kill()
                self.proc.wait()
            log.info("worker %d exited", self.proc.pid)
            self.proc = None

    def call(self, op, *args):
        # A cancellation during next() must never interleave close() with its reply.
        with self._ipc:
            return self._exchange(op, args)

    def _exchange(self, op, args):
        if self.proc is None or self.proc.poll() is not None:
            self._stop()
            if op == "close":
                return
            if op in ("next", "restore"):
                # A failed startup must not recursively replace the same child.
                raise HTTPException(503, "speech worker exited unexpectedly")
            parent, child = socket.socketpair()
            with parent, child:
                fd = child.fileno()
                self.proc = subprocess.Popen(
                    [sys.executable, "-m", "apps.idle_worker", str(fd)], pass_fds=(fd,),
                    env={**os.environ, "VIENEU_BACKEND": "onnx", "VIENEU_DEVICE": "cpu",
                         "VIENEU_MAX_STREAMS": "1"},
                )
                self.pipe = Connection(parent.detach())
            self.requests = 0
            log.info("started worker %d", self.proc.pid)
            self.call("restore", self.custom)
        try:
            self.pipe.send((op, args))
            # The deadline is per reply, never per recording. A long stream can
            # keep producing chunks while a hung child cannot hold the slot forever.
            if not self.pipe.poll(self.reply_timeout):
                self._stop()
                raise HTTPException(504, "speech worker response timeout")
            ok, result = self.pipe.recv()
        except (OSError, EOFError) as exc:
            self._stop()
            raise HTTPException(503, "speech worker unavailable") from exc
        if op in ("start", "clone"):
            self.requests += 1
        if not ok:
            raise HTTPException(400 if op == "clone" else 500, "speech worker operation failed")
        return result

    def stream(self, req, rid):
        self.call("start", req.model_dump(), rid)

        def chunks():
            while (chunk := self.call("next")) is not None:
                yield chunk

        return chunks()

    def finish(self):
        self.call("close")

    def enroll(self, name, path, denoise, description):
        # Opaque bytes keep numpy out of the listener. Match process-local API lifetime.
        blob = self.call("clone", name, path, denoise, description)
        with self._lock:
            self.custom[name] = blob
            self.catalog[name] = dict(
                id=name,
                name=name,
                description=description,
                gender="",
                featured=None,
                aliases=[],
            )


def serve(pipe):
    import pickle
    from apps.openai_speech import Engine, SpeechRequest, render

    eng = Engine(warmup=False)
    chunks = None
    while True:
        try:
            op, args = pipe.recv()
        except EOFError:
            return
        try:
            result = None
            if op == "restore":
                for name, blob in args[0].items():
                    eng.tts._preset_voices[name] = pickle.loads(blob)
            elif op == "clone":
                name, path, denoise, description = args
                eng.tts.add_voice(name, path, denoise=denoise, description=description)
                result = pickle.dumps(eng.tts._preset_voices[name])
            elif op == "start":
                chunks = render(eng, SpeechRequest(**args[0]), args[1])
            elif op == "next":
                result = next(chunks, None)
            elif op == "close":
                if chunks is not None:
                    chunks.close()
                    chunks = None
            else:
                raise ValueError(op)
        except Exception:
            log.exception("worker operation %s failed", op)
            pipe.send((False, None))
        else:
            pipe.send((True, result))


if __name__ == "__main__":
    with Connection(int(sys.argv[1])) as conn:
        serve(conn)
