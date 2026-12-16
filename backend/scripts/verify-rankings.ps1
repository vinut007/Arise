# ============================================================================
# verify-rankings.ps1 — group rankings from the last exam
#
# Run:  powershell -ExecutionPolicy Bypass -File backend\scripts\verify-rankings.ps1
# Requires: API on :3001
#
# Flow: teacher creates a subject group -> publishes a matching exam ->
# three eligible students submit with scores 4/4, 2/4, 0/4 ->
# GET /api/v1/app/group-rankings returns tie-aware ranks #1 #2 #3 based on
# that group's last exam. Students are forbidden. Fixtures cleaned via psql.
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

function Cleanup-Fixtures {
    if (-not (Test-Path $PSQL)) { return }
    & $PSQL -U postgres -h 127.0.0.1 -d edupro -w -q -c @"
        DELETE FROM exams WHERE title LIKE 'VERIFYRANK%';
        DELETE FROM class_groups WHERE subject = 'VERIFYRANK Subject';
"@ | Out-Null
}

Write-Host "`n== EduPro group rankings verification ==" -ForegroundColor Cyan
Write-Host "API: $API`n"

Cleanup-Fixtures

$teacher = Login-Session "teacher1@sunrise.demo" "Teacher@1234"
Check "teacher login" ($null -ne $teacher)
$s1 = Login-Session "student001@sunrise.demo" "Student@1234"
$s9 = Login-Session "student009@sunrise.demo" "Student@1234"
$s17 = Login-Session "student017@sunrise.demo" "Student@1234"
Check "three eligible students logged in" ($null -ne $s1 -and $null -ne $s9 -and $null -ne $s17)

if (-not ($teacher -and $s1 -and $s9 -and $s17)) {
    Write-Host "`nCannot continue without sessions." -ForegroundColor Yellow
    exit 1
}

# ---------------------------------------------------------------------------
# 1. subject group + matching exam
# ---------------------------------------------------------------------------
$groupRes = Req $teacher "POST" "/api/v1/app/class-groups" @{
    course = "BCA"; class_level = "II Year"; section = "A"
    subject = "VERIFYRANK Subject"; scope = "subject"
    max_students = 10; expires_in_days = 7
}
Check "teacher creates subject group" ($groupRes.code -eq 200) "code=$($groupRes.code) body=$($groupRes.body)"
$groupId = (Json $groupRes).id

$start = (Get-Date).ToUniversalTime().AddMinutes(-2).ToString("yyyy-MM-ddTHH:mm:ssZ")
$end = (Get-Date).ToUniversalTime().AddHours(2).ToString("yyyy-MM-ddTHH:mm:ssZ")
$examRes = Req $teacher "POST" "/api/v1/exams" @{
    title = "VERIFYRANK last exam"
    subject = "VERIFYRANK Subject"
    course = "BCA"; class = "II Year"; section = "A"
    exam_type = "internal"
    instructions = "Ranking verification paper."
    duration_minutes = 30
    passing_marks = 2
    attempts_allowed = 1
    negative_marking = $false
    shuffle_questions = $false
    shuffle_options = $false
    autosave = $true
    show_result_immediately = $true
    late_entry_allowed = $true
    start_at = $start; end_at = $end
    questions = @(
        @{
            section_title = "Objective"; qtype = "mcq"
            prompt = "VERIFYRANK Q1: which structure is FIFO?"
            marks = 2; difficulty = "easy"; topic = "Verify"
            config = @{
                options = @(
                    @{ id = "A"; text = "Queue" }, @{ id = "B"; text = "Stack" }
                )
                correct = @("A")
            }
        },
        @{
            section_title = "Objective"; qtype = "numerical"
            prompt = "VERIFYRANK Q2: enter 42."
            marks = 2; difficulty = "easy"; topic = "Verify"
            config = @{ answer = 42; tolerance = 0.5 }
        }
    )
}
Check "teacher creates matching exam" ($examRes.code -eq 200) "code=$($examRes.code) body=$($examRes.body)"
$examId = (Json $examRes).id
$pub = Req $teacher "POST" "/api/v1/exams/$examId/publish" @{}
Check "exam published" ($pub.code -eq 200)

# ---------------------------------------------------------------------------
# 2. three students, three different scores (4/4, 2/4, 0/4)
# ---------------------------------------------------------------------------
function Submit-Score($session, [string]$mcqAnswer, [string]$numAnswer, [string]$label) {
    $startRes = Req $session "POST" "/api/v1/exams/student/exams/$examId/start" @{}
    if ($startRes.code -ne 200) { Check "$label starts attempt" $false "code=$($startRes.code) body=$($startRes.body)"; return }
    $attemptId = (Json $startRes).attempt_id
    $paper = Json (Req $session "GET" "/api/v1/exams/student/attempts/$attemptId")
    foreach ($q in @($paper.questions)) {
        $ans = if ($q.qtype -eq "numerical") { $numAnswer } else { $mcqAnswer }
        $save = Req $session "POST" "/api/v1/exams/student/attempts/$attemptId/answers" @{ question_id = $q.id; answer = $ans }
        if ($save.code -ne 200) { Check "$label saves answer" $false "code=$($save.code)"; return }
    }
    $submit = Req $session "POST" "/api/v1/exams/student/attempts/$attemptId/submit" @{}
    Check "$label submits (4-scale paper)" ($submit.code -eq 200) "code=$($submit.code)"
}

Submit-Score $s1 "A" "42" "student001"
Submit-Score $s9 "A" "1" "student009"
Submit-Score $s17 "B" "1" "student017"

# ---------------------------------------------------------------------------
# 3. group rankings: #1 #2 #3 from the last matching exam
# ---------------------------------------------------------------------------
$rankRes = Req $teacher "GET" "/api/v1/app/group-rankings?group_id=$groupId"
Check "rankings endpoint responds" ($rankRes.code -eq 200) "code=$($rankRes.code) body=$($rankRes.body)"
$rankJson = Json $rankRes
Check "last matching exam resolved" ($rankJson.exam.title -eq "VERIFYRANK last exam") "exam=$($rankJson.exam.title)"
$rows = @($rankJson.rankings)
Check "three ranked students" ($rows.Count -eq 3) "count=$($rows.Count)"
Check "rank #1 scored 4/4 (100%)" (($rows[0].rank -eq 1) -and ([double]$rows[0].score -eq 4) -and ([double]$rows[0].percentage -eq 100)) "row0=$($rows[0] | ConvertTo-Json -Compress)"
Check "rank #2 scored 2/4 (50%)" (($rows[1].rank -eq 2) -and ([double]$rows[1].score -eq 2) -and ([double]$rows[1].percentage -eq 50))
Check "rank #3 scored 0/4 (0%)" (($rows[2].rank -eq 3) -and ([double]$rows[2].score -eq 0) -and ([double]$rows[2].percentage -eq 0))
Check "pass flags follow passing marks" ($rows[0].passed -eq $true -and $rows[1].passed -eq $true -and $rows[2].passed -eq $false)
Check "group echoed in response" ($rankJson.group.group_code -match "^EDU-GRP-")

$studentRank = Req $s1 "GET" "/api/v1/app/group-rankings?group_id=$groupId"
Check "students cannot use rankings endpoint" ($studentRank.code -eq 403) "code=$($studentRank.code)"

Cleanup-Fixtures

Write-Host "`n== Summary ==" -ForegroundColor Cyan
if ($failures -eq 0) {
    Write-Host "  ALL CHECKS PASSED" -ForegroundColor Green
    exit 0
} else {
    Write-Host "  $failures check(s) FAILED" -ForegroundColor Red
    exit 1
}
