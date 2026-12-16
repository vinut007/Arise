# ============================================================================
# verify-targeting.ps1 - exam audience targeting, scheduling conflicts,
# teacher ownership, and one-attempt-at-a-time enforcement.
#
# Run:  powershell -ExecutionPolicy Bypass -File backend\scripts\verify-targeting.ps1
# Requires: API on :3001, PostgreSQL on 127.0.0.1:5432
#
# Fixtures: exams titled VERIFYTRG*, class group "VERIFYTRG Subject",
# enrollments in that group. All cleaned up at the end.
# ============================================================================

[Console]::OutputEncoding = [Text.Encoding]::UTF8
$OutputEncoding = [Text.Encoding]::UTF8
if ($env:EDURO_API) { $API = $env:EDURO_API } else { $API = "http://127.0.0.1:3001" }
$PSQL = "C:\Program Files\PostgreSQL\18\bin\psql.exe"
$failures = 0

function Check([string]$name, [bool]$cond, [string]$detail = "") {
    if ($cond) { Write-Host "  PASS  $name" -ForegroundColor Green }
    else { Write-Host "  FAIL  $name  $detail" -ForegroundColor Red; $script:failures++ }
}

function Login-Session([string]$email, [string]$pw) {
    $s = New-Object Microsoft.PowerShell.Commands.WebRequestSession
    try {
        Invoke-WebRequest -Uri "$API/api/v1/auth/login" -Method Post `
            -ContentType "application/json" -WebSession $s `
            -Body (@{ email = $email; password = $pw } | ConvertTo-Json) `
            -UseBasicParsing -TimeoutSec 30 | Out-Null
        return $s
    } catch { return $null }
}

function Req($session, [string]$method, [string]$path, $body = $null) {
    try {
        if ($null -ne $body) {
            $r = Invoke-WebRequest -Uri "$API$path" -Method $method -WebSession $session `
                -ContentType "application/json" -Body ($body | ConvertTo-Json -Depth 10) `
                -UseBasicParsing -TimeoutSec 30
        } else {
            $r = Invoke-WebRequest -Uri "$API$path" -Method $method -WebSession $session `
                -UseBasicParsing -TimeoutSec 30
        }
        return @{ code = [int]$r.StatusCode; body = $r.Content }
    } catch {
        $resp = $_.Exception.Response
        $c = if ($resp) { [int]$resp.StatusCode } else { 0 }
        $b = ""
        if ($_.ErrorDetails -and $_.ErrorDetails.Message) { $b = $_.ErrorDetails.Message }
        return @{ code = $c; body = $b }
    }
}

function Json($res) {
    try { return $res.body | ConvertFrom-Json } catch { return $null }
}

function Sql([string]$sql) {
    & $PSQL -U postgres -h 127.0.0.1 -d edupro -w -t -A -c $sql 2>&1
}

function Cleanup-Fixtures {
    if (-not (Test-Path $PSQL)) { return }
    Sql "DELETE FROM exams WHERE title LIKE 'VERIFYTRG%';" | Out-Null
    Sql "DELETE FROM class_groups WHERE subject = 'VERIFYTRG Subject';" | Out-Null
}

function New-Exam($session, [string]$title, [string]$course, [string]$classLevel, [string]$section, [string]$startAt, [string]$endAt, $groupId = $null) {
    $body = @{
        title = $title; subject = "VERIFYTRG Subject"
        course = $course; class = $classLevel; section = $section
        exam_type = "internal"; instructions = "Targeting verification paper."
        duration_minutes = 30; passing_marks = 2; attempts_allowed = 1
        negative_marking = $false; shuffle_questions = $false; shuffle_options = $false
        autosave = $true; show_result_immediately = $true; late_entry_allowed = $true
        start_at = $startAt; end_at = $endAt
        questions = @(
            @{
                section_title = "Objective"; qtype = "mcq"
                prompt = "VERIFYTRG Q1: pick A."; marks = 2
                difficulty = "easy"; topic = "Verify"
                config = @{
                    options = @(@{ id = "A"; text = "Right" }, @{ id = "B"; text = "Wrong" })
                    correct = @("A")
                }
            }
        )
    }
    if ($groupId) { $body.group_id = $groupId }
    return Req $session "POST" "/api/v1/exams" $body
}

