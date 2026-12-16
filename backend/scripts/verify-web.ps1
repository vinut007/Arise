# ============================================================================
# verify-web.ps1 — checks that the public pages actually render real data
#
# Run:  powershell -ExecutionPolicy Bypass -File backend\scripts\verify-web.ps1
# Requires: backend on :3001, frontend on :3000
# ============================================================================

[Console]::OutputEncoding = [Text.Encoding]::UTF8
$WEB = "http://127.0.0.1:3000"
$failures = 0

function Check([string]$name, [bool]$cond, [string]$detail = "") {
    if ($cond) { Write-Host "  PASS  $name" -ForegroundColor Green }
    else { Write-Host "  FAIL  $name  $detail" -ForegroundColor Red; $script:failures++ }
}

function Get-Html([string]$path) {
    try {
        $r = Invoke-WebRequest -Uri "$WEB$path" -UseBasicParsing -TimeoutSec 20
        return @{ code = [int]$r.StatusCode; html = [string]$r.Content }
    } catch {
        $c = 0
        if ($_.Exception.Response) { $c = [int]$_.Exception.Response.StatusCode }
        return @{ code = $c; html = "" }
    }
}

Write-Host "`n== EduPro frontend render verification ==" -ForegroundColor Cyan

# home ---------------------------------------------------------------------
$res = Get-Html "/"
Check "home renders (200)" ($res.code -eq 200) "code=$($res.code)"
Check "home has hero copy" ($res.html -match "operating system for")
Check "home links to directory" ($res.html -match "/colleges")

# directory ----------------------------------------------------------------
$res = Get-Html "/colleges"
Check "directory renders (200)" ($res.code -eq 200) "code=$($res.code)"
Check "directory lists Sunrise" ($res.html -match "Sunrise College")
Check "directory lists Nexa" ($res.html -match "Nexa Institute")
Check "directory hides pending college" ($res.html -notmatch "Greenfield Polytechnic")

# search -------------------------------------------------------------------
$res = Get-Html "/colleges?q=sunrise"
Check "search filters to Sunrise" ($res.html -match "Sunrise College")
Check "search excludes Nexa" ($res.html -notmatch "Nexa Institute")

# profile ------------------------------------------------------------------
$res = Get-Html "/colleges/sunrise-college"
Check "profile renders (200)" ($res.code -eq 200) "code=$($res.code)"
Check "profile has JSON-LD" ($res.html -match "EducationalOrganization")
Check "profile has description" ($res.html -match "co-educational institution")
Check "profile has affiliation" ($res.html -match "AICTE-2011-KA-4471")
Check "profile shows stats" ($res.html -match "Students")

# tabs ---------------------------------------------------------------------
$res = Get-Html "/colleges/sunrise-college?tab=posts"
Check "posts tab lists exam timetable" ($res.html -match "Semester exam timetable")
Check "posts tab hides draft" ($res.html -notmatch "INTERNAL")

$res = Get-Html "/colleges/sunrise-college?tab=events"
Check "events tab lists art competition" ($res.html -match "Inter-College Art Competition")
Check "events tab hides draft" ($res.html -notmatch "INTERNAL faculty retreat")

$res = Get-Html "/colleges/sunrise-college?tab=rankings"
Check "rankings tab renders rank 1" ($res.html -match "Rahul Kumar")
Check "rankings tab has medal class" ($res.html -match "medal-1")
Check "rankings hides opted-out student" ($res.html -notmatch "Vikram Singh")
Check "rankings hides pending student" ($res.html -notmatch "Ananya Das")

# 404 ----------------------------------------------------------------------
$res = Get-Html "/colleges/greenfield-poly"
Check "pending college page is 404" ($res.code -eq 404) "code=$($res.code)"

# auth pages ---------------------------------------------------------------
$res = Get-Html "/login"
Check "login renders (200)" ($res.code -eq 200) "code=$($res.code)"
$res = Get-Html "/register-college"
Check "register renders (200)" ($res.code -eq 200) "code=$($res.code)"

# SEO ----------------------------------------------------------------------
$res = Get-Html "/robots.txt"
Check "robots.txt served" ($res.code -eq 200) "code=$($res.code)"
$res = Get-Html "/sitemap.xml"
Check "sitemap.xml served" ($res.code -eq 200) "code=$($res.code)"
Check "sitemap includes college slug" ($res.html -match "sunrise-college")

# summary ------------------------------------------------------------------
Write-Host ""
if ($failures -eq 0) {
    Write-Host "ALL CHECKS PASSED" -ForegroundColor Green
    exit 0
} else {
    Write-Host "$failures CHECK(S) FAILED" -ForegroundColor Red
    exit 1
}
