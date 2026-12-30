# Background updater for a friend's install (put in place by install-mac.sh / install-windows.ps1 as
# <VieNeu>/dichphude-update.py, run with VieNeu's own Python: every 30 min by a LaunchAgent on macOS,
# by the run-vieneu.pyw supervisor on Windows).
#
# Every 6 hours it asks GitHub for the version; a newer one is downloaded into <VieNeu>/.dpd-staged.
# The staged copy goes over the extension folder only while no browser that loaded it is running (at
# sign-in, or after the user quits it): Chrome, Coc Coc, Edge, Brave, Opera, Vivaldi and Arc read an
# unpacked extension from disk when they start, so the next start runs the new version, and a
# running browser never mixes old and new files (a service worker, a content script and the options
# page from two versions at once). Which browsers hold it: the profiles whose Preferences name this
# folder (browser_running); a browser kept alive in the background with the extension (Edge's
# startup boost) holds the update back until it really exits. Not
# chrome.runtime.reload(): it does work while developer mode is ON (headless branded Chrome, a
# throwaway profile, 2 of 2 runs on 2026-10-11: still enabled, storage intact), but with developer
# mode OFF a reload brings the unpacked extension back DISABLED (unsupportedDeveloperExtension), and
# the earlier "blocked" result (2026-10-08) was such a profile. A friend may switch developer mode
# off after loading the extension, and a disabled extension looks broken; the restart path needs
# neither, and it keeps the user's settings and API key.
# The extension folder keeps its path (the browser keys settings to it); only its files change.
# Every run also keeps the pinned voice model current (<VieNeu>/models/hf, the extension's
# tools/vieneu-pin.py): a quick check (marker, every file at its pinned size, refs/main), and on any
# mismatch an install, which repairs the copy or withdraws its marker so the server starts online;
# a failed attempt is retried after 6 hours. Shared model caches are never removed.
# On macOS an install from before the size-checked start line gets its server plist rewritten once
# (read at the next login), so its server reads that copy only while it is whole.
#   python dichphude-update.py          normal run
#   python dichphude-update.py --now    ask GitHub now, whatever the 6-hour gap (tests)
# DPD_REF=<commit> reads that commit of the share repo instead of share (the install test).
# Standard library only, ASCII only (the Windows helpers' rule).
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import time
import unicodedata
import urllib.request
import zipfile

REPO = "mrthanhduy2000/Charlie-Vietsub"
REF = os.environ.get("DPD_REF", "refs/heads/share")
HERE = os.path.dirname(os.path.abspath(__file__))           # the VieNeu folder
STAGE = os.path.join(HERE, ".dpd-staged")
STATE = os.path.join(HERE, ".dpd-update.json")
LOG = os.path.join(HERE, "update.log")
CHECK_EVERY_S = 6 * 3600
MODEL_RETRY_S = 6 * 3600
WINDOWS = sys.platform == "win32"
NO_WINDOW = 0x08000000 if WINDOWS else 0
SERVICE_PLIST = os.path.expanduser("~/Library/LaunchAgents/com.damduy.vieneu.plist")
# What a current service plist runs: the start line that stats the files the marker lists
START_TOKEN = "pinned_ok"
OUR_MARK = ".dichphude-vieneu"              # the installer made this VieNeu folder
# Core modules are mandatory. New helpers in these same packages ship automatically.
PRESETS = "src/vieneu/assets/voices_v3_turbo.json"
DEPS = {"uv.lock", "pyproject.toml", ".python-version"}
METADATA = DEPS | {"LICENSE", "NOTICE", "README_PYPI.md"}
TOOLS = {"tools/" + n for n in (
    "vieneu-autostart.command", "vieneu-autostart.ps1", "vieneu-autostart.cmd",
    "vieneu-runner.pyw", "dichphude-update.py", "huong-dan-cai-dat.html",
    "vieneu-pin.py", "vieneu-model.json", "vieneu-runtime.zip", "vieneu-runtime.sha256")}