Write-Host "`n== EduPro exam targeting & scheduling verification ==" -ForegroundColor Cyan
Write-Host "API: $API`n"

Cleanup-Fixtures

$teacher = Login-Session "teacher1@sunrise.demo" "Teacher@1234"
$teacher2 = Login-Session "teacher2@sunrise.demo" "Teacher@1234"
$admin = Login-Session "admin@sunrise.demo" "Admin@1234"
$s1 = Login-Session "student001@sunrise.demo" "Student@1234"
$s2 = Login-Session "student009@sunrise.demo" "Student@1234"
$s3 = Login-Session "student017@sunrise.demo" "Student@1234"
$s5 = Login-Session "student005@sunrise.demo" "Student@1234"
$s96 = Login-Session "student096@sunrise.demo" "Student@1234"

Check "staff and students logged in" ($null -ne $teacher -and $null -ne $teacher2 -and $null -ne $admin -and $null -ne $s1 -and $null -ne $s2 -and $null -ne $s3 -and $null -ne $s5 -and $null -ne $s96)
if ($failures -gt 0) { Write-Host "Cannot continue without sessions." -ForegroundColor Yellow; exit 1 }

# ---------------------------------------------------------------------------
# 1. Audience endpoint exposes real cohorts, staff only
# ---------------------------------------------------------------------------
$audRes = Req $teacher "GET" "/api/v1/exams/audience"
Check "audience endpoint responds for teacher" ($audRes.code -eq 200) "code=$($audRes.code)"
$aud = Json $audRes
$bcaA = @($aud.cohorts) | Where-Object { $_.course -eq "BCA" -and $_.class -eq "II Year" -and $_.section -eq "A" }
Check "audience lists BCA II Year A cohort" (@($bcaA).Count -eq 1 -and [int]$bcaA.students -ge 15) "cohort=$($bcaA | ConvertTo-Json -Compress)"
$studentAud = Req $s1 "GET" "/api/v1/exams/audience"
Check "students cannot read audience" ($studentAud.code -eq 403) "code=$($studentAud.code)"

# ---------------------------------------------------------------------------
# 2. Group-scoped exam reaches only approved group members
# ---------------------------------------------------------------------------
$groupRes = Req $teacher "POST" "/api/v1/app/class-groups" @{
    course = "BCA"; class_level = "II Year"; section = "A"
    subject = "VERIFYTRG Subject"; scope = "subject"
    max_students = 10; expires_in_days = 7
}
Check "teacher creates class group" ($groupRes.code -eq 200) "code=$($groupRes.code) body=$($groupRes.body)"
$groupId = (Json $groupRes).id

$enroll = Sql "INSERT INTO enrollments (tenant_id, group_id, user_id, status)
               SELECT m.tenant_id, '$groupId', m.user_id, 'active'
               FROM college_memberships m
               WHERE m.role = 'student' AND m.status = 'approved'
                 AND m.user_id IN (SELECT id FROM users WHERE email IN ('student001@sunrise.demo','student009@sunrise.demo'));"
Check "fixture enrollments inserted" ($LASTEXITCODE -eq 0) "$enroll"

$base = (Get-Date).ToUniversalTime().Date.AddDays(3)
$w1s = $base.AddHours(9).ToString("yyyy-MM-ddTHH:mm:ssZ")
$w1e = $base.AddHours(9).AddMinutes(30).ToString("yyyy-MM-ddTHH:mm:ssZ")
$w2s = $base.AddHours(10).ToString("yyyy-MM-ddTHH:mm:ssZ")
$w2e = $base.AddHours(10).AddMinutes(30).ToString("yyyy-MM-ddTHH:mm:ssZ")
$w3s = $base.AddHours(11).ToString("yyyy-MM-ddTHH:mm:ssZ")
$w3e = $base.AddHours(11).AddMinutes(30).ToString("yyyy-MM-ddTHH:mm:ssZ")
$w4s = $base.AddHours(10).AddMinutes(30).ToString("yyyy-MM-ddTHH:mm:ssZ")
$w4e = $base.AddHours(11).ToString("yyyy-MM-ddTHH:mm:ssZ")

