const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const python = ["python3.12", "python3", "python"].find(p => spawnSync(p, ["--version"]).status === 0);
const updater = path.resolve(__dirname, "../tools/dichphude-update.py");

// Use the real updater in an isolated fake home. No service, model, network or user files.
const fixture = String.raw`
import hashlib, importlib.util, io, json, os, shutil, sys, zipfile
from pathlib import Path
from unittest.mock import patch
root = Path.cwd()
vn = root / "Gi\u1ecdng Charlie"
ext = root / "Ti\u1ec7n \u00edch"
stage = vn / ".dpd-staged"
vn.mkdir()
ext.mkdir()
source = vn / "dichphude-update.py"
shutil.copyfile(sys.argv[1], source)
spec = importlib.util.spec_from_file_location("voice_update", source)
u = importlib.util.module_from_spec(spec)
spec.loader.exec_module(u)
commit = "a" * 40
mark = vn / ".dichphude-vieneu"
mark.write_text(commit, encoding="utf-8-sig")
(vn / ".dichphude-ext").write_text(str(ext), encoding="utf-8")
def extension(folder, version):
    (folder / "tools").mkdir(parents=True, exist_ok=True)
    (folder / "manifest.json").write_text(json.dumps({"manifest_version":3, "version":version, "name":"Charlie Vietsub"}))
    (folder / "background.js").write_bytes(b"// worker")
    (folder / "popup.html").write_bytes(b"<body>")
    shutil.copyfile(source, folder / "tools/dichphude-update.py")
extension(ext, "1.0.0")
def forbidden(*args, **kwargs):
    raise AssertionError("unexpected network or process")
u.fetch = u.subprocess.run = forbidden
engine = "src/vieneu/_v3_turbo_engine/onnx_runtime_lite.py"
worker = "apps/idle_worker.py"
server = "apps/openai_speech.py"
initial = {engine: b"# stock engine", server: b"# stock server", "models/test": b"model", ".venv/test": b"env"}
for name, data in initial.items():
    dest = vn / name
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(data)
catalog = "src/vieneu/assets/voices_v3_turbo.json"
voices = b'{"presets":{"one":{}}}'
deps = {"uv.lock": b"version=1", "pyproject.toml": b"[project]\ndependencies=[]", ".python-version": b"3.12"}
for name,data in deps.items():
    (vn / name).write_bytes(data)
runtime = {engine: b"# optimized engine", server: b"# optimized server", worker: b"# new worker",
           "src/vieneu/__init__.py": b"# package", "src/vieneu/v3turbo.py": b"# model",
           catalog: voices, **deps}
def package(folder, files=None):
    tools = folder / "tools"
    tools.mkdir(parents=True, exist_ok=True)
    extension(folder, "2.0.0")
    (tools / "vieneu-model.json").write_text(json.dumps({"voices": {"commit":commit, "path":catalog,
        "size":len(voices), "sha256":hashlib.sha256(voices).hexdigest(), "presets":1}}))
    archive = tools / "vieneu-runtime.zip"
    with zipfile.ZipFile(archive, "w") as z:
        for name, data in (runtime if files is None else files).items():
            z.writestr(name, data)
    (tools / "vieneu-runtime.sha256").write_text(hashlib.sha256(archive.read_bytes()).hexdigest() + "\n")
def check(files):
    for name, data in files.items():
        assert (vn / name).read_bytes() == data, name
    assert not (root / "outside").exists()
    assert (vn / ".venv/test").read_bytes() == b"env"
    assert (vn / "models/test").read_bytes() == b"model"
`;

function scenario(name, body, skip = false) {
    test(name, { skip: skip || (!python && "needs Python 3") }, t => {
        const home = fs.mkdtempSync(path.join(os.tmpdir(), "voice-upgrade-"));
        t.after(() => fs.rmSync(home, { recursive: true, force: true }));
        const run = spawnSync(python, ["-IB", "-", updater], {
            cwd: home, env: { ...process.env, HOME: home, USERPROFILE: home },
            encoding: "utf8", input: fixture + body, timeout: 30000,
        });
        assert.equal(run.status, 0, String(run.error || run.stderr || run.stdout));
    });
}

