# ============================================================================
# verify-monitor.ps1 - live exam monitor: eligible roster, server clock,
# flags (missing/late/stalled), per-question progress, activity feed and
# teacher intervention (ending a running attempt).
#
# Run:  powershell -ExecutionPolicy Bypass -File backend\scripts\verify-monitor.ps1
# Requires: API on :3001, PostgreSQL on 127.0.0.1:5432
#
# Fixture: one exam titled VERIFYMON*, deleted at the end.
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

# Any private grading material in a staff response is a failure too.
function Test-KeyLeak([string]$body) {
    return $body -match '"(correct|accepted|accepted_answers|pairs|rubric|tolerance|case_sensitive|explanation)"\s*:'
}

function Student($monitor, [string]$email) {
    return @($monitor.students) | Where-Object { $_.email -eq $email }
}

function Cleanup-Fixtures {
    if (-not (Test-Path $PSQL)) { return }
    Sql "DELETE FROM exam_attempts WHERE exam_id IN (SELECT id FROM exams WHERE title LIKE 'VERIFYMON%');" | Out-Null
    Sql "DELETE FROM exams WHERE title LIKE 'VERIFYMON%';" | Out-Null
}

function New-MonitorExam($session, [string]$title, [string]$startAt, [string]$endAt) {
    $body = @{
        title = $title; subject = "VERIFYMON Subject"
        course = "BCA"; class = "II Year"; section = "A"
        exam_type = "internal"; instructions = "Live monitor verification paper."
        duration_minutes = 45; passing_marks = 1; attempts_allowed = 1
        negative_marking = $false; shuffle_questions = $false; shuffle_options = $false
        autosave = $true; show_result_immediately = $true; late_entry_allowed = $true
        start_at = $startAt; end_at = $endAt
        questions = @(
            @{
                section_title = "Objective"; qtype = "mcq"
                prompt = "VERIFYMON Q1: pick A."; marks = 1
                difficulty = "easy"; topic = "Verify"
                config = @{
                    options = @(@{ id = "A"; text = "Right" }, @{ id = "B"; text = "Wrong" })
                    correct = @("A")
                }
            }
        )
    }
    return Req $session "POST" "/api/v1/exams" $body
}

Write-Host "`n== EduPro live exam monitor verification ==" -ForegroundColor Cyan
Write-Host "API: $API`n"

Cleanup-Fixtures

$teacher  = Login-Session "teacher1@sunrise.demo" "Teacher@1234"
$teacher2 = Login-Session "teacher2@sunrise.demo" "Teacher@1234"
$admin    = Login-Session "admin@sunrise.demo" "Admin@1234"
$s1       = Login-Session "student001@sunrise.demo" "Student@1234"
$s2       = Login-Session "student009@sunrise.demo" "Student@1234"

Check "teacher, admin and two students logged in" `
    ($null -ne $teacher -and $null -ne $teacher2 -and $null -ne $admin -and $null -ne $s1 -and $null -ne $s2)
if ($failures -gt 0) { Write-Host "Cannot continue without sessions." -ForegroundColor Yellow; exit 1 }

# Demo leftovers would block the one-paper-at-a-time rule.
Sql "UPDATE exam_attempts SET status = 'submitted', submitted_at = NOW()
     WHERE status = 'in_progress'
       AND student_id IN (SELECT id FROM users
                          WHERE email IN ('student001@sunrise.demo','student099@sunrise.demo','student009@sunrise.demo'));" | Out-Null

# ---------------------------------------------------------------------------
# 1. open a room that started 30 minutes ago (so "missing" and "late" apply)
# ---------------------------------------------------------------------------
$now = (Get-Date).ToUniversalTime()
$startAt = $now.AddMinutes(-30).ToString("yyyy-MM-ddTHH:mm:ssZ")
$endAt = $now.AddMinutes(45).ToString("yyyy-MM-ddTHH:mm:ssZ")

$examRes = New-MonitorExam $teacher "VERIFYMON live room" $startAt $endAt
Check "teacher creates the paper" ($examRes.code -eq 200) "code=$($examRes.code) body=$($examRes.body)"
$examId = (Json $examRes).id

$pub = Req $teacher "POST" "/api/v1/exams/$examId/publish" @{}
Check "paper publishes" ($pub.code -eq 200) "code=$($pub.code) body=$($pub.body)"
if ($pub.code -ne 200) { Cleanup-Fixtures; Write-Host "  (skipping: publish blocked)" -ForegroundColor Yellow; exit 1 }

# ---------------------------------------------------------------------------
# 2. the empty room
# ---------------------------------------------------------------------------
$monRes = Req $teacher "GET" "/api/v1/exams/$examId/monitor"
Check "monitor responds for the teacher" ($monRes.code -eq 200) "code=$($monRes.code)"
$mon = Json $monRes
Check "monitor carries a server clock" ([bool]$mon.server_now)
Check "room phase is open" ($mon.phase -eq "open") "phase=$($mon.phase)"
Check "owner may intervene" ($mon.can_manage -eq $true)
Check "monitor leaks no grading material" (-not (Test-KeyLeak $monRes.body))

$eligible = [int]$mon.summary.eligible
Check "roster lists every eligible student" `
    ((@($mon.students).Count -eq $eligible) -and ($eligible -ge 15)) `
    "students=$(@($mon.students).Count) eligible=$eligible"
Check "nobody has started yet" `
    (([int]$mon.summary.writing -eq 0) -and ([int]$mon.summary.not_started -eq $eligible)) `
    "writing=$($mon.summary.writing) not_started=$($mon.summary.not_started)"
Check "everyone who never opened it is flagged missing" `
    ([int]$mon.summary.missing -eq $eligible) "missing=$($mon.summary.missing)"

