"""Build a reproducible voice runtime, or a single installer with verified weights."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parent
VOICE = ROOT.parent / "VieNeu-TTS"
PIN = ROOT / "share" / "vieneu-model.json"
# Only these two non-Python engine files are approved for the Apple Silicon opt-in.
ENGINE = "src/vieneu/_v3_turbo_engine/"
BRIDGE = ENGINE + "apple_arm64/_vieneu_shared.so"
TABLE = ENGINE + "fp32_matrices.json"
CORE = ("apps/idle_worker.py", "apps/openai_speech.py",
        "src/vieneu/_v3_turbo_engine/onnx_runtime_lite.py")
PRESETS = "src/vieneu/assets/voices_v3_turbo.json"
META = ("LICENSE", "NOTICE", ".python-version", "README_PYPI.md", "pyproject.toml",
        "uv.lock", "apps/__init__.py", "apps/idle_worker.py", PRESETS)


def checked(data, spec):
    if len(data) != spec["size"] or hashlib.sha256(data).hexdigest() != spec["sha256"]:
        raise ValueError("Unexpected bytes in " + spec["path"])


def entry(name, executable=False):
    info = zipfile.ZipInfo(name, (2020, 1, 1, 0, 0, 0))
    info.create_system = 3
    info.external_attr = (0o100755 if executable else 0o100644) << 16
    return info


def make_runtime(out):
    src = VOICE
    pin = json.loads(PIN.read_bytes())["voices"]
    files = {name: src / name for name in META}
    files["apps/openai_speech.py"] = VOICE / "apps" / "openai_speech.py"
    for name in (BRIDGE, TABLE):
        files[name] = src / name
    # New engine and text front-end modules are discovered automatically. Samples,
    # local configs, notebooks, unlisted native code and model caches stay out.
    for p in (src / "src").rglob("*.py"):
        name = p.relative_to(src).as_posix()
        if not re.fullmatch(r"src/(?:vieneu|vieneu_utils)/(?:[a-zA-Z0-9_]+/)*[a-zA-Z0-9_]+\.py", name):
            raise ValueError("Unknown module " + name)
        files[name] = p
    for required in (*CORE, "src/vieneu/v3turbo.py", "src/vieneu/__init__.py"):
        if required not in files:
            raise ValueError("Missing voice module " + required)
    # Stored entries keep the inner ZIP identical across platforms and zlib versions.
    # The outer release and GitHub source ZIPs compress it.
    with zipfile.ZipFile(out, "x") as z:
        for name, path in sorted(files.items()):
            if path.is_symlink() or not path.resolve().is_relative_to(VOICE.resolve()):
                raise ValueError("Invalid voice path " + name)
            data = path.read_bytes()
            if name in (BRIDGE, TABLE):
                key = "_BRIDGE" if name == BRIDGE else "_MATRIX_DIGEST"
                source = (src / (ENGINE + "shared_prepack.py")).read_text(encoding="utf-8")
                expected = re.search(r'^' + key + r' = "([a-f0-9]{64})"$', source, re.M)
                if not expected or hashlib.sha256(data).hexdigest() != expected[1]:
                    raise ValueError("Review and re-pin the Apple Silicon accelerator: " + name)
            if name == "pyproject.toml":
                # Keep the developer's optional web tools in the source tree.
                # Package only the CPU server. All dependency declarations and the
                # lock are read directly from this checkout, never from a second copy.
                text = data.decode("utf-8")
                start, end = text.index("[project.scripts]"), text.index("[tool.uv.sources]")
                build = """# Charlie Vietsub bundles the speech server, without the web or examples packages.
[tool.setuptools]
package-dir = {"" = "src", "apps" = "apps"}

[tool.setuptools.packages.find]
where = ["src", "."]
include = ["vieneu*", "vieneu_utils*", "apps*"]

[tool.setuptools.package-data]
vieneu = ["assets/voices_v3_turbo.json", "_v3_turbo_engine/fp32_matrices.json", "_v3_turbo_engine/apple_arm64/_vieneu_shared.so"]

