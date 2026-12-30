// Exercise the actual downloader and marker protocol without network or live models.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const py = ["python3", "python"].find(p => spawnSync(p, ["--version"]).status === 0);
const tool = path.resolve(__dirname, "../tools/vieneu-pin.py");
const fixture = String.raw`
import copy, hashlib, importlib.util, io, json, os, sys
from pathlib import Path
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("voice_pin", sys.argv[1])
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
root = Path.cwd().resolve()
old, new, mirror = root / "previous", root / "Gi\u1ecdng m\u1edbi", root / "mirror"
mirror.mkdir()
os.environ["DPD_MODEL_URL"] = mirror.as_uri()
os.environ.pop("DPD_MODEL_NO_HF", None)
opened = []
local_open = m.urlopen
def local_only(req):
    opened.append(req.full_url)
    assert req.full_url.startswith(mirror.as_uri() + "/"), req.full_url
    return local_open(req)
m.urlopen = local_only
m.time.sleep = lambda delay: None
pin = m.load_pin(m.find_pin())
assert m.validate_managed_pin(pin) is pin
# Base fixtures model the upstream release even after a future trained release ships.
for r, rev in zip(pin["repos"], ("61b85e3d937fbbacb387714180e8182823512523",
                                 "ceff0d0749bfb3fa2d61149794ec6feef0d1e1ae")):
    r["revision"] = rev
    r.pop("githubOnly", None)
    r.pop("upstreamRevision", None)
pin["release"].pop("version", None)
pin["release"]["tag"] = m.release_tag(pin)
def digest(data):
    return hashlib.sha256(data).hexdigest()
def set_content(f, data):
    f.update(size=len(data), sha256=digest(data))
def state(slot):
    return {p.relative_to(slot).as_posix():(p.read_bytes(),p.stat().st_mtime_ns)
            for p in slot.rglob("*") if p.is_file()}
def model(slot, r, f):
    return Path(m.file_path(slot / "models/hf", r, f))
def fails(fn, exc=ValueError):
    try:
        fn()
    except exc:
        return
    raise AssertionError("expected failure")
voice = pin["voices"]
catalog = b'{"presets":{"test":{}}}'
voice["presets"] = 1
voice["used"] = ["test"]
set_content(voice, catalog)
for slot in (old, new):
    target = slot / voice["path"]
    target.parent.mkdir(parents=True)
    target.write_bytes(catalog)
for i, r in enumerate(pin["repos"]):
    for j, f in enumerate(r["files"]):
        body = ("fixture-%d-%02d" % (i,j)).encode()
        set_content(f, body)
        (mirror / f["asset"]).write_bytes(body)
first = pin["repos"][0]
entry = first["files"][0]
marker = new / "models/hf" / m.MARKER
def seed():
    m.prepare_models(pin, old)
    assert m.quick_ok(pin, old / "models/hf")
    opened.clear()
    return state(old)
`;

function scenario(title, code, skip = false) {
    test(title, { skip: skip || (!py && "Python required") }, t => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), "voice-model-"));
        t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
        const run = spawnSync(py, ["-IB", "-", tool], {
            cwd: dir, env: { ...process.env, HOME: dir, USERPROFILE: dir },
            encoding: "utf8", input: fixture + code, timeout: 20000,
        });
        assert.equal(run.status, 0, String(run.error || run.stderr || "") + "\n" + run.stdout.slice(-1800));
    });
}

scenario("only the historical upstream pin may omit the encoder, and updating it fetches just that file", `
assert pin["release"]["tag"] == "vieneu-model-61b85e3-ceff0d0-full"
legacy = copy.deepcopy(pin)
encoder = legacy["repos"][0]["files"].pop()
assert encoder["path"] == "speaker_encoder.onnx"
fails(lambda: m.validate_managed_pin(legacy))
legacy["release"]["tag"] = "vieneu-model-61b85e3-ceff0d0"
wrong_tag = copy.deepcopy(pin)
wrong_tag["release"]["tag"] = legacy["release"]["tag"]
fails(lambda: m.validate_managed_pin(wrong_tag))
hf = m.prepare_models(legacy, old)
assert m.quick_ok(legacy, hf) and not m.quick_ok(pin, hf)
before = state(old)
opened.clear()
fresh = m.prepare_models(pin, new, old)
assert opened == [(mirror / encoder["asset"]).as_uri()], opened
assert m.quick_ok(pin, fresh) and m.verify(pin, fresh, new)
assert state(old) == before
legacy["repos"][0]["revision"] = "f" * 40
legacy["repos"][0]["githubOnly"] = True
legacy["release"]["tag"] = m.release_tag(legacy)
fails(lambda: m.validate_managed_pin(legacy))
`);