MAX_FILE = 16 * 1024 * 1024
MAX_TOTAL = 4 * MAX_FILE
VOICE_MODULES = ("src/vieneu/_v3_turbo_engine/onnx_runtime_lite.py",
                 "apps/idle_worker.py", "apps/openai_speech.py")
# Where VieNeu kept the model before the pinned copy (huggingface_hub's default cache)
OLD_CACHE = ["models--pnnbao-ump--VieNeu-TTS-v3-Turbo", "models--OpenMOSS-Team--MOSS-Audio-Tokenizer-Nano-ONNX"]


def log(msg):
    line = time.strftime("%Y-%m-%d %H:%M:%S ") + msg
    try:
        checked(Path(HERE).resolve(), "update.log")
        old = open(LOG, encoding="utf-8").read().splitlines()[-199:] if os.path.exists(LOG) else []
        with open(LOG, "w", encoding="utf-8") as f:
            f.write("\n".join(old + [line]) + "\n")
    except (OSError, ValueError):
        pass


def vtuple(v):
    return tuple(int(x) for x in str(v).split(".") if x.isdigit())


def manifest_version(folder):
    try:
        with open(os.path.join(folder, "manifest.json"), encoding="utf-8") as f:
            return json.load(f)["version"]
    except (OSError, ValueError, KeyError):
        return "0"


