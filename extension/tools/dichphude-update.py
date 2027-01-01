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
VOICE_ASSETS = {PRESETS, "src/vieneu/_v3_turbo_engine/fp32_matrices.json",
                "src/vieneu/_v3_turbo_engine/apple_arm64/_vieneu_shared.so"}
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
    return name in VOICE_ASSETS or re.fullmatch(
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


# 3.3.9 rejects a different lock. Up through 3.4.2 clients also reject
# new model asset names and native modules before updating the updater.
# The share builder separates those payloads. An older client first receives
# the updater, then picks up the matching runtime at the same Charlie version.
EXPECTED_PAYLOAD = "1268096dd9bbdde97f63f3e09095ea2ea29428ec8505730470fd343a3531caba"
PAYLOAD = ("vieneu-runtime.zip", "vieneu-runtime.sha256", "vieneu-model.json")


def needs_payload(ext):
    if not EXPECTED_PAYLOAD:
        return False
    tools = Path(ext).resolve() / "tools"
    if linked(tools):
        raise ValueError("linked tools directory")
    digest = hashlib.sha256()
    for file in PAYLOAD:
        path = checked(tools, file)
        if not path.is_file():
            return True
        digest.update(path.read_bytes())
    return digest.hexdigest() != EXPECTED_PAYLOAD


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
                elif rel.startswith("vieneu/runtime-v2/") and rel.removeprefix("vieneu/runtime-v2/") in PAYLOAD:
                    target = "tools/" + rel.removeprefix("vieneu/runtime-v2/")
                elif rel.startswith("vieneu/") and rel[7:] in PAYLOAD:
                    target = "tools/" + rel[7:]
                elif rel.startswith("extension/"):
                    target = rel[len("extension/"):]
                    if not extension_file(target):
                        raise ValueError("unknown extension file: " + target)
                else:
                    continue
                dest = checked(new, target)
                if dest.exists():
                    raise ValueError("conflicting payload paths")
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_bytes(z.read(info))
        if manifest_version(new) != remote:
            log("share version mismatch; will retry")
            return False
        inspect_extension(new)
        if remote == manifest_version(ext_dir()) and needs_payload(new):
            raise ValueError("same-version voice package differs from installed updater")
        voice_changes(new, new / ".openai_speech.py", preview=True)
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
            ("R\xf3t L\u1eddi", "Charlie Vietsub", "Vietnamese Subtitle Translator (Coursera + YouTube)") or
            not re.fullmatch(r"[0-9]+(?:\.[0-9]+){1,3}", mf.get("version", ""))):
        raise ValueError("not a R\xf3t L\u1eddi extension")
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


# The interpreter running the installer/supervisor stays in place. A candidate
# lives at its final path from its first uv invocation (venvs are not relocatable).
ACTIVE = ".dpd-active.json"
SLOTS = ".dpd-voices"
SLOT_NAME = re.compile(r"v-[0-9a-f]{20}")
OWNER = ".charlie-slot.json"
FAILED = ".charlie-launch-failed"
IMPORTS = "from apps import openai_speech; import onnxruntime, numpy, soundfile, vieneu"


# Embedded in the managed updater. Never run an installed uv from PATH. Each
# archive and its SHA256 come from github.com/astral-sh/uv/releases/tag/0.12.17.
from pathlib import Path as _env_Path


def _env_target():
    import platform
    import sys
    machine = platform.machine().lower()
    if sys.platform == "darwin" and machine == "arm64":
        return ("uv-aarch64-apple-darwin.tar.gz",
                "85f00cbdc6dd3e97eba4c31b4d014375a9fdfe8f570023b84e5102fc3456896b")
    if sys.platform == "win32" and machine in ("amd64", "x86_64") and sys.maxsize > 2**32:
        return ("uv-x86_64-pc-windows-msvc.zip",
                "a252121d5b59398fcb137c6ea448176459a44010f33f67e0072305a637119ca7")
    # The opt-in Intel Mac installer overrides an ONNX version outside the lock.
    # Leave its existing interpreter intact rather than producing an unusable one.
    raise RuntimeError("automatic voice environment upgrade unsupported on this CPU")