scenario("the packaged voice upgrade is byte-identical to a fresh managed install", `
tools = Path(sys.argv[1]).parent
spec = importlib.util.spec_from_file_location("bundle", tools / "charlie-bundle.py")
bundle = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bundle)
folder = ext / "tools"
pin = folder / "vieneu-model.json"
shutil.copyfile(tools / "share/vieneu-model.json", pin)
mark.write_text(json.loads(pin.read_bytes())["voices"]["commit"])
bundle.make_runtime(folder / "vieneu-runtime.zip")
voice = tools.parent / "VieNeu-TTS"
with zipfile.ZipFile(folder / "vieneu-runtime.zip") as z:
    for name in deps:
        (vn / name).write_bytes(z.read(name))
    u.keep_model_current()
    check({name:(voice / name).read_bytes() for name in z.namelist() if name.endswith(".py") or name == catalog})
    if sys.version_info >= (3, 11):
        assert u.compatible("pyproject.toml", (voice / "pyproject.toml").read_bytes(), z.read("pyproject.toml"))
`);

scenario("a staged share refreshes voice modules and the catalog, dependencies first, after browser exit", `
package(stage)
(stage / ".openai_speech.py").write_bytes(b"# ignored legacy server")
u.save_state({"checked": u.time.time()})
u.browser_running = lambda ext: True
u.main()
check(initial)
assert stage.exists() and not (vn / worker).exists()
u.browser_running = lambda ext: False
with patch.object(u.os, "replace", wraps=os.replace) as replace:
    u.main()
    # Windows runners can spell the same temporary directory RUNNER~1 or runneradmin.
    # Compare canonical destinations, keeping both the count and write order exact.
    actual = [Path(c.args[1]).resolve() for c in replace.call_args_list]
    expected = [(vn / name).resolve() for name in (engine, catalog, worker, server)]
    assert [p for p in actual if p in expected] == expected, (actual, expected)
check(runtime)
assert not stage.exists() and not (ext / ".openai_speech.py").exists()
assert u.manifest_version(ext) == "2.0.0"
`);

scenario("the next offline check finishes a legacy updater migration and repairs missing or truncated modules once", `
package(ext)
(vn / server).write_bytes(runtime[server])
u.keep_model_current()
check(runtime)
(vn / worker).unlink()
(vn / engine).write_bytes(b"#")
u.keep_model_current()
check(runtime)
with patch.object(u.os, "replace", side_effect=forbidden) as replace:
    u.keep_model_current()
    replace.assert_not_called()
assert len((vn / "update.log").read_text().splitlines()) == 2
`);

scenario("unmanaged voice folders stay untouched during updates and repair", `
package(stage)
package(ext)
mark.unlink()
u.main()
u.apply(ext)
u.keep_model_current()
assert stage.exists() and not (vn / worker).exists() and not (vn / "update.log").exists()
check(initial)
`);

scenario("rejected packages never fall back to the legacy patch or partially change the installation", `
for fault in ("digest", "archive", "hash", "base", "module", "syntax"):
    files = dict(runtime)
    if fault == "module":
        del files[worker]
    if fault == "syntax":
        files[server] = b"def bad("
    package(stage, files)
    (stage / ".openai_speech.py").write_bytes(b"# unsafe fallback")
    if fault == "digest":
        (stage / "tools/vieneu-runtime.sha256").unlink()
    if fault == "archive":
        (stage / "tools/vieneu-runtime.zip").unlink()
    if fault == "hash":
        (stage / "tools/vieneu-runtime.zip").write_bytes(b"broken")
    mark.write_text("b" * 40 if fault == "base" else commit)
    try:
        u.apply(ext)
    except (ValueError, SyntaxError):
        pass
    else:
        raise AssertionError(fault)
    check(initial)
    assert not (vn / worker).exists() and u.manifest_version(ext) == "1.0.0"
`);

