// The helper is embedded in the shipped updater. Exercise its exact source in
// fresh slots with memory-only archives and a recording fake for uv sync.
const test = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");

const helper = path.resolve(__dirname, "../tools/voice-environment.py");
const python = ["python3.12", "python3", "python"].find(cmd =>
    spawnSync(cmd, ["-I", "-c", "import tomllib"]).status === 0);
const opts = { skip: !python && "the managed updater uses Python 3.11 or newer" };

function run(source) {
    const result = spawnSync(python, ["-I", "-B", "-", helper], { input: String.raw`
import hashlib, io, os, runpy, stat, subprocess, sys, tarfile, tempfile, zipfile
from pathlib import Path
from unittest import TestCase, mock

t = TestCase()
sync = runpy.run_path(sys.argv[1])["sync_environment"]
mod = sync.__globals__
tmp = tempfile.TemporaryDirectory()
root = Path(tmp.name).resolve()
def slot(version="3.12"):
    p = Path(tempfile.mkdtemp(dir=root))
    (p / ".python-version").write_text(version, encoding="utf-8")
    (p / "pyproject.toml").write_bytes(b'[project]\nname = "vieneu"\n')
    (p / "uv.lock").write_bytes(b'[[package]]\nname = "vieneu"\nsource = { editable = "." }\n')
    return p
` + source + "\ntmp.cleanup()\n", encoding: "utf8", timeout: 30000 });
    assert.equal(result.status, 0, result.stderr || String(result.error));
}

test("voice environment bootstrap hashes and filenames agree with both one-click installers", () => {
    const source = fs.readFileSync(helper, "utf8");
    assert.doesNotMatch(source, /[^\x00-\x7f]|__future__|__main__/);
    const sums = [...source.matchAll(/"([0-9a-f]{64})"/g)].map(m => m[1]);
    assert.equal(sums.length, 2);
    for (const [i, file] of ["install-mac.sh", "install-windows.ps1"].entries()) {
        const installer = fs.readFileSync(path.resolve(__dirname, "../tools/share", file), "utf8");
        assert.ok(installer.includes(sums[i]));
        assert.ok(installer.includes("/uv/releases/download/0.12.17/"));
    }
});

test("verified bootstrap extracts only the selected executable and rejects a corrupt download first", opts, () => run(String.raw`
for windows in (False, True):
    directory = slot()
    archive = io.BytesIO()
    if windows:
        name = "uv-x86_64-pc-windows-msvc.zip"
        with zipfile.ZipFile(archive, "w") as z:
            z.writestr("uv.exe", b"checked")
            z.writestr("../outside", b"ignored")
    else:
        name = "uv-aarch64-apple-darwin.tar.gz"
        with tarfile.open(fileobj=archive, mode="w:gz") as tar:
            for member in ["uv-aarch64-apple-darwin/uv", "../outside"]:
                info = tarfile.TarInfo(member)
                info.size = 7
                tar.addfile(info, io.BytesIO(b"checked"))
    content = archive.getvalue()
    mod["_env_target"] = lambda: (name, hashlib.sha256(content).hexdigest())
    mod["_env_download"] = lambda _: content[:-1]
    t.assertRaisesRegex(ValueError, "SHA256", mod["_env_bootstrap"], directory)
    mod["_env_download"] = lambda _: content
    executable = mod["_env_bootstrap"](directory)
    assert executable.read_bytes() == b"checked" and executable.parent == directory
    assert not (root / "outside").exists()
`));

test("frozen voice sync is independent of PATH, ambient credentials and old environments", opts, () => run(String.raw`
old = slot()
(old / ".venv").mkdir()
(old / ".venv/sentinel").write_bytes(b"untouched")
hostile = {k: "https://private:token@bad.invalid" for k in
    ("HTTP_PROXY", "HTTPS_PROXY", "UV_INDEX", "UV_CONFIG_FILE", "UV_INSECURE_HOST",
     "UV_PYTHON_INSTALL_MIRROR", "PIP_INDEX_URL", "PYTHONPATH", "VIRTUAL_ENV", "NETRC")}
hostile.update(PATH=str(old), UV_PROJECT_ENVIRONMENT=str(old / ".venv"))
mod["_env_bootstrap"] = lambda temp: temp / "trusted-uv"
def record(args, **kw):
    env = kw["env"]
    assert Path(args[0]).parent.parent == current and Path(args[0]).is_absolute()
    assert kw["cwd"] == current and kw.get("shell") is not True
    assert Path(env["UV_PROJECT_ENVIRONMENT"]) == current / ".venv"
    assert Path(env["UV_PYTHON_INSTALL_DIR"]) == current / ".python"
    assert all(v not in env.values() for v in hostile.values())
    assert Path(env["HOME"]).parent == current
    assert args[1:5] == ["sync", "--frozen", "--no-dev", "--no-install-project"]
    assert {"--no-config", "--no-build", "--no-cache", "--no-default-groups"}.issubset(args)
    assert kw["stdin"] == subprocess.DEVNULL and 0 < kw["timeout"] <= 3600
    if managed:
        assert "--managed-python" in args and args[args.index("--python")+1] == "3.16"
    else:
        assert "--no-python-downloads" in args and Path(args[args.index("--python")+1]).is_absolute()
    exe.parent.mkdir(parents=True)
    exe.write_bytes(b"isolated")
    exe.chmod(0o700)
    return subprocess.CompletedProcess(args, 0)
with mock.patch.dict(os.environ, hostile), mock.patch("subprocess.run", side_effect=record):
    for managed in (True, False):
        current = slot("3.16" if managed else "%d.%d" % sys.version_info[:2])
        exe = current / (".venv/Scripts/python.exe" if os.name == "nt" else ".venv/bin/python")
        assert sync(current) == exe
        assert not list(current.glob(".bootstrap-*"))
        t.assertRaises(ValueError, sync, current)
assert (old / ".venv/sentinel").read_bytes() == b"untouched"
`));

test("invalid metadata fails before any fetch and a failed sync never returns an interpreter", opts, () => run(String.raw`
mod["_env_bootstrap"] = mock.Mock(side_effect=AssertionError("unexpected bootstrap"))
for file, data in [
    (".python-version", "https://attacker.invalid/3.12"),
    ("pyproject.toml", '[project]\nname="vieneu"\n[tool.uv]\nallow-insecure-host=["bad.invalid"]'),
    ("pyproject.toml", '[project]\nname="vieneu"\ndependencies=["audio @ https://credential@bad.invalid/service.whl"]'),
    ("uv.lock", '[[package]]\nname="x"\nsource = {registry="https://credential@pypi.org/simple"}'),
    ("uv.lock", '[[package]]\nname="x"\nsource={registry="https://pypi.org/simple"}\nwheels=[{url="https://files.pythonhosted.org/missing-hash"}]'),
    ("uv.toml", "offline = false")
]:
    bad = slot()
    (bad / file).write_bytes(data.encode())
    t.assertRaises(ValueError, sync, bad)
if os.name != "nt":
    path = slot()
    (path / "uv.lock").unlink()
    (path / "uv.lock").symlink_to(old := slot() / "uv.lock")
    t.assertRaises(ValueError, sync, path)
    assert old.is_file()
mod["_env_bootstrap"].assert_not_called()
mod["_env_bootstrap"] = lambda temp: temp / "trusted-uv"
for code in (1, 0):
    directory = slot()
    with mock.patch("subprocess.run", return_value=subprocess.CompletedProcess([], code)):
        t.assertRaises(RuntimeError, sync, directory)
    assert not list(directory.glob(".bootstrap-*"))
`));
