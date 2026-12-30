"""Optional Apple Silicon FP32 backbone bridge. No runtime downloads or compilation."""

import hashlib
import json
import logging
import mmap
import os
from pathlib import Path
import platform

import numpy as np

_LOG = logging.getLogger(__name__)
_HASHES = {
    "vieneu_prefill.onnx": "27f8b064f6b57b5448e95d095f1959588c005d614678045c2b97ecccf3b7a0f7",
    "vieneu_decode_step.onnx": "bedc379cea61ea5d616312750d95ad3924e055856662d19187a889a5edc24ceb",
}
_MATRIX_DIGEST = "1c20a48cb2d921ec95239a0ddf5e49b1afe22c5b3bf617bd8fcc5ceca3478688"


class _Session:
    """Small subset used by the engine. The two adapters own the same pair."""

    def __init__(self, pair, index):
        self._pair = pair
        self._index = index

    def run(self, outputs, feed):
        if outputs is not None:
            raise ValueError("Only all-output inference is supported")
        return self._pair.run(self._index, feed)


def try_shared(root, threads):
    if (
        os.getenv("VIENEU_SHARED_PREPACK") != "1"
        or platform.system() != "Darwin"
        or platform.machine() != "arm64"
    ):
        return None
    import onnxruntime as ort

    if ort.__version__ != "1.24.4":
        return None
    try:
        root = Path(root)
        for file, digest in _HASHES.items():
            if hashlib.sha256((root / file).read_bytes()).hexdigest() != digest:
                return None
        path = root / "vieneu_backbone_shared.data"
        if path.stat().st_size != 415319040:
            return None
        from . import _vieneu_shared

        table = Path(__file__).with_name("fp32_matrices.json").read_bytes()
        if hashlib.sha256(table).hexdigest() != _MATRIX_DIGEST:
            raise ValueError("Incompatible external initializer table")
        # A private file mapping outlives both sessions via the native pair. Do
        # not free it after prepacking, even when the original pages look idle.
        with path.open("rb") as fp:
            mapping = mmap.mmap(fp.fileno(), 0, access=mmap.ACCESS_COPY)
        weights = np.frombuffer(mapping, dtype="<f4")
        pair = _vieneu_shared.Pair(
            str(root),
            weights,
            json.loads(table),
            threads,
            os.getenv("VIENEU_PREPACK_TRACE") == "1",
        )
        try:
            mapping.madvise(mmap.MADV_DONTNEED)
        except (OSError, AttributeError):
            pass
        _LOG.info("Using shared FP32 prepacked backbone sessions")
        return _Session(pair, 0), _Session(pair, 1)
    except (ImportError, OSError, RuntimeError, ValueError, TypeError) as exc:
        _LOG.warning(
            "Shared FP32 bridge unavailable, using standard ORT sessions: %s", exc
        )
        return None


def mapped_embedding(heads):
    """Map only the verified, aligned, lossless FP32 table. Never modify the model."""
    if (
        os.getenv("VIENEU_SHARED_PREPACK") != "1"
        or os.getenv("VIENEU_MMAP_EMBEDDING", "1") == "0"
    ):
        return None
    cache = Path(__file__).with_name("_fp32_audio.npy")
    if not cache.is_file():
        return None
    try:
        for file, expected in [
            (heads, "fb22484baa424bbb775133a6e5f0d00d6299b2b256fbe3312a864b85b9aed01e"),
            (cache, "b47279298963f44b4b99424b299eb99907042f8504be34cff57844b4f9fe1fbf"),
        ]:
            digest = hashlib.sha256()
            with file.open("rb") as f:
                for block in iter(lambda: f.read(1024 * 1024), b""):
                    digest.update(block)
            if digest.hexdigest() != expected:
                return None
        return np.load(cache, mmap_mode="r", allow_pickle=False).view(np.ndarray)
    except (ValueError, OSError):
        return None
