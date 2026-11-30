$ErrorActionPreference = 'Stop'
$projectRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$worker = Join-Path $projectRoot 'src-tauri/telegram-worker/unfold-telegram/unfold-telegram.exe'
if (-not (Test-Path -LiteralPath $worker)) { throw 'Bundled Telegram worker is missing.' }
$isolatedData = Join-Path $projectRoot 'src-tauri/target/telegram-worker-smoke'
New-Item -ItemType Directory -Path $isolatedData -Force | Out-Null
$priorAppData = $env:LOCALAPPDATA
try {
    $env:LOCALAPPDATA = $isolatedData
    $reply = '{"action":"diagnostics"}' | & $worker | ConvertFrom-Json
    if ($LASTEXITCODE -ne 0 -or -not $reply.ok -or $reply.worker -ne 'bundled' -or -not $reply.telethonVersion) {
        throw 'Bundled worker could not import Telethon.'
    }
    Write-Output "Bundled Telegram worker OK · Telethon $($reply.telethonVersion)"
} finally {
    $env:LOCALAPPDATA = $priorAppData
}
