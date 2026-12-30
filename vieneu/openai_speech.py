# Modified for Charlie Vietsub: loopback guard, disconnect cleanup and idle worker support.
"""
VieNeu-TTS — OpenAI-compatible speech API (streaming), CPU or GPU.
==================================================================
Drop-in for ``POST /v1/audio/speech``: any OpenAI SDK / Pipecat / LiveKit /
Vercel AI client works by changing ``base_url``. Audio streams as it is
generated — the first bytes leave ~115 ms after the request on an RTX 3060,
~600 ms on a 6-core CPU (see docs/streaming.vi.md for every number).

    uv run python -m apps.openai_speech                 # http://127.0.0.1:8000
    VIENEU_BACKEND=onnx uv run python -m apps.openai_speech   # force CPU

    from openai import OpenAI
    client = OpenAI(base_url="http://127.0.0.1:8000/v1", api_key="x")
    with client.audio.speech.with_streaming_response.create(
        model="vieneu-v3-turbo", voice="Mai Anh", input="Xin chào! Đây là chế độ streaming của VieNeu, phát tới đâu nghe tới đó.",
        response_format="pcm",              # 48 kHz s16le mono (see `sample_rate` below)
    ) as r:
        for chunk in r.iter_bytes(4096):
            play(chunk)

Request body (OpenAI fields + a few extras, all optional but ``input``):
    model            any string; reported back as-is
    input            text, chunked internally at ``max_chars`` (256)
    voice            preset name (GET /v1/voices) or one added with POST /v1/voices
    response_format  "pcm" (s16le, no header) | "wav" (header with unknown length,
                     plays as it streams). mp3/opus/aac/flac → 400.
    stream_format    "audio" (default: raw chunked body) | "sse" (Server-Sent
                     Events: {"type":"speech.audio.delta","audio":"<base64>"} ...
                     {"type":"speech.audio.done","usage":{...}})
    speed            accepted for compatibility, ignored (header X-VieNeu-Ignored)
    sample_rate      48000 (native) | 24000 (OpenAI's pcm rate) | 16000 | 8000 —
                     resampled on the fly (soxr), per chunk, no extra latency
    temperature, top_k, top_p, repetition_penalty, max_chars   sampling extras

Concurrency: GPU serves ``VIENEU_MAX_STREAMS`` streams at once (continuous
batching, default 16); CPU serves one (fp32) or two (int8) — the ONNX engine
interleaves them frame by frame but they share the cores.
Extra requests wait up to ``VIENEU_QUEUE_TIMEOUT`` s in a queue of at most
``VIENEU_QUEUE`` entries, then get 429 with Retry-After.

Environment:
    VIENEU_LAZY=1 (default on Apple Silicon with one ONNX stream, 0 forces eager)
    VIENEU_IDLE_SECONDS=60   VIENEU_SINGLE_IDLE_SECONDS=15   VIENEU_ADAPTIVE=1
    VIENEU_BACKEND=auto|onnx|pytorch   VIENEU_DEVICE=auto|cuda|cpu
    VIENEU_PRECISION=fp32|int8 (CPU)   VIENEU_ONNX_DIR=... (local ONNX export)
    VIENEU_MAX_STREAMS=16 (GPU)        VIENEU_QUEUE=16   VIENEU_QUEUE_TIMEOUT=10
    VIENEU_API_KEY=...  (Bearer auth; required when binding outside loopback)
    VIENEU_WATERMARK=1                 HOST=127.0.0.1  PORT=8000
"""
from __future__ import annotations

import base64
from contextlib import asynccontextmanager
import hashlib
import hmac
import io
import json
import logging
import os
import platform
from pathlib import Path
import sys
import re
import struct
import threading
import time
import uuid
import wave
from typing import Iterator, Optional

# A managed install keeps the original interpreter as an independent launcher.
# Developer checkouts and staged environments have no installer ownership marker.
_home = Path(__file__).resolve().parents[1]
if (__name__ == "__main__" and (_home / ".dichphude-vieneu").is_file()
        and not (_home / ".git").exists() and (_home / ".dpd-active.json").is_file()):
    import runpy
    _updater = _home / "dichphude-update.py"
    if _updater.is_file() and not _updater.is_symlink():
        runpy.run_path(str(_updater))["launch_selected"]()


