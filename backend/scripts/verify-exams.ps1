# ============================================================================
# verify-exams.ps1 — end-to-end examination engine verification
#
# Run:  powershell -ExecutionPolicy Bypass -File backend\scripts\verify-exams.ps1
#
# Covers the full lifecycle across the three interfaces:
#   teacher studio create -> publish -> student start -> autosave -> submit
#   -> teacher grading -> results release -> student sees score
#
# Also checks:
#   * answer keys/rubrics never appear in any student payload
#   * question/option shuffle is stable across reloads
#   * duplicate submit is idempotent, second attempt is rejected
#   * cross-class isolation and staff/student endpoint separation
#   * published exams cannot be edited
#
# Fixtures: creates exams titled "VERIFY EXAM ..." in Sunrise College and
# deletes them (cascading attempts) before and after the run.
# ============================================================================

[Console]::OutputEncoding = [Text.Encoding]::UTF8
$OutputEncoding = [Text.Encoding]::UTF8
if ($env:EDURO_API) { $API = $env:EDURO_API } else { $API = "http://127.0.0.1:3001" }
$PSQL = "C:\Program Files\PostgreSQL\18\bin\psql.exe"
$failures = 0

function Check([string]$name, [bool]$cond, [string]$detail = "") {
    if ($cond) {
        Write-Host "  PASS  $name" -ForegroundColor Green
    } else {
        Write-Host "  FAIL  $name  $detail" -ForegroundColor Red
        $script:failures++
    }
}

function New-Session([string]$cookie) {
    $s = New-Object Microsoft.PowerShell.Commands.WebRequestSession
    if ($cookie) {
        $kv = $cookie -split '=', 2
        $s.Cookies.Add((New-Object System.Net.Cookie($kv[0], $kv[1], "/", "127.0.0.1")))
    }
    return $s
}

