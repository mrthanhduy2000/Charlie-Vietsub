"""Optional Apple Silicon FP32 backbone bridge. No runtime downloads or compilation."""

import ctypes
import hashlib
import importlib.util
import sys
import tempfile
import zipfile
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


_BRIDGE = "8eed9c8471b7bacdf19f4b04fd57a1f09071a10708f38af1d0be0c945ff8b2d3"
_BACKBONE = "c7c072193db33d0542457e2612c7272c44c4279d1cafaf0aa4c379964911db2f"
_HEADS = "fb22484baa424bbb775133a6e5f0d00d6299b2b256fbe3312a864b85b9aed01e"
_AUDIO = "b47279298963f44b4b99424b299eb99907042f8504be34cff57844b4f9fe1fbf"


def _digest(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def _bridge(ort):
    """Use the exact wheel in this interpreter, even for a slot sharing base Python."""
    if (sys.implementation.name != "cpython" or sys.version_info[:2] != (3, 12)
            or int(platform.mac_ver()[0].split(".")[0]) < 14):
        raise ValueError("Unsupported Python ABI or macOS")
    folder = Path(__file__).parent / "apple_arm64"
    native = folder / "_vieneu_shared.so"
    if (folder.is_symlink() or native.is_symlink() or not native.is_file()
            or native.stat().st_size > 1024 * 1024 or _digest(native) != _BRIDGE):
        raise ValueError("Unverified Apple Silicon module")
    library = Path(ort.__file__).resolve().parent / "capi/libonnxruntime.1.24.4.dylib"
    # Preload by absolute path. No search through the working directory or PATH.
    handle = ctypes.CDLL(str(library))
    spec = importlib.util.spec_from_file_location(__package__ + "._vieneu_shared", native)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    module._runtime = handle
    return module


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
        if path.stat().st_size != 415319040 or _digest(path) != _BACKBONE:
            return None
        _vieneu_shared = _bridge(ort)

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
    if platform.system() != "Darwin" or platform.machine() != "arm64" or not heads:
        return None
    try:
        if _digest(Path(heads)) != _HEADS:
            return None
        # Extract only the known tensor from the verified NPZ. The read-only
        # mapping remains valid after unlink on macOS. No extra model download,
        # permanent cache or writes to the application directory.
        with tempfile.TemporaryDirectory(prefix="charlie-embedding-") as folder:
            cache = Path(folder) / "audio.npy"
            with zipfile.ZipFile(heads) as archive:
                member = archive.getinfo("audio_emb.npy")
                if member.file_size != 50331776:
                    return None
                with archive.open(member) as inp, cache.open("xb") as out:
                    for block in iter(lambda: inp.read(1024 * 1024), b""):
                        out.write(block)
            if _digest(cache) != _AUDIO:
                return None
            return np.load(cache, mmap_mode="r", allow_pickle=False).view(np.ndarray)
    except (ValueError, KeyError, OSError, zipfile.BadZipFile):
        return None
