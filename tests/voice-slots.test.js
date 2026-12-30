// Exercise the production transaction, selector, journal and model pin logic.
// All files live in a fake managed install. No installer, browser, GPU or model is required.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const py = ["python3", "python"].find(exe =>
    spawnSync(exe, ["-c", "import sys; sys.exit(sys.version_info < (3,9))"]).status === 0);
const fixture = String.raw`
import hashlib, importlib.util, json, os, shutil, subprocess, sys, time, zipfile
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

def offline(event, args):
    if event in {"subprocess.Popen", "os.exec", "os.system", "socket.connect", "socket.bind"}:
        raise AssertionError("No external process, service or network in these tests")
sys.addaudithook(offline)
project = Path(sys.argv[1])
root = Path.cwd().resolve()
base = root / "Gi\u1ecdng Charlie"
ext = root / "Ti\u1ec7n \u00edch"
mirror = root / "local mirror"
for p in (base, ext, mirror): p.mkdir()
os.environ.update(DPD_MODEL_URL=mirror.as_uri(), DPD_MODEL_NO_HF="1",
                  PYTHONPATH="wrong-src", VIENEU_ONNX_DIR="wrong-model", VIRTUAL_ENV="wrong-python")
source = base / "dichphude-update.py"
shutil.copyfile(project / "tools" / source.name, source)
spec = importlib.util.spec_from_file_location("slot_update", source)
u = importlib.util.module_from_spec(spec)
spec.loader.exec_module(u)
stage, selected, slots = Path(u.STAGE), base / u.ACTIVE, base / u.SLOTS
journal = base / ".dpd-rollback.zip"
worker = "apps/idle_worker.py"
server = "apps/openai_speech.py"
model_file = "onnx_update/vieneu_prefill.onnx"
python_file = ".venv/Scripts/python.exe" if u.WINDOWS else ".venv/bin/python"
original_pin = json.loads((project / "tools/share/vieneu-model.json").read_bytes())
catalog = (project / "VieNeu-TTS" / u.PRESETS).read_bytes()
def write(f, data):
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_bytes(data)
def sha(data):
    return hashlib.sha256(data).hexdigest()
def tree(folder):
    return {p.relative_to(folder).as_posix():sha(p.read_bytes())
            for p in folder.rglob("*") if p.is_file() and not p.is_symlink()}
def check_base():
    # Exclude only the updater's own journals, logs and versioned directories.
    for name, data in original.items():
        assert (base / name).read_bytes() == data, name
    for folder in ("src","apps","models",".venv"):
        assert tree(base / folder) == base_trees[folder], folder

def fake_interpreter(folder):
    path = folder / python_file
    write(path, b"fake-interpreter")
    path.chmod(0o700)

def package(folder, version, *, code=1, weights=1, lock=1, edit_catalog=False):
    bundle = {
        "apps/__init__.py":b"# apps", server:b"# launch_selected\n",
        worker:("# worker revision %d" % code).encode(),
        "src/vieneu/__init__.py":b"# package", "src/vieneu/v3turbo.py":b"# turbo",
        "src/vieneu/_v3_turbo_engine/onnx_runtime_lite.py":b"# engine",
        "uv.lock":("version=%d\n" % lock).encode(), "pyproject.toml":b"[project]\ndependencies=[]",
        ".python-version":b"3.12", u.PRESETS:catalog + (b"\n" if edit_catalog else b""),
    }
    pin = json.loads(json.dumps(original_pin))
    pin["voices"].update(size=len(bundle[u.PRESETS]), sha256=sha(bundle[u.PRESETS]))
    for index, repo in enumerate(pin["repos"]):
        repo.setdefault("upstreamRevision",repo["revision"])
        repo["revision"] = sha(("%d-%d" % (index, weights if index==0 else 1)).encode())[:40]
        repo["githubOnly"] = True
        for item in repo["files"]:
            data = (item["path"] + str(weights if item["path"]==model_file else 1)).encode()
            item.update(size=len(data), sha256=sha(data))
            write(mirror / item["asset"], data)
    pin["release"]["tag"] = "vieneu-model-" + "-".join(r["revision"][:7] for r in pin["repos"])
    pin["release"]["version"] = sha(chr(10).join([r["revision"] for r in pin["repos"]] + [pin["voices"]["sha256"]]).encode())
    pin["localCopy"]["bytes"] = sum(f["size"] for r in pin["repos"] for f in r["files"])
    write(folder/"manifest.json", json.dumps({"manifest_version":3,"version":version,"name":"Charlie Vietsub"}).encode())
    write(folder/"popup.html", b"popup")
    write(folder/"background.js", ("// version " + version).encode())
    tools = folder/"tools"
    write(tools/"dichphude-update.py", source.read_bytes())
    write(tools/"vieneu-pin.py", (project/"tools/vieneu-pin.py").read_bytes())
    write(tools/"vieneu-model.json", json.dumps(pin).encode())
    archive = tools/"vieneu-runtime.zip"
    with zipfile.ZipFile(archive, "w") as z:
        for name, data in bundle.items():
            z.writestr(zipfile.ZipInfo(name), data)
    write(tools/"vieneu-runtime.sha256", sha(archive.read_bytes()).encode())
    return pin, bundle

pin0, original = package(ext, "1.0.0")
for name, data in original.items(): write(base / name, data)
write(base/u.OUR_MARK, original_pin["voices"]["commit"].encode())
write(base/".dichphude-ext", str(ext).encode())
fake_interpreter(base)
installed, _ = u.pin_tool(str(ext))
# Real marker, refs/main and snapshots with the exact approved path schema.
hf = base / "models/hf"
installed.validate_managed_pin(pin0)
for repo in pin0["repos"]:
    for item in repo["files"]:
        write(Path(installed.file_path(hf, repo, item)), (mirror / item["asset"]).read_bytes())
    write(Path(installed.ref_path(hf, repo["repo"])), repo["revision"].encode())
write(hf / installed.MARKER, installed.marker_text(pin0).encode())
assert installed.quick_ok(pin0, hf)
base_trees = {folder:tree(base / folder) for folder in ("src","apps","models",".venv")}
write(ext / "my-settings.txt", b"personal settings")
u.save_state({"checked": time.time()})
u.browser_running = lambda folder: False
events = []
def environment(folder):
    assert folder.parent == slots and (folder / "uv.lock").is_file()
    assert not (folder / ".venv").exists()
    fake_interpreter(folder)
    events.append(("sync", folder))
u.sync_environment = environment
def probe(command, **kw):
    if u.IMPORTS in command:
        assert Path(kw["cwd"]).parent == slots
        return SimpleNamespace(returncode=0)
    assert "-c" in command and u.PROBE in command, command
    folder = Path(kw["cwd"])
    meta = json.loads((folder / u.OWNER).read_bytes())
    assert folder.parent == slots and not meta["ready"]
    assert Path(command[0]) == (folder if meta["private"] else base) / python_file
    assert (folder / "models/hf" / installed.MARKER).is_file()
    env = kw["env"]
    assert env["HF_HOME"] == str(folder/"models/hf") and env["HF_HUB_OFFLINE"] == "1"
    assert env["PYTHONPATH"].split(os.pathsep) == [str(folder), str(folder/"src")]
    assert not {"VIRTUAL_ENV","VIENEU_ONNX_DIR"}.intersection(env)
    assert env["VIENEU_LAZY"] == "0" and env["VIENEU_SHARED_PREPACK"] == "0"
    assert kw["timeout"] > 0
    events.append(("probe", folder))
    return SimpleNamespace(returncode=0,stdout=b"CHARLIE_AUDIO_OK\n")
u.subprocess.run = probe
def active(pin, version, private):
    assert not stage.exists() and not journal.exists()
    choice = u.selector()
    assert choice.get("name"), "expected a selected, verified generation"
    slot, meta = u.owned_slot(choice["name"])
    assert meta["ready"] and meta["private"] is private and choice["build"] == meta["build"]
    assert u.slot_ready(slot, meta, pin, installed)
    assert u.manifest_version(ext)==version
    assert (ext/"my-settings.txt").read_bytes()==b"personal settings"
    assert installed.verify(pin, slot/"models/hf", slot)
    check_base()
    return slot
def fails(fn, exceptions=(RuntimeError, OSError, ValueError)):
    try: fn()
    except exceptions: return
    raise AssertionError("expected transaction to stop")
`;