$wait2 = Student $mon "student009@sunrise.demo"
Check "waiting list includes student009" ($null -ne $wait2 -and $wait2.status -eq "not_started")
Check "student009 carries the missing flag" ($wait2.flags -contains "missing")
Check "per-question grid is ready" (@($mon.questions).Count -eq 1)
$firstQ = @($mon.questions)[0]
Check "no answers recorded yet" ([int]$firstQ.answered -eq 0) "answered=$($firstQ.answered)"
Check "activity feed starts empty" (@($mon.events).Count -eq 0)

# ---------------------------------------------------------------------------
# 3. who may watch, who may intervene
# ---------------------------------------------------------------------------
$stuMon = Req $s1 "GET" "/api/v1/exams/$examId/monitor"
Check "students cannot open the monitor" ($stuMon.code -eq 403) "code=$($stuMon.code)"

$anonMon = Req $null "GET" "/api/v1/exams/$examId/monitor"
Check "anonymous users are rejected" ($anonMon.code -eq 401 -or $anonMon.code -eq 403) "code=$($anonMon.code)"

$t2mon = Req $teacher2 "GET" "/api/v1/exams/$examId/monitor"
Check "another teacher can watch the room" ($t2mon.code -eq 200) "code=$($t2mon.code)"
Check "non-owner is read-only" ((Json $t2mon).can_manage -eq $false)

$adminMon = Req $admin "GET" "/api/v1/exams/$examId/monitor"
Check "college admin can watch the room" ($adminMon.code -eq 200) "code=$($adminMon.code)"
Check "college admin may intervene" ((Json $adminMon).can_manage -eq $true)

# ---------------------------------------------------------------------------
# 4. a student starts: live row, deadline, late flag, activity feed
# ---------------------------------------------------------------------------
$startRes = Req $s1 "POST" "/api/v1/exams/student/exams/$examId/start" @{}
Check "student starts the attempt" ($startRes.code -eq 200) "code=$($startRes.code) body=$($startRes.body)"
$attemptId = (Json $startRes).attempt_id

$mon2 = Json (Req $teacher "GET" "/api/v1/exams/$examId/monitor")
$me = Student $mon2 "student001@sunrise.demo"
Check "monitor shows the student writing" ($me.status -eq "in_progress") "status=$($me.status)"
Check "writing counter is one" ([int]$mon2.summary.writing -eq 1) "writing=$($mon2.summary.writing)"
Check "participation moved off zero" ([int]$mon2.summary.participation_pct -gt 0) "pct=$($mon2.summary.participation_pct)"
Check "deadline is server-owned" ($null -ne $me.deadline_at -and [int]$me.seconds_left -gt 0) "left=$($me.seconds_left)"
Check "joined 30 minutes late -> late flag" ($me.flags -contains "late") "flags=$($me.flags -join ',')"
Check "activity feed records the start" `
    (@(@($mon2.events) | Where-Object { $_.type -eq "started" }).Count -ge 1)

# ---------------------------------------------------------------------------
# 5. autosave updates the live grid
# ---------------------------------------------------------------------------
$attempt = Json (Req $s1 "GET" "/api/v1/exams/student/attempts/$attemptId")
$qid = @($attempt.questions)[0].id
$save = Req $s1 "POST" "/api/v1/exams/student/attempts/$attemptId/answers" `
    @{ question_id = $qid; answer = "A"; flagged = $false }