# Optional Mac memory mode follows the managed base across voice upgrades.
# Never enable it in an external checkout or override an explicit process choice.
if sys.platform == "darwin" and __name__ == "__main__":
    _base = Path(os.environ.get("CHARLIE_VOICE_BASE", str(_home)))
    _opt_in = _base / ".charlie-shared-prepack"
    if ((_base / ".dichphude-vieneu").is_file() and not (_base / ".git").exists()
            and _opt_in.is_file() and not _opt_in.is_symlink()):
        os.environ.setdefault("VIENEU_SHARED_PREPACK", "1")


import anyio
import uvicorn
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field, field_validator


# Use the sibling engine even when Python skips the environment's editable
# .pth files (e.g. a hidden flag on macOS). An installed wheel has no src/.
_source = Path(__file__).resolve().parents[1] / "src"
if (_source / "vieneu" / "__init__.py").is_file() and sys.path[:1] != [str(_source)]:
    sys.path.insert(0, str(_source))


logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("vieneu.api")

SAMPLE_RATE = 48_000
MODEL_ID = "vieneu-v3-turbo"
RATES = (48_000, 24_000, 16_000, 8_000)


def _pinned_voice_revision() -> str:
    """Identify the two snapshots and catalog used by this server at launch."""
    home = os.getenv("HF_HOME")
    if not home or os.getenv("VIENEU_ONNX_DIR"):
        return ""
    try:
        revisions = []
        with (Path(home) / ".pinned-ok").open(encoding="ascii") as marker:
            for _ in range(2):
                line = marker.readline(256).rstrip("\r\n")
                match = re.fullmatch(r"[\w.-]+/[\w.-]+@([a-f0-9]{40})", line)
                if not match:
                    return ""
                revisions.append(match.group(1))
        catalog = _source / "vieneu/assets/voices_v3_turbo.json"
        digest = hashlib.sha256(catalog.read_bytes()).hexdigest()
        return hashlib.sha256("\n".join([*revisions, digest]).encode("ascii")).hexdigest()
    except (OSError, UnicodeError):
        return ""


# An update may replace files while this process still serves the old weights.
_VOICE_REVISION = _pinned_voice_revision()


def _env_int(name: str, default: int) -> int:
    try:
        return int(os.environ.get(name, default))
    except ValueError:
        return default


# ── engine + admission ───────────────────────────────────────────────────────

class Engine:
    """The model plus the admission gate (how many streams run at once)."""

    def __init__(self, *, warmup=True):
        global np
        import numpy as np
        from vieneu import Vieneu
        backend = os.environ.get("VIENEU_BACKEND", "auto")
        device = os.environ.get("VIENEU_DEVICE", "auto")
        kw: dict = dict(backend=backend, device=device,
                        precision=os.environ.get("VIENEU_PRECISION", "fp32"),
                        onnx_dir=os.environ.get("VIENEU_ONNX_DIR") or None,
                        max_streams=max(1, _env_int("VIENEU_MAX_STREAMS", 16)))
        log.info("⏳ loading VieNeu-TTS v3 Turbo (backend=%s device=%s)", backend, device)
        t = time.perf_counter()
        self.tts = Vieneu(mode="v3turbo", **kw)
        self.backend = self.tts.backend
        self.watermark = os.environ.get("VIENEU_WATERMARK", "1") != "0"
        # GPU: the scheduler batches every stream. CPU: the ONNX engine interleaves
        # calls frame by frame, but they share the cores — measured on a 6-core
        # desktop, fp32 keeps one stream real-time (RTF 0.58; two → 1.19), int8
        # two (RTF 0.35; two → 0.67). VIENEU_MAX_STREAMS overrides either.
        self.sched = self.tts._get_stream_scheduler() if self.backend == "pytorch" else None
        if self.sched is not None:
            self.max_streams = self.sched.B
        else:
            cpu_default = 2 if kw["precision"] == "int8" else 1
            self.max_streams = max(1, _env_int("VIENEU_MAX_STREAMS", cpu_default))
        self.max_queue = min(32, max(0, _env_int("VIENEU_QUEUE", self.max_streams)))
        try:
            self.queue_timeout = min(300, max(0, float(os.getenv("VIENEU_QUEUE_TIMEOUT", "10"))))
        except ValueError:
            self.queue_timeout = 10
        self._gate = threading.BoundedSemaphore(self.max_streams)
        self._lock = threading.Lock()
        self.active = 0
        self.waiting = 0
        # Warm-up: capture the CUDA graphs / load the ONNX graphs before the
        # first client pays for it.
        if warmup:
            for _ in self.tts.infer_stream("Xin chào.", apply_watermark=False):
                pass
        log.info("✅ ready in %.1fs: backend=%s max_streams=%d queue=%d", time.perf_counter() - t,
                 self.backend, self.max_streams, self.max_queue)

    def acquire(self) -> None:
        with self._lock:
            # A zero-length queue still permits immediate use of a free stream.
            if self._gate.acquire(blocking=False):
                self.active += 1
                return
            if self.waiting >= self.max_queue:
                raise HTTPException(429, "server busy: queue full", headers={"Retry-After": "1"})
            self.waiting += 1
        try:
            if not self._gate.acquire(timeout=self.queue_timeout):
                raise HTTPException(429, "server busy: timed out waiting for a stream slot",
                                    headers={"Retry-After": "2"})
        finally:
            with self._lock:
                self.waiting -= 1
        with self._lock:
            self.active += 1

    def release(self) -> None:
        with self._lock:
            self.active -= 1
            self._gate.release()

    def known(self, name):
        return self.tts.resolve_voice_name(name) is not None

    def enroll(self, name, path, denoise, description):
        self.tts.add_voice(name, path, denoise=denoise, description=description)

    def voices(self) -> list:
        out = []
        for name, v in self.tts._preset_voices.items():
            out.append({"id": name, "name": name, "description": v.get("description", ""),
                        "gender": v.get("gender", ""), "featured": v.get("featured"),
                        "aliases": list(v.get("aliases") or [])})
        return out


