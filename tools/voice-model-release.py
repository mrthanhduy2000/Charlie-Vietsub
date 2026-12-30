"""Publish a prepared Charlie ONNX export. No training inputs or Git operations.

Dry run by default. Put replacements under their pinned relative paths in an
otherwise empty directory. --base-assets accepts a flat, previously downloaded
release for developers whose local cache has not yet updated. --catalog opts in
to changes to VieNeu-TTS/src/vieneu/assets/voices_v3_turbo.json in this checkout.
"""
import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import re
import stat
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
SLUG = "mrthanhduy2000/Charlie-Vietsub"
TURBO = "pnnbao-ump/VieNeu-TTS-v3-Turbo"
MOSS = "OpenMOSS-Team/MOSS-Audio-Tokenizer-Nano-ONNX"
CATALOG = "src/vieneu/assets/voices_v3_turbo.json"
LICENSE = "LICENSE-Apache-2.0.txt"
MANIFEST = "vieneu-model.json"
_ENCODER = "speaker_encoder.onnx"
# A pin alone cannot authorize uploading a new path, even if accidentally edited.
APPROVED = {
    TURBO: {"config.json", "denoiser.onnx", "onnx_update/config.json",
            "onnx_update/tokenizer.json", "onnx_update/vieneu_acoustic_cached.onnx",
            "onnx_update/vieneu_backbone_shared.data", "onnx_update/vieneu_decode_step.onnx",
            "onnx_update/vieneu_prefill.onnx", "onnx_update/vieneu_v3_heads.npz", _ENCODER},
    MOSS: {"codec_browser_onnx_meta.json", "moss_audio_tokenizer_decode_full.onnx",
           "moss_audio_tokenizer_decode_shared.data", "moss_audio_tokenizer_decode_step.onnx",
           "moss_audio_tokenizer_encode.data", "moss_audio_tokenizer_encode.onnx"},
}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def unique(pairs):
    obj = dict(pairs)
    require(len(pairs) == len(obj), "Duplicate JSON key")
    return obj


def digest(data):
    return hashlib.sha256(data).hexdigest()


def identity(value):
    return digest(json.dumps(value, sort_keys=True, separators=(",", ":")).encode())


# Only the original upstream pair has two public inventories at the same
# revisions. Never publish a new asset over the original 15-file release.
_ORIGINAL_REVISIONS = ("61b85e3d937fbbacb387714180e8182823512523",
                       "ceff0d0749bfb3fa2d61149794ec6feef0d1e1ae")


def _original_pair(pin):
    return (tuple(r["revision"] for r in pin["repos"]) == _ORIGINAL_REVISIONS
            and not any(r.get("githubOnly") for r in pin["repos"]))


def tag(pin):
    base = "vieneu-model-" + "-".join(r["revision"][:7] for r in pin["repos"])
    if _original_pair(pin) and any(f["path"] == _ENCODER for f in pin["repos"][0]["files"]):
        return base + "-full"
    return base


def asset(repo, path):
    return repo.split("/")[-1] + "__" + path.replace("/", "__")


def checked_path(path, root):
    require(path.is_file() and not path.is_symlink() and path.resolve().is_relative_to(root.resolve()),
            "Expected a regular file inside the approved directory: " + str(path))
    return path


def catalog_file(root):
    return checked_path(root / "VieNeu-TTS" / CATALOG, root)


def catalog_info(root, original, opt_in):
    v = original["voices"]
    require(v["repo"] == "pnnbao97/VieNeu-TTS" and v["path"] == CATALOG and
            re.fullmatch("[0-9a-f]{40}", v["commit"]),
            "Unexpected catalog path or commit")
    path = catalog_file(root)
    require(path.stat().st_size <= 2 ** 20, "Voice catalog exceeds the managed runtime limit of 1 MiB")
    data = path.read_bytes()
    require(opt_in or (digest(data) == v["sha256"] and len(data) == v["size"]),
            "Catalog changed. Review it and pass --catalog explicitly")
    parsed = json.loads(data, object_pairs_hook=unique)
    voices = parsed["presets"]
    required = set(v["used"])
    # All voice IDs referenced by the extension must remain selectable.
    policy = (root / "cost-policy.js").read_text(encoding="utf-8")
    required.update(re.findall(r'\{\s*id:\s*"([^"]+)",\s*sps:', policy))
    require(isinstance(voices, dict) and voices and required <= voices.keys() and parsed["default_voice"] in voices and
            parsed["meta"]["count"] == len(voices), "Catalog missing voices or inconsistent count")
    names = set()
    for name, entry in voices.items():
        require(isinstance(entry, dict), "Expected an object for each voice")
        aliases = entry.get("aliases", [])
        require(isinstance(aliases, list), "Invalid voice aliases")
        for label in [name, *aliases]:
            require(isinstance(label, str) and label.strip() and label.isprintable() and
                    len(label) <= 128 and label not in names, "Invalid or duplicate voice name")
            names.add(label)
        embedding = entry["speaker_emb"]
        require(isinstance(embedding, list) and len(embedding) == 192 and
                all(type(x) in (float, int) and math.isfinite(x) for x in embedding),
                "Invalid speaker embedding: " + name)
        codes = entry["codes"]
        require(isinstance(codes, list) and codes and
                all(isinstance(row, list) and len(row) == 16 and
                    all(type(x) is int and 0 <= x < 1024 for x in row) for row in codes),
                "Invalid voice codes: " + name)
    return {**v, "size": len(data), "sha256": digest(data), "presets": len(voices)}


