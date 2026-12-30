# Installs everything and creates the demo database. Safe to run again: existing data is kept.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
function Invoke-Step([string]$name, [scriptblock]$run) {
    Write-Host "== $name"
    & $run
    if ($LASTEXITCODE -ne 0) { throw "$name failed" }
}

Push-Location "$root\backend"
try {
    if (-not (Test-Path .venv)) { Invoke-Step 'Create Python environment' { py -3.12 -m venv .venv } }
    Invoke-Step 'Install backend packages' { .venv\Scripts\python -m pip install -q -r requirements-dev.txt }
    Invoke-Step 'Prepare demo data' { .venv\Scripts\python -m seed.seed }
} finally { Pop-Location }

Push-Location "$root\frontend"
try {
    Invoke-Step 'Install frontend packages' { npm install --no-fund --no-audit }
    Invoke-Step 'Build frontend' { npm run build }
} finally { Pop-Location }
Write-Host 'Setup complete. Run scripts\start.ps1'