scenario("a new revision reuses independent verified bytes and fetches only changed content", `
before = seed()
old_path = model(old, first, first["files"][1])
first["revision"] = "f" * 40
pin["release"]["tag"] = m.release_tag(pin)
changed = b"changed-0-00"
set_content(entry, changed)
(mirror / entry["asset"]).write_bytes(changed)
hf = m.prepare_models(pin, new, old)
assert hf == new.resolve() / "models/hf"
assert opened == [(mirror / entry["asset"]).as_uri()], opened
assert model(new, first, entry).read_bytes() == changed
assert marker.read_text() == m.marker_text(pin)
assert m.quick_ok(pin, hf) and m.verify(pin, hf, new)
reused = model(new, first, first["files"][1])
assert not reused.is_symlink() and not reused.samefile(old_path)
reused.write_bytes(b"X" * reused.stat().st_size)
assert state(old) == before
opened.clear()
m.prepare_models(pin, new, old)
assert not opened and reused.read_bytes() == old_path.read_bytes()
assert state(old) == before
`);

scenario("new slots can reuse a managed base and retry interrupted downloads without touching shared files", `
before = seed()
destination = old / "slots" / "candidate"
target = destination / voice["path"]
target.parent.mkdir(parents=True)
target.write_bytes(catalog)
m.prepare_models(pin, destination, old)
assert not opened
assert {k:v for k,v in state(old).items() if not k.startswith("slots/")} == before
part = Path(str(model(new, first, entry)) + ".part")
part.parent.mkdir(parents=True)
part.write_bytes((mirror / entry["asset"]).read_bytes()[:3])
ranges = []
def resume(req):
    ranges.append(req.get_header("Range"))
    return local_only(req)
m.urlopen = resume
m.prepare_models(pin, new)
assert ranges[0] == "bytes=3-" and not part.exists()
assert m.verify(pin, new / "models/hf", new)
`);

scenario("GitHub-only revisions never fall back to Hugging Face and failed downloads leave the live slot intact", `
before = seed()
first["githubOnly"] = True
first["revision"] = "e" * 40
pin["release"]["tag"] = m.release_tag(pin)
set_content(entry, b"not yet published")
(mirror / entry["asset"]).unlink()
fails(lambda: m.prepare_models(pin, new, old), RuntimeError)
assert opened == [(mirror / entry["asset"]).as_uri()], opened
assert not marker.exists() and not (marker.parent / m.LOCK).exists() and state(old) == before
fails(lambda: m.fetch(pin, old / "models/hf"))
first["githubOnly"] = False
opened.clear()
fails(lambda: m.prepare_models(pin, new, old), RuntimeError)
assert any("huggingface.co/" + first["repo"] + "/resolve/" + first["revision"] in u for u in opened)
assert not marker.exists() and state(old) == before
`);

scenario("managed model pins reject unsafe locations, conflicting assets and malformed digests before use", `
for keys, value in [
    (("release","repo"), "other/project"), (("release","tag"), "../tag"),
    (("repos",0,"repo"), "org/untrusted"), (("repos",1,"revision"), "main"),
    (("repos",0,"githubOnly"), "false"), (("voices","path"), "../outside"),
    (("voices","repo"), "unknown/repo"), (("voices","commit"), "0" * 41),
    (("voices","sha256"), "0" * 63), (("repos",0,"files",0,"asset"), "../outside"),
    (("repos",0,"files",0,"sha256"), "X" * 64), (("repos",0,"files",0,"size"), True),
    (("repos",0,"files",0,"size"), -1), (("repos",0,"files",1), entry),
]:
    bad = copy.deepcopy(pin)
    item = bad
    for k in keys[:-1]:
        item = item[k]
    item[keys[-1]] = value
    fails(lambda: m.prepare_models(bad, new))
for name in ("../w.data", "/abs.onnx", "x//y.data", "dir/CON.onnx", "driver.py", "C:/x.data", "dir" + chr(92) + "evil.data"):
    bad = copy.deepcopy(pin)
    bad["repos"][0]["files"][0].update(path=name, asset=m.asset_name(first["repo"], name))
    fails(lambda: m.validate_managed_pin(bad))
assert not opened and not (new / "models").exists()
`);

scenario("the receipt is withdrawn on a post-copy byte change and a lying voice catalog is rejected", `
before = seed()
install = m._install
def corrupt(*args, **kwargs):
    status = install(*args, **kwargs)
    p = model(new, first, entry)
    p.write_bytes(b"X" * entry["size"])
    return status
with patch.object(m, "_install", side_effect=corrupt):
    fails(lambda: m.prepare_models(pin, new, old), RuntimeError)
assert state(old) == before and not marker.exists()
(new / voice["path"]).write_bytes(b"wrong")
fails(lambda: m.prepare_models(pin, new, old))
fails(lambda: m.prepare_models(pin, old, old))
assert state(old) == before and not opened
`);

scenario("linked model targets cannot rewrite another slot, and linked sources are never reused", `
before = seed()
(new / "models").symlink_to(old / "models", target_is_directory=True)
fails(lambda: m.prepare_models(pin, new, old))
(new / "models").unlink()
part = Path(str(model(new, first, entry)) + ".part")
part.parent.mkdir(parents=True)
os.link(model(old, first, entry), part)
fails(lambda: m.prepare_models(pin, new, old))
part.unlink()
assert state(old) == before and not opened
src = model(old, first, entry)
src.unlink()
src.symlink_to(mirror / entry["asset"])
m.prepare_models(pin, new, old)
assert opened == [(mirror / entry["asset"]).as_uri()]
assert src.is_symlink() and not model(new, first, entry).is_symlink()
`, process.platform === "win32" && "creating symlinks can require Windows developer mode");