def browser_profile(root, pin, policy):
    # Publish labels and a cache generation only. Embeddings and codec
    # tokens belong solely in the pinned runtime catalog.
    catalog = json.loads(catalog_file(root).read_bytes())["presets"]
    original = set(re.findall(r'\{\s*id:\s*"([^"]+)",\s*sps:', policy))
    extra = []
    for name, entry in catalog.items():
        if name in original:
            continue
        region = entry.get("region")
        require(region in ("Nam", "Bắc", "Trung"), "Missing Vietnamese voice region: " + name)
        gender = {"female":"Nữ", "male":"Nam", "Nữ":"Nữ", "Nam":"Nam"}.get(entry.get("gender"), "Giọng mới")
        voice = dict(id=name, gender=gender, region=region, style="giọng đã huấn luyện", trained=True)
        if "sps" in entry:
            speed = entry["sps"]
            require(type(speed) in (int,float) and 3.5 <= speed <= 6.5, "Invalid speaking rate: " + name)
            voice["sps"] = speed
        extra.append(voice)
    profile = json.dumps(dict(revision=pin["release"]["version"], voices=extra), separators=(",", ":"))
    output, n = re.subn(r'^    const TRAINED_VOICE = .*;$',
                        lambda _: '    const TRAINED_VOICE = ' + profile + ';',
                        policy, flags=re.MULTILINE)
    require(n == 1, "Expected one browser voice profile")
    return output.encode()


def export_files(folder):
    files = {}
    if folder is None:
        return files
    require(folder.is_dir() and not folder.is_symlink(), "Expected an ONNX export directory")
    allowed = set.union(*APPROVED.values())
    for path in folder.rglob("*"):
        name = path.relative_to(folder).as_posix()
        require(not path.is_symlink(), "Symlinks are not accepted in exports")
        if name == ".DS_Store" or (name == "onnx_update" and path.is_dir()):
            continue
        require(name in allowed, "Unexpected export path: " + name)
        files[name] = checked_path(path, folder)
    require(files, "Empty export directory")
    return files


def validate_export(path, old_size):
    # Format checks catch accidental mixed exports. The existing runtime CI
    # still needs to run the actual graphs before promoting this release.
    with path.open("rb") as f:
        prefix = f.read(16)
    require(prefix and not prefix.startswith((b"RIFF", b"fLaC", b"OggS", b"ID3", b"version https:")),
            "Expected model data: " + path.name)
    if path.suffix == ".json":
        require(isinstance(json.loads(path.read_bytes(), object_pairs_hook=unique), dict),
                "Expected JSON object")
    elif path.suffix == ".data":
        require(path.stat().st_size == old_size, "External tensor layout changed: " + path.name)
    elif path.suffix == ".onnx":
        require(prefix.startswith(b"\x08") and len(prefix) == 16, "Expected ONNX model: " + path.name)
    elif path.suffix == ".npz":
        with zipfile.ZipFile(path) as z:
            expected = {"text_emb.npy", "audio_emb.npy", "xvec_w.npy", "xvec_b.npy",
                        "xvec_ln_w.npy", "xvec_ln_b.npy", "xvec_ln_eps.npy"}
            require(len(z.namelist()) == len(expected) and set(z.namelist()) == expected,
                    "Unexpected arrays in model archive")
            for name in expected:
                with z.open(name) as f:
                    require(f.read(6) == b"\x93NUMPY", "Expected a NumPy array")


def snapshot(source, dest=None):
    size, hasher = 0, hashlib.sha256()
    with source.open("rb") as reader:
        writer = dest.open("xb") if dest else None
        try:
            for chunk in iter(lambda: reader.read(1024 * 1024), b""):
                size += len(chunk)
                hasher.update(chunk)
                if writer:
                    writer.write(chunk)
        finally:
            if writer:
                writer.close()
    require(0 < size < 2 ** 31, "Invalid release asset size: " + source.name)
    return size, hasher.hexdigest()


