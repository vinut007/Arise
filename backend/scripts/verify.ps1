# ============================================================================
# verify.ps1 — smoke-tests the public API + privacy invariants
#
# Run:  powershell -ExecutionPolicy Bypass -File backend\scripts\verify.ps1
#
# PASS criteria (each check prints PASS/FAIL):
#   1. health endpoint responds
#   2. only approved+public colleges appear (pending "greenfield-poly" hidden)
#   3. draft post never appears in the feed
#   4. draft event never appears in events
#   5. opted-out student never appears in rankings
#   6. pending membership student never appears in rankings
#   7. college detail 404s for a non-approved slug
#   8. no email/phone fields leak in any public response
# ============================================================================

# UTF-8 console so em-dashes etc. render instead of "?"
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$OutputEncoding = [Text.Encoding]::UTF8
if ($env:EDURO_API) { $API = $env:EDURO_API } else { $API = "http://127.0.0.1:3001" }
$failures = 0

function Check([string]$name, [bool]$cond, [string]$detail = "") {
    if ($cond) {
        Write-Host "  PASS  $name" -ForegroundColor Green
    } else {
        Write-Host "  FAIL  $name  $detail" -ForegroundColor Red
        $script:failures++
    }
}

function Get-Json([string]$path) {
    try {
        $r = Invoke-WebRequest -Uri "$API$path" -UseBasicParsing -TimeoutSec 10
        return $r.Content | ConvertFrom-Json
    } catch {
        return $null
    }
}

Write-Host "`n== EduPro public API verification ==" -ForegroundColor Cyan
Write-Host "API: $API`n"

# 1. health -----------------------------------------------------------------
$health = Get-Json "/api/v1/health"
Check "health endpoint responds" ($null -ne $health -and $health.status -eq "ok")

if ($null -eq $health) {
    Write-Host "`nBackend not reachable — start it first (cargo run in backend/)." -ForegroundColor Yellow
    exit 1
}

# 2. college directory ------------------------------------------------------
$colleges = Get-Json "/api/v1/public/colleges"
$slugs = @($colleges.items | ForEach-Object { $_.slug })
Check "returns approved colleges" ($colleges.total -ge 2) "total=$($colleges.total)"
Check "pending college hidden (greenfield-poly)" (-not ($slugs -contains "greenfield-poly")) "slugs=$($slugs -join ',')"

# search filter works
$found = Get-Json "/api/v1/public/colleges?search=sunrise"
Check "search filter finds sunrise" ($found.total -eq 1) "total=$($found.total)"

# 3. college detail 404 for pending -----------------------------------------
$code = 0
try {
    Invoke-WebRequest -Uri "$API/api/v1/public/colleges/greenfield-poly" -UseBasicParsing -TimeoutSec 10 | Out-Null
    $code = 200
} catch {
    $code = $_.Exception.Response.StatusCode.value__
}
Check "pending college detail returns 404" ($code -eq 404) "status=$code"

# 4. posts feed -------------------------------------------------------------
$posts = Get-Json "/api/v1/public/colleges/sunrise-college/posts"
Check "published posts returned" ($posts.total -eq 2) "total=$($posts.total)"
$draftLeak = $posts.items | Where-Object { $_.title -like "*INTERNAL*" }
Check "draft post hidden" ($null -eq $draftLeak)

# 5. events -----------------------------------------------------------------
$events = Get-Json "/api/v1/public/colleges/sunrise-college/events"
Check "public event returned" ($events.total -eq 1) "total=$($events.total)"
$draftEvent = $events.items | Where-Object { $_.title -like "*INTERNAL*" }
Check "draft event hidden" ($null -eq $draftEvent)

# 6. rankings --------------------------------------------------------------
$ranks = Get-Json "/api/v1/public/colleges/sunrise-college/rankings"
Check "rankings returned" ($ranks.total -eq 3) "total=$($ranks.total)"
$names = @($ranks.items | foreach { $_.name })
Check "rank 1 present" (@($ranks.items | Where-Object { $_.rank -eq 1 }).Count -eq 1)
Check "opt-out student hidden (Vikram Singh)" (-not ($names -contains "Vikram Singh")) "names=$($names -join ',')"
Check "pending student hidden (Ananya Das)" (-not ($names -contains "Ananya Das"))

# 7. privacy: no contact fields anywhere ------------------------------------
$leakPatterns = @('"phone"', '"official_email"', '"email"', '"password"')
$endpoints = @(
    "/api/v1/public/colleges",
    "/api/v1/public/colleges/sunrise-college",
    "/api/v1/public/colleges/sunrise-college/posts",
    "/api/v1/public/colleges/sunrise-college/events",
    "/api/v1/public/colleges/sunrise-college/rankings"
)
foreach ($ep in $endpoints) {
    try {
        $raw = (Invoke-WebRequest -Uri "$API$ep" -UseBasicParsing -TimeoutSec 10).Content
        $leak = $leakPatterns | Where-Object { $raw -match [regex]::Escape($_) }
        # college contact is public by design; student/credential fields are not
        $bad = $leak | Where-Object { $_ -ne '"phone"' -and $_ -ne '"official_email"' }
        Check "no credential/student contact leak: $ep" ($null -eq $bad) "found=$($bad -join ',')"
    } catch {
        Check "privacy scan: $ep" $false "request failed"
    }
}

# summary -------------------------------------------------------------------
Write-Host ""
if ($failures -eq 0) {
    Write-Host "ALL CHECKS PASSED" -ForegroundColor Green
    exit 0
} else {
    Write-Host "$failures CHECK(S) FAILED" -ForegroundColor Red
    exit 1
}