scenario("linked destinations and ownership markers cannot redirect a voice refresh", `
package(ext)
outside = root / "foreign"
(vn / "apps").rename(outside)
(vn / "apps").symlink_to(outside, target_is_directory=True)
u.keep_model_current()
check(initial)
assert not (outside / "idle_worker.py").exists()
(vn / "apps").unlink()
outside.rename(vn / "apps")
mark.rename(outside)
mark.symlink_to(outside)
u.keep_model_current()
check(initial)
assert not (vn / worker).exists()
`, process.platform === "win32" && "symlinks require Windows developer mode");

scenario("a pre-bundle share keeps the previous single-file update path", `
extension(stage, "1.1.0")
(stage / ".openai_speech.py").write_bytes(b"# legacy server")
u.apply(ext)
check({engine:initial[engine], server:b"# legacy server"})
assert not (vn / worker).exists()
`);

scenario("upgrades refresh new nested helpers without touching user files or shared models", `
new = {"apps/metrics.py": b"# module", "src/vieneu_utils/voice/names.py": b"# utility",
       "src/vieneu/future/new.py": b"# implementation"}
package(stage, dict(runtime, **new))
(ext / "stale-file.js").touch()
(ext / "personal.txt").write_bytes(b"notes")
(ext / "personal.js").write_bytes(b"// personal")
(vn / "apps/local.py").write_bytes(b"# private")
u.apply(ext)
check(dict(runtime, **new))
assert (vn / "apps/local.py").read_bytes() == b"# private"
assert not (ext / "stale-file.js").exists()
assert (ext / "personal.txt").read_bytes() == b"notes"
assert (ext / "personal.js").read_bytes() == b"// personal"
`);

scenario("bad catalogs, unexpected archive members and changed dependencies fail before any install", `
for name in ("../outside", "apps/../x.py", ".venv/test", "models/test", "src/unrelated.py",
             "apps/con.py", "src/vieneu/assets/cache.json", catalog, "pyproject.toml", "uv.lock"):
    files = dict(runtime)
    files[name] = b"# invalid"
    package(stage, files)
    try:
        u.apply(ext)
    except ValueError as err:
        if name in deps:
            assert "missing release pin" in str(err), err
    else:
        raise AssertionError(name)
    check(initial)
    assert not (vn / worker).exists() and u.manifest_version(ext) == "1.0.0"
`);

scenario("a failed or interrupted commit rolls back changed files and removes only new modules", `
real = u.replace_file
for kind in (OSError, KeyboardInterrupt):
    package(stage)
    def fail(dest, data, mode):
        if dest.name == "manifest.json" and data and b"2.0.0" in data:
            raise kind()
        real(dest, data, mode)
    try:
        with patch.object(u, "replace_file", side_effect=fail):
            u.apply(ext)
    except kind:
        pass
    else:
        raise AssertionError(kind)
    if kind is KeyboardInterrupt:
        check(runtime)
        u.keep_model_current()
    check(initial)
    assert not (vn / ".dpd-rollback.zip").exists()
    assert not (vn / worker).exists() and not (vn / catalog).exists()
    assert u.manifest_version(ext) == "1.0.0" and not (ext / "tools/vieneu-runtime.zip").exists()
`);

scenario("unsafe outer archives, foreign destinations and incomplete shares never replace a managed install", `
package(stage)
bad = io.BytesIO()
with zipfile.ZipFile(bad, "w") as z:
    z.writestr("share/extension/../outside", b"ignored")
u.fetch = lambda *args: io.BytesIO(bad.getvalue())
try:
    u.stage("3.0.0")
except ValueError:
    pass
else:
    raise AssertionError("unsafe ZIP")
assert stage.exists()
for dest in [root, vn, root / "foreign"]:
    if not dest.exists():
        dest.mkdir()
        (dest / "manifest.json").write_text('{"name":"Other"}')
    (vn / ".dichphude-ext").write_text(str(dest), encoding="utf-8")
    try:
        u.apply(dest)
    except ValueError:
        pass
    else:
        raise AssertionError(dest)
    check(initial)
(vn / ".dichphude-ext").write_text(str(ext), encoding="utf-8")
(stage / "background.js").unlink()
try:
    u.apply(ext)
except (ValueError, FileNotFoundError):
    pass
else:
    raise AssertionError("missing background.js")
check(initial)
`);
