# ============================================================================
# verify-login.ps1 — end-to-end authentication checks
#
# Run:  powershell -ExecutionPolicy Bypass -File backend\scripts\verify-login.ps1
# Requires: API on :3001, frontend on :3000
#
# Exercises: valid login for each role, logout, wrong password, account
# lockout, session cookie flags, and the /me endpoint.
# ============================================================================

[Console]::OutputEncoding = [Text.Encoding]::UTF8
$API = "http://127.0.0.1:3001"
$WEB = "http://127.0.0.1:3000"
$failures = 0

function Check([string]$name, [bool]$cond, [string]$detail = "") {
    if ($cond) { Write-Host "  PASS  $name" -ForegroundColor Green }
    else { Write-Host "  FAIL  $name  $detail" -ForegroundColor Red; $script:failures++ }
}

function New-Session([string]$cookie) {
    # PowerShell 5.1 silently DROPS a Cookie passed via -Headers (it is a
    # restricted header), which made every authenticated call look like a 401.
    # CookieContainer is the supported path.
    $s = New-Object Microsoft.PowerShell.Commands.WebRequestSession
    if ($cookie) {
        $kv = $cookie -split '=', 2
        $s.Cookies.Add((New-Object System.Net.Cookie($kv[0], $kv[1], "/", "127.0.0.1")))
    }
    return $s
}

function Post-Json([string]$url, [hashtable]$body, [string]$cookie) {
    $headers = @{ "Content-Type" = "application/json" }
    try {
        $r = Invoke-WebRequest -Uri $url -Method Post -Headers $headers `
            -WebSession (New-Session $cookie) `
            -Body ($body | ConvertTo-Json) -UseBasicParsing -TimeoutSec 15
        return @{ code = [int]$r.StatusCode; headers = $r.Headers; body = $r.Content }
    } catch {
        $resp = $_.Exception.Response
        $c = if ($resp) { [int]$resp.StatusCode } else { 0 }
        # PS 5.1 exhausts the error response stream, so GetResponseStream()
        # reads back empty. ErrorDetails.Message is populated from the body.
        $b = ""
        if ($_.ErrorDetails -and $_.ErrorDetails.Message) {
            $b = $_.ErrorDetails.Message
        } elseif ($resp) {
            try { $sr = New-Object IO.StreamReader($resp.GetResponseStream()); $b = $sr.ReadToEnd() } catch {}
        }
        return @{ code = $c; headers = if ($resp) { $resp.Headers } else { $null }; body = $b }
    }
}

