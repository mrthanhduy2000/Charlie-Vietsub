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
