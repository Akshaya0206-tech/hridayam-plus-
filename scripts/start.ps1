# Runs the whole application on one port. Stop it with Ctrl+C.
param([int]$Port = 8000)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$dist = "$root\frontend\dist"
if (-not (Test-Path "$dist\index.html")) { throw 'Run scripts\setup.ps1 first.' }
$env:HP_FRONTEND_DIST = $dist
Write-Host "Hridayam Pulse: http://localhost:$Port   API docs: http://localhost:$Port/api/docs"
Push-Location "$root\backend"
try {
    # Brings an older database up to date. Does nothing if it already is.
    .venv\Scripts\python -c "from app.database.setup import migrate; migrate()"
    if ($LASTEXITCODE -ne 0) { throw 'Database update failed' }
    .venv\Scripts\python -m uvicorn app.main:app --port $Port --log-level warning
} finally { Pop-Location }