def _env_download(name):
    import urllib.parse
    import urllib.request

    class ReleaseRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            parts = urllib.parse.urlsplit(newurl)
            if parts.scheme != "https" or parts.netloc not in (
                    "github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"):
                raise ValueError("unexpected uv download redirect")
            return super().redirect_request(req, fp, code, msg, headers, newurl)

    url = "https://github.com/astral-sh/uv/releases/download/0.12.17/" + name
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), ReleaseRedirect())
    with opener.open(url, timeout=90) as response:
        return response.read(32 * 1024 * 1024)


def _env_bootstrap(temp):
    import hashlib
    import io
    import tarfile
    import zipfile
    name, digest = _env_target()
    data = _env_download(name)
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError("uv archive SHA256 mismatch")
    # Read exactly one named executable. Archive paths never become local paths.
    if name.endswith(".zip"):
        binary = temp / "uv.exe"
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            payload = archive.read("uv.exe")
    else:
        binary = temp / "uv"
        with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as archive:
            entry = archive.getmember(name[:-7] + "/uv")
            if not entry.isfile():
                raise ValueError("missing uv executable")
            payload = archive.extractfile(entry).read()
    with binary.open("xb") as stream:
        stream.write(payload)
    binary.chmod(0o700)
    return binary


def _env_linked(path):
    import stat
    attrs = getattr(path.lstat(), "st_file_attributes", 0)
    return path.is_symlink() or bool(attrs & stat.FILE_ATTRIBUTE_REPARSE_POINT)


def _env_metadata(folder):
    import os
    import re
    import tomllib
    import urllib.parse

    if not folder.is_dir() or _env_linked(folder):
        raise ValueError("invalid voice environment slot")
    for name in (".venv", ".python", "uv.toml"):
        if os.path.lexists(folder / name):
            raise ValueError("voice environment slot already used")
    for name in (".python-version", "pyproject.toml", "uv.lock"):
        path = folder / name
        if not path.is_file() or _env_linked(path):
            raise ValueError("missing or linked environment metadata")
    version = (folder / ".python-version").read_text(encoding="ascii").strip()
    if not re.fullmatch(r"3\.1[1-9](?:\.[0-9]{1,3})?", version):
        raise ValueError("invalid Python version")
    with (folder / "pyproject.toml").open("rb") as stream:
        project = tomllib.load(stream)
    options = project.get("tool", {}).get("uv", {})
    registries = {"https://pypi.org/simple", "https://download.pytorch.org/whl/cu128"}
    if (project["project"]["name"] != "vieneu" or
            set(options) - {"index-strategy", "required-environments", "override-dependencies",
                            "default-groups", "index", "sources"} or
            any(x["url"] not in registries | {"https://abetlen.github.io/llama-cpp-python/whl/metal/"}
                for x in options.get("index", []))):
        raise ValueError("unexpected voice project configuration")
    # Only named registry requirements belong in this distribution. Never
    # honor a direct URL (including one with credentials) or a local source.
    for requirement in project["project"].get("dependencies", []) + options.get("override-dependencies", []):
        if "@" in requirement or "://" in requirement:
            raise ValueError("unexpected direct dependency")
    for sources in options.get("sources", {}).values():
        for source in sources if isinstance(sources, list) else [sources]:
            if set(source) - {"index", "marker"} or source.get("index") not in ("pypi", "pytorch"):
                raise ValueError("unsafe voice dependency source")
    with (folder / "uv.lock").open("rb") as stream:
        lock = tomllib.load(stream)
    root = False
    for package in lock["package"]:
        source = package["source"]
        if package["name"] == "vieneu" and source == {"editable": "."}:
            root = True
            continue
        if set(source) != {"registry"} or source["registry"] not in registries:
            raise ValueError("unapproved dependency registry")
        for artifact in package.get("wheels", []) + ([package["sdist"]] if "sdist" in package else []):
            url = urllib.parse.urlsplit(artifact["url"])
            if (url.scheme != "https" or url.netloc not in ("files.pythonhosted.org", "download-r2.pytorch.org")
                    or url.query or url.fragment or not re.fullmatch("sha256:[a-f0-9]{64}", artifact.get("hash", ""))):
                raise ValueError("unapproved dependency archive")
    if not root:
        raise ValueError("voice project absent from lock")
    return version


