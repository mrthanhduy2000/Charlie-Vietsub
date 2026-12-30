"""Build the optional Apple Silicon accelerator using the current venv and pinned headers."""

import argparse
import hashlib
from pathlib import Path
import platform
import subprocess
import sys
import tempfile
from urllib.request import urlopen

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


def build():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--headers", type=Path, help="Use downloaded ORT headers")
    parser.add_argument("--pybind-python", help="Python with pybind11 3.1.0, same ABI")
    parser.add_argument("--out", type=Path, required=True, help="New output path for review before pinning")
    args = parser.parse_args()
    if (
        platform.system() != "Darwin"
        or platform.machine() != "arm64"
        or sys.version_info[:2] != (3, 12) or sys.implementation.name != "cpython"
        or ort.__version__ != "1.24.4"
    ):
        raise SystemExit("Requires CPython 3.12 on Apple Silicon and onnxruntime 1.24.4")
    lib = Path(ort.__file__).resolve().parent / "capi/libonnxruntime.1.24.4.dylib"
    if not lib.is_file():
        raise SystemExit(f"Missing {lib}")
    with tempfile.TemporaryDirectory() as folder:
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
        paths = subprocess.check_output([*cmd, "-c",
            "import pybind11, sysconfig; assert pybind11.__version__ == '3.1.0'; "
            "print(sysconfig.get_path('include')); print(pybind11.get_include())"
        ], text=True)
        includes = ["-I" + path for path in paths.splitlines()]
        module = tmp / "_vieneu_shared.so"
        subprocess.run(
            [
                "clang++",
                "-std=c++17",
                "-O3",
                "-ffile-prefix-map=" + str(ROOT) + "=VieNeu-TTS",
                "-fvisibility=hidden",
                "-bundle",
                "-undefined",
                "dynamic_lookup",
                "-I" + folder,
                *includes,
                str(ENGINE / "shared_prepack.cpp"),
                str(lib),
                "-mmacosx-version-min=14.0",
                "-arch", "arm64",
                "-o",
                str(module),
            ],
            check=True,
        )
        subprocess.run(["codesign", "--verify", "--strict", str(module)], check=True)
        data = module.read_bytes()
        with args.out.open("xb") as stream:
            stream.write(data)
        print("Verify the new module on supported Macs before updating _BRIDGE.")
        print(hashlib.sha256(data).hexdigest(), args.out)


if __name__ == "__main__":
    build()