def base_file(hf, base, repo, item):
    if base and (base / item["asset"]).exists():
        return checked_path(base / item["asset"], base)
    # HF snapshots normally link into the same repository's blobs directory.
    folder = hf / "hub" / ("models--" + repo["repo"].replace("/", "--"))
    path = folder / "snapshots" / repo["revision"] / item["path"]
    require(path.is_file() and path.resolve().is_relative_to(folder.resolve()),
            "Missing pinned file: " + item["asset"] + ". Supply the previous release via --base-assets")
    return path.resolve()


def prepare(root, args, stage, original):
    pin = json.loads(original, object_pairs_hook=unique)
    require(pin["license"] == "apache-2.0", "Unexpected model license")
    require(pin["release"]["repo"] == SLUG and pin["release"]["tag"] == tag(pin) and
            [r["repo"] for r in pin["repos"]] == list(APPROVED), "Unexpected release target, tag or repositories")
    files = export_files(args.export)
    catalog = catalog_info(root, pin, args.catalog)
    changed = []
    if catalog["sha256"] != pin["voices"]["sha256"]:
        changed.append(CATALOG)
    pin["voices"] = catalog
    for repo in pin["repos"]:
        name = repo["repo"]
        items = repo["files"]
        require(re.fullmatch("[a-f0-9]{40}", repo["revision"]) and
                type(repo.get("githubOnly", False)) is bool and
                re.fullmatch("[a-f0-9]{40}", repo.get("upstreamRevision", repo["revision"])) and
                len(items) == len(APPROVED[name]) and {x["path"] for x in items} == APPROVED[name],
                "Unexpected pinned inventory: " + name)
        modified = name == TURBO and CATALOG in changed
        for item in items:
            key = item["path"]
            require(item["asset"] == asset(name, key), "Unexpected asset name: " + key)
            export = files.get(key)
            src = export or base_file(args.hf_home, args.base_assets, repo, item)
            dest = stage / item["asset"]
            size, sha = snapshot(src, dest)
            if (size, sha) != (item["size"], item["sha256"]):
                require(export is not None, "Base file differs from pin: " + key)
                validate_export(dest, item["size"])
                changed.append(key)
                modified = True
                item.update(size=size, sha256=sha)
        if modified:
            repo.setdefault("upstreamRevision", repo["revision"])
            repo["githubOnly"] = True
            repo["revision"] = identity([name, items, catalog["sha256"] if name == TURBO else None])[:40]
    if not changed:
        return None, []
    new_tag = tag(pin)
    require(new_tag != pin["release"]["tag"], "Release tag collision")
    pin["note"] = "Charlie model. Modified ONNX snapshots use content revisions, not Hugging Face commits."
    # The running server can reproduce this from its own model receipt and
    # catalog, independently of a newer extension waiting to take effect.
    revision = "\n".join([r["revision"] for r in pin["repos"]] + [catalog["sha256"]])
    pin["release"] = dict(repo=SLUG, tag=new_tag, version=digest(revision.encode("ascii")),
                          note="Exact model assets on GitHub. The voice catalog ships with the runtime.")
    pin["localCopy"]["bytes"] = sum(f["size"] for r in pin["repos"] for f in r["files"])
    (stage / MANIFEST).write_bytes((json.dumps(pin, ensure_ascii=False, indent=2) + "\n").encode())
    license_file = checked_path(root / "tools/share" / LICENSE, root)
    snapshot(license_file, stage / LICENSE)
    notice = ["Charlie Vietsub • " + new_tag, "Apache License, Version 2.0. See " + LICENSE + ".",
              "Copyright remains with the original authors. See vieneu-model.json for exact hashes.",
              "VieNeu-TTS by pnnbao97 (https://github.com/pnnbao97/VieNeu-TTS).",
              "MOSS-Audio-Tokenizer by the OpenMOSS team."]
    for repo in pin["repos"]:
        original_rev = repo.get("upstreamRevision", repo["revision"])
        notice.append("https://huggingface.co/" + repo["repo"] + "/tree/" + original_rev)
        if repo.get("githubOnly"):
            notice.append("MODIFIED by Charlie Vietsub. Local snapshot " + repo["revision"] + ".")
    (stage / "NOTICE").write_bytes(("\n".join(notice) + "\n").encode())
    return pin, changed