function scenario(name, body, skip = false) {
    test(name, { timeout: 40000, skip: skip || (!py && "requires Python 3.9+") }, t => {
        const temp = fs.mkdtempSync(path.join(os.tmpdir(), "charlie-voice-slot-"));
        t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
        const env = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
            !/^(?:GH_|GITHUB_|GIT_|HF_|PYTHON|VIENEU_|DPD_|CHARLIE_)/i.test(name)));
        const run = spawnSync(py, ["-IB", "-", path.resolve(__dirname, "..")], {
            cwd: temp, input: fixture + body, encoding: "utf8", timeout: 35000,
            env: { ...env, HOME: temp, USERPROFILE: temp, TEMP: temp, TMP: temp, TMPDIR: temp },
        });
        assert.equal(run.status, 0, String(run.error || run.stderr || "") + "\n" + run.stdout.slice(-1800));
    });
}

scenario("a 15-file client installs the updater first, then the exact runtime-v2 at the same version", `
import io, runpy
encoder = next(item for item in pin0["repos"][0]["files"] if item["path"] == "speaker_encoder.onnx")
pin0["repos"][0]["files"].remove(encoder)
Path(installed.file_path(hf,pin0["repos"][0],encoder)).unlink()
write(hf/installed.MARKER, installed.marker_text(pin0).encode())
write(ext/"tools/vieneu-model.json",json.dumps(pin0).encode())
base_trees["models"] = tree(base/"models")
assert installed.quick_ok(pin0,hf)
share = root/"share"
pin, files = package(share/"extension","2.0.0", code=2)
write(share/"vieneu/openai_speech.py", files[server])
tools = share/"extension/tools"
native = "src/vieneu/_v3_turbo_engine/apple_arm64/_vieneu_shared.so"
matrix = "src/vieneu/_v3_turbo_engine/fp32_matrices.json"
archive = tools/"vieneu-runtime.zip"
with zipfile.ZipFile(archive,"a") as z:
    z.writestr(native,b"native-code")
    z.writestr(matrix,b"[]")
write(tools/"vieneu-runtime.sha256",sha(archive.read_bytes()).encode())
digest = sha(b"".join((tools/name).read_bytes() for name in u.PAYLOAD))
write(tools/source.name,source.read_bytes().replace(b'EXPECTED_PAYLOAD = ""',
    ('EXPECTED_PAYLOAD = "'+digest+'"').encode()))
runpy.run_path(str(project/"tools/voice-release.py"))["bridge_payload"](share)
def package_bytes(bad=False):
    stream = io.BytesIO()
    with zipfile.ZipFile(stream,"w") as z:
        for p in share.rglob("*"):
            if p.is_file():
                data = p.read_bytes()
                if bad and p.name=="vieneu-model.json": data += b" "
                z.writestr("Charlie-share/"+p.relative_to(share).as_posix(),data)
    return stream.getvalue()
def remote(url, timeout):
    if url.endswith("manifest.json"):
        return io.BytesIO((share/"extension/manifest.json").read_bytes())
    return io.BytesIO(package_bytes())
u.fetch = remote
members = u.members
def old_members(bundle):
    # Up through 3.4.2 only extension/ and direct children of vieneu/ are read.
    for name, info in members(bundle):
        if "/vieneu/runtime-v2/" not in name:
            yield name, info
with patch.object(u,"members",old_members), patch.object(u,"pin_tool",side_effect=AssertionError("old validator")):
    assert u.stage("2.0.0")
    assert not any((stage/"tools"/f).exists() for f in u.PAYLOAD)
    u.apply(ext)
assert u.manifest_version(ext)=="2.0.0" and not events and not selected.exists()
assert json.loads((ext/"tools/vieneu-model.json").read_bytes())==pin0
# Reload the newly installed updater just like the scheduled second pass.
u = importlib.util.module_from_spec(spec)
spec.loader.exec_module(u)
assert u.EXPECTED_PAYLOAD==digest and u.needs_payload(ext)
u.fetch = lambda *args: io.BytesIO(package_bytes(bad=True))
fails(lambda:u.stage("2.0.0"),(ValueError,))
assert not stage.exists() and not events
u.fetch = remote
u.browser_running = lambda folder: True
u.main()
assert stage.exists() and u.needs_payload(ext) and not selected.exists()
u.browser_running = lambda folder: False
u.main()
slot = active(pin,"2.0.0",False)
assert not u.needs_payload(ext) and events == [("probe",slot)]
assert (slot/native).read_bytes()==b"native-code" and (slot/matrix).read_bytes()==b"[]"
assert Path(installed.file_path(slot/"models/hf",pin["repos"][0],encoder)).read_bytes() == (mirror/encoder["asset"]).read_bytes()
assert not u.voice_file(native.replace("arm64","intel"))
assert not u.voice_file(native.replace("_vieneu_shared","unrelated"))
assert not u.voice_file(matrix.replace("fp32","other"))
u.keep_model_current()
assert events==[("probe",slot)]
`);