function Get-Json([string]$url, [string]$cookie) {
    try {
        $r = Invoke-WebRequest -Uri $url -WebSession (New-Session $cookie) `
            -UseBasicParsing -TimeoutSec 15
        return @{ code = [int]$r.StatusCode; headers = $r.Headers; body = $r.Content }
    } catch {
        $resp = $_.Exception.Response
        $c = if ($resp) { [int]$resp.StatusCode } else { 0 }
        return @{ code = $c; headers = $null; body = "" }
    }
}

function Session-Cookie([hashtable]$res) {
    $raw = $res.headers["Set-Cookie"]
    if (-not $raw) { return $null }
    $first = @($raw)[0]
    if ($first -match '^(edupro_session=[^;]+)') { return $Matches[1] }
    return $null
}

Write-Host "`n== EduPro authentication verification ==" -ForegroundColor Cyan

# ---------------------------------------------------------------------------
# 1. valid logins — one per role
# ---------------------------------------------------------------------------
$cases = @(
    @{ name = "college admin"; email = "admin@sunrise.demo";     pw = "Admin@1234";   role = "college_admin" },
    @{ name = "teacher";       email = "teacher1@sunrise.demo";  pw = "Teacher@1234"; role = "teacher" },
    @{ name = "student";       email = "student001@sunrise.demo"; pw = "Student@1234"; role = "student" },
    @{ name = "super admin";   email = "super@edupro.demo";      pw = "Super@1234";   role = $null }
)

$sessionFor = @{}
foreach ($c in $cases) {
    $res = Post-Json "$API/api/v1/auth/login" @{ email = $c.email; password = $c.pw } $null
    Check "$($c.name) login returns 200" ($res.code -eq 200) "code=$($res.code) body=$($res.body)"

    $cookie = Session-Cookie $res
    Check "$($c.name) session cookie issued" ($null -ne $cookie)

    if ($cookie) {
        $sessionFor[$c.name] = $cookie

        # cookie flags
        $raw = @($res.headers["Set-Cookie"])[0]
        Check "$($c.name) cookie is HttpOnly" ($raw -match 'HttpOnly')
        Check "$($c.name) cookie is SameSite=Lax" ($raw -match 'SameSite=Lax')
        Check "$($c.name) cookie has Max-Age" ($raw -match 'Max-Age=\d+')

        # /me works
        $me = Get-Json "$API/api/v1/auth/me" $cookie
        Check "$($c.name) /me returns 200" ($me.code -eq 200) "code=$($me.code)"

        if ($me.code -eq 200) {
            $data = $me.body | ConvertFrom-Json
            Check "$($c.name) /me email matches" ($data.email -eq $c.email) "got=$($data.email)"
            if ($c.role) {
                $has = @($data.memberships | Where-Object { $_.role -eq $c.role -and $_.status -eq "approved" }).Count -gt 0
                Check "$($c.name) has approved '$($c.role)' membership" $has
            }
        }
    }
}

# unauthenticated /me must be rejected
$anon = Get-Json "$API/api/v1/auth/me" $null
Check "anonymous /me returns 401" ($anon.code -eq 401) "code=$($anon.code)"

# ---------------------------------------------------------------------------
# 2. wrong password
# ---------------------------------------------------------------------------
$bad = Post-Json "$API/api/v1/auth/login" @{ email = "student001@sunrise.demo"; password = "wrong-password" } $null
Check "wrong password returns 422" ($bad.code -eq 422) "code=$($bad.code)"
Check "wrong password does not issue cookie" ((-not $bad.headers) -or (-not $bad.headers["Set-Cookie"]))
Check "wrong password error is generic" ($bad.body -match "incorrect email or password") "body=$($bad.body)"

# unknown email must be indistinguishable from wrong password
$unknown = Post-Json "$API/api/v1/auth/login" @{ email = "nobody-at-all@nowhere.demo"; password = "whatever123" } $null
Check "unknown email returns same status" ($unknown.code -eq $bad.code) "got=$($unknown.code)"
Check "unknown email same message" ($unknown.body -eq $bad.body) "got=$($unknown.body)"

# ---------------------------------------------------------------------------
# 3. logout revokes the session
# ---------------------------------------------------------------------------
$cookie = $sessionFor["student"]
if ($cookie) {
    $lo = $null
    try {
        $r = Invoke-WebRequest -Uri "$API/api/v1/auth/logout" -Method Post `
            -WebSession (New-Session $cookie) -UseBasicParsing -TimeoutSec 15
        $lo = [int]$r.StatusCode
    } catch { $lo = [int]$_.Exception.Response.StatusCode }
    Check "logout returns 204" ($lo -eq 204) "code=$lo"

    $after = Get-Json "$API/api/v1/auth/me" $cookie
    Check "session revoked after logout (401)" ($after.code -eq 401) "code=$($after.code)"
}

# ---------------------------------------------------------------------------
# 4. account lockout after repeated failures
# ---------------------------------------------------------------------------
# use a throwaway-looking address that maps to a real account so we do not
# lock out the accounts used above — student100 is the last seeded student
$lockEmail = "student100@sunrise.demo"
$codes = @()
for ($i = 0; $i -lt 6; $i++) {
    $r = Post-Json "$API/api/v1/auth/login" @{ email = $lockEmail; password = "definitely-wrong-$i" } $null
    $codes += $r.code
}
Check "6th attempt is rate limited (429)" ($codes[-1] -eq 429) "codes=$($codes -join ',')"
Check "earlier attempts were plain failures (422)" (($codes[0] -eq 422) -and ($codes[1] -eq 422)) "codes=$($codes -join ',')"

# ---------------------------------------------------------------------------
# 5. frontend login page renders the demo credentials
# ---------------------------------------------------------------------------
try {
    $page = (Invoke-WebRequest -Uri "$WEB/login" -UseBasicParsing -TimeoutSec 20).Content
    Check "login page renders" $true
    Check "login page shows demo accounts" ($page -match "admin@sunrise.demo")
    Check "login page mentions 100 students" ($page -match "student100")
} catch {
    Check "login page renders" $false "err=$($_.Exception.Message)"
}

# login form must authenticate same-origin (Next.js rewrites /api -> backend).
# The fetch URL lives in the JS chunk, not the server-rendered HTML, so the
# real assertion is: does a login POST through :3000 succeed and set the
# HttpOnly cookie on the browser's origin?
try {
    $proxy = Invoke-WebRequest -Uri "$WEB/api/v1/auth/login" -Method Post `
        -ContentType "application/json" `
        -Body '{"email":"admin@sunrise.demo","password":"Admin@1234"}' `
        -UseBasicParsing -TimeoutSec 20
    Check "same-origin proxy login returns 200" ($proxy.StatusCode -eq 200)
    Check "proxy login sets session cookie" (@($proxy.Headers["Set-Cookie"]).Count -gt 0)
} catch {
    Check "same-origin proxy login returns 200" $false "err=$($_.Exception.Message)"
    Check "proxy login sets session cookie" $false
}

# dashboard is protected (no index, renders shell)
try {
    $dash = Invoke-WebRequest -Uri "$WEB/dashboard" -UseBasicParsing -TimeoutSec 20
    Check "dashboard route reachable" ($dash.StatusCode -eq 200)
} catch {
    Check "dashboard route reachable" $false "err=$($_.Exception.Message)"
}

# ---------------------------------------------------------------------------
Write-Host ""
if ($failures -eq 0) {
    Write-Host "ALL CHECKS PASSED" -ForegroundColor Green
    exit 0
} else {
    Write-Host "$failures CHECK(S) FAILED" -ForegroundColor Red
    exit 1
}
