const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");

const scripts = path.resolve(__dirname, "../tools/share");
const mac = path.join(scripts, "install-mac.sh");
const win = path.join(scripts, "install-windows.ps1");
const windows = process.platform === "win32";

test("both installers use checked uv archives and avoid shared-cache removal", () => {
    for (const p of [mac, win]) {
        const source = fs.readFileSync(p, "utf8");
        assert.match(source, /astral-sh\/uv\/releases\/download\/[0-9.]+\/uv-/);
        assert.match(source, /[a-f0-9]{64}/);
        assert.doesNotMatch(source, /astral\.sh\/uv\/install|models--pnnbao-ump--|models--OpenMOSS-Team/);
    }
});

test("Windows PowerShell accepts the installer, rejects unrelated folders and recognizes both extension names", { skip: !windows }, t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "charlie-guard-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    // Load only the pure guard functions. Never start the installer or use a real registry key.
    const code = String.raw`
        $ErrorActionPreference = 'Stop'
        $err = $tokens = $null
        $ast = [Management.Automation.Language.Parser]::ParseFile($env:TEST_INSTALL, [ref]$tokens, [ref]$err)
        if ($err) { throw ($err | Out-String) }
        $defs = $ast.FindAll({param($n) $n -is [Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -in @('Assert-Target','Test-CharlieExtension','Test-ManagedVoice')}, $true)
        foreach ($def in $defs) { . ([ScriptBlock]::Create($def.Extent.Text)) }
        $ExtDir = [IO.Path]::GetFullPath($env:TEST_ROOT)
        $VnDir = $ExtDir
        $Mark = '.dichphude-vieneu'
        $VieNeuCommit = 'a' * 40
        Assert-Target $ExtDir
        foreach ($target in @('C:\', $env:USERPROFILE, "$ExtDir\..\DichPhuDe")) {
            $rejected = $false
            try { Assert-Target $target } catch { $rejected = $true }
            if (-not $rejected) { throw 'unsafe target' }
        }
        New-Item -ItemType Directory -Path "$ExtDir\tools", "$ExtDir\apps" | Out-Null
        foreach ($file in @('background.js','popup.html','tools\dichphude-update.py','tools\vieneu-pin.py','tools\huong-dan-cai-dat.html','tools\vieneu-autostart.ps1','apps\openai_speech.py','pyproject.toml')) {
            [IO.File]::WriteAllText("$ExtDir\$file",'test')
        }
        foreach ($name in @('Other','Charlie Vietsub','Vietnamese Subtitle Translator (Coursera + YouTube)')) {
            [IO.File]::WriteAllText("$ExtDir\manifest.json",(@{ name=$name; background=@{service_worker='background.js'} } | ConvertTo-Json))
            if ((Test-CharlieExtension $ExtDir) -ne ($name -ne 'Other')) { throw 'wrong extension recognition' }
        }
        [IO.File]::WriteAllText("$VnDir\$Mark",'invalid')
        if (Test-ManagedVoice) { throw 'invalid marker' }
        [IO.File]::WriteAllText("$VnDir\$Mark",$VieNeuCommit)
        if (-not (Test-ManagedVoice)) { throw 'valid marker refused' }
    `;
    execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", code],
        { env: { ...process.env, TEST_INSTALL: win, TEST_ROOT: dir }, timeout: 30000 });
});