scenario("model-only updates verify an isolated candidate, commit last, and reuse the selected generation", `
pin, files = package(stage, "1.0.1", weights=2)
assert u.voice_changes(stage, preview=True) == []
assert not slots.exists() and not selected.exists() and not events
# Only a modified file is available. Everything else must be copied and verified from the base.
for repo in pin["repos"]:
    for item in repo["files"]:
        if item["path"]!=model_file: (mirror/item["asset"]).unlink()
writes = []
swap = u.replace_file
def recording(path, data, mode):
    if path==selected:
        assert u.manifest_version(ext)=="1.0.1" and journal.exists()
    writes.append(path)
    return swap(path, data, mode)
with patch.object(u, "replace_file", recording):
    u.main()
slot = active(pin, "1.0.1", False)
assert events == [("probe", slot)] and writes[-1] == selected
assert not (slot/".venv").exists()
assert not u.selector().get("previous")
before = tree(slot)
u.keep_model_current()
assert tree(slot) == before and events == [("probe", slot)]
assert u.voice_changes(ext) == []
check_base()
`);

scenario("dependency, engine and catalog changes prepare new generations without modifying prior installations", `
p1,_ = package(stage,"1.1.0",lock=2)
u.apply(ext)
a = active(p1,"1.1.0",True)
before = tree(a)
assert events == [("sync",a), ("probe",a)]
p2,_ = package(stage,"1.2.0",code=2,lock=2)
u.apply(ext)
b = active(p2,"1.2.0",True)
assert a!=b and u.selector()["previous"]==a.name and before==tree(a)
assert events[-2:]==[("sync",b),("probe",b)]
p3,_ = package(stage,"1.3.0",edit_catalog=True)
u.apply(ext)
c = active(p3,"1.3.0",False)
assert events[-1]==("probe",c) and u.selector()["previous"]==b.name
assert len({a,b,c})==3 and (c/u.PRESETS).read_bytes()!=catalog
foreign = slots / ("v-"+"8"*20)
write(foreign / u.OWNER, b'{"owner":"personal"}')
for folder in (a,b,c,foreign): os.utime(folder/u.OWNER,(1,1))
u.clean_slots(u.selector())
assert not a.exists() and b.exists() and c.exists() and foreign.exists()
check_base()
`);

