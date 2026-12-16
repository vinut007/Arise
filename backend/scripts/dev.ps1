# ============================================================================
# dev.ps1 — starts the full EduPro stack for local development
#
# Run:  powershell -ExecutionPolicy Bypass -File backend\scripts\dev.ps1
#
# Starts:
#   * PostgreSQL 18 service (if not already running)
#   * Rust API on :3001 (runs pending migrations on boot)
#   * Next.js frontend on :3000
#
# Stop with Ctrl+C — both child processes are torn down together.
# ============================================================================

[Console]::OutputEncoding = [Text.Encoding]::UTF8
$root = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent   # C:\Arise
$mingwBin = Join-Path $root "tools\mingw64\bin"
$cargoBin = Join-Path $env:USERPROFILE ".cargo\bin"
$psql = "C:\Program Files\PostgreSQL\18\bin\psql.exe"

# toolchain must be on PATH for cargo (shell PATH is stale per invocation)
$env:Path = "$mingwBin;$cargoBin;$env:Path"

Write-Host "`n== EduPro dev stack ==" -ForegroundColor Cyan
Write-Host "root: $root`n"

# 1. PostgreSQL ------------------------------------------------------------
$pg = Get-Service -Name "postgresql-x64-18" -ErrorAction SilentlyContinue
if ($pg -and $pg.Status -ne "Running") {
    Write-Host "starting PostgreSQL 18 ..." -ForegroundColor Yellow
    try { Start-Service $pg.Name } catch {
        Write-Warn "Could not start PostgreSQL service. Make sure it is running or add it to services.msc."
    }
}
        Write-Host "could not start service (need admin rights?) — $_" -ForegroundColor Red
    }
}

$dbUp = $false
for ($i = 0; $i -lt 15; $i++) {
    & $psql -U postgres -h 127.0.0.1 -d postgres -w -t -c "SELECT 1" *> $null
    if ($LASTEXITCODE -eq 0) { $dbUp = $true; break }
    Start-Sleep -Seconds 1
}
if (-not $dbUp) {
    Write-Host "PostgreSQL not reachable on 127.0.0.1:5432" -ForegroundColor Red
    exit 1
}
Write-Host "PostgreSQL: OK" -ForegroundColor Green

# 2. Backend (migrations run automatically on boot) ------------------------
$backend = Join-Path $root "backend"
Write-Host "starting API on :3001 ..." -ForegroundColor Yellow
$api = Start-Process -FilePath "cargo" -ArgumentList "run" -WorkingDirectory $backend `
    -PassThru -NoNewWindow -RedirectStandardOutput (Join-Path $env:TEMP "edupro-api.log") `
    -RedirectStandardError (Join-Path $env:TEMP "edupro-api.err")

# wait for health
$apiUp = $false
for ($i = 0; $i -lt 60; $i++) {
    try {
        $r = Invoke-WebRequest -Uri "http://127.0.0.1:3001/api/v1/health" -UseBasicParsing -TimeoutSec 2
        if ($r.StatusCode -eq 200) { $apiUp = $true; break }
    } catch { Start-Sleep -Seconds 1 }
}
if ($apiUp) { Write-Host "API: OK  (http://127.0.0.1:3001)" -ForegroundColor Green }
else {
    Write-Host "API did not come up — see $env:TEMP\edupro-api.err" -ForegroundColor Red
}

# 3. Frontend --------------------------------------------------------------
$web = Join-Path $root "web"
Write-Host "starting Next.js on :3000 ..." -ForegroundColor Yellow
$webProc = Start-Process -FilePath "npm" -ArgumentList "run","start" -WorkingDirectory $web `
    -PassThru -NoNewWindow

$webUp = $false
for ($i = 0; $i -lt 30; $i++) {
    try {
        $r = Invoke-WebRequest -Uri "http://127.0.0.1:3000/" -UseBasicParsing -TimeoutSec 2
        if ($r.StatusCode -eq 200) { $webUp = $true; break }
    } catch { Start-Sleep -Seconds 1 }
}
if ($webUp) { Write-Host "Web:  OK  (http://127.0.0.1:3000)" -ForegroundColor Green }
else { Write-Host "Web did not come up" -ForegroundColor Red }

Write-Host "`n  directory : http://127.0.0.1:3000/colleges" -ForegroundColor Cyan
Write-Host "  health    : http://127.0.0.1:3001/api/v1/health" -ForegroundColor Cyan
Write-Host "`nPress Ctrl+C to stop everything.`n" -ForegroundColor DarkGray

# 4. keep alive, tear down on exit ----------------------------------------
try {
    while ($true) {
        if ($api.HasExited -and $webProc.HasExited) { break }
        Start-Sleep -Seconds 2
    }
} finally {
    Write-Host "`nstopping ..." -ForegroundColor Yellow
    foreach ($p in @($api, $webProc)) {
        if ($p -and -not $p.HasExited) {
            try { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue } catch {}
        }
    }
    # npm spawns a child node — kill any orphan on :3000 / :3001
    foreach ($port in @(3000, 3001)) {
        $c = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
        if ($c) { Stop-Process -Id $c.OwningProcess -Force -ErrorAction SilentlyContinue }
    }
    Write-Host "stopped." -ForegroundColor Green
}
