// Offline producer tests use disposable model caches and a fake GitHub CLI.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const python = ["python3", "python"].find(cmd =>
    spawnSync(cmd, ["-c", "import sys; sys.exit(sys.version_info < (3, 9))"]).status === 0);
const setup = String.raw`
import contextlib, hashlib, importlib.util, io, json, os, shutil, subprocess, sys
from pathlib import Path
from unittest.mock import patch
project = Path(sys.argv[1])
root = Path.cwd()
spec = importlib.util.spec_from_file_location("model_release", project / "tools/voice-model-release.py")
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
m.ROOT = root
hf = root / "hf"
export = root / "trained export"
mirror = root / "previous mirror"
mirror.mkdir()
pin_path = root / "tools/share" / m.MANIFEST
pin_path.parent.mkdir(parents=True)
shutil.copyfile(project / "tools/share" / m.LICENSE, pin_path.parent / m.LICENSE)
shutil.copyfile(project / "cost-policy.js", root / "cost-policy.js")
catalog = root / "VieNeu-TTS" / m.CATALOG
catalog.parent.mkdir(parents=True)
shutil.copyfile(project / "VieNeu-TTS" / m.CATALOG, catalog)
pin = json.loads((project / "tools/share" / m.MANIFEST).read_bytes())
blobs = {}
for repo in pin["repos"]:
    for item in repo["files"]:
        path = hf / "hub" / ("models--" + repo["repo"].replace("/", "--")) / "snapshots" / repo["revision"] / item["path"]
        path.parent.mkdir(parents=True, exist_ok=True)
        data = b"\x08" + item["path"].encode() + b" fixture for offline tests"
        path.write_bytes(data)
        blobs[item["path"]] = path
        item.update(size=len(data), sha256=m.digest(data))
pin_path.write_text(json.dumps(pin))
original = pin_path.read_bytes()
model = "onnx_update/vieneu_prefill.onnx"
replacement = export / model
replacement.parent.mkdir(parents=True)
replacement.write_bytes(b"\x08" + b"trained fixture" * 3)
def forbidden(*args, **kwargs):
    raise AssertionError("A real external process must never run")
m.subprocess.run = forbidden
def cli(*args):
    log = io.StringIO()
    with contextlib.redirect_stdout(log):
        m.main(["--hf-home", str(hf), *args])
    return log.getvalue()
def fail(part, *args):
    try:
        cli(*args)
    except ValueError as err:
        assert part.lower() in str(err).lower(), (part, str(err))
    else:
        raise AssertionError("Unexpected success: " + part)

class GitHub:
    def __init__(self):
        self.release = None
        self.actions = []
        self.problem = ""
    def __call__(self, *args):
        self.actions.append(args)
        assert "--clobber" not in args and "delete" not in args
        if args[:2] == ("release", "create"):
            assert "--draft" in args and args[args.index("-R")+1] == m.SLUG
            first = args.index("--notes-file") + 2
            assets = []
            for asset in map(Path, args[first:]):
                assert asset.is_file() and not asset.is_symlink()
                shutil.copyfile(asset, mirror / asset.name)
                assets.append(dict(name=asset.name, size=asset.stat().st_size,
                    digest="sha256:"+hashlib.sha256(asset.read_bytes()).hexdigest(), state="uploaded"))
            assert len(assets) == sum(len(r["files"]) for r in pin["repos"]) + 3
            self.release = dict(id=100, draft=True, tag_name=args[2], assets=assets)
            if self.problem == "extra":
                assets.append(dict(assets[0], name="unexpected"))
            elif self.problem == "digest":
                assets[2]["digest"] = None
            elif self.problem == "duplicate":
                assets[2] = assets[1]
            return ""
        assert args[0] == "api" and any(x.startswith("repos/"+m.SLUG+"/") for x in args)
        if "--paginate" in args:
            return json.dumps([[], [self.release] if self.release else []])
        if "/git/matching-refs/tags/" in args[-1]:
            return json.dumps([{"ref":"refs/tags/"+args[-1].split("/")[-1]}] if self.problem=="tag" else [])
        if "PATCH" in args:
            assert "draft=false" in args and "make_latest=false" in args and self.release["draft"]
            self.release["draft"] = False
            return ""
        assert "/releases/tags/" in args[-1]
        if self.problem == "live":
            self.release["assets"][0]["size"] += 1
        return json.dumps(self.release)
gh = GitHub()
m.gh = gh
source = ["--export", str(export)]
publish = source + ["--publish"]
`;

function scenario(name, body) {
    test(name, { skip: !python && "needs Python 3.9+", timeout: 30000 }, t => {
        const temp = fs.mkdtempSync(path.join(os.tmpdir(), "charlie-model-"));
        t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
        const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(GH_|GITHUB_|GIT_)/i.test(k)));
        const out = spawnSync(python, ["-IB", "-", path.resolve(__dirname, "..")], {
            cwd: temp, input: setup + body, encoding: "utf8", timeout: 25000,
            env: { ...env, HOME: temp, USERPROFILE: temp, TMPDIR: temp, TEMP: temp, TMP: temp },
        });
        assert.equal(out.status, 0, String(out.error || out.stderr || out.stdout));
    });
}

scenario("dry run hashes partial replacements and never writes a pin or contacts GitHub", `
assert "Dry run" in cli(*source)
assert cli(*source) == cli(*source,"--dry-run")
assert pin_path.read_bytes() == original and not gh.actions
replacement.write_bytes(blobs[model].read_bytes())
assert "No model" in cli(*publish)
assert pin_path.read_bytes() == original and not gh.actions
`);