scenario("failed dependency sync, model verification, smoke or late corruption leave the chosen voice and extension live", `
pin,_=package(stage,"2.0.0",code=2)
u.apply(ext)
slot=active(pin,"2.0.0",False)
before=(tree(ext), tree(slot), selected.read_bytes())
new,_=package(stage,"3.0.0",lock=3,weights=3)
def intact():
    assert stage.exists() and not journal.exists()
    assert before==(tree(ext),tree(slot),selected.read_bytes())
    assert set(slots.iterdir())=={slot}
    check_base()
with patch.object(u,"sync_environment",side_effect=RuntimeError("uv failed")):
    fails(lambda:u.apply(ext))
intact()
bad=next(f for f in new["repos"][0]["files"] if f["path"]==model_file)
(mirror/bad["asset"]).unlink()
fails(lambda:u.apply(ext))
intact()
package(stage,"3.0.0",lock=3,weights=3)
with patch.object(u.subprocess,"run",return_value=SimpleNamespace(returncode=0, stdout=b"not ready")):
    fails(lambda:u.apply(ext))
intact()
def corrupt(folder, python):
    (folder/worker).write_bytes(b"interrupted write")
with patch.object(u,"smoke_voice",corrupt):
    fails(lambda:u.apply(ext))
intact()
u.apply(ext)
assert active(new,"3.0.0",True)!=slot
`);

