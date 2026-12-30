# Cai (hoac cap nhat) tien ich "Dich Phu De & Long Tieng AI" va may chu giong VieNeu tren Windows.
#   irm https://raw.githubusercontent.com/mrthanhduy2000/Charlie-Vietsub/share/install-windows.ps1 | iex
# Chay lai bat cu luc nao de cap nhat: cai dat va khoa API trong trinh duyet duoc giu nguyen.
# Go bo:
#   $env:DPD_UNINSTALL='1'; irm https://raw.githubusercontent.com/mrthanhduy2000/Charlie-Vietsub/share/install-windows.ps1 | iex
#
# ASCII only on purpose: Windows PowerShell 5.1 reads a BOM-less script as ANSI. Everything sits in
# one script block that throws instead of calling exit, because `irm | iex` runs in the user's own
# window and exit would close it. Must stay Windows PowerShell 5.1 compatible (no ??, no ternary).
# The outcome is left in $global:DPD_RESULT ('ok' or the error) for the CI install test.
# Overrides, for testing only: DPD_SRC, DPD_REF (a branch, tag or commit of the share repo to
# download instead of share: the install test sets the commit under test), DPD_EXT_DIR,
# DPD_VIENEU_DIR, DPD_NO_AUTOSTART, DPD_NO_DESKTOP, DPD_NO_OPEN.
& {
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'   # the 5.1 progress bar makes downloads many times slower
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$global:DPD_RESULT = 'running'

$Repo = 'mrthanhduy2000/Charlie-Vietsub'
# The bundled Charlie runtime and its voice list are based on this upstream revision.
$VieNeuCommit = 'd350c63fceb0792d7b2db9a51d61cc040b1f8efa'
$ExtDir = if ($env:DPD_EXT_DIR) { $env:DPD_EXT_DIR } else { Join-Path $env:USERPROFILE 'DichPhuDe' }
$VnDir = if ($env:DPD_VIENEU_DIR) { $env:DPD_VIENEU_DIR } else { Join-Path $env:USERPROFILE 'VieNeu-TTS' }
$Port = 8000                                # the extension calls 127.0.0.1:8000 (cost-policy.js)
$Mark = '.dichphude-vieneu'
# A .cmd, not a .lnk: WScript.Shell rejects paths outside the ANSI code page (a Vietnamese user name)
$UpdCmd = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Cap nhat Dich Phu De.cmd'
# Never inherit paths through PowerShell's dynamic scope when run by irm | iex.
$tmp = $null
$stage = $null
$oldVnEnv = $env:VIENEU_DIR
# The pinned voice model lives inside the VieNeu folder; run-vieneu.pyw reads it offline only while
# this marker is there and every file it lists is whole (vieneu-pin.py writes it once every file
# is checked)
$PinMark = 'models\hf\.pinned-ok'

function Say($m) { Write-Host ''; Write-Host "==> $m" -ForegroundColor Cyan }

function Assert-Target($dir) {
    if ($dir -notmatch '^[a-zA-Z]:\\[^\\]+\\[^\\]' -or $dir -match '[*?\[\]]|[. \\]$|\\\.\.?\\' -or
        $dir.Substring(2).Contains(':') -or [IO.Path]::GetFullPath($dir) -ne $dir) {
        throw "Duong dan thu muc cai dat khong an toan: $dir"
    }
    if ($env:USERPROFILE.StartsWith($dir + '\', [StringComparison]::OrdinalIgnoreCase) -or
        $dir -in @($env:USERPROFILE, $env:SystemRoot, $env:ProgramFiles, $env:LOCALAPPDATA, $env:APPDATA,
            "$env:USERPROFILE\Downloads", [Environment]::GetFolderPath('MyDocuments'), [Environment]::GetFolderPath('Desktop'))) { throw "Hay chon thu muc con rieng: $dir" }
    $parent = $dir
    while ($parent -and $parent.Length -gt 3) {
        if ((Test-Path -LiteralPath $parent) -and ((Get-Item -Force -LiteralPath $parent).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw "Khong the cai qua lien ket: $parent"
        }
        $parent = [IO.Path]::GetDirectoryName($parent)
    }
}

function Test-CharlieExtension($dir) {
    try {
        if (Test-Path -LiteralPath "$dir\.git") { return $false }
        foreach ($name in @('manifest.json','popup.html','background.js','tools\dichphude-update.py','tools\vieneu-pin.py',
                            'tools\huong-dan-cai-dat.html','tools\vieneu-autostart.ps1')) {
            if (-not (Test-Path -LiteralPath "$dir\$name" -PathType Leaf)) { return $false }
        }
        if ((Get-Item -Force -LiteralPath $dir).Attributes -band [IO.FileAttributes]::ReparsePoint) { return $false }
        if (Get-ChildItem -LiteralPath $dir -Recurse -Force -Attributes ReparsePoint | Select-Object -First 1) { return $false }
        $manifest = Get-Content -LiteralPath "$dir\manifest.json" -Raw -Encoding UTF8 | ConvertFrom-Json
        return ($manifest.name -in @('Charlie Vietsub','Vietnamese Subtitle Translator (Coursera + YouTube)') -and
                $manifest.background.service_worker -eq 'background.js')
    } catch { return $false }
}

function Test-ManagedVoice {
    if ((Test-Path -LiteralPath "$VnDir\.git") -or -not (Test-Path -LiteralPath "$VnDir\$Mark" -PathType Leaf) -or
        (Get-Content -LiteralPath "$VnDir\$Mark" -Raw) -ne $VieNeuCommit -or
        -not (Test-Path -LiteralPath "$VnDir\apps\openai_speech.py" -PathType Leaf) -or
        -not (Test-Path -LiteralPath "$VnDir\pyproject.toml" -PathType Leaf)) { return $false }
    foreach ($file in @($Mark, '.dichphude-ext', 'models', 'models\hf', 'apps', 'src', '.venv', 'run-vieneu.pyw', 'dichphude-update.py', 'server.log')) {
        if ((Test-Path -LiteralPath "$VnDir\$file") -and ((Get-Item -Force -LiteralPath "$VnDir\$file").Attributes -band [IO.FileAttributes]::ReparsePoint)) { return $false }
    }
    if ((Test-Path -LiteralPath "$VnDir\.dichphude-ext") -and
        (Get-Content -LiteralPath "$VnDir\.dichphude-ext" -Raw -Encoding UTF8) -ne $ExtDir) { return $false }
    return $true
}

function Test-Shortcut {
    return ((Test-Path -LiteralPath $UpdCmd -PathType Leaf) -and
            -not ((Get-Item -Force -LiteralPath $UpdCmd).Attributes -band [IO.FileAttributes]::ReparsePoint) -and
            (Get-Content -LiteralPath $UpdCmd -Raw) -match 'raw\.githubusercontent\.com/mrthanhduy2000/(Charlie-Vietsub|vietnamese-subtitle-translator)/(main|share)/install-windows\.ps1')
}

function Assert-Archive($path, $voice) {
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $archive = [IO.Compression.ZipFile]::OpenRead($path)
    $seen = @{}
    try {
        foreach ($entry in $archive.Entries) {
            $name = $entry.FullName
            if ($name -match '[^a-zA-Z0-9_./-]|^/|//|(^|/)\.\.?(/|$)' -or $seen.ContainsKey($name) -or
                (($entry.ExternalAttributes -shr 16) -band 0xF000) -eq 0xA000) {
                throw 'Goi cai chua duong dan khong hop le hoac trung nhau.'
            }
            $seen[$name] = $true
            if ($voice -and $name -cnotin @('src/vieneu/_v3_turbo_engine/fp32_matrices.json',
                    'src/vieneu/_v3_turbo_engine/apple_arm64/_vieneu_shared.so') -and
                $name -cnotmatch '^(\.python-version|uv\.lock|pyproject\.toml|LICENSE|README_PYPI\.md|NOTICE|apps/[A-Za-z0-9_]+\.py|src/([A-Za-z0-9_]+/)+[A-Za-z0-9_]+\.py|src/vieneu/assets/voices_v3_turbo\.json)\z') {
                throw 'Goi giong Charlie chua tep khong hop le.'
            }
        }
    } finally { $archive.Dispose() }
}

# What answers on the port: 'vieneu', 'other' (with a name), or $null
function Test-Port {
    try {
        $h = Invoke-RestMethod -UseBasicParsing "http://127.0.0.1:$Port/health" -TimeoutSec 3
        if ($h.status -eq 'ok' -and $h.sample_rate) { return 'vieneu' }
    } catch {}
    $c = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($c) {
        $p = Get-CimInstance Win32_Process -Filter "ProcessId = $($c.OwningProcess)" -ErrorAction SilentlyContinue
        if ($p -and $p.CommandLine -match 'run-vieneu|apps\.openai_speech') { return 'vieneu' }
        $n = if ($p) { $p.Name } else { "PID $($c.OwningProcess)" }
        return "other:$n"
    }
    return $null
}

# The browser that shows the guide page: the default one when it is Chromium-based, else Chrome,
# Coc Coc, Brave, then Edge (always there on Windows 10/11). Firefox cannot run the extension.
function Get-ChromiumBrowser {
    $known = @('chrome.exe', 'msedge.exe', 'brave.exe', 'browser.exe', 'opera.exe', 'launcher.exe', 'vivaldi.exe', 'arc.exe')
    try {
        $prog = (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https\UserChoice' -ErrorAction Stop).ProgId
        $cmd = (Get-ItemProperty "Registry::HKEY_CLASSES_ROOT\$prog\shell\open\command" -ErrorAction Stop).'(default)'
        $exe = $null
        if ($cmd -match '^\s*"([^"]+)"') { $exe = $Matches[1] } elseif ($cmd -match '^\s*(\S+)') { $exe = $Matches[1] }
        if ($exe -and (Test-Path $exe) -and ($known -contains ([IO.Path]::GetFileName($exe).ToLower()))) { return $exe }
    } catch {}
    foreach ($n in @('chrome.exe', 'COCCOC', 'brave.exe', 'msedge.exe')) {
        if ($n -eq 'COCCOC') {
            foreach ($d in @($env:LOCALAPPDATA, $env:ProgramFiles, ${env:ProgramFiles(x86)})) {
                if ($d -and (Test-Path "$d\CocCoc\Browser\Application\browser.exe")) { return "$d\CocCoc\Browser\Application\browser.exe" }
            }
            continue
        }
        foreach ($root in @('HKCU:', 'HKLM:')) {
            try {
                $path = (Get-ItemProperty "$root\Software\Microsoft\Windows\CurrentVersion\App Paths\$n" -ErrorAction Stop).'(default)'
                if ($path -and (Test-Path $path)) { return $path }
            } catch {}
        }
    }
    return $null
}

function Invoke-Autostart($arg) {
    $env:VIENEU_DIR = $VnDir
    $a = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "$ExtDir\tools\vieneu-autostart.ps1")
    if ($arg) { $a += $arg }
    & "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" @a | Out-Host
    return $LASTEXITCODE
}

try {
    Assert-Target $ExtDir
    Assert-Target $VnDir
    if (($ExtDir + '\').StartsWith($VnDir + '\', [StringComparison]::OrdinalIgnoreCase) -or
        ($VnDir + '\').StartsWith($ExtDir + '\', [StringComparison]::OrdinalIgnoreCase)) {
        throw 'Thu muc giong va tien ich phai tach biet.'
    }
    $ownedExt = Test-CharlieExtension $ExtDir
    $ownedVoice = Test-ManagedVoice
    $runKey = Get-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name 'DichPhuDe VieNeu' -ErrorAction SilentlyContinue
    $foreignRun = $runKey -and $runKey.'DichPhuDe VieNeu' -ne ('"{0}\.venv\Scripts\pythonw.exe" "{0}\run-vieneu.pyw"' -f $VnDir)
    # ---- Uninstall ----
    if ($env:DPD_UNINSTALL) {
        Say 'Dang go Dich Phu De va VieNeu...'
        # Only a VieNeu this installer made: someone's own VieNeu is left running
        if ($ownedVoice -and $ownedExt -and -not $foreignRun) {
            if ((Invoke-Autostart '-Uninstall') -ne 0) { throw 'Khong dung duoc dich vu giong.' }
            Start-Sleep -Seconds 2
            Remove-Item -LiteralPath $VnDir -Recurse -Force
        } elseif (Test-Path -LiteralPath $VnDir) { Write-Host "  Giu nguyen thu muc giong khac: $VnDir" }
        if ($ownedExt) { Remove-Item -LiteralPath $ExtDir -Recurse -Force }
        if (Test-Shortcut) { Remove-Item -LiteralPath $UpdCmd -Force }
        Write-Host ''
        Write-Host ' DA GO XONG. Con mot buoc: o trang Tien ich cua trinh duyet (chrome://extensions,'
        Write-Host ' Edge: edge://extensions), bam "Xoa" tren the "Charlie Vietsub".'
        $global:DPD_RESULT = 'ok'
        return
    }

    $arch = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
    $withVoice = $arch -eq 'AMD64'
    $pinned = $false
    if (-not $withVoice) { Say 'May chip ARM: VieNeu chi chay tren may Intel/AMD 64-bit. Chi cai phan dich phu de.' }

    if ($withVoice -and $foreignRun -and -not $env:DPD_NO_AUTOSTART) { throw 'May da co dich vu giong o thu muc khac.' }
    $tmp = Join-Path ([IO.Path]::GetTempPath()) ('dpd-' + [Guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $tmp | Out-Null

    # 1. Source
    if ($env:DPD_SRC) { $src = $env:DPD_SRC }
    else {
        Say 'Dang tai ban moi nhat...'
        $ref = if ($env:DPD_REF) { $env:DPD_REF } else { 'refs/heads/share' }
        Invoke-WebRequest -UseBasicParsing "https://codeload.github.com/$Repo/zip/$ref" -OutFile "$tmp\share.zip"
        Assert-Archive "$tmp\share.zip" $false
        Expand-Archive -LiteralPath "$tmp\share.zip" -DestinationPath "$tmp\share"
        $src = (Get-ChildItem "$tmp\share" -Directory | Select-Object -First 1).FullName
    }
    if (-not (Test-CharlieExtension "$src\extension")) { throw 'Goi cai khong co du tep Charlie Vietsub.' }

    $payload = "$src\extension\tools"
    foreach ($dir in @("$src\vieneu", "$src\vieneu\runtime-v2")) {
        if ((Test-Path -LiteralPath $dir) -and ((Get-Item -LiteralPath $dir -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw 'Thu muc goi giong khong hop le.'
        }
    }
    if (Test-Path -LiteralPath "$src\vieneu\runtime-v2" -PathType Container) {
        $payload = "$src\vieneu\runtime-v2"
    } elseif (Test-Path -LiteralPath "$src\vieneu\vieneu-runtime.zip" -PathType Leaf) {
        $payload = "$src\vieneu"
    }
    # Validate the included runtime before modifying the installed extension or stopping the server.
    if ($withVoice) {
        if ((Test-Path -LiteralPath $VnDir) -and -not $ownedVoice) {
            throw "Thu muc $VnDir da co san nhung khong do bo cai nay tao. Bo cai khong ghi de no."
        }
        $runtime = "$payload\vieneu-runtime.zip"
        $sum = "$payload\vieneu-runtime.sha256"
        if (-not (Test-Path -LiteralPath $runtime -PathType Leaf) -or -not (Test-Path -LiteralPath $sum -PathType Leaf) -or
            ((Get-Item -LiteralPath $runtime -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) -or
            ((Get-Item -LiteralPath $sum -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw 'Bo cai thieu goi giong Charlie. Hay tai lai bo cai day du.'
        }
        $expected = (Get-Content -LiteralPath $sum -Raw).Trim()
        if ($expected -notmatch '^[0-9a-f]{64}$' -or (Get-FileHash -LiteralPath $runtime -Algorithm SHA256).Hash -ne $expected) {
            throw 'Goi giong Charlie bi loi. Hay tai lai bo cai day du.'
        }
        Assert-Archive $runtime $true
        Expand-Archive -LiteralPath $runtime -DestinationPath "$tmp\runtime"
        foreach ($f in @('.python-version', 'pyproject.toml', 'uv.lock', 'LICENSE', 'apps\openai_speech.py', 'apps\idle_worker.py',
                         'src\vieneu\_v3_turbo_engine\onnx_runtime_lite.py', 'src\vieneu\assets\voices_v3_turbo.json')) {
            if (-not (Test-Path -LiteralPath "$tmp\runtime\$f" -PathType Leaf) -or (Get-Item -LiteralPath "$tmp\runtime\$f").Length -eq 0) {
                throw "Bo cai thieu $f. Hay tai lai bo cai day du."
            }
        }
    }
    if ((Test-Path -LiteralPath $ExtDir) -and
       (((Get-Item -LiteralPath $ExtDir).Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        (Get-Item -LiteralPath $ExtDir).FullName -eq (Get-Item -LiteralPath "$src\extension").FullName)) {
        throw 'Chon thu muc cai tien ich rieng voi thu muc nguon.'
    }

    # Build the full replacement alongside the existing extension. Keep the original
    # available until all setup has succeeded and retain Chrome's original path.
    $update = $ownedExt
    if ((Test-Path -LiteralPath $ExtDir) -and -not $ownedExt -and (Get-ChildItem -LiteralPath $ExtDir -Force | Select-Object -First 1)) {
        throw "Thu muc $ExtDir khong phai ban cai Charlie. Bo cai khong ghi de no."
    }
    Say "Dang chep tien ich vao $ExtDir"
    $stage = Join-Path ([IO.Path]::GetDirectoryName($ExtDir)) ('.charlie-stage-' + [Guid]::NewGuid().ToString('N'))
    [IO.Directory]::CreateDirectory($stage) | Out-Null
    Copy-Item -LiteralPath "$src\extension" -Destination "$stage\current" -Recurse -Force
    if ($payload -ne "$src\extension\tools") {
        foreach ($file in @('vieneu-runtime.zip', 'vieneu-runtime.sha256', 'vieneu-model.json')) {
            $srcFile = Get-Item -LiteralPath "$payload\$file" -Force
            if ($srcFile.PSIsContainer -or ($srcFile.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Unsafe voice package' }
            Copy-Item -LiteralPath $srcFile.FullName -Destination "$stage\current\tools\$file" -Force
        }
    }
    if (Test-Path -LiteralPath $ExtDir) { [IO.Directory]::Move($ExtDir, "$stage\prior") }
    [IO.Directory]::Move("$stage\current", $ExtDir)
    $version = (Get-Content -LiteralPath "$ExtDir\manifest.json" -Raw -Encoding UTF8 | ConvertFrom-Json).version

    # 3. VieNeu
    if ($withVoice) {
        # A running server keeps its .pyd files locked, and uv sync would fail on them
        if ($ownedVoice -and -not $env:DPD_NO_AUTOSTART) {
            if ((Invoke-Autostart '-Stop') -ne 0) { throw 'Khong dung duoc dich vu giong.' }
            Start-Sleep -Seconds 2
        }
        $busy = if (-not $env:DPD_NO_AUTOSTART) { Test-Port }
        if ($busy -like 'other:*') {
            throw ("Cong $Port dang bi chuong trinh khac dung (" + $busy.Substring(6) + "). Tien ich can cong nay cho VieNeu: " +
                   'tat chuong trinh do (hoac bo no khoi tu khoi dong) roi chay lai bo cai.')
        }

        $uv = (Get-Command uv.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
        if (-not $uv) {
            foreach ($c in @("$env:USERPROFILE\.local\bin\uv.exe", "$env:USERPROFILE\.cargo\bin\uv.exe")) { if (Test-Path $c) { $uv = $c; break } }
        }
        if (-not $uv) {
            Say 'Dang cai uv (trinh quan ly Python, khong can quyen quan tri)...'
            # Verify the official uv 0.12.17 archive before extracting its temporary binary.
            Invoke-WebRequest -UseBasicParsing 'https://github.com/astral-sh/uv/releases/download/0.12.17/uv-x86_64-pc-windows-msvc.zip' -OutFile "$tmp\uv.zip"
            if ((Get-FileHash -LiteralPath "$tmp\uv.zip" -Algorithm SHA256).Hash -ne 'a252121d5b59398fcb137c6ea448176459a44010f33f67e0072305a637119ca7') {
                throw 'Goi uv sai ma kiem tra.'
            }
            Expand-Archive -LiteralPath "$tmp\uv.zip" -DestinationPath "$tmp\uv"
            $uv = "$tmp\uv\uv.exe"
        }

        # The base revision can stay the same across releases. Always refresh the bundled
        # code, keeping the virtual environment and any existing checked model files.
        Say 'Dang cai VieNeu toi uu tu goi Charlie Vietsub...'
        New-Item -ItemType Directory -Path $VnDir -Force | Out-Null
        Get-ChildItem -LiteralPath "$tmp\runtime" -Force | Copy-Item -Destination $VnDir -Recurse -Force
        Set-Content -LiteralPath "$VnDir\$Mark" -Value $VieNeuCommit -NoNewline

        Say 'Dang cai thu vien cho VieNeu (lan dau vai phut)...'
        Push-Location $VnDir
        try { & $uv sync --frozen --quiet; $code = $LASTEXITCODE } finally { Pop-Location }
        if ($code -ne 0) { throw 'uv sync khong thanh cong. Xem thong bao o tren.' }

        # onnxruntime needs the Microsoft Visual C++ runtime, absent on some fresh Windows installs.
        # 5.1 turns redirected native stderr into errors, and 'Stop' would make them fatal.
        $testOrt = {
            $ErrorActionPreference = 'Continue'
            & "$VnDir\.venv\Scripts\python.exe" -c "import onnxruntime" 2>$null
            $LASTEXITCODE
        }
        if ((& $testOrt) -ne 0) {
            Say 'Dang cai Microsoft Visual C++ Redistributable (Windows se hoi quyen, bam Yes)...'
            Invoke-WebRequest -UseBasicParsing 'https://aka.ms/vs/17/release/vc_redist.x64.exe' -OutFile "$tmp\vc_redist.x64.exe"
            # It runs elevated: only a file Microsoft signed (and nobody changed) gets that far
            $sig = Get-AuthenticodeSignature "$tmp\vc_redist.x64.exe"
            if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch 'O=Microsoft Corporation') {
                throw 'Tep cai Visual C++ tai ve khong co chu ky hop le cua Microsoft, nen khong chay. Cai tay tai https://aka.ms/vs/17/release/vc_redist.x64.exe roi chay lai bo cai.'
            }
            try { Start-Process "$tmp\vc_redist.x64.exe" -ArgumentList '/install', '/passive', '/norestart' -Verb RunAs -Wait } catch {}
            if ((& $testOrt) -ne 0) {
                throw 'Thieu Microsoft Visual C++ Redistributable. Cai tai https://aka.ms/vs/17/release/vc_redist.x64.exe roi chay lai bo cai.'
            }
        }

        # Only the stock online installer may continue without a verified pin.
        # Python prints everything on stdout. 'Continue' keeps 5.1
        # from turning a stray native stderr line into a fatal error. Write-Host, not Out-Host: the
        # install test captures it (6>&1) to see that a re-run downloads nothing.
        $pin = Get-Content -LiteralPath "$ExtDir\tools\vieneu-model.json" -Raw -Encoding UTF8 | ConvertFrom-Json
        $full = Test-Path -LiteralPath "$src\model-files" -PathType Container
        $requirePin = $full -or $pin.release.version -or ($pin.repos.githubOnly -contains $true)
        $previousModelUrl = $env:DPD_MODEL_URL
        $previousNoHf = $env:DPD_MODEL_NO_HF
        try {
            if ($full) { $env:DPD_MODEL_NO_HF = '1' }
            if ($full -and -not $previousModelUrl) {
                Say 'Dang kiem tra va cai mo hinh giong co san trong bo cai...'
                $env:DPD_MODEL_URL = & "$VnDir\.venv\Scripts\python.exe" -c 'import pathlib,sys; print(pathlib.Path(sys.argv[1]).resolve().as_uri())' "$src\model-files"
                if ($LASTEXITCODE -ne 0) { throw 'Khong doc duoc duong dan mo hinh trong bo cai.' }
            } else {
                Say 'Dang tai mo hinh giong da khoa phien ban (lan dau khoang 600 MB, cac lan sau chi kiem tra)...'
            }
            $pinCode = & {
                $ErrorActionPreference = 'Continue'
                & "$VnDir\.venv\Scripts\python.exe" "$ExtDir\tools\vieneu-pin.py" --install --vieneu $VnDir | ForEach-Object { Write-Host $_ }
                $LASTEXITCODE
            }
        } finally {
            $env:DPD_MODEL_URL = $previousModelUrl
            $env:DPD_MODEL_NO_HF = $previousNoHf
        }
        $pinned = Test-Path (Join-Path $VnDir $PinMark)
        if ($requirePin -and ($pinCode -ne 0 -or -not $pinned)) {
            throw 'Khong cai duoc dung mo hinh giong Charlie. Hay kiem tra bo cai va dung luong o dia roi thu lai.'
        }
        if ($pinCode -ne 0) {
            if ($pinned) { Say 'CANH BAO: chua tai duoc ban mo hinh giong moi. Giong van dung ban da khoa truoc do; bo tu cap nhat se thu lai sau.' }
            else { Say 'CANH BAO: chua tai duoc mo hinh giong. Giong van chay: VieNeu tu tai mo hinh tu Hugging Face khi khoi dong, va bo tu cap nhat se thu lai sau.' }
        }

        if (-not $env:DPD_NO_AUTOSTART) {
            Say 'Dang bat VieNeu tu chay moi khi dang nhap...'
            if ((Invoke-Autostart $null) -ne 0) { throw 'Khong bat duoc tu khoi dong VieNeu.' }
            if ($pinned) { Say 'Dang doi VieNeu san sang...' }
            else { Say 'Dang doi VieNeu san sang (VieNeu phai tu tai mo hinh giong, co the toi 10 phut)...' }
            $ok = $false
            for ($i = 1; $i -le 900; $i++) {
                if ((Test-Port) -eq 'vieneu') { try { Invoke-RestMethod -UseBasicParsing "http://127.0.0.1:$Port/health" -TimeoutSec 3 | Out-Null; $ok = $true; break } catch {} }
                if ($i % 30 -eq 0) { Write-Host "  ... $i giay" }
                Start-Sleep -Seconds 1
            }
            if (-not $ok) {
                Get-Content "$VnDir\server.log" -Tail 25 -ErrorAction SilentlyContinue | Out-Host
                throw "VieNeu chua phan hoi sau 15 phut. Nhat ky: $VnDir\server.log"
            }
            Say 'VieNeu da san sang.'
        }

        # Updates by themselves: the run-vieneu.pyw supervisor runs dichphude-update.py every 30 min;
        # it stages a new version and lays it over the extension while no browser that loaded it is open.
        [IO.File]::WriteAllText("$VnDir\.dichphude-ext", $ExtDir, (New-Object Text.UTF8Encoding $false))
        Copy-Item "$ExtDir\tools\dichphude-update.py" "$VnDir\dichphude-update.py" -Force
    }

    # 4. A desktop file that updates by running this installer again: only where nothing updates by
    # itself (no VieNeu, so no updater). Elsewhere one left by an older install goes.
    if ($withVoice) {
        if (Test-Shortcut) { Remove-Item -LiteralPath $UpdCmd -Force }
    } elseif (-not $env:DPD_NO_DESKTOP -and (-not (Test-Path -LiteralPath $UpdCmd) -or (Test-Shortcut))) {
        @('@echo off',
          "powershell -NoProfile -ExecutionPolicy Bypass -NoExit -Command `"irm https://raw.githubusercontent.com/$Repo/share/install-windows.ps1 | iex`"") |
            Set-Content -Path $UpdCmd -Encoding ASCII
    }

    # 5. The browser: a first install opens the step-by-step page (tools\huong-dan-cai-dat.html)
    $guide = "$ExtDir\tools\huong-dan-cai-dat.html"
    $noChromium = $false
    if (-not $env:DPD_NO_OPEN -and -not $update) {
        try { Set-Clipboard -Value $ExtDir } catch {}
        $browser = Get-ChromiumBrowser
        if ($browser) {
            try { Start-Process $browser "`"$guide`"" } catch { try { Start-Process $guide } catch {} }
        } else {
            $noChromium = $true
            try { Start-Process $guide } catch {}
        }
    }

    Write-Host ''
    Write-Host '=================================================================='
    if ($update) {
        Write-Host " DA CAP NHAT len ban $version. Thoat han trinh duyet roi mo lai la dung ban moi"
        Write-Host ' (hoac bam Tai lai tren the "Charlie Vietsub" o trang'
        Write-Host ' chrome://extensions). Dung go tien ich roi cai lai: se mat cai dat va khoa API.'
    } else {
        Write-Host " DA CAI ban $version. Con mot buoc lam bang tay trong trinh duyet: lam theo"
        Write-Host ' trang huong dan vua mo (neu chua thay, mo tep nay bang Chrome, Coc Coc, Edge, Brave...):'
        Write-Host "   $guide"
        Write-Host ' Tom tat: chrome://extensions (Edge: edge://extensions) > bat Che do danh cho nha'
        Write-Host " phat trien > Tai tien ich da giai nen > chon thu muc $ExtDir"
        if ($noChromium) {
            Write-Host ' May chua co trinh duyet nhan Chromium: cai Chrome (google.com/chrome) hoac'
            Write-Host ' Coc Coc (coccoc.com) roi mo tep huong dan o tren bang trinh duyet do.'
        }
    }
    if ($withVoice) {
        Write-Host ' Giong VieNeu tu chay moi khi bat may. Ban moi tu cai vao lan mo trinh duyet ke tiep.'
        if ($pinned) { Write-Host ' Mo hinh giong: ban da khoa, kiem tung tep, chay khong can mang.' }
        else { Write-Host ' Mo hinh giong: tam tai tu Hugging Face khi chay (bo tu cap nhat se thu khoa lai).' }
    }
    else { Write-Host ' Cap nhat ve sau: nhap dup "Cap nhat Dich Phu De" tren man hinh chinh.' }
    Write-Host '=================================================================='
    $global:DPD_RESULT = 'ok'
}
catch {
    Write-Host ''
    Write-Host "LOI: $($_.Exception.Message)" -ForegroundColor Red
    $global:DPD_RESULT = "LOI: $($_.Exception.Message)"
}
finally {
    $env:VIENEU_DIR = $oldVnEnv
    if ($stage -and (Test-Path -LiteralPath $stage)) {
        if ($global:DPD_RESULT -ne 'ok' -and (Test-Path -LiteralPath "$stage\prior")) {
            if (Test-Path -LiteralPath $ExtDir) { [IO.Directory]::Move($ExtDir, "$stage\failed") }
            [IO.Directory]::Move("$stage\prior", $ExtDir)
        }
        Remove-Item -LiteralPath $stage -Recurse -Force -ErrorAction SilentlyContinue
    }
    if ($tmp -and (Test-Path -LiteralPath $tmp)) { Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue }
}
}