scenario("the speaker encoder can be updated without replacing the other Turbo files", `
encoder = export / "speaker_encoder.onnx"
replacement.rename(encoder)
cli(*publish)
updated = json.loads(pin_path.read_bytes())
turbo, moss = updated["repos"]
assert turbo["githubOnly"] and turbo["revision"] != pin["repos"][0]["revision"]
assert updated["release"]["tag"] == "vieneu-model-" + turbo["revision"][:7] + "-" + moss["revision"][:7]
assert (mirror / m.asset(m.TURBO, encoder.name)).read_bytes() == encoder.read_bytes()
for before, after in zip(pin["repos"][0]["files"], turbo["files"]):
    if before["path"] != encoder.name:
        assert before == after
`);

scenario("verified new release preserves inference paths, supports exact retry and chained exports", `
assert "Verified release" in cli(*publish)
candidate = json.loads(pin_path.read_bytes())
assert candidate["release"]["tag"] == m.tag(candidate) != pin["release"]["tag"]
expected = chr(10).join([r["revision"] for r in candidate["repos"]] + [candidate["voices"]["sha256"]])
assert candidate["release"]["version"] == hashlib.sha256(expected.encode()).hexdigest()
pin_spec = importlib.util.spec_from_file_location("pin_cli", project / "tools/vieneu-pin.py")
pin_cli = importlib.util.module_from_spec(pin_spec)
pin_spec.loader.exec_module(pin_cli)
pin_cli.validate_managed_pin(candidate)
assert pin_cli.release_tag(candidate) == candidate["release"]["tag"]
assert pin_cli.sources(candidate["repos"][0], candidate["repos"][0]["files"][0], mirror.as_uri(), True) == [
    ("GitHub", mirror.as_uri() + "/" + candidate["repos"][0]["files"][0]["asset"])]
first, second = candidate["repos"]
assert second == pin["repos"][1] and first["githubOnly"]
assert first["upstreamRevision"] == pin["repos"][0]["revision"]
assert len(first["revision"]) == 40
assert (mirror / m.MANIFEST).read_bytes() == pin_path.read_bytes()
assert "MODIFIED" in (mirror / "NOTICE").read_text(encoding="utf-8")
for r in candidate["repos"]:
    for f in r["files"]:
        data = (mirror / f["asset"]).read_bytes()
        assert data == (replacement if f["path"]==model else blobs[f["path"]]).read_bytes()
        assert f["size"] == len(data) and f["sha256"] == m.digest(data)
pin_path.write_bytes(original)
gh.actions.clear()
cli(*publish)
assert all(c[0]=="api" and "PATCH" not in c for c in gh.actions)
assert json.loads(pin_path.read_bytes()) == candidate
replacement.unlink()
(export/"denoiser.onnx").write_bytes(b"\\x08" + b"another export" * 3)
follow = [*source, "--base-assets", str(mirror)]
assert "Dry run" in cli(*follow)
(mirror / m.asset(m.TURBO, model)).write_bytes(b"corrupted")
fail("Base file differs", *follow)
`);

scenario("the uploaded inventory must match exactly before promotion and before pin update", `
for error in ("extra", "digest", "duplicate", "live", "tag"):
    gh = GitHub()
    m.gh = gh
    gh.problem = error
    fail("tag already" if error=="tag" else "exact mirror", *publish)
    assert pin_path.read_bytes() == original
    if error!="live":
        assert not any("PATCH" in call for call in gh.actions)
    if error=="tag":
        assert not any("create" in call for call in gh.actions)
    if error=="extra":
        fail("release state", *publish)
        assert sum("create" in call for call in gh.actions)==1
`);

scenario("a catalog-only release validates embeddings and rolls the Turbo snapshot", `
data = json.loads(catalog.read_bytes())
data["presets"]["Test voice"] = dict(data["presets"]["Mỹ Duyên"])
data["meta"]["count"] = len(data["presets"])
catalog.write_text(json.dumps(data))
fail("pass --catalog", *publish)
assert not gh.actions
cli("--catalog", "--publish")
updated = json.loads(pin_path.read_bytes())
assert updated["voices"]["presets"] == len(data["presets"])
assert updated["voices"]["sha256"] == m.digest(catalog.read_bytes())
assert updated["voices"]["commit"] == pin["voices"]["commit"]
assert updated["repos"][0]["revision"] != pin["repos"][0]["revision"]
assert updated["repos"][0]["files"] == pin["repos"][0]["files"]
assert not (mirror / catalog.name).exists()
profile = next(line for line in (root/"cost-policy.js").read_text(encoding="utf-8").splitlines() if "const TRAINED_VOICE =" in line)
profile = json.loads(profile.split(" = ",1)[1][:-1])
assert profile["revision"]==updated["release"]["version"]
assert any(v["id"]=="Test voice" for v in profile["voices"])
assert "codes" not in json.dumps(profile) and "speaker_emb" not in json.dumps(profile)
data["presets"]["Test voice"]["speaker_emb"] = [1]
catalog.write_text(json.dumps(data))
fail("embedding", "--catalog")
catalog.write_bytes(b"x" * (2**20 + 1))
fail("1 MiB", "--catalog")
`);

scenario("unapproved exports, changed mirror bytes and path substitutions stop before release", `
raw = export / "training.wav"
raw.write_bytes(b"raw")
fail("Unexpected export path", *publish)
raw.unlink()
replacement.write_bytes(b"RIFF" + b"recording" * 8)
fail("Expected model data", *publish)
replacement.write_bytes(b"\\x08" + b"trained" * 3)
blobs["denoiser.onnx"].write_bytes(b"wrong")
fail("Base file differs", *publish)
pin["repos"][0]["files"][0]["asset"] = "../outside"
pin_path.write_text(json.dumps(pin))
fail("Unexpected asset", *publish)
assert not gh.actions and not (root / "outside").exists()
`);