scenario("a browser reopening during preparation defers both halves of the update", `
before=tree(ext)
pin,_=package(stage,"2.0.0",code=2)
with patch.object(u, "browser_running",return_value=True):
    u.main()
assert not events and not selected.exists() and stage.exists()
with patch.object(u, "browser_running",side_effect=[False,True]):
    u.main()
assert events and tree(ext)==before and stage.exists() and not selected.exists() and not journal.exists()
unused = events[-1][1]
assert not unused.exists(), "a deferred download should not leave a duplicate voice tree"
check_base()
u.main()
slot=active(pin,"2.0.0",False)
assert slot!=unused and set(slots.iterdir())=={slot}
`);

scenario("a failed selector write restores every extension byte and preserves the previous selected runtime", `
pin,_=package(stage,"2.0.0",weights=2)
u.apply(ext)
slot=active(pin,"2.0.0",False)
baseline=tree(ext),tree(slot),selected.read_bytes()
package(stage,"3.0.0",lock=3)
(stage/"fresh.js").write_text("new file")
swap=u.replace_file
failed=[]
def interrupt(path,data,mode):
    if path==selected and not failed:
        assert (ext/"fresh.js").is_file() and journal.exists()
        failed.append(True)
        raise OSError("disk full")
    return swap(path,data,mode)
with patch.object(u,"replace_file",interrupt):
    fails(lambda:u.apply(ext), (OSError,))
assert failed and not journal.exists() and stage.exists()
assert (tree(ext),tree(slot),selected.read_bytes())==baseline
check_base()
`);

scenario("a power loss after initial selection is recovered before the next browser check", `
before=tree(ext)
pin,_=package(stage,"2.0.0",weights=2)
class PowerCut(BaseException): pass
swap=u.replace_file
def interrupt(path,data,mode):
    swap(path,data,mode)
    if path==selected: raise PowerCut()
with patch.object(u,"replace_file",interrupt):
    fails(lambda:u.apply(ext),(PowerCut,))
assert journal.exists() and selected.exists() and u.manifest_version(ext)=="2.0.0"
with patch.object(u,"browser_running",return_value=True):
    u.main()
assert not journal.exists() and not selected.exists() and tree(ext)==before and stage.exists()
check_base()
u.main()
active(pin,"2.0.0",False)
`);

