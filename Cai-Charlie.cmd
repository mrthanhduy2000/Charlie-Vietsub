@echo off
setlocal
set "DPD_SRC=%~dp0."
set "DPD_UNINSTALL="
if not exist "%DPD_SRC%\extension\manifest.json" (
    echo Hay giai nen toan bo goi Charlie Vietsub truoc khi cai.
    pause
    exit /b 1
)
powershell.exe -NoProfile -Command "$ErrorActionPreference='Stop'; $env:DPD_SRC=(Get-Item -LiteralPath $env:DPD_SRC).FullName; $p=Join-Path $env:DPD_SRC 'install-windows.ps1'; & ([scriptblock]::Create([IO.File]::ReadAllText($p))); if ($global:DPD_RESULT -ne 'ok') { exit 1 }"
if errorlevel 1 (
    pause
    exit /b 1
)