def linked(path):
    return path.is_symlink() or (os.path.lexists(path) and
        bool(getattr(path.lstat(), "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT))


def checked(root, name):
    # Caller supplies only allowlisted relative names. Reject junctions, even
    # when an intermediate path is a link to somewhere inside the same tree.
    path = root
    for part in name.split("/"):
        if part in ("", ".", "..") or not re.fullmatch(r"[A-Za-z0-9._-]+", part):
            raise ValueError("invalid file name")
        if re.fullmatch(r"(con|prn|aux|nul|com[0-9]|lpt[0-9])", part.split(".")[0], re.I):
            raise ValueError("reserved file name")
        if path.exists() and not path.is_dir():
            raise ValueError("invalid parent directory: " + name)
        path = path / part
        if linked(path):
            raise ValueError("linked update path: " + name)
    if path.exists() and (not path.is_file() or path.stat().st_nlink != 1 or path.stat().st_size > MAX_FILE):
        raise ValueError("unsafe update target: " + name)
    return path


def ext_dir():
    base = Path(HERE).resolve()
    raw = Path(checked(base, ".dichphude-ext").read_text(encoding="utf-8-sig").strip())
    folder = raw.resolve()
    if (not raw.is_absolute() or linked(raw) or not folder.is_dir() or
            folder in (base, Path.home().resolve()) or folder in base.parents or base in folder.parents or
            (folder / ".git").exists() or linked(folder / "tools")):
        raise ValueError("invalid managed extension directory")
    return str(folder)


# Chromium browsers a friend may load the unpacked extension in: a fragment of the user-data folder
# path (lower case, "/" separators) and the main process names (macOS executable, Windows image).
# Coc Coc on macOS: CocCoc.app, user data ~/Library/Application Support/CocCoc/Browser (seen
# 2026-10-16); on Windows it runs as browser.exe, as Yandex does.
BROWSERS = [
    ("Chrome", ["/google/chrome"], ["Google Chrome", "Google Chrome Beta", "Google Chrome Dev", "Google Chrome Canary"], ["chrome.exe"]),
    ("Coc Coc", ["/coccoc/"], ["CocCoc", "C\u1ed1c C\u1ed1c"], ["browser.exe"]),
    ("Edge", ["/microsoft edge", "/microsoft/edge"], ["Microsoft Edge", "Microsoft Edge Beta", "Microsoft Edge Dev", "Microsoft Edge Canary"], ["msedge.exe"]),
    ("Brave", ["/bravesoftware/"], ["Brave Browser", "Brave Browser Beta", "Brave Browser Nightly"], ["brave.exe"]),
    ("Opera", ["operasoftware", "/opera"], ["Opera", "Opera GX", "Opera Beta"], ["opera.exe"]),
    ("Vivaldi", ["/vivaldi"], ["Vivaldi"], ["vivaldi.exe"]),
    ("Arc", ["/arc/"], ["Arc"], ["arc.exe"]),
    ("Yandex", ["/yandex"], ["Yandex"], ["browser.exe"]),
    ("Chromium", ["/chromium"], ["Chromium"], ["chrome.exe"]),
]


def norm(s):
    return unicodedata.normalize("NFC", s).lower()      # macOS hands out decomposed names


def process_names():
    # Executable names of every running process, lower case: one call, not one per browser
    if WINDOWS:
        out = subprocess.run(["tasklist", "/FO", "CSV", "/NH"], capture_output=True, text=True,
                             errors="replace", creationflags=NO_WINDOW).stdout   # no console window
        return {norm(line.split('","')[0].strip('"')) for line in out.splitlines() if line.startswith('"')}
    out = subprocess.run(["ps", "-axo", "comm="], capture_output=True, text=True, errors="replace").stdout
    return {norm(os.path.basename(line.strip())) for line in out.splitlines() if line.strip()}


def data_roots():
    home = os.path.expanduser("~")
    if WINDOWS:
        roots = [os.environ.get("LOCALAPPDATA") or os.path.join(home, "AppData", "Local"),
                 os.environ.get("APPDATA") or os.path.join(home, "AppData", "Roaming")]
        # Arc keeps its user data inside its Store package
        pkgs = os.path.join(roots[0], "Packages")
        try:
            roots += [os.path.join(pkgs, d, "LocalCache", "Local") for d in os.listdir(pkgs) if d.lower().startswith("thebrowsercompany.arc")]
        except OSError:
            pass
        return roots
    return [os.path.join(home, "Library", "Application Support"), os.path.join(home, ".config")]


def user_data_dirs(depth=3):
    # Every Chromium user-data folder (it holds a "Local State" file), up to `depth` folders down
    found = []

    def walk(d, left):
        try:
            names = os.listdir(d)
        except OSError:
            return
        if "Local State" in names:
            found.append(d)
            return
        if left:
            for n in names:
                p = os.path.join(d, n)
                if not n.startswith(".") and os.path.isdir(p) and not os.path.islink(p):
                    walk(p, left - 1)
    for r in data_roots():
        walk(r, depth)
    return found


def holders(ext):
    # The user-data folders whose profiles have this extension folder loaded: Chromium records an
    # unpacked extension with its absolute path in the profile's (Secure) Preferences. On Windows the
    # case of a path may differ between the browser's record and ours.
    variants = {json.dumps(ext)[1:-1], json.dumps(ext, ensure_ascii=False)[1:-1]}
    variants |= {unicodedata.normalize("NFD", v) for v in variants}
    needles = {v.encode("utf-8") for v in variants}
    if WINDOWS:
        needles = {n.lower() for n in needles}
    out = []
    for d in user_data_dirs():
        try:
            profiles = [d] + [os.path.join(d, n) for n in os.listdir(d)]
        except OSError:
            continue
        hit = False
        for p in profiles:
            for name in ("Secure Preferences", "Preferences"):
                try:
                    with open(os.path.join(p, name), "rb") as f:
                        data = f.read()
                except OSError:
                    continue
                if WINDOWS:
                    data = data.lower()
                if any(n in data for n in needles):
                    hit = True
                    break
            if hit:
                break
        if hit:
            out.append(d)
    return out


def browser_running(ext):
    # True while a browser that has the extension loaded is open: only those count (an Edge kept
    # alive in the background must not hold back a Chrome user's update). No profile names the
    # folder: no browser reads it, the files can change. Held by a browser the table cannot place:
    # any known one counts.
    found = holders(ext)
    if not found:
        return False
    try:
        running = process_names()
    except OSError:
        return True                          # cannot tell: do not touch the files
    watch = []
    for _name, frags, mac, win in BROWSERS:
        if any(any(f in norm(d).replace("\\", "/") + "/" for f in frags) for d in found):
            watch += win if WINDOWS else mac
    if not watch:
        watch = [p for b in BROWSERS for p in (b[3] if WINDOWS else b[2])]
    return any(norm(p) in running for p in watch)


def fetch(url, timeout=60):
    req = urllib.request.Request(url, headers={"User-Agent": "dichphude-update"})
    return urllib.request.urlopen(req, timeout=timeout)


def extension_file(name):
    return name in TOOLS or name == "manifest.json" or re.fullmatch(
        r"(?:[A-Za-z0-9_-]+\.(?:js|html|css)|(?:icons|images)/[A-Za-z0-9_-]+\.(?:png|jpg|webp|svg))", name)


def voice_file(name):
    return name == PRESETS or re.fullmatch(
        r"(?:apps|src/(?:vieneu|vieneu_utils))/(?:[A-Za-z0-9_]+/)*[A-Za-z0-9_]+\.py", name)


def members(bundle):
    seen, total = set(), 0
    for info in bundle.infolist():
        name = info.filename
        total += info.file_size
        if (total > MAX_TOTAL or len(seen) >= 2048 or info.file_size > MAX_FILE or
                name.casefold() in seen or info.orig_filename != name or
                stat.S_IFMT(info.external_attr >> 16) not in (0, stat.S_IFREG, stat.S_IFDIR) or
                not re.fullmatch(r"[A-Za-z0-9._/-]+", name) or
                any(part in ("", ".", "..") or part.endswith(".") for part in name.rstrip("/").split("/"))):
            raise ValueError("unsafe archive member")
        seen.add(name.casefold())
        if not info.is_dir():
            yield name, info


def stage(remote):
    # Extract only actual release files. Never use archive paths as targets.
    with tempfile.TemporaryDirectory(prefix="dpd-", dir=HERE) as tmp:
        zpath = Path(tmp, "share.zip")
        with fetch("https://codeload.github.com/%s/zip/%s" % (REPO, REF or "refs/heads/share"), 300) as r, \
                open(zpath, "wb") as f:
            for block in iter(lambda: r.read(1024 * 1024), b""):
                if f.tell() + len(block) > MAX_TOTAL:
                    raise ValueError("share archive too large")
                f.write(block)
        new = Path(tmp, "extension")
        new.mkdir()
        with zipfile.ZipFile(zpath) as z:
            prefix = None
            for name, info in members(z):
                root, _, rel = name.partition("/")
                prefix = prefix or root
                if root != prefix:
                    raise ValueError("multiple share roots")
                if rel == "vieneu/openai_speech.py":
                    target = ".openai_speech.py"
                elif rel.startswith("extension/"):
                    target = rel[len("extension/"):]
                    if not extension_file(target):
                        raise ValueError("unknown extension file: " + target)
                else:
                    continue
                dest = checked(new, target)
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_bytes(z.read(info))
        if manifest_version(new) != remote:
            log("share version mismatch; will retry")
            return False
        inspect_extension(new)
        voice_changes(new, new / ".openai_speech.py")
        discard_stage()
        os.replace(new, STAGE)
        log("staged %s" % remote)
        return True


def managed():
    mark = Path(HERE, OUR_MARK)
    return (not linked(Path(HERE)) and not linked(mark) and mark.is_file()
            and mark.stat().st_nlink == 1 and not Path(HERE, ".git").exists())


def inspect_extension(folder):
    if linked(folder) or not folder.is_dir():
        raise ValueError("invalid extension folder")
    mf = json.loads(checked(folder, "manifest.json").read_bytes())
    if (mf.get("manifest_version") != 3 or mf.get("name") not in
            ("Charlie Vietsub", "Vietnamese Subtitle Translator (Coursera + YouTube)") or
            not re.fullmatch(r"[0-9]+(?:\.[0-9]+){1,3}", mf.get("version", ""))):
        raise ValueError("not a Charlie extension")
    required = ["background.js", "popup.html", "tools/dichphude-update.py"]
    for script in mf.get("content_scripts", []):
        required.extend(script.get("js", []))
        required.extend(script.get("css", []))
    for name in required:
        if not extension_file(name) or not checked(folder, name).stat().st_size:
            raise ValueError("incomplete extension")


def discard_stage():
    old = Path(STAGE)
    if os.path.lexists(old):
        if linked(old) or not old.is_dir() or not checked(old, "manifest.json").is_file():
            raise ValueError("unexpected staging path")
        for item in old.rglob("*"):
            name = item.relative_to(old).as_posix()
            if linked(item) or not (extension_file(name) or name in ("icons", "images", "tools", ".openai_speech.py")):
                raise ValueError("unrecognized staged content")
        shutil.rmtree(old)


def compatible(name, old, new):
    # Legacy upstream installs include extra examples and web entry points.
    # Compare dependency fields, not setuptools packaging or project metadata.
    if old.replace(b"\r\n", b"\n").strip() == new.replace(b"\r\n", b"\n").strip():
        return True
    if name != "pyproject.toml" or sys.version_info < (3, 11):
        return False
    import tomllib
    def dependencies(data):
        config = tomllib.loads(data.decode("utf-8"))
        project = config.get("project", {})
        return (project.get("requires-python"), project.get("dependencies"),
                project.get("optional-dependencies"), config.get("dependency-groups"),
                config.get("build-system"), config.get("tool", {}).get("uv"))
    return dependencies(old) == dependencies(new)


def voice_changes(ext, legacy=None):
    if not managed():
        return []
    base = Path(HERE).resolve()
    folder = Path(ext).resolve()
    archive = checked(folder, "tools/vieneu-runtime.zip")
    digest = checked(folder, "tools/vieneu-runtime.sha256")
    if not archive.exists() and not digest.exists():
        if not legacy:
            return []
        patch = checked(folder, ".openai_speech.py")
        if not patch.is_file() or not patch.stat().st_size:
            raise ValueError("missing legacy speech server")
        sources = {VOICE_MODULES[-1]: patch.read_bytes()}
    else:
        pin = checked(folder, "tools/vieneu-model.json")
        if not all(p.is_file() for p in (archive, digest, pin)):
            raise ValueError("incomplete voice package")
        spec = json.loads(pin.read_bytes())["voices"]
        if (spec.get("path") != PRESETS or
                Path(HERE, OUR_MARK).read_text(encoding="utf-8-sig").strip() != spec["commit"]):
            raise ValueError("different VieNeu base; rerun the installer")
        sources, deps = {}, set()
        with archive.open("rb") as stream:
            checksum = hashlib.sha256()
            for block in iter(lambda: stream.read(1024 * 1024), b""):
                checksum.update(block)
            if checksum.hexdigest() != digest.read_text(encoding="ascii").strip():
                raise ValueError("voice package checksum mismatch")
            with zipfile.ZipFile(stream) as bundle:
                for name, info in members(bundle):
                    if name in DEPS:
                        deps.add(name)
                        installed = checked(base, name)
                        if not installed.is_file() or not compatible(name, installed.read_bytes(), bundle.read(info)):
                            raise ValueError(name + " changed; rerun the installer to update dependencies")
                    elif voice_file(name) and info.file_size <= 2**20:
                        sources[name] = bundle.read(info)
                    elif name not in METADATA:
                        raise ValueError("unexpected voice package file: " + name)
        required = (*VOICE_MODULES, PRESETS, "src/vieneu/__init__.py", "src/vieneu/v3turbo.py")
        if deps != DEPS or any(not sources.get(name) for name in required):
            raise ValueError("incomplete voice package")
        data = sources[PRESETS]
        if (len(data) != spec["size"] or hashlib.sha256(data).hexdigest() != spec["sha256"] or
                len(json.loads(data)["presets"]) != spec["presets"]):
            raise ValueError("voice catalog differs from the pin")
    changes = []
    # Render and worker dependencies first, server entry point last.
    for name in sorted(sources, key=lambda n: (n == VOICE_MODULES[-1], n.startswith("apps/"), n)):
        data = sources[name]
        dest = checked(base, name)
        if not dest.exists() or dest.read_bytes() != data:
            if name.endswith(".py"):
                compile(data, name, "exec")
            changes.append((dest, data))
    return changes


def replace_file(path, data, mode):
    if data is None:
        path.unlink(missing_ok=True)
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = tempfile.NamedTemporaryFile(dir=path.parent, delete=False)
    try:
        with tmp:
            tmp.write(data)
        os.chmod(tmp.name, mode)
        os.replace(tmp.name, path)
    finally:
        Path(tmp.name).unlink(missing_ok=True)


def target(ext, section, name):
    if section == "voice" and (voice_file(name) or name in ("run-vieneu.pyw", "dichphude-update.py")):
        return checked(Path(HERE).resolve(), name)
    if section == "ext" and extension_file(name):
        return checked(ext, name)
    raise ValueError("unexpected update target")


def recover(ext):
    # A journal left by a power loss is replayed before fetching another share.
    journal = checked(Path(HERE).resolve(), ".dpd-rollback.zip")
    if not journal.exists():
        return
    pending = []
    with zipfile.ZipFile(journal) as z:
        if z.comment != str(ext).encode("utf-8"):
            raise ValueError("extension moved since update; preserve recovery journal")
        for key, info in members(z):
            section, _, name = key.partition("/")
            dest = target(ext, section, name)
            mode = int(info.comment)
            if not -1 <= mode <= 0o777:
                raise ValueError("invalid rollback entry")
            pending.append((dest, z.read(info) if mode >= 0 else None, mode))
    for entry in reversed(pending):
        replace_file(*entry)
    journal.unlink()
    log("restored the previous version after an interrupted update")


def install_changes(ext, changes):
    # Prepare the complete rollback data BEFORE replacing any live file.
    # Only the final unlink commits the transaction.
    if not changes:
        return
    base = Path(HERE).resolve()
    journal = checked(base, ".dpd-rollback.zip")
    if journal.exists():
        raise ValueError("pending recovery")
    with tempfile.TemporaryDirectory(dir=base) as tmp:
        saved = Path(tmp, "backup.zip")
        with zipfile.ZipFile(saved, "x") as z:
            z.comment = str(ext).encode("utf-8")
            for dest, _ in changes:
                section = "voice" if base in dest.parents else "ext"
                name = dest.relative_to(base if section == "voice" else ext).as_posix()
                if target(ext, section, name) != dest:
                    raise ValueError("invalid update destination")
                record = zipfile.ZipInfo(section + "/" + name)
                mode = -1 if not dest.exists() else dest.stat().st_mode & 0o777
                record.comment = str(mode).encode("ascii")
                z.writestr(record, dest.read_bytes() if mode >= 0 else b"")
        if saved.stat().st_size > MAX_FILE:
            raise ValueError("update rollback size limit exceeded")
        os.chmod(saved, 0o600)
        os.replace(saved, journal)
    try:
        for dest, data in changes:
            mode = dest.stat().st_mode & 0o777 if dest.exists() else 0o644
            replace_file(dest, data, mode | 0o100 if dest.suffix == ".command" else mode)
        journal.unlink()
    except Exception:
        recover(ext)
        raise


def apply(ext):
    if not managed():
        return
    ext = Path(ext).resolve()
    if ext != Path(ext_dir()):
        raise ValueError("wrong extension destination")
    stage_root = Path(STAGE)
    inspect_extension(ext)
    inspect_extension(stage_root)
    changes = voice_changes(stage_root, stage_root / ".openai_speech.py")
    seen = set()
    for src in stage_root.rglob("*"):
        name = src.relative_to(stage_root).as_posix()
        if linked(src):
            raise ValueError("linked staged file")
        if src.is_dir() or name == ".openai_speech.py":
            continue
        if not extension_file(name) or name.casefold() in seen:
            raise ValueError("unexpected staged file: " + name)
        seen.add(name.casefold())
        data = checked(stage_root, name).read_bytes()
        dest = checked(ext, name)
        if not dest.exists() or dest.read_bytes() != data:
            changes.append((dest, data))
    # Remove obsolete extension assets only. Do not sweep personal files,
    # settings, unrelated directories or any part of a user's Python project.
    old_manifest = json.dumps(json.loads((ext / "manifest.json").read_bytes()))
    for folder in (ext, ext / "icons", ext / "images"):
        if linked(folder):
            raise ValueError("linked extension directory")
        if folder.is_dir():
            for dest in folder.iterdir():
                name = dest.relative_to(ext).as_posix()
                if extension_file(name) and name.casefold() not in seen:
                    old = checked(ext, name)
                    # Before an inventory existed, only manifest references and
                    # empty placeholders are provably obsolete packaged assets.
                    if not old.stat().st_size or json.dumps(name) in old_manifest:
                        changes.append((old, None))
    for filename, local in (("dichphude-update.py", "dichphude-update.py"), ("vieneu-runner.pyw", "run-vieneu.pyw")):
        src = checked(stage_root, "tools/" + filename)
        dest = checked(Path(HERE).resolve(), local)
        if (WINDOWS or local.endswith(".py")) and src.is_file() and src.read_bytes() != (dest.read_bytes() if dest.exists() else None):
            compile(src.read_bytes(), filename, "exec")
            changes.append((dest, src.read_bytes()))
    install_changes(ext, changes)
    discard_stage()
    log("applied %s; the next browser and voice starts use it" % manifest_version(ext))


def save_state(state):
    path = checked(Path(HERE).resolve(), ".dpd-update.json")
    replace_file(path, json.dumps(state).encode("utf-8"), 0o600)


def pin_tool(ext):
    # The extension's own tools/vieneu-pin.py, which always matches the vieneu-model.json beside it
    path = str(checked(Path(ext).resolve(), "tools/vieneu-pin.py"))
    if not os.path.exists(path):
        return None, path                         # an extension from before the pinned model
    spec = importlib.util.spec_from_file_location("dpd_vieneu_pin", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod, path


def ensure_model(ext, state):
    tool, path = pin_tool(ext)
    pin_file = tool and tool.find_pin()
    if not pin_file:
        return
    pin = tool.load_pin(pin_file)
    hf = os.path.join(HERE, "models", "hf")
    if tool.quick_ok(pin, hf):
        return
    want = tool.pin_id(pin)
    if state.get("model_pin") == want and time.time() - state.get("model_tried", 0) < MODEL_RETRY_S:
        return                                    # this pin failed lately: wait before the next try
    state["model_pin"], state["model_tried"] = want, time.time()
    save_state(state)
    log("model: the pinned copy is damaged (a file missing or cut short): repairing it"
        if tool.marker_current(pin, hf) else "model: installing the pinned voice model")
    r = subprocess.run([sys.executable, path, "--install", "--vieneu", HERE], cwd=HERE, capture_output=True,
                       text=True, encoding="utf-8", errors="replace", timeout=3 * 3600, creationflags=NO_WINDOW)
    lines = [l.strip() for l in r.stdout.splitlines() if l.strip()]
    keep = [l for l in lines if l.startswith("LOI")][-2:] + lines[-1:]     # errors, then the summary
    log("model: exit %d: %s" % (r.returncode, " | ".join(keep)))
    if r.returncode in (0, 2):                    # done, or another install holds it: no 6-hour wait
        state["model_tried"] = 0
        save_state(state)


def refresh_mac_service(ext):
    # A macOS install from before the size-checked start line (python straight from its plist, or
    # the first marker-only line) would read a pinned copy that lost a file and crash in a loop.
    # Rewrite that plist once with the current start command; --write-only leaves the running server
    # alone (launchd reads it at the next login). Only our own service, and only with a helper that
    # knows --write-only: an older helper would ignore the flag and restart the server at every run.
    if sys.platform != "darwin":
        return
    try:
        with open(SERVICE_PLIST, encoding="utf-8") as f:
            text = f.read()
    except OSError:
        return
    if os.path.join(HERE, ".venv/bin/python") not in text or START_TOKEN in text:
        return
    helper = str(checked(Path(ext).resolve(), "tools/vieneu-autostart.command"))
    try:
        with open(helper, encoding="utf-8") as f:
            if "--write-only" not in f.read():
                return
    except OSError:
        return
    r = subprocess.run(["/bin/zsh", helper, "--write-only"], env=dict(os.environ, VIENEU_DIR=HERE),
                       capture_output=True, text=True, timeout=60)
    log("service: plist rewritten for the pinned model, used from the next login" if r.returncode == 0
        else "service: plist rewrite failed (%d): %s" % (r.returncode, (r.stdout + r.stderr).strip()[-200:]))


def load_state():
    try:
        with open(STATE, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def main():
    if not managed():
        return
    now = "--now" in sys.argv
    ext = ext_dir()
    recover(Path(ext))
    inspect_extension(Path(ext))
    local = manifest_version(ext)
    state = load_state()
    if now or time.time() - state.get("checked", 0) > CHECK_EVERY_S:
        with fetch("https://raw.githubusercontent.com/%s/%s/extension/manifest.json" % (REPO, REF or "share"), 30) as r:
            remote = json.load(r)["version"]
        state["checked"] = time.time()
        save_state(state)
        best = max(vtuple(local), vtuple(manifest_version(STAGE)))
        if vtuple(remote) > best:
            stage(remote)
    if linked(Path(STAGE)):
        raise ValueError("linked stage directory")
    if os.path.isdir(STAGE):
        if vtuple(manifest_version(STAGE)) <= vtuple(local):
            discard_stage()
        elif browser_running(ext):
            pass                                  # wait for the browser to close
        else:
            apply(ext)


def keep_model_current():
    # After main(), so a version just applied that moves the pin acts on it in the same run, and
    # apart from it, so a failed version check (GitHub down) does not skip it
    if not managed():
        return
    try:
        ext = ext_dir()
        recover(Path(ext))
        # Model-only helpers can run before a browser manifest is present.
        # A bundled runtime always belongs to an identifiable extension.
        if (Path(ext, "manifest.json").exists() or Path(ext, "tools/vieneu-runtime.zip").exists()):
            inspect_extension(Path(ext))
    except Exception as e:
        log("recovery: %s" % e)
        return
    # Older updaters copied only openai_speech.py and this updater. Complete
    # that migration on the next run, even offline or with no newer version.
    try:
        updates = voice_changes(ext)
        if updates:
            install_changes(Path(ext), updates)
            log("voice: updated %d files for the next server start" % len(updates))
    except Exception as e:
        log("voice: %s: %s" % (type(e).__name__, e))
        return
    try:
        ensure_model(ext, load_state())
    except Exception as e:
        log("model: %s: %s" % (type(e).__name__, e))
    try:
        refresh_mac_service(ext)
    except Exception as e:
        log("service: %s: %s" % (type(e).__name__, e))


def run():
    # A second updater must never interpret an active writer as an interrupted one.
    if not managed():
        return
    lock = checked(Path(HERE).resolve(), ".dpd-update.lock")
    with lock.open("a+b") as stream:
        if WINDOWS:
            import msvcrt
            stream.seek(0)
            msvcrt.locking(stream.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(stream, fcntl.LOCK_EX | fcntl.LOCK_NB)
        try:
            main()
        except Exception as e:                    # offline: try again next run
            log("error: %s: %s" % (type(e).__name__, e))
        keep_model_current()


if __name__ == "__main__":
    try:
        run()
    except (OSError, ValueError) as e:
        log("update: %s" % e)