Check "answer autosaves" (($save.code -eq 200) -and ((Json $save).saved -eq $true)) "code=$($save.code) body=$($save.body)"

$mon3 = Json (Req $teacher "GET" "/api/v1/exams/$examId/monitor")
$firstQ3 = @($mon3.questions)[0]
$me3 = Student $mon3 "student001@sunrise.demo"
Check "answer progress is live" `
    (([int]$me3.answered_count -eq 1) -and ([int]$me3.progress_pct -eq 100)) `
    "answered=$($me3.answered_count) progress=$($me3.progress_pct)"
Check "question grid shows the answer" ([int]$firstQ3.answered -eq 1) "answered=$($firstQ3.answered)"
Check "average progress reflects the room" ([int]$mon3.summary.avg_progress -eq 100) "avg=$($mon3.summary.avg_progress)"

# ---------------------------------------------------------------------------
# 6. an idle writer is flagged as stalled
# ---------------------------------------------------------------------------
Sql "UPDATE exam_answers SET saved_at = NOW() - interval '10 minutes' WHERE attempt_id = '$attemptId';" | Out-Null
$mon4 = Json (Req $teacher "GET" "/api/v1/exams/$examId/monitor")
$me4 = Student $mon4 "student001@sunrise.demo"
Check "idle student flagged stalled" ($me4.flags -contains "stalled") "flags=$($me4.flags -join ',')"
Check "stalled counter is one" ([int]$mon4.summary.stalled -eq 1) "stalled=$($mon4.summary.stalled)"

# ---------------------------------------------------------------------------
# 7. intervention: only the owner or the college admin may end an attempt
# ---------------------------------------------------------------------------
$t2end = Req $teacher2 "POST" "/api/v1/exams/$examId/attempts/$attemptId/end" @{}
Check "another teacher cannot end the attempt (403)" ($t2end.code -eq 403) "code=$($t2end.code)"

$endRes = Req $teacher "POST" "/api/v1/exams/$examId/attempts/$attemptId/end" @{}
Check "owner ends the running attempt" ($endRes.code -eq 200) "code=$($endRes.code) body=$($endRes.body)"

$mon5 = Json (Req $teacher "GET" "/api/v1/exams/$examId/monitor")
$me5 = Student $mon5 "student001@sunrise.demo"
Check "attempt is finished on the monitor" (@("evaluated", "submitted") -contains $me5.status) "status=$($me5.status)"
Check "writing counter drops to zero" ([int]$mon5.summary.writing -eq 0) "writing=$($mon5.summary.writing)"
Check "submitted counter moves up" ([int]$mon5.summary.submitted -ge 1) "submitted=$($mon5.summary.submitted)"
Check "activity feed records the submission" `
    (@(@($mon5.events) | Where-Object { $_.type -eq "submitted" }).Count -ge 1)

$after = Req $s1 "POST" "/api/v1/exams/student/attempts/$attemptId/answers" `
    @{ question_id = $qid; answer = "B"; flagged = $false }
Check "answers are frozen after intervention" `
    (($after.code -eq 200 -and ((Json $after).saved -eq $false)) -or ($after.code -eq 409)) `
    "code=$($after.code) body=$($after.body)"

$audit = Sql "SELECT COUNT(*) FROM audit_logs WHERE action = 'exam.attempt_ended' AND entity_id = '$attemptId';"
Check "intervention is written to the audit log" ([int]$audit -ge 1) "count=$audit"

# ---------------------------------------------------------------------------
# 8. read-only monitor for a student who is still waiting
# ---------------------------------------------------------------------------
$mon6 = Json (Req $teacher "GET" "/api/v1/exams/$examId/monitor")
Check "monitor still lists the waiting students" `
    ((@($mon6.students).Count -eq $eligible) -and ([int]$mon6.summary.not_started -ge 1)) `
    "students=$(@($mon6.students).Count) not_started=$($mon6.summary.not_started)"

Cleanup-Fixtures

Write-Host "`n== Summary ==" -ForegroundColor Cyan
if ($failures -eq 0) {
    Write-Host "  ALL CHECKS PASSED" -ForegroundColor Green
    exit 0
} else {
    Write-Host "  $failures check(s) FAILED" -ForegroundColor Red
    exit 1
}
