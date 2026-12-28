"""Build the optional Apple Silicon accelerator using the current venv and pinned headers."""

import argparse
import hashlib
import os
from pathlib import Path
import platform
import subprocess
import sys
import tempfile
from urllib.request import urlopen
import zipfile

import onnxruntime as ort

ROOT = Path(__file__).resolve().parents[1]
ENGINE = ROOT / "src/vieneu/_v3_turbo_engine"
HEADERS = {
    "onnxruntime_c_api.h": "9ed0d7054a4e74249467365b25b415d36f51a44a6349e2a994a1812e4723d1e2",
    "onnxruntime_ep_c_api.h": "e94ac3490697bdb107844fa9d403952ee7136134132a057eae5c1207b57ce352",
    "onnxruntime_float16.h": "88b242845d25981633a0bbd1c148e273cf8bfb016ea3f57c4af41a06530f72b0",
    "onnxruntime_cxx_api.h": "5eb8809db561261210ffcafcf9823873f0603fd799542797b6b728bb3f75e5f6",
    "onnxruntime_cxx_inline.h": "022f4559009a35b157bc05a1aae9a59a2603a17e535d9410a49d0f9187f18039",
}
BASE = "https://raw.githubusercontent.com/microsoft/onnxruntime/v1.24.4/include/onnxruntime/core/session/"
HEADS = (
    ROOT
    / "models/hf/hub/models--pnnbao-ump--VieNeu-TTS-v3-Turbo/snapshots/61b85e3d937fbbacb387714180e8182823512523/onnx_update/vieneu_v3_heads.npz"
)


def build():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--headers", type=Path, help="Use downloaded ORT headers")
    parser.add_argument("--pybind-python", help="Python with pybind11 3.1.0, same ABI")
    parser.add_argument("--heads", type=Path, default=HEADS)
    args = parser.parse_args()
    if (
        platform.system() != "Darwin"
        or platform.machine() != "arm64"
        or ort.__version__ != "1.24.4"
    ):
        raise SystemExit("Requires Apple Silicon and onnxruntime 1.24.4")
    lib = Path(ort.__file__).resolve().parent / "capi/libonnxruntime.1.24.4.dylib"
    if not lib.is_file():
        raise SystemExit(f"Missing {lib}")
    with tempfile.TemporaryDirectory(dir=ENGINE) as folder:
        tmp = Path(folder)
        for filename, digest in HEADERS.items():
            if args.headers:
                data = (args.headers / filename).read_bytes()
            else:
                with urlopen(BASE + filename, timeout=60) as response:
                    data = response.read()
            if hashlib.sha256(data).hexdigest() != digest:
                raise ValueError(f"Unexpected contents of {filename}")
            (tmp / filename).write_bytes(data)
        cmd = (
            [args.pybind_python]
            if args.pybind_python
            else [
                "uv",
                "run",
                "--no-project",
                "--python",
                sys.executable,
                "--with",
                "pybind11==3.1.0",
                "python",
            ]
        )
        includes = subprocess.check_output(
            [*cmd, "-m", "pybind11", "--includes"], text=True
        ).split()
        module = tmp / "_vieneu_shared.so"
        subprocess.run(
            [
                "clang++",
                "-std=c++17",
                "-O3",
                "-fvisibility=hidden",
                "-bundle",
                "-undefined",
                "dynamic_lookup",
                "-I" + folder,
                *includes,
                str(ENGINE / "shared_prepack.cpp"),
                str(lib),
                "-Wl,-rpath,@loader_path/" + os.path.relpath(lib.parent, ENGINE),
                "-o",
                str(module),
            ],
            check=True,
        )
        # The member starts at an odd byte offset inside the NPZ, so BLAS
        # cannot directly use a mapping of the archive without repacking.
        if args.heads.is_file():
            with zipfile.ZipFile(args.heads) as archive:
                data = archive.read("audio_emb.npy")
            if (
                hashlib.sha256(data).hexdigest()
                != "b47279298963f44b4b99424b299eb99907042f8504be34cff57844b4f9fe1fbf"
            ):
                raise ValueError("Unknown audio embedding")
            emb = tmp / "_fp32_audio.npy"
            emb.write_bytes(data)
            emb.replace(ENGINE / emb.name)
        module.replace(ENGINE / module.name)
        print("Installed", ENGINE / module.name)


if __name__ == "__main__":
    build()