const noMacTools = windows || !fs.existsSync("/bin/bash") || !fs.existsSync("/usr/bin/zipinfo");
test("isolated installer preserves foreign data, restores a failed upgrade and migrates managed installs", { skip: noMacTools }, t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "charlie-guard-"));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const home = path.join(root, "home");
    const source = path.join(root, "package");
    const ext = path.join(home, "DichPhuDe");
    const voice = path.join(home, "VieNeu-TTS");
    const bin = path.join(root, "bin");
    const write = (p, s) => {
        fs.mkdirSync(path.dirname(p), { recursive: true });
        fs.writeFileSync(p, s, { mode: 0o755 });
    };
    const mock = (name, script) => write(path.join(bin, name), "#!/bin/bash\nset -eu\n" + script + "\n");
    // No system services, downloads, network calls or actual model installation.
    for (const cmd of ["curl", "launchctl", "lsof", "open", "pkill"]) mock(cmd, 'touch "$HOME/forbidden"; exit 31');
    mock("uname", 'if [[ "$1" == -s ]]; then echo Darwin; else echo arm64; fi');
    mock("uv", '[[ "$1" == sync && "$2" == --frozen ]]\n[[ "$FAIL_SYNC" == 0 ]] || exit 19\nmkdir -p .venv/bin\ncp "$HOME/fake-python" .venv/bin/python');
    write(path.join(home, "fake-python"), "#!/bin/bash\nexit 0\n");
    if (process.platform !== "darwin") {
        mock("ditto", 'unzip -q "$3" -d "$4"');
        mock("plutil", 'node -e \'const x=JSON.parse(require("fs").readFileSync(process.argv[2]));console.log(process.argv[1].split(".").reduce((o,k)=>o[k],x))\' "$2" "$6"');
    }
    const run = (args = [], extra = {}) => spawnSync("/bin/bash", [mac, ...args], { encoding: "utf8", timeout: 25000,
        env: { PATH: bin + ":" + process.env.PATH, HOME: home, TMPDIR: root, DPD_SRC: source, DPD_NO_OPEN: "1",
            DPD_NO_AUTOSTART: "1", DPD_NO_DESKTOP: "1", FAIL_SYNC: "0", ...extra } });
    const ok = r => assert.equal(r.status, 0, r.stderr + r.stdout);
    const manifest = name => JSON.stringify({ name, version: "3.3.8", background: { service_worker: "background.js" } });
    const file = path.join(ext, "manifest.json");
    const marker = path.join(voice, ".dichphude-vieneu");
    const cache = path.join(home, ".cache/huggingface/hub/models--pnnbao-ump--test/user-file");
    write(file, manifest("Foreign"));
    write(marker, "invalid");
    write(cache, "keep");
    ok(run(["--uninstall"]));
    assert.ok(fs.existsSync(marker) && fs.existsSync(file));
    assert.notEqual(run(["--uninstall"], { DPD_EXT_DIR: home }).status, 0);
    const link = path.join(root, "external");
    fs.symlinkSync(ext, link, "dir");
    assert.notEqual(run(["--uninstall"], { DPD_EXT_DIR: link }).status, 0);
    assert.ok(fs.existsSync(file));
    fs.rmSync(voice, { recursive: true });
    const src = path.join(source, "extension");
    for (const f of ["background.js","popup.html","tools/dichphude-update.py","tools/vieneu-pin.py","tools/huong-dan-cai-dat.html","tools/vieneu-autostart.command"]) write(path.join(src, f), "x");
    write(path.join(src, "manifest.json"), manifest("Charlie Vietsub"));
    execFileSync("python3", [path.resolve(scripts, "../charlie-bundle.py"), "runtime", path.join(src, "tools/vieneu-runtime.zip")]);
    assert.notEqual(run().status, 0);
    assert.equal(fs.readFileSync(file, "utf8"), manifest("Foreign"));
    fs.rmSync(ext, { recursive: true });
    ok(run());
    const old = manifest("Vietnamese Subtitle Translator (Coursera + YouTube)");
    write(file, old);
    assert.notEqual(run([], { FAIL_SYNC: "1" }).status, 0);
    assert.equal(fs.readFileSync(file, "utf8"), old);
    ok(run());
    assert.equal(fs.readFileSync(file, "utf8"), manifest("Charlie Vietsub"));
    ok(run());
    ok(run(["--uninstall"]));
    assert.ok(!fs.existsSync(ext) && !fs.existsSync(voice));
    assert.ok(fs.existsSync(cache));
    assert.ok(!fs.existsSync(path.join(home, "forbidden")));
});
