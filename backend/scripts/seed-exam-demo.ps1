# ============================================================================
# seed-exam-demo.ps1 — recreates the exam demo fixtures for Sunrise College
#
# Run:  powershell -ExecutionPolicy Bypass -File backend\scripts\seed-exam-demo.ps1
# Requires: API on :3001
#
# Produces:
#   * DEMO - Data Structures unit test   (published, open now, window 6h)
#       - student001 submitted, all objective answers correct, 1 descriptive
#         answer awaiting rubric marking
#       - student009 submitted, five objective answers correct, fully graded
#       - student017 writing now with two autosaved answers
#   * DEMO - Operating Systems midterm    (draft for the teacher studio)
#
# Fixtures are prefixed "DEMO - " and are deleted/recreated on every run, so
# this never touches the VERIFY fixtures or real data.
# ============================================================================

[Console]::OutputEncoding = [Text.Encoding]::UTF8
$OutputEncoding = [Text.Encoding]::UTF8
if ($env:EDURO_API) { $API = $env:EDURO_API } else { $API = "http://127.0.0.1:3001" }
$PSQL = "C:\Program Files\PostgreSQL\18\bin\psql.exe"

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
            $r = Invoke-WebRequest -Uri $url -Method $method -ContentType "application/json" `
                -WebSession (New-Session $cookie) -Body ($body | ConvertTo-Json -Depth 12) `
                -UseBasicParsing -TimeoutSec 30
        } else {
            $r = Invoke-WebRequest -Uri $url -Method $method -WebSession (New-Session $cookie) `
                -UseBasicParsing -TimeoutSec 30
        }
        return $r.Content
    } catch {
        Write-Host "  request failed: $method $url -> $($_.Exception.Message)" -ForegroundColor Red
        if ($_.ErrorDetails.Message) { Write-Host "  $($_.ErrorDetails.Message)" -ForegroundColor Red }
        return $null
    }
}

function Login([string]$email, [string]$pw) {
    try {
        $r = Invoke-WebRequest -Uri "$API/api/v1/auth/login" -Method Post -ContentType "application/json" `
            -Body (@{ email = $email; password = $pw } | ConvertTo-Json) -UseBasicParsing -TimeoutSec 30
        $raw = $r.Headers["Set-Cookie"]
        if ($raw -and (@($raw)[0] -match '^(edupro_session=[^;]+)')) { return $Matches[1] }
    } catch {}
    return $null
}

function Start-Attempt([string]$cookie, [string]$examId) {
    $raw = Send-Json "POST" "$API/api/v1/exams/student/exams/$examId/start" @{} $cookie
    if (-not $raw) { return $null }
    return $raw | ConvertFrom-Json
}