scenario("the launcher routes both platforms to verified code and refuses a corrupted slot before automatic repair", `
pin,_=package(stage,"4.0.0",lock=4)
u.apply(ext)
slot=active(pin,"4.0.0",True)
class Started(BaseException): pass
def launched(executable,cmd,env):
    assert Path.cwd().resolve()==slot and Path(executable)==slot/python_file
    assert cmd[-2:]==["-m","apps.openai_speech"]
    assert env["CHARLIE_VOICE_SLOT"]==slot.name and Path(env["CHARLIE_VOICE_BASE"])==base
    assert env["HF_HOME"]==str(slot/"models/hf") and env["HF_HUB_OFFLINE"]=="1"
    assert env["PYTHONPATH"].split(os.pathsep)==[str(slot),str(slot/"src")]
    raise Started()
def windows(cmd,cwd,env,creationflags,**streams):
    assert creationflags & 0x8000
    assert streams["stdin"]==subprocess.DEVNULL and env["CHARLIE_VOICE_PARENT"]==str(os.getpid())
    with patch.object(Path,"cwd",return_value=cwd):
        launched(cmd[0],cmd,env)
for windows_mode in (False,True):
    python_file = ".venv/Scripts/python.exe" if windows_mode else ".venv/bin/python"
    fake_interpreter(slot)
    with patch.object(u,"WINDOWS",windows_mode), patch.object(os,"execve",launched), patch.object(subprocess,"call",windows):
        fails(u.launch_selected,(Started,))
    assert Path.cwd().resolve()==root
python_file = ".venv/Scripts/python.exe" if u.WINDOWS else ".venv/bin/python"
(slot/worker).write_bytes(b"invalid")
with patch.object(os,"execve") as execute, patch.object(subprocess,"call") as call:
    u.launch_selected()
    execute.assert_not_called()
    call.assert_not_called()
u.keep_model_current()
assert active(pin,"4.0.0",True)!=slot
`);

scenario("a damaged Python dependency triggers a fresh generation before the next launch", `
pin,_=package(stage,"4.0.0",lock=4)
u.apply(ext)
slot=active(pin,"4.0.0",True)
with patch.object(subprocess,"run",return_value=SimpleNamespace(returncode=1)) as check, patch.object(os,"execve") as execute, patch.object(subprocess,"call") as call:
    u.launch_selected()
    execute.assert_not_called()
    call.assert_not_called()
    assert u.IMPORTS in check.call_args.args[0]
assert (slot/u.FAILED).is_file()
u.keep_model_current()
repaired=active(pin,"4.0.0",True)
assert slot!=repaired and not (repaired/u.FAILED).exists()
assert u.selector()["previous"]==slot.name
`);

scenario("linked slot roots and linked selectors never redirect writes outside the managed installation", `
outside = root/"outside"
write(outside/"personal.txt",b"preserve")
before = tree(outside),tree(ext)
package(stage,"2.0.0",weights=2)
slots.symlink_to(outside,target_is_directory=True)
fails(lambda:u.apply(ext))
assert not selected.exists() and stage.exists()
slots.unlink()
selected.symlink_to(outside/"personal.txt")
fails(lambda:u.apply(ext))
assert (tree(outside),tree(ext))==before
check_base()
`, process.platform === "win32" && "Windows symlink privilege varies");

scenario("invalid candidates fail before dependency resolution and the staged helper is never imported for validation", `
before=tree(ext)
pin,_=package(stage,"2.0.0",lock=2)
(stage/"tools/vieneu-pin.py").write_bytes(b"raise AssertionError('executed staging helper')")
assert u.voice_changes(stage,preview=True)==[]
for error in ("repo","catalog","archive","base"):
    broken=json.loads(json.dumps(pin))
    if error=="repo":
        broken["release"]["repo"]="different/repository"
    elif error=="catalog":
        broken["voices"]["sha256"]="0"*64
    elif error=="archive":
        (stage/"tools/vieneu-runtime.sha256").write_text("0"*64)
    else:
        broken["voices"]["commit"]="0"*40
    write(stage/"tools/vieneu-model.json",json.dumps(broken).encode())
    fails(lambda:u.apply(ext),(ValueError,))
    assert not slots.exists() and not journal.exists() and not selected.exists()
    assert not events and before==tree(ext)
    package(stage,"2.0.0",lock=2)
check_base()
`);