"""
                data = (text[:start] + build + text[end:]).encode("utf-8")
            if name.endswith(".py") and sys.version_info >= (3, 12):
                compile(data, name, "exec")
            if name == PRESETS:
                checked(data, pin)
                if len(json.loads(data)["presets"]) != pin["presets"]:
                    raise ValueError("Wrong preset count")
            z.writestr(entry(name), data)
    out.with_suffix(".sha256").write_bytes((hashlib.sha256(out.read_bytes()).hexdigest()+"\n").encode())


def make_installer(share, source, out):
    # Use a newly generated share directory. Never sweep a developer checkout into a release.
    if (share / ".git").exists() or not (share / "extension/manifest.json").is_file():
        raise ValueError("Build a fresh share directory first")
    pin = json.loads((share / "extension/tools/vieneu-model.json").read_bytes())
    prefix = "Charlie-Vietsub/"
    paths = [share / n for n in ("Cai-Charlie.cmd", "Cai-Charlie.command", "install-mac.sh",
             "install-windows.ps1", "README.md", "NOTICE", "LICENSE-Apache-2.0.txt",
             "vieneu/openai_speech.py", "vieneu/Tiet-kiem-RAM.command")]
    paths.extend(sorted(p for p in (share / "extension").rglob("*") if p.is_file()))
    if out.exists():
        raise FileExistsError(out)
    with tempfile.TemporaryDirectory(dir=out.parent) as temp:
        tmp = Path(temp) / "archive.zip"
        with zipfile.ZipFile(tmp, "x") as z:
            for p in paths:
                if p.is_symlink() or not p.resolve().is_relative_to(share.resolve()):
                    raise ValueError("Invalid bundle path " + str(p))
                name = p.relative_to(share).as_posix()
                z.writestr(entry(prefix + name, name.endswith((".command", ".sh"))),
                           p.read_bytes(), compress_type=zipfile.ZIP_DEFLATED)
            for repo in pin["repos"]:
                for spec in repo["files"]:
                    name = spec["asset"]
                    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]+", name):
                        raise ValueError(name)
                    p = source / name
                    if not p.is_file():
                        p = source / "hub" / ("models--" + repo["repo"].replace("/", "--")) / "snapshots" / repo["revision"] / spec["path"]
                    h, size = hashlib.sha256(), 0
                    with p.open("rb") as f, z.open(entry(prefix + "model-files/" + name), "w") as dst:
                        while block := f.read(1024*1024):
                            dst.write(block)
                            h.update(block)
                            size += len(block)
                    if h.hexdigest() != spec["sha256"] or size != spec["size"]:
                        raise ValueError("Model mismatch: " + name)
        os.replace(tmp, out)
    print(f"{out.name} ({out.stat().st_size:,} bytes)")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("kind", choices=["runtime", "installer", "extension"])
    parser.add_argument("out", type=Path)
    parser.add_argument("--share", type=Path)
    parser.add_argument("--models", type=Path)
    args = parser.parse_args()
    if args.kind == "runtime":
        make_runtime(args.out)
    elif args.kind == "extension" and args.share:
        # The share splits off the new voice payload for legacy updaters.
        # Archive only after restoring all three files into extension/tools.
        root = args.share / "extension"
        for path in ("manifest.json", "tools/vieneu-model.json", "tools/vieneu-runtime.zip", "tools/vieneu-runtime.sha256"):
            if not (root / path).is_file():
                raise ValueError("Incomplete standalone extension " + path)
        with zipfile.ZipFile(args.out, "x") as z:
            for path in sorted(root.rglob("*")):
                if path.is_symlink() or not path.resolve().is_relative_to(root.resolve()):
                    raise ValueError("Invalid extension member")
                if path.is_file():
                    name = path.relative_to(root).as_posix()
                    z.writestr(entry(name, name.endswith(".command")), path.read_bytes(), compress_type=zipfile.ZIP_DEFLATED)
    elif args.kind == "installer" and args.share and args.models:
        make_installer(args.share, args.models, args.out)
    else:
        parser.error("installer requires --share and --models")