def _env_variables(folder, temp):
    import os
    # All user-specific state is temporary except for a managed Python download
    # required by a new interpreter pin. Never inherit UV_*, proxies or credentials.
    scratch = str(temp)
    env = dict(HOME=scratch, TMPDIR=scratch, TMP=scratch, TEMP=scratch, PATH="/usr/bin:/bin",
               UV_PROJECT_ENVIRONMENT=str(folder / ".venv"), UV_PYTHON_INSTALL_DIR=str(folder / ".python"),
               UV_PYTHON_BIN_DIR=scratch, UV_PYTHON_DOWNLOADS="automatic", UV_NO_PROGRESS="1",
               PYTHONUTF8="1", PYTHONNOUSERSITE="1")
    if os.name == "nt":
        import ctypes
        buf = ctypes.create_unicode_buffer(32768)
        if not ctypes.windll.kernel32.GetWindowsDirectoryW(buf, len(buf)):
            raise OSError("cannot determine Windows directory")
        env.update(SystemRoot=buf.value, WINDIR=buf.value, PATH=buf.value + "\\System32",
                   USERPROFILE=scratch, LOCALAPPDATA=scratch, APPDATA=scratch)
    return env


def sync_environment(folder: _env_Path) -> _env_Path:
    """Build only in the caller's fresh slot, never in the running updater's env."""
    import os
    import subprocess
    import sys
    import tempfile

    version = _env_metadata(folder)
    folder = folder.resolve(strict=True)
    interpreter = folder / (".venv/Scripts/python.exe" if os.name == "nt" else ".venv/bin/python")
    with tempfile.TemporaryDirectory(prefix=".bootstrap-", dir=folder) as tmp:
        temp = _env_Path(tmp)
        binary = _env_bootstrap(temp)
        args = [str(binary), "sync", "--frozen", "--no-dev", "--no-install-project",
                "--no-default-groups", "--no-config", "--no-cache", "--no-build",
                "--keyring-provider", "disabled", "--link-mode", "copy", "--quiet"]
        current = ".".join(map(str, sys.version_info[:3]))
        base = _env_Path(getattr(sys, "_base_executable", None) or sys.executable)
        if base.name.lower() == "pythonw.exe":
            base = base.with_name("python.exe")
        if (current == version or current.startswith(version + ".")) and base.is_absolute() and base.is_file():
            args += ["--python", str(base), "--no-python-downloads"]
        else:
            args += ["--python", version, "--managed-python"]
        result = subprocess.run(args, cwd=folder, env=_env_variables(folder, temp),
                                stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                timeout=1800, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        if result.returncode:
            raise RuntimeError("frozen voice dependency sync failed (%d)" % result.returncode)
    if (not interpreter.is_file() or _env_linked(interpreter.parent.parent)
            or _env_linked(interpreter.parent) or not os.access(interpreter, os.X_OK)):
        raise RuntimeError("missing isolated voice interpreter")
    return interpreter



def slot_root():
    base = Path(HERE).resolve()
    root = base / SLOTS
    if linked(root) or (root.exists() and not root.is_dir()):
        raise ValueError("invalid voice directory")
    return root


def selector():
    active = checked(Path(HERE).resolve(), ACTIVE)
    if not active.exists():
        return {}
    value = json.loads(active.read_bytes())
    if (not isinstance(value, dict) or not SLOT_NAME.fullmatch(str(value.get("name"))) or
            (value.get("previous") and not SLOT_NAME.fullmatch(str(value["previous"])))):
        raise ValueError("invalid voice selection")
    return value


def owned_slot(name):
    if not isinstance(name, str) or not SLOT_NAME.fullmatch(name):
        raise ValueError("invalid slot name")
    folder = slot_root() / name
    if linked(folder) or not folder.is_dir():
        raise ValueError("missing or linked slot")
    meta = json.loads(checked(folder, OWNER).read_bytes())
    if meta.get("name") != name or meta.get("owner") != "Charlie Vietsub":
        raise ValueError("unmanaged slot")
    return folder, meta


def clean_slots(selection):
    # Only garbage-collect sealed, owned directories. Give a still running
    # generation time to drain even across two releases on the same day.
    root = slot_root()
    if not root.exists():
        return
    protect = {selection.get("name"), selection.get("previous")}
    for entry in root.iterdir():
        if entry.name in protect or not SLOT_NAME.fullmatch(entry.name):
            continue
        try:
            folder, _ = owned_slot(entry.name)
            if time.time() - (folder / OWNER).stat().st_mtime > 86400:
                shutil.rmtree(folder)
        except (ValueError, OSError, TypeError, AttributeError):
            pass


def slot_python(folder, private):
    root = folder if private else Path(HERE).resolve()
    for path in (root / ".venv", root / (".venv/Scripts" if WINDOWS else ".venv/bin")):
        if linked(path):
            raise ValueError("linked environment directory")
    # macOS venv/bin/python itself is normally a symlink to the base Python.
    py = root / (".venv/Scripts/python.exe" if WINDOWS else ".venv/bin/python")
    if not py.is_file() or (WINDOWS and linked(py)):
        raise ValueError("missing voice interpreter")
    return py


def voice_env(folder):
    env = {k: v for k, v in os.environ.items()
           if not k.upper().startswith(("PYTHON", "HF_", "HUGGINGFACE_", "TRANSFORMERS_"))
           and k not in ("VIRTUAL_ENV", "VIENEU_ONNX_DIR")}
    env.update(HF_HOME=str(folder / "models/hf"), HF_HUB_OFFLINE="1",
               PYTHONPATH=os.pathsep.join((str(folder), str(folder / "src"))),
               PYTHONNOUSERSITE="1", PYTHONDONTWRITEBYTECODE="1", PYTHONIOENCODING="utf-8")
    return env


# No listening socket, playback, paid API, telemetry, user text or model download.
PROBE = r"""
from apps import openai_speech as api
import numpy as np
from pathlib import Path
import vieneu
if Path(vieneu.__file__).resolve().parent != (Path.cwd() / "src/vieneu").resolve():
    raise RuntimeError("wrong source")
eng = api.Engine(warmup=False)
chunks = eng.tts.infer_stream("Xin chao, Charlie.", apply_watermark=False)
samples = np.concatenate([np.asarray(a).ravel() for a in chunks if a is not None and len(a)])
if len(samples) < 2400 or not np.isfinite(samples).all() or np.max(np.abs(samples)) < 1e-5:
    raise RuntimeError("invalid audio")
print("CHARLIE_AUDIO_OK")
"""


def smoke_voice(folder, python):
    env = voice_env(folder)
    env.update(VIENEU_BACKEND="onnx", VIENEU_DEVICE="cpu", VIENEU_PRECISION="fp32",
               VIENEU_LAZY="0", VIENEU_MAX_STREAMS="1", VIENEU_SHARED_PREPACK="0")
    result = subprocess.run([str(python), "-sB", "-c", PROBE], env=env, cwd=folder,
                            capture_output=True, timeout=240, creationflags=NO_WINDOW)
    if result.returncode or b"CHARLIE_AUDIO_OK" not in result.stdout.splitlines():
        raise RuntimeError("candidate could not synthesize offline")


def slot_ready(folder, meta, pin, tool):
    try:
        required = DEPS | set(VOICE_MODULES) | {PRESETS, "src/vieneu/__init__.py", "src/vieneu/v3turbo.py"}
        if (os.path.lexists(folder / FAILED) or meta.get("ready") is not True or
                type(meta.get("private")) is not bool or
                not isinstance(meta.get("files"), dict) or not required.issubset(meta["files"])):
            return False
        slot_python(folder, meta["private"])
        for file in ("models", "models/hf", "models/hf/hub"):
            if linked(folder / file):
                return False
        if not tool.quick_ok(pin, folder / "models/hf"):
            return False
        for name, digest in meta["files"].items():
            if not (voice_file(name) or name in METADATA):
                return False
            if hashlib.sha256(checked(folder, name).read_bytes()).hexdigest() != digest:
                return False
        return True
    except (KeyError, OSError, ValueError, TypeError):
        return False


def next_voice(folder, files, pin, build, private, selection, tool, preview):
    previous = Path(HERE).resolve()
    if selection:
        try:
            last = slot_root() / selection["name"]
            if not os.path.lexists(last):
                raise FileNotFoundError(last)
            active, meta = owned_slot(selection["name"])
            if meta.get("build") == build and slot_ready(active, meta, pin, tool):
                return []
            # A broken shared interpreter also needs an isolated repair.
            if os.path.lexists(active / FAILED):
                private = True
            previous = active
        except FileNotFoundError:
            pass
    if preview:
        return []
    # A fresh unguessable slot prevents reusing an untrusted directory or
    # overwriting a running interpreter on Windows.
    root = slot_root()
    root.mkdir(mode=0o700, exist_ok=True)
    clean_slots(selection)
    name = "v-" + os.urandom(10).hex()
    slot = root / name
    slot.mkdir(mode=0o700)
    marker = {"owner": "Charlie Vietsub", "name": name, "build": build,
              "private": private, "ready": False}
    try:
        (slot / OWNER).write_bytes(json.dumps(marker).encode())
        for rel, data in files.items():
            dest = checked(slot, rel)
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(data)
        log("preparing a separate voice environment for " + manifest_version(folder))
        if private:
            sync_environment(slot)
        python = slot_python(slot, private)
        tool.prepare_models(pin, slot, previous)
        smoke_voice(slot, python)
        marker.update(ready=True, files={k: hashlib.sha256(v).hexdigest() for k, v in files.items()})
        replace_file(slot / OWNER, json.dumps(marker).encode(), 0o600)
        if not slot_ready(slot, marker, pin, tool):
            raise RuntimeError("candidate changed during validation")
        choice = dict(name=name, previous=selection.get("name"), build=build)
        return [(checked(Path(HERE).resolve(), ACTIVE), json.dumps(choice).encode())]
    except BaseException:
        # Never remove a live selection on timeout, validation failure or disk full.
        if not linked(slot):
            shutil.rmtree(slot, ignore_errors=True)
        raise


def launch_selected():
    """Called by the managed base server only, before importing any dependencies."""
    if not managed():
        return
    try:
        choice = selector()
        if not choice:
            return
        ext = ext_dir()
        inspect_extension(Path(ext))
        tool, _ = pin_tool(ext)
        pin = tool.validate_managed_pin(tool.load_pin(tool.find_pin()))
        slot, meta = owned_slot(choice["name"])
        if choice["build"] != meta["build"] or not slot_ready(slot, meta, pin, tool):
            raise RuntimeError("voice selection is incomplete")
        py = slot_python(slot, meta["private"])
        env = voice_env(slot)
        env.update(CHARLIE_VOICE_BASE=str(Path(HERE).resolve()), CHARLIE_VOICE_SLOT=slot.name)
        # execve cannot return after a Python import error. Probe dependencies
        # first and ask the next scheduled check to rebuild a damaged slot.
        try:
            check = subprocess.run([str(py), "-sB", "-c", IMPORTS], cwd=slot, env=env,
                                   stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                   stderr=subprocess.DEVNULL, creationflags=NO_WINDOW, timeout=90)
            if check.returncode:
                raise RuntimeError("voice environment failed import check")
        except (subprocess.TimeoutExpired, RuntimeError, OSError):
            replace_file(checked(slot, FAILED), b"imports", 0o600)
            raise
        cmd = [str(py), "-sB", "-m", "apps.openai_speech"]
        if WINDOWS:
            # Keep the original run-vieneu.pyw child attached to its supervisor.
            env["CHARLIE_VOICE_PARENT"] = str(os.getpid())
            code = subprocess.call(cmd, cwd=slot, env=env, creationflags=NO_WINDOW | 0x8000,
                                   stdin=subprocess.DEVNULL, stdout=sys.stdout or subprocess.DEVNULL,
                                   stderr=sys.stderr or subprocess.DEVNULL)
            if code == 0:
                raise SystemExit(0)
            replace_file(checked(slot, FAILED), b"startup", 0o600)
            raise RuntimeError("voice process exited with code %s" % code)
        original = os.getcwd()
        try:
            os.chdir(slot)
            os.execve(py, cmd, env)
        finally:
            os.chdir(original)
    except Exception as e:
        # Suppress a restart loop until recovery chooses another generation.
        if "choice" in locals() and choice:
            os.environ["CHARLIE_VOICE_SLOT"] = choice["name"]
        log("using base voice after launch check: %s" % e)


def voice_changes(ext, legacy=None, *, preview=False):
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
        plan = json.loads(pin.read_bytes())
        spec = plan["voices"]
        if (spec.get("path") != PRESETS or
                Path(HERE, OUR_MARK).read_text(encoding="utf-8-sig").strip() != spec["commit"]):
            raise ValueError("different VieNeu base; rerun the installer")
        sources, deps, files = {}, set(), {}
        private = False
        with archive.open("rb") as stream:
            checksum = hashlib.sha256()
            for block in iter(lambda: stream.read(1024 * 1024), b""):
                checksum.update(block)
            if checksum.hexdigest() != digest.read_text(encoding="ascii").strip():
                raise ValueError("voice package checksum mismatch")
            with zipfile.ZipFile(stream) as bundle:
                for name, info in members(bundle):
                    if name not in METADATA and not (voice_file(name) and info.file_size <= 2**20):
                        raise ValueError("unexpected voice package file: " + name)
                    checked(base, name)
                    files[name] = bundle.read(info)
                    if name in DEPS:
                        deps.add(name)
                        installed = checked(base, name)
                        if not installed.is_file() or not compatible(name, installed.read_bytes(), files[name]):
                            private = True
                    elif voice_file(name):
                        sources[name] = files[name]
        required = (*VOICE_MODULES, PRESETS, "src/vieneu/__init__.py", "src/vieneu/v3turbo.py")
        if deps != DEPS or any(not sources.get(name) for name in required):
            raise ValueError("incomplete voice package")
        data = sources[PRESETS]
        if (len(data) != spec["size"] or hashlib.sha256(data).hexdigest() != spec["sha256"] or
                len(json.loads(data)["presets"]) != spec["presets"]):
            raise ValueError("voice catalog differs from the pin")
        selection = selector()
        if private or selection or plan.get("repos"):
            if not plan.get("repos"):
                raise ValueError("missing release pin, cannot change dependencies")
            # Validate the installed helper, never execute a proposed helper from staging.
            tool, _ = pin_tool(ext_dir())
            if tool is None or not hasattr(tool, "validate_managed_pin"):
                if private or selection:
                    raise ValueError("missing managed voice helper")
            else:
                tool.validate_managed_pin(plan)
                hf = base / "models/hf"
                current = checked(base, PRESETS)
                custom = plan["release"].get("version") or any(r.get("githubOnly") for r in plan["repos"])
                trained = ((custom or (hf / ".pinned-ok").exists()) and not tool.marker_current(plan, hf))
                new_catalog = current.is_file() and current.read_bytes() != data
                api = checked(base, VOICE_MODULES[-1])
                # Only a server with the new entry point can dispatch to another slot.
                capable = api.is_file() and b"launch_selected" in api.read_bytes()
                source_change = any(not (base / n).exists() or (base / n).read_bytes() != v
                                    for n, v in sources.items())
                if private or selection or trained or new_catalog or (capable and source_change):
                    build = hashlib.sha256((checksum.hexdigest() + tool.pin_id(plan)).encode()).hexdigest()
                    changes = next_voice(folder, files, plan, build, private, selection, tool, preview)
                    if not capable and changes:
                        # Clients skipping the previous release may still have the
                        # old entrypoint. Install the dispatcher in the same journal.
                        entry = sources[VOICE_MODULES[-1]]
                        if b"launch_selected" not in entry:
                            raise ValueError("missing managed voice launcher")
                        compile(entry, VOICE_MODULES[-1], "exec")
                        changes.insert(0, (api, entry))
                    return changes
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
    if section == "voice" and (voice_file(name) or name in (ACTIVE, "run-vieneu.pyw", "dichphude-update.py")):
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
    activation = [changes.pop()] if changes and changes[-1][0].name == ACTIVE else []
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
    # A browser can reopen during a large model download. Keep the stage
    # until the next run instead of replacing files that are now in use.
    if activation and browser_running(str(ext)):
        pending = json.loads(activation[0][1])["name"]
        if pending != selector().get("name"):
            unused, _ = owned_slot(pending)
            shutil.rmtree(unused, ignore_errors=True)
        log("browser reopened before commit, retrying when closed")
        return
    install_changes(ext, changes + activation)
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
    missing = needs_payload(ext)
    if now or (missing and not os.path.isdir(STAGE)) or time.time() - state.get("checked", 0) > CHECK_EVERY_S:
        with fetch("https://raw.githubusercontent.com/%s/%s/extension/manifest.json" % (REPO, REF or "share"), 30) as r:
            remote = json.load(r)["version"]
        state["checked"] = time.time()
        save_state(state)
        best = max(vtuple(local), vtuple(manifest_version(STAGE)))
        if vtuple(remote) > best or (missing and remote == local and not os.path.isdir(STAGE)):
            stage(remote)
    if linked(Path(STAGE)):
        raise ValueError("linked stage directory")
    if os.path.isdir(STAGE):
        staged = vtuple(manifest_version(STAGE))
        if staged < vtuple(local) or (staged == vtuple(local) and not missing):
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
        if needs_payload(ext):
            return
        updates = voice_changes(ext)
        if updates:
            install_changes(Path(ext), updates)
            log("voice: updated %d files for the next server start" % len(updates))
    except Exception as e:
        log("voice: %s: %s" % (type(e).__name__, e))
        return
    if selector():
        # Only the selected slot is repaired. Its verified models never replace
        # the original working installation's refs, Python or weights.
        clean_slots(selector())
        return
    try:
        ensure_model(ext, load_state())
    except Exception as e:
        log("model: %s: %s" % (type(e).__name__, e))
    try:
        refresh_mac_service(ext)
    except Exception as e:
        log("service: %s: %s" % (type(e).__name__, e))


def acquire_update_lock(stream, wait):
    # A forced check can coincide with the sign-in check. Wait for the owner
    # instead of opening a second journal. Periodic jobs can defer immediately.
    deadline = time.monotonic() + (1800 if wait else 0)
    while True:
        try:
            if WINDOWS:
                import msvcrt
                stream.seek(0)
                msvcrt.locking(stream.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(stream, fcntl.LOCK_EX | fcntl.LOCK_NB)
            return True
        except (BlockingIOError, PermissionError):
            if time.monotonic() >= deadline:
                return False
            time.sleep(1)


def run():
    # A second updater must never interpret an active writer as an interrupted one.
    if not managed():
        return
    lock = checked(Path(HERE).resolve(), ".dpd-update.lock")
    with lock.open("a+b") as stream:
        if not acquire_update_lock(stream, "--now" in sys.argv):
            return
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