# Older updaters may refresh this one file on its own. Keep their existing
# eager engine working until a compatible local runtime has been installed.
try:
    from apps.idle_worker import CHARLIE_VOICE, Worker
except ImportError:
    CHARLIE_VOICE, Worker = "legacy", None
if CHARLIE_VOICE != "optimized-v1":
    CHARLIE_VOICE, Worker = "legacy", None


def _use_worker() -> bool:
    automatic = sys.platform == "darwin" and platform.machine() == "arm64"
    return (
        Worker is not None
        and os.name == "posix"  # pass_fds is POSIX-only
        and os.getenv("VIENEU_LAZY", "1" if automatic else "0") == "1"
        and os.getenv("VIENEU_BACKEND", "auto") in ("auto", "onnx")
        and os.getenv("VIENEU_DEVICE", "auto") in ("auto", "cpu")
        and os.getenv("VIENEU_PRECISION", "fp32") == "fp32"
        and _env_int("VIENEU_MAX_STREAMS", 1) == 1
    )


ENGINE = None
_ENGINE_LOCK = threading.Lock()


def engine():
    global ENGINE
    with _ENGINE_LOCK:
        if ENGINE is None:
            ENGINE = Worker() if _use_worker() else Engine()
        return ENGINE


# ── auth / errors in OpenAI's shape ───────────────────────────────────────────

def _auth(authorization: Optional[str] = Header(default=None)) -> None:
    key = os.environ.get("VIENEU_API_KEY")
    if key and not hmac.compare_digest((authorization or "").encode(), f"Bearer {key}".encode()):
        raise HTTPException(401, "invalid api key")


def _error(status: int, message: str, code: Optional[str] = None, headers=None) -> JSONResponse:
    return JSONResponse({"error": {"message": message, "type": "invalid_request_error",
                                   "code": code or status}}, status_code=status, headers=headers)


# Validate browser requests before JSON or multipart parsing. Local scripts have
# no Origin. Extension IDs vary by installation, so validate the complete origin.
_LOOPBACK_HOSTS = {"127.0.0.1", "localhost", "::1"}
_BIND_HOST = os.getenv("HOST", "127.0.0.1").strip().lower()
_LOOPBACK_BIND = _BIND_HOST in _LOOPBACK_HOSTS
_LOCAL_HOST = re.compile(r"(?:127\.0\.0\.1|localhost|\[::1\])(?::[0-9]{1,5})?", re.I)
_EXTENSION_ORIGIN = re.compile(r"chrome-extension://[a-p]{32}")
_MAX_CLIP_BYTES = 20 * 1024 * 1024
# 20,000 Unicode characters, including JSON surrogate pairs, plus metadata.
_MAX_SPEECH_BYTES = 256 * 1024