def gh(*args):
    result = subprocess.run(["gh", *args], text=True, capture_output=True, check=True,
                            env={**os.environ, "GH_HOST": "github.com", "GH_PROMPT_DISABLED": "1"})
    return result.stdout


def matching_release(name):
    pages = json.loads(gh("api", "--paginate", "--slurp", f"repos/{SLUG}/releases?per_page=100"))
    matches = [r for page in pages for r in page if r["tag_name"] == name]
    require(len(matches) <= 1, "Multiple releases already use this tag")
    return matches[0] if matches else None


def verify_release(release, name, expected, draft):
    require(release["tag_name"] == name and release["draft"] is draft, "Unexpected release state")
    assets = release["assets"]
    found = {a["name"]: (a["size"], a.get("digest")) for a in assets if a.get("state") == "uploaded"}
    require(len(assets) == len(expected) and found == expected,
            "Release is not an exact mirror. Check every file, size and GitHub SHA-256 digest")


def publish(stage, pin):
    name = pin["release"]["tag"]
    files = sorted(stage.iterdir())
    expected = {}
    for path in files:
        size, sha = snapshot(path)
        expected[path.name] = (size, "sha256:" + sha)
    existing = matching_release(name)
    if existing:
        # A previously completed upload may be reused if a local write was interrupted.
        verify_release(existing, name, expected, False)
    else:
        refs = json.loads(gh("api", f"repos/{SLUG}/git/matching-refs/tags/{name}"))
        require(not any(r["ref"] == "refs/tags/" + name for r in refs), "Tag already exists")
        gh("release", "create", name, "-R", SLUG, "--draft", "--title", "Charlie VieNeu " + name,
           "--notes-file", str(stage / "NOTICE"), *(str(path) for path in files))
        draft = matching_release(name)
        require(draft is not None, "Uploaded draft not found")
        verify_release(draft, name, expected, True)
        gh("api", "-X", "PATCH", f"repos/{SLUG}/releases/{int(draft['id'])}",
           "-F", "draft=false", "-f", "make_latest=false")
    live = json.loads(gh("api", f"repos/{SLUG}/releases/tags/{name}"))
    verify_release(live, name, expected, False)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--export", type=Path, help="Directory of replacements, preserving pinned relative paths")
    parser.add_argument("--catalog", action="store_true", help="Include a reviewed edit to the bundled voice catalog")
    parser.add_argument("--hf-home", type=Path, default=Path.home() / "VieNeu-TTS/models/hf")
    parser.add_argument("--base-assets", type=Path, help="Flat assets of the previous published model")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--dry-run", action="store_true", help="Local verification only (default)")
    mode.add_argument("--publish", action="store_true", help="Publish a new release, verify it, then update the local pin")
    args = parser.parse_args(argv)
    if not (args.export or args.catalog):
        parser.error("supply --export DIR or --catalog")
    path = checked_path(ROOT / "tools/share" / MANIFEST, ROOT)
    original = path.read_bytes()
    with tempfile.TemporaryDirectory(prefix="charlie-model-") as tmp:
        stage = Path(tmp)
        pin, changes = prepare(ROOT, args, stage, original)
        if not changes:
            print("No model or voice changes. No release created.")
            return
        print("Release", pin["release"]["tag"], "for", SLUG)
        print("Changed", ", ".join(changes))
        print("Version", pin["release"]["version"], "bytes", pin["localCopy"]["bytes"])
        policy = checked_path(ROOT / "cost-policy.js", ROOT)
        before = policy.read_bytes()
        after = browser_profile(ROOT, pin, before.decode("utf-8"))
        if not args.publish:
            print("Dry run. No upload or pin change.")
            return
        publish(stage, pin)
        require(path.read_bytes() == original and digest(catalog_file(ROOT).read_bytes()) == pin["voices"]["sha256"],
                "Pin or catalog changed during publication. Local files left untouched")
        require(policy.read_bytes() == before, "Voice profile changed during publication")
        def save(dest, data):
            with tempfile.NamedTemporaryFile(dir=dest.parent, delete=False) as f:
                temp = Path(f.name)
                f.write(data)
            try:
                temp.chmod(stat.S_IMODE(dest.stat().st_mode))
                temp.replace(dest)
            finally:
                temp.unlink(missing_ok=True)
        save(policy, after)
        try:
            save(path, (stage / MANIFEST).read_bytes())
        except BaseException:
            save(policy, before)
            raise
        print("Verified release. Commit the pin, cost-policy.js and any catalog edit together.")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, TypeError, OverflowError, zipfile.BadZipFile, subprocess.CalledProcessError) as exc:
        raise SystemExit("Model release stopped: " + str(exc))