$gExamRes = New-Exam $teacher "VERIFYTRG group paper" "" "" "" $w1s $w1e $groupId
Check "teacher creates group-scoped exam" ($gExamRes.code -eq 200) "code=$($gExamRes.code) body=$($gExamRes.body)"
$gExamId = (Json $gExamRes).id
$gDetail = Json (Req $teacher "GET" "/api/v1/exams/$gExamId")
Check "group cohort overrides free text" ($gDetail.exam.course -eq "BCA" -and $gDetail.exam.class -eq "II Year" -and $gDetail.exam.section -eq "A") "course=$($gDetail.exam.course) class=$($gDetail.exam.class) section=$($gDetail.exam.section)"
$gPub = Req $teacher "POST" "/api/v1/exams/$gExamId/publish" @{}
Check "group exam publishes (2 eligible students)" ($gPub.code -eq 200 -and [int](Json $gPub).eligible_students -eq 2) "code=$($gPub.code) body=$($gPub.body)"

function Has-Exam($session, [string]$examId) {
    $l = Json (Req $session "GET" "/api/v1/exams/student/exams")
    $found = @(@($l.items) | Where-Object { $_.id -eq $examId })
    Write-Host "        (seen=$(@($l.items).Count) match=$($found.Count))" -ForegroundColor DarkGray
    return ($found.Count -gt 0)
}
Check "enrolled student sees group exam" (Has-Exam $s1 $gExamId)
Check "enrolled second student sees group exam" (Has-Exam $s2 $gExamId)
Check "same-class non-member does NOT see group exam" (-not (Has-Exam $s3 $gExamId))
Check "other programme does NOT see group exam" (-not (Has-Exam $s96 $gExamId))

# ---------------------------------------------------------------------------
# 3. Cohort exam reaches the selected section only
# ---------------------------------------------------------------------------
$cExamRes = New-Exam $teacher "VERIFYTRG BCA section A" "BCA" "II Year" "A" $w2s $w2e
Check "teacher creates cohort exam" ($cExamRes.code -eq 200) "code=$($cExamRes.code) body=$($cExamRes.body)"
$cExamId = (Json $cExamRes).id
$cPub = Req $teacher "POST" "/api/v1/exams/$cExamId/publish" @{}
Check "cohort exam publishes" ($cPub.code -eq 200) "code=$($cPub.code) body=$($cPub.body)"
Check "BCA A student sees section A paper" (Has-Exam $s1 $cExamId)
Check "BCA B student does NOT see section A paper" (-not (Has-Exam $s5 $cExamId))
Check "MCA student does NOT see BCA paper" (-not (Has-Exam $s96 $cExamId))

$aExamRes = New-Exam $teacher "VERIFYTRG BCA all sections" "BCA" "II Year" "All" $w3s $w3e
$aExamId = (Json $aExamRes).id
$aPub = Req $teacher "POST" "/api/v1/exams/$aExamId/publish" @{}
Check "all-sections exam publishes" ($aPub.code -eq 200) "code=$($aPub.code) body=$($aPub.body)"
Check "BCA B student sees all-sections paper" (Has-Exam $s5 $aExamId)
Check "MCA student still excluded from BCA paper" (-not (Has-Exam $s96 $aExamId))

# ---------------------------------------------------------------------------
# 4. Publish blocks an overlapping paper for the same cohort
# ---------------------------------------------------------------------------
$clashRes = New-Exam $teacher "VERIFYTRG overlapping paper" "BCA" "II Year" "A" `
    ($base.AddHours(9).AddMinutes(15).ToString("yyyy-MM-ddTHH:mm:ssZ")) `
    ($base.AddHours(9).AddMinutes(45).ToString("yyyy-MM-ddTHH:mm:ssZ"))