scenario("an extension-only revision keeps an already verified voice without another build or smoke probe", `
pin,_=package(stage,"1.1.0",weights=2,lock=2)
u.main()
slot=active(pin,"1.1.0",True)
baseline=selected.read_bytes(),tree(slot),list(events)
package(stage,"1.1.1",weights=2,lock=2)
u.main()
assert active(pin,"1.1.1",True)==slot
assert baseline==(selected.read_bytes(),tree(slot),events)
assert (ext/"background.js").read_bytes().endswith(b"1.1.1")
`);

scenario("an entirely missing selected directory is rebuilt from the installed distribution", `
pin,_=package(stage,"2.0.0",weights=2,lock=2)
u.apply(ext)
slot=active(pin,"2.0.0",True)
shutil.rmtree(slot)
before=tree(ext)
u.keep_model_current()
restored=active(pin,"2.0.0",True)
assert restored!=slot and not slot.exists() and tree(ext)==before
assert events[-2:]==[("sync",restored),("probe",restored)]
`);

scenario("a trained snapshot never overwrites the old model when the original marker is missing", `
(hf / installed.MARKER).unlink()
base_trees["models"]=tree(base/"models")
pin,_=package(stage,"2.0.0",weights=2)
assert pin["repos"][0]["githubOnly"]
u.apply(ext)
slot=active(pin,"2.0.0",False)
assert not (hf / installed.MARKER).exists()
assert events==[("probe",slot)]
u.keep_model_current()
check_base()
`);

scenario("an empty or incomplete ownership inventory cannot validate or launch the selected code", `
pin,_=package(stage,"2.0.0",code=2)
u.apply(ext)
slot=active(pin,"2.0.0",False)
marker=slot/u.OWNER
meta=json.loads(marker.read_bytes())
for incomplete in ({}, {k:v for k,v in meta["files"].items() if k!=server}):
    bad=dict(meta,files=incomplete)
    marker.write_text(json.dumps(bad))
    assert not u.slot_ready(slot,bad,pin,installed)
    with patch.object(os,"execve") as execute, patch.object(subprocess,"call") as call:
        u.launch_selected()
        execute.assert_not_called()
        call.assert_not_called()
u.keep_model_current()
assert active(pin,"2.0.0",False)!=slot
`);

scenario("a legacy install missing the dispatcher journals it before activation and rolls it back on failure", `
legacy = b"# previous server without a dispatcher"
write(base/server, legacy)
pin,_=package(stage,"2.0.0",weights=2)
old=tree(ext)
swap=u.replace_file
def fail_activation(path,data,mode):
    if path==selected and data is not None:
        assert b"launch_selected" in (base/server).read_bytes()
        raise OSError("selector locked")
    swap(path,data,mode)
with patch.object(u,"replace_file",fail_activation):
    fails(lambda:u.apply(ext),(OSError,))
assert (base/server).read_bytes()==legacy and tree(ext)==old and not selected.exists()
assert stage.exists() and not journal.exists()
u.apply(ext)
active(pin,"2.0.0",False)
`);

scenario("a forced check waits for the sign-in update while a periodic check defers", `
import types
calls = []
def lock(*args):
    calls.append(args)
    if len(calls) < 3:
        raise PermissionError("previous update in progress")
with (base/"lock").open("a+b") as stream, patch.object(u,"WINDOWS",True), patch.dict(sys.modules,
     {"msvcrt":types.SimpleNamespace(locking=lock,LK_NBLCK=1)}), patch.object(u.time,"sleep") as sleep:
    assert not u.acquire_update_lock(stream,False)
    assert u.acquire_update_lock(stream,True)
    sleep.assert_called_once_with(1)
    assert len(calls)==3 and all(a[-1]==1 for a in calls)
`);
