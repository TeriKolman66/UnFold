$ErrorActionPreference = 'Stop'
$projectRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
Push-Location -LiteralPath $projectRoot
try {
    $venvPython = Join-Path $projectRoot '.venv-telegram/Scripts/python.exe'
    if (-not (Test-Path -LiteralPath $venvPython)) {
        py -3 -m venv .venv-telegram
        if ($LASTEXITCODE -ne 0) { throw 'Could not create Telegram worker build environment.' }
    }
    & $venvPython -m pip install --requirement scripts/telegram-worker-requirements.txt
    if ($LASTEXITCODE -ne 0) { throw 'Could not install Telegram worker build dependencies.' }
    & $venvPython -m PyInstaller --noconfirm --clean --onedir --name unfold-telegram --distpath src-tauri/telegram-worker --workpath src-tauri/target/pyinstaller --specpath src-tauri/target scripts/telegram_bridge.py
    if ($LASTEXITCODE -ne 0) { throw 'Could not build Telegram worker.' }
    $worker = Join-Path $projectRoot 'src-tauri/telegram-worker/unfold-telegram/unfold-telegram.exe'
    if (-not (Test-Path -LiteralPath $worker)) { throw 'Telegram worker executable is missing.' }
    Write-Output "Telegram worker ready: $worker"
} finally {
    Pop-Location
}