$clashId = (Json $clashRes).id
$clashPub = Req $teacher "POST" "/api/v1/exams/$clashId/publish" @{}
Check "overlapping paper rejected with 409" ($clashPub.code -eq 409) "code=$($clashPub.code) body=$($clashPub.body)"
Check "conflict names the existing paper" ($clashPub.body -match "scheduling conflict" -and $clashPub.body -match "VERIFYTRG group paper") "body=$($clashPub.body)"

$freeRes = New-Exam $teacher "VERIFYTRG back-to-back paper" "BCA" "II Year" "A" $w4s $w4e
$freeId = (Json $freeRes).id
$freePub = Req $teacher "POST" "/api/v1/exams/$freeId/publish" @{}
Check "back-to-back non-overlapping paper publishes" ($freePub.code -eq 200) "code=$($freePub.code) body=$($freePub.body)"

# ---------------------------------------------------------------------------
# 5. Empty audience and teacher ownership
# ---------------------------------------------------------------------------
$emptyRes = New-Exam $teacher "VERIFYTRG empty cohort" "B.E." "III Year" "A" $w1s $w1e
$emptyId = (Json $emptyRes).id
$emptyPub = Req $teacher "POST" "/api/v1/exams/$emptyId/publish" @{}
Check "empty audience blocked at publish" (($emptyPub.code -eq 422 -or $emptyPub.code -eq 400) -and $emptyPub.body -match "no approved students match") "code=$($emptyPub.code) body=$($emptyPub.body)"

$draftRes = New-Exam $teacher "VERIFYTRG ownership paper" "BCA" "II Year" "A" $w2s $w2e
$draftId = (Json $draftRes).id
$t2edit = Req $teacher2 "PUT" "/api/v1/exams/$draftId" @{
    title = "stolen"; subject = "x"; course = "BCA"; class = "II Year"; section = "A"
    duration_minutes = 10; start_at = $w2s; end_at = $w2e; questions = @()
}
Check "another teacher cannot edit the draft (403)" ($t2edit.code -eq 403) "code=$($t2edit.code)"
$t2pub = Req $teacher2 "POST" "/api/v1/exams/$draftId/publish" @{}
Check "another teacher cannot publish the draft (403)" ($t2pub.code -eq 403) "code=$($t2pub.code)"

# ---------------------------------------------------------------------------
# 6. One exam in progress at a time (second line of defence)
# ---------------------------------------------------------------------------
$now = (Get-Date).ToUniversalTime()
$ns = $now.AddMinutes(-5).ToString("yyyy-MM-ddTHH:mm:ssZ")
$ne = $now.AddMinutes(60).ToString("yyyy-MM-ddTHH:mm:ssZ")
$g1 = (Json (New-Exam $teacher "VERIFYTRG attempt one" "BCA" "II Year" "A" $ns $ne)).id
$g2 = (Json (New-Exam $teacher "VERIFYTRG attempt two" "BCA" "II Year" "A" $ns $ne)).id
Sql "UPDATE exams SET status='published', published_at=NOW() WHERE id IN ('$g1','$g2');" | Out-Null
$start1 = Req $s2 "POST" "/api/v1/exams/student/exams/$g1/start" @{}
Check "student starts first exam" ($start1.code -eq 200) "code=$($start1.code) body=$($start1.body)"
$start2 = Req $s2 "POST" "/api/v1/exams/student/exams/$g2/start" @{}
Check "second exam blocked while one is in progress" ($start2.code -eq 409 -and $start2.body -match "in progress") "code=$($start2.code) body=$($start2.body)"

Cleanup-Fixtures

Write-Host "`n== Summary ==" -ForegroundColor Cyan
if ($failures -eq 0) {
    Write-Host "  ALL CHECKS PASSED" -ForegroundColor Green
    exit 0
} else {
    Write-Host "  $failures check(s) FAILED" -ForegroundColor Red
    exit 1
}