function Save-Answer([string]$cookie, [string]$attemptId, [string]$qid, $answer) {
    $raw = Send-Json "POST" "$API/api/v1/exams/student/attempts/$attemptId/answers" `
        @{ question_id = $qid; answer = $answer; flagged = $false } $cookie
    if ($null -eq $raw) { throw "save failed for $qid" }
    return $raw | ConvertFrom-Json
}

function Submit-Attempt([string]$cookie, [string]$attemptId) {
    return (Send-Json "POST" "$API/api/v1/exams/student/attempts/$attemptId/submit" @{} $cookie) | ConvertFrom-Json
}

Write-Host "`n== Seeding exam demo fixtures ==" -ForegroundColor Cyan

if (Test-Path $PSQL) {
    & $PSQL -U postgres -h 127.0.0.1 -d edupro -w -q -c `
        "DELETE FROM exams WHERE title LIKE 'DEMO - %' AND tenant_id = (SELECT id FROM colleges WHERE slug = 'sunrise-college');" | Out-Null
}

$teacher = Login "teacher1@sunrise.demo" "Teacher@1234"
if (-not $teacher) { Write-Host "teacher login failed" -ForegroundColor Red; exit 1 }
$s1 = Login "student001@sunrise.demo" "Student@1234"
$s9 = Login "student009@sunrise.demo" "Student@1234"
$s17 = Login "student017@sunrise.demo" "Student@1234"
if (-not ($s1 -and $s9 -and $s17)) { Write-Host "student logins failed" -ForegroundColor Red; exit 1 }

$start = (Get-Date).ToUniversalTime().AddMinutes(-15).ToString("yyyy-MM-ddTHH:mm:ssZ")
$end = (Get-Date).ToUniversalTime().AddHours(6).ToString("yyyy-MM-ddTHH:mm:ssZ")

# ---------------------------------------------------------------------------
# Published paper with attempts
# ---------------------------------------------------------------------------
$questions = @(
    @{
        section_title = "Section A - Objective"
        qtype = "mcq"; prompt = "Which data structure processes elements in FIFO order?"; marks = 2
        difficulty = "easy"; topic = "Linear structures"
        explanation = "A queue inserts at the rear and removes from the front."
        config = @{
            options = @(
                @{ id = "A"; text = "Queue" }, @{ id = "B"; text = "Stack" },
                @{ id = "C"; text = "Binary tree" }, @{ id = "D"; text = "Graph" }
            )
            correct = @("A")
        }
    },
    @{
        section_title = "Section A - Objective"
        qtype = "multiple_select"; prompt = "Which of these are linear data structures?"; marks = 2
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
        section_title = "Section A - Objective"
        qtype = "true_false"; prompt = "A stack removes the most recently inserted element first."; marks = 1
        difficulty = "easy"; topic = "Linear structures"
        config = @{ correct = @("A") }
    },
    @{
        section_title = "Section A - Objective"
        qtype = "fill_blank"; prompt = "Visiting every node of a tree exactly once is called ____."; marks = 1
        difficulty = "easy"; topic = "Trees"
        config = @{ accepted = @("traversal", "tree traversal"); case_sensitive = $false }
    },
    @{
        section_title = "Section A - Objective"
        qtype = "numerical"; prompt = "A hash table with 40 slots stores 30 keys. Enter its load factor rounded to one decimal."; marks = 2
        difficulty = "medium"; topic = "Hashing"
        config = @{ answer = 0.8; tolerance = 0.05 }
    },
    @{
        section_title = "Section A - Objective"
        qtype = "matching"; prompt = "Match each structure with its defining order."; marks = 2
        difficulty = "medium"; topic = "Linear structures"
        config = @{
            left = @(@{ id = "L1"; text = "Stack" }, @{ id = "L2"; text = "Queue" })
            right = @(@{ id = "R1"; text = "LIFO" }, @{ id = "R2"; text = "FIFO" })
            pairs = @(@{ left = "L1"; right = "R1" }, @{ left = "L2"; right = "R2" })
        }
    },
    @{
        section_title = "Section A - Objective"
        qtype = "ordering"; prompt = "Place the phases of a compiler in execution order."; marks = 2
        difficulty = "medium"; topic = "Compilers"
        config = @{
            items = @(
                @{ id = "I1"; text = "Lexical analysis" }, @{ id = "I2"; text = "Syntax analysis" },
                @{ id = "I3"; text = "Code generation" }
            )
            correct = @("I1", "I2", "I3")
        }
    },
    @{
        section_title = "Section B - Descriptive"
        qtype = "short_answer"; prompt = "Explain why a linked list can grow without reallocating its entire storage, and name one trade-off."; marks = 5
        difficulty = "medium"; topic = "Memory"
        config = @{ word_limit = 120; rubric = "Expect individual node allocation, pointer links, and a mention of cache locality or pointer overhead." }
    }
)

$payload = @{
    title = "DEMO - Data Structures unit test"
    subject = "Data Structures"
    course = "BCA"
    class = "II Year"
    section = "A"
    academic_year = "2026-27"
    exam_type = "internal"
    instructions = "Answer every question. Objective answers save automatically; the descriptive answer is marked by your teacher."
    duration_minutes = 60
    passing_marks = 7
    attempts_allowed = 1
    negative_marking = $false
    shuffle_questions = $true
    shuffle_options = $true
    autosave = $true
    show_result_immediately = $false
    show_correct_answers = $false
    late_entry_allowed = $true
    start_at = $start
    end_at = $end
    questions = $questions
}

$createdRaw = Send-Json "POST" "$API/api/v1/exams" $payload $teacher
$examId = ($createdRaw | ConvertFrom-Json).id
if (-not $examId) { Write-Host "exam create failed" -ForegroundColor Red; exit 1 }
Send-Json "POST" "$API/api/v1/exams/$examId/publish" @{} $teacher | Out-Null
Write-Host "  published DEMO - Data Structures unit test ($examId)"

# student001: every answer, leaves the descriptive answer for manual marking
$attempt1 = Start-Attempt $s1 $examId
$paper1 = (Send-Json "GET" "$API/api/v1/exams/student/attempts/$($attempt1.attempt_id)" $null $s1) | ConvertFrom-Json
foreach ($q in @($paper1.questions)) {
    switch ($q.qtype) {
        "mcq"             { Save-Answer $s1 $attempt1.attempt_id $q.id "A" | Out-Null }
        "multiple_select" { Save-Answer $s1 $attempt1.attempt_id $q.id @("A", "B", "D") | Out-Null }
        "true_false"      { Save-Answer $s1 $attempt1.attempt_id $q.id "A" | Out-Null }
        "fill_blank"      { Save-Answer $s1 $attempt1.attempt_id $q.id "Traversal" | Out-Null }
        "numerical"       { Save-Answer $s1 $attempt1.attempt_id $q.id "0.8" | Out-Null }
        "matching"        { Save-Answer $s1 $attempt1.attempt_id $q.id @{ L1 = "R1"; L2 = "R2" } | Out-Null }
        "ordering"        { Save-Answer $s1 $attempt1.attempt_id $q.id @("I1", "I2", "I3") | Out-Null }
        default           { Save-Answer $s1 $attempt1.attempt_id $q.id "Each node is allocated separately and linked by pointers, so the list never needs one contiguous block to grow. The trade-off is extra memory per node and weaker cache locality." | Out-Null }
    }
}
Submit-Attempt $s1 $attempt1.attempt_id | Out-Null
Write-Host "  student001 submitted (1 descriptive answer awaiting marking)"

# student009: five objective answers only, fully auto-graded
$attempt9 = Start-Attempt $s9 $examId
$paper9 = (Send-Json "GET" "$API/api/v1/exams/student/attempts/$($attempt9.attempt_id)" $null $s9) | ConvertFrom-Json
$objective = @($paper9.questions) | Where-Object { $_.qtype -in @("mcq", "multiple_select", "true_false", "fill_blank", "numerical") }
foreach ($q in $objective) {
    switch ($q.qtype) {
        "mcq"             { Save-Answer $s9 $attempt9.attempt_id $q.id "A" | Out-Null }
        "multiple_select" { Save-Answer $s9 $attempt9.attempt_id $q.id @("A", "B", "D") | Out-Null }
        "true_false"      { Save-Answer $s9 $attempt9.attempt_id $q.id "A" | Out-Null }
        "fill_blank"      { Save-Answer $s9 $attempt9.attempt_id $q.id "Traversal" | Out-Null }
        "numerical"       { Save-Answer $s9 $attempt9.attempt_id $q.id "0.8" | Out-Null }
    }
}
Submit-Attempt $s9 $attempt9.attempt_id | Out-Null
Write-Host "  student009 submitted (objective only, fully graded)"

# student017: still writing, two answers autosaved
$attempt17 = Start-Attempt $s17 $examId
$paper17 = (Send-Json "GET" "$API/api/v1/exams/student/attempts/$($attempt17.attempt_id)" $null $s17) | ConvertFrom-Json
$firstTwo = @($paper17.questions) | Select-Object -First 2
foreach ($q in $firstTwo) {
    switch ($q.qtype) {
        "mcq"             { Save-Answer $s17 $attempt17.attempt_id $q.id "A" | Out-Null }
        "multiple_select" { Save-Answer $s17 $attempt17.attempt_id $q.id @("A", "B") | Out-Null }
        "true_false"      { Save-Answer $s17 $attempt17.attempt_id $q.id "A" | Out-Null }
        "fill_blank"      { Save-Answer $s17 $attempt17.attempt_id $q.id "Traversal" | Out-Null }
        "numerical"       { Save-Answer $s17 $attempt17.attempt_id $q.id "0.8" | Out-Null }
        "matching"        { Save-Answer $s17 $attempt17.attempt_id $q.id @{ L1 = "R1"; L2 = "R2" } | Out-Null }
        "ordering"        { Save-Answer $s17 $attempt17.attempt_id $q.id @("I1", "I2", "I3") | Out-Null }
        default           { Save-Answer $s17 $attempt17.attempt_id $q.id "A linked list allocates nodes individually." | Out-Null }
    }
}
Write-Host "  student017 is writing now (2 autosaved answers)"

# ---------------------------------------------------------------------------
# Draft paper for the studio
# ---------------------------------------------------------------------------
$draftQuestions = @(
    @{
        section_title = "Short answers"
        qtype = "short_answer"; prompt = "Describe the difference between a process and a thread."; marks = 5
        difficulty = "easy"; topic = "Processes"
        config = @{ word_limit = 150; rubric = "Process has its own address space; threads share memory and open files." }
    },
    @{
        section_title = "Short answers"
        qtype = "short_answer"; prompt = "When does thrashing happen and how can the OS recover from it?"; marks = 5
        difficulty = "hard"; topic = "Memory"
        config = @{ word_limit = 200; rubric = "Mention excessive paging and workload reduction or more memory." }
    },
    @{
        section_title = "Objective"
        qtype = "mcq"; prompt = "Which scheduling algorithm can starve long jobs?"; marks = 2
        difficulty = "medium"; topic = "Scheduling"
        config = @{
            options = @(
                @{ id = "A"; text = "First come, first served" }, @{ id = "B"; text = "Shortest job first" },
                @{ id = "C"; text = "Round robin" }, @{ id = "D"; text = "FIFO" }
            )
            correct = @("B")
        }
    },
    @{
        section_title = "Objective"
        qtype = "true_false"; prompt = "A deadlock requires at least one preemptible resource."; marks = 1
        difficulty = "medium"; topic = "Deadlocks"
        config = @{ correct = @("B") }
    }
)

$tomorrow = (Get-Date).ToUniversalTime().AddDays(1).ToString("yyyy-MM-ddTHH:mm:ssZ")
$dayAfter = (Get-Date).ToUniversalTime().AddDays(1).AddHours(2).ToString("yyyy-MM-ddTHH:mm:ssZ")

$draft = @{
    title = "DEMO - Operating Systems midterm"
    subject = "Operating Systems"
    course = "BCA"
    class = "II Year"
    section = "A"
    academic_year = "2026-27"
    exam_type = "midterm"
    instructions = "Draft paper. Add the remaining units before publishing."
    duration_minutes = 90
    passing_marks = 5
    attempts_allowed = 1
    negative_marking = $false
    shuffle_questions = $true
    shuffle_options = $true
    autosave = $true
    show_result_immediately = $false
    show_correct_answers = $false
    late_entry_allowed = $false
    start_at = $tomorrow
    end_at = $dayAfter
    questions = $draftQuestions
}

$draftRaw = Send-Json "POST" "$API/api/v1/exams" $draft $teacher
if ($draftRaw) {
    Write-Host "  draft DEMO - Operating Systems midterm created"
}

Write-Host "`nDone. Open the exams tab as teacher1 or student001." -ForegroundColor Green
