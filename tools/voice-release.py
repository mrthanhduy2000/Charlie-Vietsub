"""Prepare and validate the exact Git objects used by Charlie's main release workflow."""
import argparse
import hashlib
import zipfile
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
RELEASE_FILES = ("manifest.json", "package.json", "build-info.js", "options.html",
                 "popup.html", "version-history.js", "docs/changes")


def git(*args, cwd=ROOT, env=None):
    return subprocess.check_output(["git", *args], cwd=cwd, env=env, text=True).strip()


def version(value):
    if not re.fullmatch(r"\d+\.\d+\.\d+", value):
        raise ValueError("Expected a three-component Charlie version")
    return tuple(map(int, value.split(".")))


def head(name):
    return git("rev-parse", "--verify", name + "^{commit}")


def remote_heads():
    refs = ("main", "share", "share-staging")
    result = {}
    for line in git("ls-remote", "--heads", "origin", *refs).splitlines():
        sha, ref = line.split()
        result[ref.removeprefix("refs/heads/")] = sha
    if set(result) != set(refs):
        raise RuntimeError("Missing a required release branch")
    return result


def bridge_payload(folder):
    # 3.3.9 checks dependencies and 3.4.0-3.4.2 enforce the original asset
    # list before replacing their own updater. Keep incompatible payloads in
    # a path only the new updater reads on its second, same-version pass.
    tools = folder / "extension/tools"
    if not (tools / "vieneu-runtime.zip").exists():
        return
    with zipfile.ZipFile(tools / "vieneu-runtime.zip") as runtime:
        data = b"\0".join(runtime.read(name) for name in (".python-version", "pyproject.toml", "uv.lock"))
        native = any(name in runtime.namelist() for name in (
            "src/vieneu/_v3_turbo_engine/fp32_matrices.json",
            "src/vieneu/_v3_turbo_engine/apple_arm64/_vieneu_shared.so"))
    pin = (tools / "vieneu-model.json").read_bytes()
    encoder = any(item["path"] == "speaker_encoder.onnx"
                  for repo in json.loads(pin)["repos"] for item in repo["files"])
    dest = folder / "vieneu"
    if native or encoder:
        dest = dest / "runtime-v2"
    elif hashlib.sha256(data + b"\0" + pin).hexdigest() == "4b174b90b33ba69522d00bcb53bdd649c3c604a6db89e500288b2e2c6678b754":
        return
    dest.mkdir(parents=True, exist_ok=True)
    for name in ("vieneu-runtime.zip", "vieneu-runtime.sha256", "vieneu-model.json"):
        (tools / name).rename(dest / name)


def build_tree():
    """Index only generated files, with no mutation of the source index or tree."""
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp) / "share"
        subprocess.run(["node", "tools/publish-share.js", "--out", str(folder)], cwd=ROOT, check=True)
        bridge_payload(folder)
        env = dict(os.environ, GIT_DIR=git("rev-parse", "--absolute-git-dir"),
                   GIT_WORK_TREE=str(folder), GIT_INDEX_FILE=str(Path(tmp) / "bundle.index"))
        git("read-tree", "--empty", cwd=folder, env=env)
        git("add", "-f", "--", ".", cwd=folder, env=env)
        tree = git("write-tree", cwd=folder, env=env)
        value = json.loads((folder / "extension/manifest.json").read_bytes())["version"]
        return tree, value


def next_source():
    notes = ROOT / "docs/changes"
    notes.mkdir(parents=True, exist_ok=True)
    if not any(p.name.lower() != "readme.md" for p in notes.glob("*.md")):
        (notes / "integrated-voice.md").write_text(
            "# Cập nhật bộ giọng tích hợp của Charlie Vietsub\n"
            "- Đồng bộ bộ cài và mã xử lý giọng đọc với phiên bản đã kiểm thử.\n", encoding="utf-8")
    subprocess.run(["node", "tools/release-changes.js", "--apply"], cwd=ROOT, check=True)
    git("add", "-A", "--", *RELEASE_FILES)
    git("commit", "-m", "Release the integrated Charlie voice changes")
    return head("HEAD")


def tag_conflicts(current, source):
    # A prior job may have uploaded a release but failed before moving share.
    # Never move its tag or let a different source reuse its version.
    tag = "refs/tags/v" + current
    entries = {ref: sha for sha, ref in (line.split() for line in
               git("ls-remote", "--tags", "origin", tag, tag + "^{}").splitlines())}
    return entries.get(tag + "^{}", entries.get(tag, source)) != source


def prepare(revision, dry_run=False):
    source = head("HEAD")
    if source != revision or git("status", "--porcelain"):
        raise RuntimeError("Release requires the clean triggering checkout")
    refs = remote_heads()
    if source != refs["main"]:
        raise RuntimeError("A newer main commit superseded this release")
    live, last = refs["share"], refs["share-staging"]
    git("merge-base", "--is-ancestor", live, last)
    tree, current = build_tree()
    old = json.loads(git("show", live + ":extension/manifest.json"))["version"]
    if tree == git("rev-parse", live + "^{tree}"):
        return {"publish": "false", "source": source, "candidate": live, "version": current}
    if version(current) < version(old):
        raise RuntimeError("Source is older than the live share")
    while version(current) == version(old) or tag_conflicts(current, source):
        if dry_run:
            return {"publish": "true", "bump": "required", "source": source}
        source = next_source()
        tree, current = build_tree()
        if version(current) <= version(old):
            raise RuntimeError("Refusing an unversioned update")
    candidate = last
    if tree != git("rev-parse", last + "^{tree}"):
        candidate = git("commit-tree", tree, "-p", last, "-m",
                        f"Charlie Vietsub {current} from {source}")
    if not dry_run:
        # GITHUB_TOKEN does not trigger another push workflow. Test these SHAs directly.
        updates = [candidate + ":refs/heads/share-staging"]
        if source != revision:
            updates.append(source + ":refs/heads/main")
        if remote_heads() != refs:
            raise RuntimeError("Release branches moved during the build")
        git("push", "--atomic", "origin", *updates)
    return {"publish": "true", "source": source, "candidate": candidate, "version": current}


def validate(source, candidate):
    for sha in (source, candidate):
        if not re.fullmatch("[0-9a-f]{40}", sha):
            raise ValueError("Expected a commit id")
    refs = remote_heads()
    if refs["main"] != source or refs["share-staging"] != candidate or head("HEAD") != source:
        raise RuntimeError("The tested revisions have been superseded")
    git("merge-base", "--is-ancestor", refs["share"], candidate)
    tree, current = build_tree()
    if tree != git("rev-parse", candidate + "^{tree}"):
        raise RuntimeError("The build differs from the tested installer")
    return current


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("mode", choices=["prepare", "validate"])
    cli.add_argument("source")
    cli.add_argument("candidate", nargs="?")
    cli.add_argument("--dry-run", action="store_true")
    a = cli.parse_args()
    if a.mode == "prepare":
        result = prepare(a.source, a.dry_run)
        print(result)
        if not a.dry_run and "GITHUB_OUTPUT" in os.environ:
            with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as out:
                for k, v in result.items():
                    print(f"{k}={v}", file=out)
    else:
        print("Verified candidate for", validate(a.source, a.candidate))
