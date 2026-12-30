// Check the shipped files against the checkout, independently of the packer's own lists.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync, spawnSync } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { LOCAL_TTS } = require("../cost-policy.js");
const pin = require("../tools/share/vieneu-model.json");
const root = path.resolve(__dirname, "..");
const python = ["python3.12", "python3", "python"].find(exe =>
    spawnSync(exe, ["-IB", "-c", "import sys; sys.exit(sys.version_info < (3, 9))"]).status === 0);

test("the runtime ZIP contains every engine module, server dependency and only approved data",
    { skip: !python && "requires Python 3.9+" }, t => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "voice-distribution-"));
    t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
    const options = { cwd, timeout: 30000, env: { ...process.env, HOME: cwd, USERPROFILE: cwd } };
    execFileSync(python, ["-IB", path.join(root, "tools/charlie-bundle.py"), "runtime", "voice.zip"], options);
    execFileSync(python, ["-IB", "-c", String.raw`
import ast, sys, zipfile
from importlib.util import resolve_name
from pathlib import Path

source = Path(sys.argv[1])
engine = "src/vieneu/_v3_turbo_engine/"
modules = {p.relative_to(source).as_posix()
           for package in ("vieneu", "vieneu_utils")
           for p in (source / "src" / package).rglob("*.py")}
assert engine + "shared_prepack.py" in modules

# Follow local imports, including lazy imports inside functions, without loading
# the inference stack or making developer-only apps into distribution roots.
app_sources = {}
for p in (source / "apps").rglob("*.py"):
    relative = p.relative_to(source)
    module = relative.parent if p.name == "__init__.py" else relative.with_suffix("")
    app_sources[".".join(module.parts)] = relative.as_posix()

def app_imports(file):
    package = ".".join(Path(file).parent.parts)
    for node in ast.walk(ast.parse((source / file).read_bytes(), filename=file)):
        if isinstance(node, ast.Import):
            yield from (alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom):
            base = resolve_name("." * node.level + (node.module or ""), package)
            yield base
            # "from apps import helper" may name a module or an attribute.
            for alias in node.names:
                child = base + "." + alias.name
                if child in app_sources:
                    yield child

pending = ["apps", "apps.openai_speech", "apps.idle_worker"]
while pending:
    file = app_sources[pending.pop()]
    if file in modules:
        continue
    modules.add(file)
    for name in app_imports(file):
        if not name.startswith("apps."):
            continue
        assert name in app_sources, (file, "missing local dependency", name)
        pending.extend(m for m in app_sources if m == name or name.startswith(m + "."))

metadata = {"LICENSE", "NOTICE", "README_PYPI.md", ".python-version", "uv.lock", "pyproject.toml"}
data = {"src/vieneu/assets/voices_v3_turbo.json", engine + "fp32_matrices.json",
        engine + "apple_arm64/_vieneu_shared.so"}
expected = modules | metadata | data
with zipfile.ZipFile("voice.zip") as archive:
    actual = set(archive.namelist())
    assert len(actual) == len(archive.namelist()), "duplicate runtime entries"
    assert expected == actual, {"missing": sorted(expected - actual), "extra": sorted(actual - expected)}
    # The packer rewrites pyproject.toml to omit developer-only entry points.
    for name in sorted(expected - {"pyproject.toml"}):
        assert archive.read(name) == (source / name).read_bytes(), name
`, path.join(root, "VieNeu-TTS")], options);
});

test("the full model inventory includes the verified upstream speaker encoder", () => {
    const files = pin.repos.flatMap(repo => repo.files);
    assert.ok(new Set(files.map(f => f.asset)).size >= 16);
    assert.equal(pin.localCopy.bytes, files.reduce((sum, f) => sum + f.size, 0));
    const turbo = pin.repos.find(r => r.repo === "pnnbao-ump/VieNeu-TTS-v3-Turbo");
    const encoder = turbo.files.filter(f => f.path === "speaker_encoder.onnx");
    assert.equal(encoder.length, 1);
    assert.equal(encoder[0].asset, "VieNeu-TTS-v3-Turbo__speaker_encoder.onnx");
    // A trained export can have its own content revision and changed weights.
    const upstream = "61b85e3d937fbbacb387714180e8182823512523";
    assert.equal(turbo.githubOnly ? turbo.upstreamRevision : turbo.revision, upstream);
    if (!turbo.githubOnly) {
        assert.equal(encoder[0].size, 28303423);
        assert.equal(encoder[0].sha256, "a6ac6a63997761ae2997373e2ee1c47040854b4b759ea41ec48e4e42df0f4d73");
    }
});

test("the extension offers every pinned preset exactly once and selects only available voices", () => {
    assert.equal(pin.voices.path, "src/vieneu/assets/voices_v3_turbo.json");
    const raw = fs.readFileSync(path.join(root, "VieNeu-TTS", pin.voices.path));
    assert.equal(crypto.createHash("sha256").update(raw).digest("hex"), pin.voices.sha256);
    const catalog = JSON.parse(raw);
    const names = Object.keys(catalog.presets).sort();
    assert.equal(pin.voices.presets, names.length);
    assert.equal(catalog.meta.count, names.length);
    assert.deepEqual(LOCAL_TTS.voices.map(v => v.id).sort(), names);
    assert.equal(LOCAL_TTS.trainedRevision, pin.release.version || "");
    for (const id of [catalog.default_voice, LOCAL_TTS.defaultVoice, LOCAL_TTS.defaultVoice2,
        ...pin.voices.used, ...Object.values(LOCAL_TTS.cast).flat()]) {
        assert.ok(names.includes(id), "Missing preset for " + id);
    }
    for (const voice of LOCAL_TTS.voices) {
        const preset = catalog.presets[voice.id];
        assert.equal(voice.region, preset.region, voice.id);
        const gender = { female: "Nữ", male: "Nam", "Nữ": "Nữ", "Nam": "Nam" }[preset.gender];
        if (gender) assert.equal(voice.gender, gender, voice.id);
    }
});
