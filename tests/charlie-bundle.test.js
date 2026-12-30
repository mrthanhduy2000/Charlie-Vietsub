const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const { build } = require("../tools/publish-share.js");

const python = process.platform === "win32" ? "python" : "python3";
const pack = path.resolve(__dirname, "../tools/charlie-bundle.py");
const sha = x => crypto.createHash("sha256").update(x).digest("hex");

test("one archive includes the optimized voice and both local launchers without a second checkout", t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "charlie-zip-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const built = path.join(dir, "share");
    build(built);
    const tools = path.join(built, "extension/tools");
    const runtime = fs.readFileSync(path.join(tools, "vieneu-runtime.zip"));
    assert.equal(sha(runtime), fs.readFileSync(path.join(tools, "vieneu-runtime.sha256"), "ascii").trim());
    const second = path.join(dir, "runtime.zip");
    execFileSync(python, [pack, "runtime", second]);
    assert.equal(sha(fs.readFileSync(second)), sha(runtime));
    for (const f of ["install-mac.sh", "install-windows.ps1"]) {
        const body = fs.readFileSync(path.join(built, f), "utf8");
        assert.match(body, /vieneu-runtime\.zip/);
        assert.match(body, /vieneu-runtime\.sha256/);
        assert.match(body, /model-files/);
        assert.doesNotMatch(body, /github\.com\/(?:pnnbao97|mrthanhduy2000)\/VieNeu-TTS|pip install vieneu/i);
    }
    const mock = Buffer.from("pinned voice weights");
    const asset = "synthetic.bin";
    const pin = { repos: [{repo: "test/mock", revision: "rev", files: [
        {path: "mock", asset, size: mock.length, sha256: sha(mock)}
    ]}] };
    fs.writeFileSync(path.join(tools, "vieneu-model.json"), JSON.stringify(pin));
    const zip = path.join(dir, "Charlie-Vietsub.zip");
    const args = [pack, "installer", zip, "--share", built, "--models", dir];
    fs.writeFileSync(path.join(dir, asset), Buffer.alloc(mock.length));
    assert.throws(() => execFileSync(python, args, { stdio: "pipe" }), /Model mismatch/);
    assert.equal(fs.existsSync(zip), false);
    fs.writeFileSync(path.join(dir, asset), mock);
    execFileSync(python, args);
    execFileSync(python, ["-c", String.raw`
import sys, zipfile, io, json, pathlib
with zipfile.ZipFile(sys.argv[1]) as z:
    assert z.testzip() is None
    read = lambda name: z.read("Charlie-Vietsub/" + name)
    assert read("model-files/synthetic.bin") == b"pinned voice weights"
    assert b"DPD_SRC" in read("Cai-Charlie.cmd") and b"DPD_SRC" in read("Cai-Charlie.command")
    assert z.getinfo("Charlie-Vietsub/Cai-Charlie.command").external_attr >> 16 & 0o100
    with zipfile.ZipFile(io.BytesIO(read("extension/tools/vieneu-runtime.zip"))) as voice:
        assert voice.read("apps/openai_speech.py") == read("vieneu/openai_speech.py")
        assert b"optimized-v1" in voice.read("apps/idle_worker.py")
        assert len(json.loads(voice.read("src/vieneu/assets/voices_v3_turbo.json"))["presets"]) == json.loads(pathlib.Path(sys.argv[2]).read_bytes())["voices"]["presets"]
        assert "src/vieneu/_v3_turbo_engine/shared_prepack.py" in voice.namelist()
        assert [f for f in voice.namelist() if f.endswith(".so")] == ["src/vieneu/_v3_turbo_engine/apple_arm64/_vieneu_shared.so"]
        assert z.getinfo("Charlie-Vietsub/vieneu/Tiet-kiem-RAM.command").external_attr >> 16 & 0o100
        assert not any(part in f for f in voice.namelist() for part in ("__pycache__", ".git/", ".venv/", "shared_prepack.cpp", "bench", ".wav", "server.log"))
`, zip, path.join(__dirname, "../tools/share/vieneu-model.json")]);
});

test("new engine modules ship from the single source while local data stays out", t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "charlie-source-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    execFileSync(python, ["-B", "-c", String.raw`
import importlib.util, pathlib, sys, zipfile
spec = importlib.util.spec_from_file_location("bundle", sys.argv[1])
bundle = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bundle)
tmp = pathlib.Path(sys.argv[2])
# Use only files already selected for distribution to construct the isolated input.
bundle.make_runtime(tmp / "before.zip")
with zipfile.ZipFile(tmp / "before.zip") as z:
    for name in z.namelist():
        if name.endswith(".py"):
            assert z.read(name) == (bundle.VOICE / name).read_bytes()
    z.extractall(tmp / "source")
(tmp / "source/pyproject.toml").write_bytes((bundle.VOICE / "pyproject.toml").read_bytes())
bundle.VOICE = tmp / "source"
for module in ["src/vieneu/new_code.py", "src/vieneu_utils/new_code.py"]:
    (bundle.VOICE / module).write_bytes(b"fresh = True")
for private in ["src/vieneu/private.wav", "src/vieneu_utils/.env", "apps/debug.py"]:
    (bundle.VOICE / private).write_bytes(b"private data")
bundle.make_runtime(tmp / "after.zip")
with zipfile.ZipFile(tmp / "after.zip") as z:
    for module in ["src/vieneu/new_code.py", "src/vieneu_utils/new_code.py"]:
        assert z.read(module) == b"fresh = True"
    for private in ["src/vieneu/private.wav", "src/vieneu_utils/.env", "apps/debug.py"]:
        assert private not in z.namelist()
`, pack, dir]);
});