function Send-Json([string]$method, [string]$url, $body, [string]$cookie) {
    try {
        if ($null -ne $body) {
            $r = Invoke-WebRequest -Uri $url -Method $method `
                -ContentType "application/json" -WebSession (New-Session $cookie) `
                -Body ($body | ConvertTo-Json -Depth 12) -UseBasicParsing -TimeoutSec 30
        } else {
            $r = Invoke-WebRequest -Uri $url -Method $method `
                -WebSession (New-Session $cookie) -UseBasicParsing -TimeoutSec 30
        }
        return @{ code = [int]$r.StatusCode; body = $r.Content }
    } catch {
        $resp = $_.Exception.Response
        $c = if ($resp) { [int]$resp.StatusCode } else { 0 }
        $b = ""
        if ($_.ErrorDetails -and $_.ErrorDetails.Message) {
            $b = $_.ErrorDetails.Message
        } elseif ($resp) {
            try { $sr = New-Object IO.StreamReader($resp.GetResponseStream()); $b = $sr.ReadToEnd() } catch {}
        }
        return @{ code = $c; body = $b }
    }
}

function Get-Res([string]$url, [string]$cookie) {
    try {
        $r = Invoke-WebRequest -Uri $url -WebSession (New-Session $cookie) `
            -UseBasicParsing -TimeoutSec 30
        return @{ code = [int]$r.StatusCode; body = $r.Content }
    } catch {
        $resp = $_.Exception.Response
        $c = if ($resp) { [int]$resp.StatusCode } else { 0 }
        return @{ code = $c; body = "" }
    }
}

function Post-Json([string]$url, $body, [string]$cookie) {
    return Send-Json "POST" $url $body $cookie
}

function Put-Json([string]$url, $body, [string]$cookie) {
    return Send-Json "PUT" $url $body $cookie
}

function Session-Cookie([hashtable]$res) {
    $raw = $res.headers["Set-Cookie"]
    if (-not $raw) { return $null }
    $first = @($raw)[0]
    if ($first -match '^(edupro_session=[^;]+)') { return $Matches[1] }
    return $null
}

function Login([string]$email, [string]$pw) {
    try {
        $r = Invoke-WebRequest -Uri "$API/api/v1/auth/login" -Method Post `
            -ContentType "application/json" `
            -Body (@{ email = $email; password = $pw } | ConvertTo-Json) `
            -UseBasicParsing -TimeoutSec 30
        $raw = $r.Headers["Set-Cookie"]
        if ($raw -and (@($raw)[0] -match '^(edupro_session=[^;]+)')) { return $Matches[1] }
    } catch {}
    return $null
}

# Any private grading material in a student response is a failure.
function Test-KeyLeak([string]$body) {
    return $body -match '"(correct|accepted|accepted_answers|pairs|rubric|tolerance|case_sensitive|explanation)"\s*:'
}

function Cleanup-Fixtures {
    if (-not (Test-Path $PSQL)) { return }
    & $PSQL -U postgres -h 127.0.0.1 -d edupro -w -q -c `
        "DELETE FROM exams WHERE title LIKE 'VERIFY EXAM%' AND tenant_id = (SELECT id FROM colleges WHERE slug = 'sunrise-college');" | Out-Null
}

Write-Host "`n== EduPro examination engine verification ==" -ForegroundColor Cyan
Write-Host "API: $API`n"

$health = Get-Res "$API/api/v1/health" $null
Check "health endpoint responds" ($health.code -eq 200)

Cleanup-Fixtures

# ---------------------------------------------------------------------------
# 1. authentication and role separation
# ---------------------------------------------------------------------------
$teacher = Login "teacher1@sunrise.demo" "Teacher@1234"
Check "teacher login" ($null -ne $teacher)

$student = Login "student001@sunrise.demo" "Student@1234"
Check "student login (BCA, II Year, A)" ($null -ne $student)

$otherStudent = Login "student002@sunrise.demo" "Student@1234"
Check "second student login (B.Tech)" ($null -ne $otherStudent)

$superAdmin = Login "super@edupro.demo" "Super@1234"
Check "super admin login" ($null -ne $superAdmin)

$anon = Get-Res "$API/api/v1/exams" $null
Check "unauthenticated staff list rejected" ($anon.code -eq 401) "code=$($anon.code)"

$anonStudent = Get-Res "$API/api/v1/exams/student/exams" $null
Check "unauthenticated student list rejected" ($anonStudent.code -eq 401) "code=$($anonStudent.code)"

if (-not ($teacher -and $student -and $otherStudent -and $superAdmin)) {
    Write-Host "`nCannot continue without sessions." -ForegroundColor Yellow
    exit 1
}

$studentStaff = Get-Res "$API/api/v1/exams" $student
Check "student cannot open teacher studio list" ($studentStaff.code -eq 403) "code=$($studentStaff.code)"

$teacherStudentList = Get-Res "$API/api/v1/exams/student/exams" $teacher
$teacherStudentListJson = $null
try { $teacherStudentListJson = $teacherStudentList.body | ConvertFrom-Json } catch {}
Check "teacher portal list exposes no student papers" (($teacherStudentList.code -eq 200) -and (@($teacherStudentListJson.items).Count -eq 0)) "code=$($teacherStudentList.code)"

# ---------------------------------------------------------------------------
# 2. teacher creates the paper
# ---------------------------------------------------------------------------
$start = (Get-Date).ToUniversalTime().AddMinutes(-2).ToString("yyyy-MM-ddTHH:mm:ssZ")
$end = (Get-Date).ToUniversalTime().AddHours(2).ToString("yyyy-MM-ddTHH:mm:ssZ")

$questions = @(
    @{
        section_title = "Objective"
        qtype = "mcq"; prompt = "Which data structure works on FIFO?"; marks = 2
        difficulty = "easy"; topic = "Linear structures"
        explanation = "SECRET_EXPLANATION queue is FIFO."
        config = @{
            options = @(
                @{ id = "A"; text = "Queue" }, @{ id = "B"; text = "Stack" },
                @{ id = "C"; text = "Tree" }, @{ id = "D"; text = "Graph" }
            )
            correct = @("A")
        }
    },
    @{
        section_title = "Objective"
        qtype = "multiple_select"; prompt = "Which are linear data structures?"; marks = 2
        difficulty = "medium"; topic = "Linear structures"
        config = @{
            options = @(
                @{ id = "A"; text = "Array" }, @{ id = "B"; text = "Queue" },
                @{ id = "C"; text = "Tree" }, @{ id = "D"; text = "Linked list" }
            )
            correct = @("A", "B", "D")
        }
    },
    @{
        section_title = "Objective"
        qtype = "true_false"; prompt = "A stack follows LIFO order."; marks = 1
        difficulty = "easy"; topic = "Linear structures"
        config = @{ correct = @("A") }
    },
    @{
        section_title = "Objective"
        qtype = "fill_blank"; prompt = "Visiting every node of a tree once is called ____."; marks = 1
        difficulty = "easy"; topic = "Trees"
        config = @{ accepted = @("traversal", "tree traversal"); case_sensitive = $false }
    },
    @{
        section_title = "Objective"
        qtype = "numerical"; prompt = "Enter the verification constant: 42."; marks = 2
        difficulty = "medium"; topic = "Numbers"
        config = @{ answer = 42; tolerance = 0.5 }
    },
    @{
        section_title = "Objective"
        qtype = "matching"; prompt = "Match each structure with its order."; marks = 2
        difficulty = "medium"; topic = "Linear structures"
        config = @{
            left = @(@{ id = "L1"; text = "Stack" }, @{ id = "L2"; text = "Queue" })
            right = @(@{ id = "R1"; text = "LIFO" }, @{ id = "R2"; text = "FIFO" })
            pairs = @(@{ left = "L1"; right = "R1" }, @{ left = "L2"; right = "R2" })
        }
    },
    @{
        section_title = "Objective"
        qtype = "ordering"; prompt = "Order the software phases."; marks = 2
        difficulty = "medium"; topic = "Process"
        config = @{
            items = @(
                @{ id = "I1"; text = "Compile" }, @{ id = "I2"; text = "Requirement" },
                @{ id = "I3"; text = "Test" }
            )
            correct = @("I2", "I1", "I3")
        }
    },
    @{
        section_title = "Descriptive"
        qtype = "short_answer"; prompt = "Why can a linked list grow without reallocating its whole storage?"; marks = 5
        difficulty = "medium"; topic = "Memory"
        config = @{ word_limit = 120; rubric = "SECRET_RUBRIC mentions nodes and pointers." }
    }
)

$payload = @{
    title = "VERIFY EXAM data structures"
    subject = "Data Structures"
    course = "BCA"
    class = "II Year"
    section = "A"
    academic_year = "2026-27"
    exam_type = "internal"
    instructions = "Answer all questions. Autosave is enabled."
    duration_minutes = 60
    passing_marks = 7
    attempts_allowed = 1
    negative_marking = $false
    shuffle_questions = $true
    shuffle_options = $true
    show_one_question_at_a_time = $false
    allow_previous_navigation = $true
    autosave = $true
    show_result_immediately = $false
    show_correct_answers = $false
    late_entry_allowed = $true
    start_at = $start
    end_at = $end
    questions = $questions
}

$created = Post-Json "$API/api/v1/exams" $payload $teacher
Check "teacher creates exam" ($created.code -eq 200) "code=$($created.code) body=$($created.body)"
$examId = $null
try { $examId = ($created.body | ConvertFrom-Json).id } catch {}
Check "exam id returned" ([bool]$examId)

if (-not $examId) {
    Cleanup-Fixtures
    Write-Host "`nCannot continue without an exam id." -ForegroundColor Yellow
    exit 1
}

$detail = Get-Res "$API/api/v1/exams/$examId" $teacher
$detailJson = $null
try { $detailJson = $detail.body | ConvertFrom-Json } catch {}
Check "teacher detail loads" ($detail.code -eq 200 -and $null -ne $detailJson)
Check "eight questions stored" (@($detailJson.questions).Count -eq 8) "count=$(@($detailJson.questions).Count)"
Check "total marks computed (17)" ([double]$detailJson.exam.total_marks -eq 17) "total=$($detailJson.exam.total_marks)"
Check "answer key visible to teacher" ($detail.body -match '"correct"\s*:\s*\[')
Check "rubric visible to teacher" ($detail.body -match 'SECRET_RUBRIC')

# ---------------------------------------------------------------------------
# 3. publish and student visibility
# ---------------------------------------------------------------------------
$publish = Post-Json "$API/api/v1/exams/$examId/publish" @{} $teacher
Check "teacher publishes exam" ($publish.code -eq 200) "code=$($publish.code) body=$($publish.body)"

$afterPublish = Get-Res "$API/api/v1/exams/$examId" $teacher
Check "status is published" ($afterPublish.body -match '"status"\s*:\s*"published"')

$edit = Put-Json "$API/api/v1/exams/$examId" $payload $teacher
Check "published exam cannot be edited" ($edit.code -eq 409) "code=$($edit.code)"

$list = Get-Res "$API/api/v1/exams/student/exams" $student
$listJson = $list.body | ConvertFrom-Json
$entry = @($listJson.items) | Where-Object { $_.id -eq $examId }
Check "eligible student sees published paper" ($null -ne $entry)
Check "student list hides keys" (-not (Test-KeyLeak $list.body))

$otherList = Get-Res "$API/api/v1/exams/student/exams" $otherStudent
$otherEntry = @(($otherList.body | ConvertFrom-Json).items) | Where-Object { $_.id -eq $examId }
Check "other class does not see the paper" ($null -eq $otherEntry)

$superList = Get-Res "$API/api/v1/exams" $superAdmin
Check "super admin sees cross-college list" ($superList.body -match [regex]::Escape($examId))
Check "super admin list hides keys" (-not (Test-KeyLeak $superList.body))

# ---------------------------------------------------------------------------
# 4. student starts the attempt
# ---------------------------------------------------------------------------
$startRes = Post-Json "$API/api/v1/exams/student/exams/$examId/start" @{} $student
Check "student starts attempt" ($startRes.code -eq 200) "code=$($startRes.code) body=$($startRes.body)"
$startJson = $startRes.body | ConvertFrom-Json
$attemptId = $startJson.attempt_id
Check "attempt id returned" ([bool]$attemptId)
Check "fresh attempt (not resumed)" ($startJson.resumed -eq $false)
Check "deadline is server-issued" ([bool]$startJson.deadline_at)
Check "start response has server clock" ([bool]$startJson.server_now)

$again = Post-Json "$API/api/v1/exams/student/exams/$examId/start" @{} $student
$againJson = $again.body | ConvertFrom-Json
Check "restart resumes the same live attempt" (($again.code -eq 200) -and ($againJson.attempt_id -eq $attemptId) -and $againJson.resumed)

$attempt = Get-Res "$API/api/v1/exams/student/attempts/$attemptId" $student
$attemptJson = $attempt.body | ConvertFrom-Json
Check "attempt payload loads" ($attempt.code -eq 200 -and $null -ne $attemptJson)
Check "attempt payload hides all keys and rubrics" (-not (Test-KeyLeak $attempt.body))
Check "student payload omits explanation text" (-not ($attempt.body -match 'SECRET_EXPLANATION'))
Check "remaining seconds is server-computed" ([int]$attemptJson.remaining_seconds -gt 3000)
Check "eight questions delivered" (@($attemptJson.questions).Count -eq 8)

$firstOrder = (@($attemptJson.questions) | ForEach-Object { $_.id }) -join ","
$attempt2 = Get-Res "$API/api/v1/exams/student/attempts/$attemptId" $student
$attemptJson2 = $attempt2.body | ConvertFrom-Json
$secondOrder = (@($attemptJson2.questions) | ForEach-Object { $_.id }) -join ","
Check "question shuffle is stable across reloads" ($firstOrder -eq $secondOrder)

$mcq = @($attemptJson.questions) | Where-Object { $_.qtype -eq "mcq" }
$mcqOptionOrder1 = (@($mcq.options) | ForEach-Object { $_.id }) -join ","
$attempt3 = Get-Res "$API/api/v1/exams/student/attempts/$attemptId" $student
$mcq3 = @(($attempt3.body | ConvertFrom-Json).questions) | Where-Object { $_.qtype -eq "mcq" }
$mcqOptionOrder2 = (@($mcq3.options) | ForEach-Object { $_.id }) -join ","
Check "option shuffle is stable across reloads" ($mcqOptionOrder1 -eq $mcqOptionOrder2)

$otherAccess = Get-Res "$API/api/v1/exams/student/attempts/$attemptId" $otherStudent
Check "another student cannot read the attempt" ($otherAccess.code -eq 403) "code=$($otherAccess.code)"

# ---------------------------------------------------------------------------
# 5. autosave the whole paper
# ---------------------------------------------------------------------------
$answers = @{}
foreach ($q in @($attemptJson.questions)) {
    switch ($q.qtype) {
        "mcq"             { $answers[$q.id] = "A" }
        "multiple_select" { $answers[$q.id] = @("A", "B", "D") }
        "true_false"      { $answers[$q.id] = "A" }
        "fill_blank"      { $answers[$q.id] = "Traversal" }
        "numerical"       { $answers[$q.id] = "42.3" }
        "matching"        { $answers[$q.id] = @{ L1 = "R1"; L2 = "R2" } }
        "ordering"        { $answers[$q.id] = @("I2", "I1", "I3") }
        default           { $answers[$q.id] = "Nodes store pointers to the next node, so new nodes are allocated individually and no contiguous block needs to grow." }
    }
}

$saveFailures = 0
foreach ($qid in $answers.Keys) {
    $res = Post-Json "$API/api/v1/exams/student/attempts/$attemptId/answers" `
        @{ question_id = $qid; answer = $answers[$qid]; flagged = $false } $student
    if ($res.code -ne 200 -or -not (($res.body | ConvertFrom-Json).saved)) {
        $saveFailures++
    }
}
Check "all eight answers autosaved" ($saveFailures -eq 0) "failures=$saveFailures"

$savedAttempt = Get-Res "$API/api/v1/exams/student/attempts/$attemptId" $student
$savedJson = $savedAttempt.body | ConvertFrom-Json
$orderingQ = @($savedJson.questions) | Where-Object { $_.qtype -eq "ordering" }
$storedOrder = @($savedJson.answers.($orderingQ.id)) -join ","
Check "autosaved ordering answer round-trips" ($storedOrder -eq "I2,I1,I3") "stored=$storedOrder"

# ---------------------------------------------------------------------------
# 6. submit and objective grading
# ---------------------------------------------------------------------------
$submit = Post-Json "$API/api/v1/exams/student/attempts/$attemptId/submit" @{} $student
Check "student submits attempt" ($submit.code -eq 200) "code=$($submit.code) body=$($submit.body)"
$submitJson = $submit.body | ConvertFrom-Json
Check "attempt moves to submitted" ($submitJson.attempt.status -eq "submitted") "status=$($submitJson.attempt.status)"
Check "manual marking queued (1 descriptive)" ([int]$submitJson.attempt.manual_pending -eq 1)
Check "score hidden before release" ($null -eq $submitJson.attempt.score)
Check "result hidden before release" ($submitJson.attempt.result_visible -eq $false)

$resubmit = Post-Json "$API/api/v1/exams/student/attempts/$attemptId/submit" @{} $student
Check "duplicate submit is idempotent" (($resubmit.code -eq 200) -and (($resubmit.body | ConvertFrom-Json).ok))

$lateSave = Post-Json "$API/api/v1/exams/student/attempts/$attemptId/answers" `
    @{ question_id = $mcq.id; answer = "B"; flagged = $false } $student
$lateJson = $lateSave.body | ConvertFrom-Json
Check "answer changes rejected after submit" (($lateSave.code -eq 200) -and (-not $lateJson.saved) -and ($lateJson.status -eq "submitted"))

$others = Get-Res "$API/api/v1/exams/$examId/submissions" $student
Check "student cannot open the control centre" ($others.code -eq 403) "code=$($others.code)"

$subs = Get-Res "$API/api/v1/exams/$examId/submissions" $teacher
$subsJson = $subs.body | ConvertFrom-Json
Check "teacher sees one submission" (@($subsJson.attempts).Count -eq 1) "count=$(@($subsJson.attempts).Count)"
$row = @($subsJson.attempts)[0]
Check "objective auto-grade totals 12/17" ([double]$row.score -eq 12) "score=$($row.score)"
Check "answered progress reaches 8/8" (([int]$row.answered_count -eq 8) -and ([int]$row.questions_count -eq 8))
Check "attempt counts as started" (([int]$subsJson.started_total -eq 1) -and ([int]$subsJson.not_started -ge 1))

$gradeDetail = Get-Res "$API/api/v1/exams/$examId/attempts/$attemptId" $teacher
$gradeJson = $gradeDetail.body | ConvertFrom-Json
Check "teacher sees answers and key" (($gradeDetail.code -eq 200) -and ($gradeDetail.body -match '"correct"\s*:') -and ($gradeDetail.body -match 'SECRET_RUBRIC'))
Check "teacher detail carries eight graded rows" (@($gradeJson.answers).Count -eq 8)

$manualQ = @($gradeJson.questions) | Where-Object { $_.qtype -eq "short_answer" }
$gradeRes = Post-Json "$API/api/v1/exams/$examId/attempts/$attemptId/grade" @{
    grades = @(@{ question_id = $manualQ.id; awarded_marks = 4; feedback = "Good structure; name pointers explicitly." })
} $teacher
Check "teacher saves rubric marks" ($gradeRes.code -eq 200) "code=$($gradeRes.code) body=$($gradeRes.body)"

$subsAfter = (Get-Res "$API/api/v1/exams/$examId/submissions" $teacher).body | ConvertFrom-Json
$rowAfter = @($subsAfter.attempts)[0]
Check "attempt fully evaluated after marking" ($rowAfter.status -eq "evaluated") "status=$($rowAfter.status)"
Check "final score is 16/17" ([double]$rowAfter.score -eq 16) "score=$($rowAfter.score)"
Check "no manual marking left" ([int]$rowAfter.manual_pending -eq 0)

# ---------------------------------------------------------------------------
# 7. release results and student view
# ---------------------------------------------------------------------------
$release = Post-Json "$API/api/v1/exams/$examId/publish-results" @{} $teacher
Check "teacher releases results" ($release.code -eq 200) "code=$($release.code) body=$($release.body)"

$finalList = (Get-Res "$API/api/v1/exams/student/exams" $student).body | ConvertFrom-Json
$finalEntry = @($finalList.items) | Where-Object { $_.id -eq $examId }
Check "student sees released result" ($finalEntry.attempt.result_visible -eq $true)
Check "student sees final score 16" ([double]$finalEntry.attempt.score -eq 16) "score=$($finalEntry.attempt.score)"
Check "attempts used is 1" ([int]$finalEntry.attempts_used -eq 1)

$finalAttempt = Get-Res "$API/api/v1/exams/student/attempts/$attemptId" $student
$finalJson = $finalAttempt.body | ConvertFrom-Json
Check "attempt endpoint reports the released score" (($finalJson.attempt.result_visible -eq $true) -and ([double]$finalJson.attempt.score -eq 16))
Check "keys stay hidden after release" (-not (Test-KeyLeak $finalAttempt.body))
Check "rubric stays hidden after release" (-not ($finalAttempt.body -match 'SECRET_RUBRIC'))

$second = Post-Json "$API/api/v1/exams/student/exams/$examId/start" @{} $student
Check "second attempt rejected (attempts used)" ($second.code -eq 409) "code=$($second.code) body=$($second.body)"

# ---------------------------------------------------------------------------
# 8. audit trail
# ---------------------------------------------------------------------------
if (Test-Path $PSQL) {
    $auditCount = & $PSQL -U postgres -h 127.0.0.1 -d edupro -w -t -A -c `
        "SELECT COUNT(*) FROM audit_logs WHERE entity_id = '$examId' AND action LIKE 'exam.%';"
    $attemptAuditCount = & $PSQL -U postgres -h 127.0.0.1 -d edupro -w -t -A -c `
        "SELECT COUNT(*) FROM audit_logs WHERE entity_id = '$attemptId' AND action LIKE 'exam.attempt.%';"
    Check "exam lifecycle is audited" (([int]$auditCount -ge 3) -and ([int]$attemptAuditCount -ge 3)) "exam=$auditCount attempt=$attemptAuditCount"
} else {
    Write-Host "  SKIP  audit check (psql not found)" -ForegroundColor Yellow
}

# ---------------------------------------------------------------------------
# cleanup + summary
# ---------------------------------------------------------------------------
Cleanup-Fixtures

Write-Host "`n== Summary ==" -ForegroundColor Cyan
if ($failures -eq 0) {
    Write-Host "  ALL CHECKS PASSED" -ForegroundColor Green
    exit 0
} else {
    Write-Host "  $failures check(s) FAILED" -ForegroundColor Red
    exit 1
}