class _LoopbackOnly:
    """Keep streaming responses intact and bound request sizes before parsing."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        headers = {}
        for key, value in scope["headers"]:
            key = key.lower()
            if key in headers and key in (b"host", b"origin", b"authorization", b"content-length"):
                return await _error(400, "duplicate request header")(scope, receive, send)
            headers[key] = value.decode("latin-1")
        origin = headers.get(b"origin")
        if ((_LOOPBACK_BIND and not _LOCAL_HOST.fullmatch(headers.get(b"host", "")))
                or (origin is not None and not _EXTENSION_ORIGIN.fullmatch(origin))):
            return await _error(403, "only local extension requests are accepted")(scope, receive, send)
        if scope["method"] != "POST":
            return await self.app(scope, receive, send)
        try:
            _auth(headers.get(b"authorization"))
        except HTTPException as exc:
            return await _error(exc.status_code, exc.detail)(scope, receive, send)

        upload = scope["path"].rstrip("/") == "/v1/voices"
        limit = _MAX_CLIP_BYTES + 65536 if upload else _MAX_SPEECH_BYTES
        size = headers.get(b"content-length")
        if size is not None:
            if not re.fullmatch(r"[0-9]{1,12}", size):
                return await _error(400, "invalid request size")(scope, receive, send)
            if int(size) > limit:
                return await _error(413, "request too large")(scope, receive, send)

        received = 0
        complete = False

        async def bounded_receive():
            nonlocal received, complete
            if complete:  # streaming responses use receive() to watch for disconnects
                return await receive()
            try:
                with anyio.fail_after(30):
                    message = await receive()
            except TimeoutError as exc:
                raise HTTPException(408, "request body timeout") from exc
            received += len(message.get("body", b""))
            if received > limit:
                raise HTTPException(413, "request too large")
            complete = not message.get("more_body", False)
            return message

        await self.app(scope, bounded_receive, send)


@asynccontextmanager
async def _lifespan(_app):
    global ENGINE
    if not _LOOPBACK_BIND and not os.getenv("VIENEU_API_KEY"):
        raise RuntimeError("a non-local HOST requires VIENEU_API_KEY")
    current = engine()
    try:
        yield
    finally:
        if hasattr(current, "shutdown"):
            await anyio.to_thread.run_sync(current.shutdown)
        with _ENGINE_LOCK:
            if ENGINE is current:
                ENGINE = None


app = FastAPI(title="VieNeu-TTS speech API", version="1.0", lifespan=_lifespan)
app.add_middleware(_LoopbackOnly)


@app.exception_handler(HTTPException)
async def _http_exc(_req: Request, exc: HTTPException):
    return _error(exc.status_code, str(exc.detail), headers=exc.headers)


@app.exception_handler(RequestValidationError)
async def _bad_input(_req: Request, exc: RequestValidationError):
    # Do not echo subtitle text, file contents or non-finite JSON values.
    return _error(422, "invalid request fields")


# ── audio helpers ────────────────────────────────────────────────────────────

def _pcm16(x: np.ndarray) -> bytes:
    return (np.asarray(x, dtype=np.float32) * 32767).clip(-32768, 32767).astype("<i2").tobytes()


def _wav_header(rate: int) -> bytes:
    """A WAV header claiming an unknown (huge) length, so players start at once."""
    h = io.BytesIO()
    with wave.open(h, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.setnframes(0)
    b = bytearray(h.getvalue())
    struct.pack_into("<I", b, 4, 0xFFFFFFFF)      # RIFF size
    struct.pack_into("<I", b, len(b) - 4, 0xFFFFFFFF)   # data size
    return bytes(b)


class _Resampler:
    """48 kHz → ``rate`` chunk by chunk with carried state (soxr), no added latency."""

    def __init__(self, rate: int):
        self.rate = rate
        self._rs = None
        if rate != SAMPLE_RATE:
            import soxr
            self._rs = soxr.ResampleStream(SAMPLE_RATE, rate, 1, dtype="float32", quality="HQ")

    def __call__(self, x: np.ndarray, last: bool = False) -> np.ndarray:
        if self._rs is None:
            return x
        return self._rs.resample_chunk(np.asarray(x, dtype=np.float32), last=last)


# ── /v1/audio/speech ─────────────────────────────────────────────────────────

class SpeechRequest(BaseModel):
    model: str = Field(default=MODEL_ID, max_length=256)
    input: str = Field(min_length=1, max_length=20_000)
    voice: Optional[str] = Field(default=None, max_length=128)
    response_format: str = Field(default="wav", max_length=16)
    stream_format: str = Field(default="audio", max_length=16)
    speed: Optional[float] = Field(default=None, allow_inf_nan=False)
    instructions: Optional[str] = Field(default=None, max_length=4096)
    sample_rate: int = SAMPLE_RATE
    temperature: float = Field(default=0.8, ge=0, le=10, allow_inf_nan=False)
    top_k: int = Field(default=25, ge=0, le=65536)
    top_p: float = Field(default=0.95, ge=0, le=1, allow_inf_nan=False)
    repetition_penalty: float = Field(default=1.2, ge=0.01, le=100, allow_inf_nan=False)
    max_chars: int = Field(default=256, ge=1, le=1024)

    @field_validator("input")
    @classmethod
    def validate_text(cls, value):
        if not value.strip() or "\x00" in value:
            raise ValueError("speech text is empty or contains a null character")
        return value


class SpeechResponse(StreamingResponse):
    """CST disconnect fix: wait for in-flight next() and cleanup before releasing.

    Starlette iterates sync generators in AnyIO's non-abandoning thread pool.
    A timer cannot distinguish a disconnected client from slow inference.
    """

    async def __call__(self, scope, receive, send):
        try:
            await super().__call__(scope, receive, send)
        finally:
            with anyio.CancelScope(shield=True):
                await anyio.to_thread.run_sync(self.cleanup)


def _speech_chunks(eng: Engine, req: SpeechRequest, rid: str) -> Iterator[np.ndarray]:
    t0 = time.perf_counter()
    first = None
    emitted = 0
    rs = _Resampler(req.sample_rate)
    try:
        for chunk in eng.tts.infer_stream(
            req.input, voice=req.voice or None, apply_watermark=eng.watermark,
            temperature=req.temperature, top_k=req.top_k, top_p=req.top_p,
            repetition_penalty=req.repetition_penalty, max_chars=req.max_chars,
        ):
            if chunk is None or len(chunk) == 0:
                continue
            if first is None:
                first = time.perf_counter() - t0
            emitted += len(chunk)
            out = rs(chunk)
            if len(out):
                yield out
        tail = rs(np.zeros(0, np.float32), last=True)
        if len(tail):
            yield tail
    finally:
        total = time.perf_counter() - t0
        audio_s = emitted / SAMPLE_RATE
        log.info("%s done: ttfa=%s total=%.2fs audio=%.2fs rtf=%s active=%d", rid,
                 f"{first*1000:.0f}ms" if first is not None else "-", total, audio_s,
                 f"{total/audio_s:.2f}" if audio_s else "-", eng.active)


def _audio_body(chunks: Iterator[np.ndarray], fmt: str, rate: int) -> Iterator[bytes]:
    if fmt == "wav":
        yield _wav_header(rate)
    for c in chunks:
        yield _pcm16(c)


def _sse_body(chunks: Iterator[np.ndarray], fmt: str, rate: int) -> Iterator[bytes]:
    def ev(obj: dict) -> bytes:
        return f"data: {json.dumps(obj, ensure_ascii=False)}\n\n".encode("utf-8")
    n = 0
    if fmt == "wav":
        yield ev({"type": "speech.audio.delta", "audio": base64.b64encode(_wav_header(rate)).decode()})
    for c in chunks:
        n += len(c)
        yield ev({"type": "speech.audio.delta", "audio": base64.b64encode(_pcm16(c)).decode()})
    yield ev({"type": "speech.audio.done",
              "usage": {"output_samples": n, "sample_rate": rate, "seconds": round(n / rate, 3)}})


def render(eng, req, rid):
    chunks = _speech_chunks(eng, req, rid)
    body = _sse_body if req.stream_format == "sse" else _audio_body
    try:
        yield from body(chunks, req.response_format.lower(), req.sample_rate)
    finally:
        chunks.close()


@app.post("/v1/audio/speech", dependencies=[Depends(_auth)])
def speech(req: SpeechRequest):
    eng = engine()
    fmt = req.response_format.lower()
    if fmt not in ("pcm", "wav"):
        raise HTTPException(400, f"response_format '{fmt}' not supported; use 'pcm' or 'wav'")
    if req.stream_format not in ("audio", "sse"):
        raise HTTPException(400, "stream_format must be 'audio' or 'sse'")
    if req.sample_rate not in RATES:
        raise HTTPException(400, f"sample_rate must be one of {RATES}")
    if req.voice and not eng.known(req.voice):
        raise HTTPException(400, f"unknown voice '{req.voice}'; see GET /v1/voices")
    rid = f"spk-{uuid.uuid4().hex[:8]}"
    headers = {"X-Request-Id": rid, "X-Sample-Rate": str(req.sample_rate), "Cache-Control": "no-store"}
    if _VOICE_REVISION:
        headers["X-Charlie-Voice-Revision"] = _VOICE_REVISION
    ignored = [k for k in ("speed", "instructions") if getattr(req, k) is not None]
    if ignored:
        headers["X-VieNeu-Ignored"] = ",".join(ignored)
    media = "audio/wav" if fmt == "wav" else "audio/pcm"
    if req.stream_format == "sse":
        media = "text/event-stream"
    eng.acquire()
    try:
        if isinstance(eng, Engine):
            chunks = render(eng, req, rid)
            finish = chunks.close
        else:
            chunks = eng.stream(req, rid)
            finish = eng.finish

        def cleanup():
            try:
                finish()
            finally:
                eng.release()

        response = SpeechResponse(chunks, media_type=media, headers=headers)
        response.cleanup = cleanup
        return response
    except BaseException:
        eng.release()
        raise


# ── discovery ────────────────────────────────────────────────────────────────

@app.get("/v1/models", dependencies=[Depends(_auth)])
def models():
    eng = engine()
    return {"object": "list", "data": [{
        "id": MODEL_ID, "object": "model", "created": 0, "owned_by": "vieneu",
        "sample_rate": SAMPLE_RATE, "backend": eng.backend,
        "max_streams": eng.max_streams, "response_formats": ["pcm", "wav"],
        "stream_formats": ["audio", "sse"], "sample_rates": list(RATES),
    }]}


@app.get("/v1/voices", dependencies=[Depends(_auth)])
def voices():
    return {"object": "list", "data": engine().voices()}


# A voice name is a label: letters/digits (any script), spaces, dots, dashes,
# underscores; 1-64 chars, no control characters. It ends up in logs and in the
# voices file, so anything else is rejected at the boundary.
_VOICE_NAME = re.compile(r"[^\W_][\w .\-]{0,63}")
_CLIP_EXTS = {".wav": ".wav", ".mp3": ".mp3", ".flac": ".flac", ".ogg": ".ogg", ".m4a": ".m4a"}
_ENROLLMENT = threading.Lock()


@app.post("/v1/voices", dependencies=[Depends(_auth)])
def add_voice(name: str = Form(...), file: UploadFile = File(...), denoise: bool = Form(True),
              description: str = Form("")):
    """Enroll a 3-8 s reference clip as ``voice=name`` (in memory, for this process).

    Plain ``def``: FastAPI runs it in a thread, so the blocking upload read,
    temp file and enrolment do not stall the event loop.
    """
    import tempfile
    eng = engine()
    if not _VOICE_NAME.fullmatch(name):
        raise HTTPException(400, "voice name: 1-64 letters, digits, spaces, '.', '-' or '_'")
    if not _VOICE_NAME.fullmatch(description or "x"):
        raise HTTPException(400, "description: 1-64 letters, digits, spaces, '.', '-' or '_'")
    ext = _CLIP_EXTS.get(os.path.splitext(file.filename or "")[1].lower())
    if not ext:
        raise HTTPException(415, "unsupported reference clip type")
    if file.size is not None and file.size > _MAX_CLIP_BYTES:
        raise HTTPException(413, "reference clip larger than 20 MB")
    # Registration is rare. Only one may modify the catalog at once, even when
    # synthesis uses concurrent streams. Never replace a preset or its aliases.
    if not _ENROLLMENT.acquire(blocking=False):
        raise HTTPException(429, "enrollment in progress", headers={"Retry-After": "1"})
    try:
        if eng.known(name):
            raise HTTPException(409, "voice name already in use")
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "reference" + ext)
            written = 0
            with open(path, "wb") as dest:
                while block := file.file.read(65536):
                    written += len(block)
                    if written > _MAX_CLIP_BYTES:
                        raise HTTPException(413, "reference clip larger than 20 MB")
                    dest.write(block)
            # Reject long compressed recordings before decoding their samples.
            import soundfile
            info = soundfile.info(path)
            if (not 1 <= info.channels <= 2 or not 1 <= info.samplerate <= 192000
                    or not 0 < info.frames <= 30 * info.samplerate):
                raise HTTPException(400, "use a mono or stereo clip up to 30 seconds")
            eng.acquire()
            try:
                eng.enroll(name, path, denoise, description)
            finally:
                eng.release()
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(400, "could not enroll reference clip") from exc
    finally:
        _ENROLLMENT.release()
    return {"id": name, "name": name, "description": description}


@app.get("/health")
def health():
    eng = engine()
    return {"status": "ok", "backend": eng.backend, "max_streams": eng.max_streams,
            "voice_revision": _VOICE_REVISION,
            "voice_slot": os.getenv("CHARLIE_VOICE_SLOT") if os.getenv("CHARLIE_VOICE_BASE") else None,
            "charlie_voice": CHARLIE_VOICE, "lazy": Worker is not None and isinstance(eng, Worker),
            "active": eng.active, "waiting": eng.waiting, "sample_rate": SAMPLE_RATE}


def main() -> None:
    host = _BIND_HOST
    port = _env_int("PORT", 8000)
    # One worker: the model (and on GPU the scheduler) is process-local.
    server = uvicorn.Server(uvicorn.Config(app, host=host, port=port, workers=1, log_level="info"))
    # The Windows supervisor owns the relay. A terminated relay must not
    # leave a child holding the voice port when a replacement is started.
    if os.name == "nt" and os.environ.get("CHARLIE_VOICE_PARENT"):
        import ctypes
        from ctypes import wintypes
        k = ctypes.WinDLL("kernel32", use_last_error=True)
        k.OpenProcess.restype = wintypes.HANDLE
        k.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
        k.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
        k.CloseHandle.argtypes = [wintypes.HANDLE]
        owner = k.OpenProcess(0x00100000, False, int(os.environ["CHARLIE_VOICE_PARENT"]))
        if not owner:
            raise RuntimeError("voice supervisor is no longer available")

        def parent_exit():
            try:
                k.WaitForSingleObject(owner, 0xffffffff)
                server.should_exit = True
            finally:
                k.CloseHandle(owner)
        threading.Thread(target=parent_exit, daemon=True).start()

    root = Path(os.environ.get("CHARLIE_VOICE_BASE", str(_home)))
    if (root / ".dichphude-vieneu").is_file() and not (root / ".git").exists():
        # A managed supervisor restarts the server. Wait for a quiet interval,
        # then let uvicorn drain accepted requests before releasing the port.
        def watch():
            idle = 0
            while not server.should_exit:
                time.sleep(10)
                try:
                    pointer = root / ".dpd-active.json"
                    if (not pointer.is_file() or pointer.is_symlink() or
                            (root / ".dpd-rollback.zip").exists() or not ENGINE):
                        idle = 0
                        continue
                    chosen = json.loads(pointer.read_bytes())["name"]
                    if (chosen == os.environ.get("CHARLIE_VOICE_SLOT") or
                            not re.fullmatch(r"v-[0-9a-f]{20}", chosen) or
                            ENGINE.active or ENGINE.waiting):
                        idle = 0
                        continue
                    idle += 1
                    if idle >= 3:
                        server.should_exit = True
                except (ValueError, KeyError, TypeError, OSError, AttributeError):
                    idle = 0
        threading.Thread(target=watch, daemon=True).start()
    server.run()


if __name__ == "__main__":
    main()
