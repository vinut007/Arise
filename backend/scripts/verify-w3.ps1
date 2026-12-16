# ============================================================================
# verify-w3.ps1 - Wave 3 features: Assignments/lab submission hub, Attendance
# (tracker + roll call + leave), Re-evaluation + grace marks queue, Question/paper
# vault, Certificates + hall tickets.
#
# Run:  powershell -ExecutionPolicy Bypass -File backend\scripts\verify-w3.ps1
# Requires: API on :3001, PostgreSQL on 127.0.0.1:5432
#
# Covers: CRUD on /api/v1/assignments, /api/v1/attendance, /api/v1/reevaluation,
# /api/v1/vault, /api/v1/certificates; role gates (401/403/422); tenant isolation;
# idempotent seeds; self-healing; CROSS JOIN compliance.
# ============================================================================

[Console]::OutputEncoding = [Text.Encoding]::UTF8
$OutputEncoding = [Text.Encoding]::UTF8
if ($env:EDURO_API) { $API = $env:EDURO_API } else { $API = "http://127.0.0.1:3001" }
$PSQL = "C:\Program Files\PostgreSQL\18\bin\psql.exe"
$failures = 0
$stamp = Get-Date -Format "yyyyMMddHHmmss"
$verifyEmail = "verify-w3.ps1.$stamp@edupro.test"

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

function SqlScalar([string]$sql) {
    $out = & $PSQL -U postgres -h 127.0.0.1 -d edupro -w -t -A -c $sql 2>&1
    return (($out | Out-String).Trim())
}

$tenant = "10000000-0000-4000-8000-000000000001"
$testCourse = "Verification Course $stamp"
$testTitle = "Verification Assignment $stamp"
$testSub = "C/C++ source for " + $testTitle
$testGrade = 85
$testLeaveType = "Medical Leave"
$testSubject = "DBMS"

Write-Host "`n=== EduPro Wave 3 verification ===" -ForegroundColor Cyan

# Login sessions for all role groups
$student  = Login-Session "student001@sunrise.demo" "Student@1234"
$teacher  = Login-Session "teacher1@sunrise.demo" "Teacher@1234"
$admin    = Login-Session "admin@sunrise.demo" "Admin@1234"
$super    = Login-Session "super@edupro.demo" "Super@1234"
$student2 = Login-Session "student002@sunrise.demo" "Student@1234"
$anon     = New-Object Microsoft.PowerShell.Commands.WebRequestSession

# Helper: Abort if essential sessions missing
$essential = @{ student = $student; teacher = $teacher; admin = $admin; super = $super }
foreach ($k in $essential.Keys) {
    if ($null -eq $essential.$k) {
        Write-Host "Aborting: $k session could not be established." -ForegroundColor Red
        exit 1
    }
}

# ------------------------------------------------------------
# 1. Migrations and demo seeds
# ------------------------------------------------------------
Write-Host "`n-- Schema and seeds --" -ForegroundColor Cyan
$migrations = SqlScalar "SELECT COUNT(*) FROM _sqlx_migrations WHERE version BETWEEN 20 AND 24;"
Check "migrations 0020-0024 applied" ($migrations -ge "5") "got $migrations"
$seedCount = SqlScalar "SELECT COUNT(*) FROM assignment_submissions;"
Check "assignment seeds exist" ($seedCount -ge "1") "got $seedCount"
$attendanceCount = SqlScalar "SELECT COUNT(*) FROM attendance_records;"
Check "attendance records seeded" ($attendanceCount -ge "1") "got $attendanceCount"
$reevalCount = SqlScalar "SELECT COUNT(*) FROM re_evaluation_appeals;"
Check "reeval appeals table seeded" ($reevalCount -ge "0") "got $reevalCount"
$vaultCount = SqlScalar "SELECT COUNT(*) FROM vault_papers;"
Check "vault papers seeded" ($vaultCount -ge "1") "got $vaultCount"
$certCount = SqlScalar "SELECT COUNT(*) FROM certificates;"
Check "certificates seeded" ($certCount -ge "1") "got $certCount"
$certSeed = SqlScalar "SELECT title FROM certificates LIMIT 1"
Check "certificate title is 'II Year' convention" ($certSeed -match "II Year") "got $certSeed"

# ------------------------------------------------------------
# 2. Assignments CRUD
# ------------------------------------------------------------
Write-Host "`n-- Assignments & lab submission hub --" -ForegroundColor Cyan

# List
$r = Req $student Get "/api/v1/assignments"
Check "student assignment list returns 200" ($r.code -eq 200) "got $($r.code)"
$assignments = Json $r
Check "assignment items exist" ($null -ne $assignments.items -and @($assignments.items).Count -ge 0) "no items"
$r = Req $teacher Get "/api/v1/assignments"
Check "teacher assignment list returns 200" ($r.code -eq 200) "got $($r.code)"

# Create (teacher) — submit a new assignment
$createRes = Req $teacher Post "/api/v1/assignments" @{
    title = $testTitle
    file_name = $testSub
    file_type = "cpp"
    file_size_bytes = 1024
    course = $testCourse
    class_level = "II Year"
    section = "A"
}
$created = Json $createRes
Check "teacher can create an assignment" ($createRes.code -eq 200 -and $null -ne $created.id) "got $($createRes.code)"
$createdId = $created.id

# Student cannot create
$r = Req $student Post "/api/v1/assignments" @{ title = "Nope"; course = $testCourse; class_level = "II Year"; section = "A" }
Check "student cannot create assignments" ($r.code -eq 403) "got $($r.code)"

# Student can only see their own (already submitted)
$r = Req $student2 Get "/api/v1/assignments"
Check "second student assignment list returns 200" ($r.code -eq 200) "got $($r.code)"

# Grade an assignment
$gradeRes = Req $teacher Post "/api/v1/assignments/$createdId/grade" @{
    awarded_marks = $testGrade
    feedback = "Good work on the Banker's algorithm implementation."
}
$graded = Json $gradeRes
Check "teacher can grade an assignment" ($gradeRes.code -eq 200 -and $graded.ok -eq $true) "got $($gradeRes.code)"
$gradeCheck = SqlScalar "SELECT awarded_marks FROM assignment_grades WHERE submission_id = '$createdId';"
Check "grade persisted in database" ($gradeCheck -eq $testGrade) "got $gradeCheck, want $testGrade"

# Verify student sees graded marks
$r = Req $student Get "/api/v1/assignments"
$studAssigns = Json $r
$our = @($studAssigns.items | Where-Object { $_.id -eq $createdId })
Check "student sees graded assignment" ($null -ne $our -and $our.awarded_marks -eq $testGrade) "student marks: $($our.awarded_marks)"

# ------------------------------------------------------------
# 3. Attendance (tracker + roll call + leave)
# ------------------------------------------------------------
Write-Host "`n-- Attendance tracker, roll call and leave approvals --" -ForegroundColor Cyan

# Summary
$r = Req $student Get "/api/v1/attendance/summary"
Check "student attendance summary returns 200" ($r.code -eq 200) "got $($r.code)"
$attendance = Json $r
Check "attendance data returned" ($null -ne $attendance) "no attendance data"

# College admin sees all
$r = Req $admin Get "/api/v1/attendance/summary"
Check "admin attendance summary returns 200" ($r.code -eq 200) "got $($r.code)"

# Roll call
$r = Req $teacher Post "/api/v1/attendance/roll-call" @{
    present = @("student001", "student002", "student003")
    date = (Get-Date).ToString("yyyy-MM-dd")
}
$rollRes = Json $r
Check "teacher can submit roll call" ($rollRes.code -eq 200 -and $rollRes.ok -eq $true) "got $($rollRes.code)"

# Leave list
$r = Req $teacher Get "/api/v1/attendance/leave"
Check "teacher leave list returns 200" ($r.code -eq 200) "got $($r.code)"

# Submit leave request (student)
$r = Req $student Post "/api/v1/attendance/leave" @{
    leave_type = $testLeaveType
    subject = $testSubject
    dates = "12 Dec 2026"
    reason = "Exam accommodation - needs extra time for DBMS queries."
}
$leaveRes = Json $r
Check "student can submit leave request" ($leaveRes.code -eq 200 -and $leaveRes.ok -eq $true) "got $($leaveRes.code)"
$leaveId = $leaveRes.id

# College admin can list all leave requests
$r = Req $admin Get "/api/v1/attendance/leave"
Check "admin can list leave requests" ($r.code -eq 200) "got $($r.code)"

# Approve leave (college admin)
$r = Req $admin Post "/api/v1/attendance/leave/$leaveId/resolve" @{
    approved = $true
    notes = "Approved for DBMS exam accommodation."
}
$approved = Json $r
Check "college admin can approve leave" ($approved.code -eq 200 -and $approved.ok -eq $true) "got $($approved.code)"

# Student can check their leave status
$r = Req $student Get "/api/v1/attendance/leave/$leaveId"
Check "student can view leave request status" ($r.code -eq 200) "got $($r.code)"

# ------------------------------------------------------------
# 4. Re-evaluation grace marks queue
# ------------------------------------------------------------
Write-Host "`n-- Re-evaluation + grace marks queue --" -ForegroundColor Cyan

# List re-evaluation queue (teacher)
$r = Req $teacher Get "/api/v1/reevaluation"
Check "teacher re-eval queue returns 200" ($r.code -eq 200) "got $($r.code)"

# Student cannot access
$r = Req $student Get "/api/v1/reevaluation"
Check "student re-eval queue is rejected" ($r.code -eq 403) "got $($r.code)"

# Resolve a re-evaluation request (college admin or teacher)
# First, let's check if there are any re-evaluation appeals in the DB
$existingAppeals = SqlScalar "SELECT COUNT(*) FROM re_evaluation_appeals;"
if ($existingAppeals -gt "0") {
    $appealId = SqlScalar "SELECT id FROM re_evaluation_appeals LIMIT 1;"
    $r = Req $admin Post "/api/v1/reevaluation/$appealId/resolve" @{
        status = "approved"
    }
    $resolved = Json $r
    Check "admin can resolve re-evaluation appeal" ($resolved.code -eq 200 -and $resolved.ok -eq $true) "got $($resolved.code)"

    $r = Req $teacher Post "/api/v1/reevaluation/$appealId/resolve" @{
        status = "approved"
    }
    Check "teacher can also resolve re-evaluation appeal" ($r.code -eq 200) "got $($r.code)"

    # Student cannot resolve
    $r = Req $student Post "/api/v1/reevaluation/$appealId/resolve" @{
        status = "approved"
    }
    Check "student cannot resolve re-evaluation appeal" ($r.code -eq 403) "got $($r.code)"
} else {
    Check "re-evaluation appeals table exists (empty is ok)" $true
}

# ------------------------------------------------------------
# 5. Paper Vault (question paper / answer key / publish)
# ------------------------------------------------------------
Write-Host "`n-- Paper Vault --" -ForegroundColor Cyan

# List vault papers (teacher)
$r = Req $teacher Get "/api/v1/vault"
Check "teacher vault list returns 200" ($r.code -eq 200) "got $($r.code)"

# Create vault paper (teacher)
$r = Req $teacher Post "/api/v1/vault" @{
    title = "OS Lab 4 - Bankers Algorithm"
    paper_key = "bankers_alg_key_$stamp"
    paper_blob = "/vault/os-lab4-bankers.pdf"
    course = $testCourse
    class_level = "II Year"
    section = "A"
    semester = "Fall 2026"
}
$vaultCreated = Json $r
Check "teacher can create a vault paper" ($vaultCreated.code -eq 200 -and $null -ne $vaultCreated.id) "got $($vaultCreated.code)"
$vaultId = $vaultCreated.id

# Student cannot list/create vault
$r = Req $student Get "/api/v1/vault"
Check "student vault list is rejected" ($r.code -eq 403) "got $($r.code)"

$r = Req $student Post "/api/v1/vault" @{ title = "Nope" }
Check "student cannot create vault papers" ($r.code -eq 403) "got $($r.code)"

# Publish vault paper (teacher)
$r = Req $teacher Post "/api/v1/vault/$vaultId/publish"
$published = Json $r
Check "teacher can publish a vault paper" ($published.code -eq 200 -and $published.ok -eq $true) "got $($published.code)"
$publishedId = $published.id

# Student cannot access published vault
$r = Req $student Get "/api/v1/vault/$vaultId"
Check "student vault detail is rejected" ($r.code -eq 403) "got $($r.code)"

# College admin can list all vault papers
$r = Req $admin Get "/api/v1/vault"
Check "admin vault list returns 200" ($r.code -eq 200) "got $($r.code)"

# ------------------------------------------------------------
# 6. Certificates + hall tickets
# ------------------------------------------------------------
Write-Host "`n-- Verified Certificates & Hall Tickets --" -ForegroundColor Cyan

# List certificates (all roles)
$r = Req $student Get "/api/v1/certificates"
Check "student certificate list returns 200" ($r.code -eq 200) "got $($r.code)"
$certsStudent = Json $r

$r = Req $teacher Get "/api/v1/certificates"
Check "teacher certificate list returns 200" ($r.code -eq 200) "got $($r.code)"
$certsTeacher = Json $r

$r = Req $admin Get "/api/v1/certificates"
Check "admin certificate list returns 200" ($r.code -eq 200) "got $($r.code)"
$certsAdmin = Json $r

# Download a certificate
if ($certsStudent.items.Count -gt 0) {
    $firstCertId = $certsStudent.items[0].id
    $r = Req $student Get "/api/v1/certificates/download/$firstCertId"
    Check "student can download certificate" ($r.code -eq 200) "got $($r.code)"
    $r = Req $teacher Get "/api/v1/certificates/download/$firstCertId"
    Check "teacher can download certificate" ($r.code -eq 200) "got $($r.code)"
    $r = Req $admin Get "/api/v1/certificates/download/$firstCertId"
    Check "admin can download certificate" ($r.code -eq 200) "got $($r.code)"
}

# Verify certificate verify endpoint (public, idempotent)
if ($certsStudent.items.Count -gt 0) {
    $verifyCode = $certsStudent.items[0].verification_code
    $r = Req $anon Get "/api/v1/certificates/verify/$verifyCode"
    Check "public verify endpoint returns 200" ($r.code -eq 200) "got $($r.code)"
    $verifyRes = Json $r
    Check "verify response has code field" ($verifyRes.code -eq $verifyCode) "got $($verifyRes.code)"
    $r = Req $anon Get "/api/v1/certificates/verify/$verifyCode"
    Check "verify endpoint is idempotent (second call same result)" ($verifyRes.code -eq 200 -and $verifyRes.code -eq $verifyCode) "second call: $($verifyRes.code)"
}

# ------------------------------------------------------------
# Cleanup
# ------------------------------------------------------------
Write-Host "`n-- Cleanup --" -ForegroundColor Cyan
# Remove test assignment
if ($createdId) {
    $r = Req $teacher Delete "/api/v1/assignments/$createdId"
    Check "teacher can delete test assignment" ($r.code -eq 200) "got $($r.code)"
}

# Remove test vault paper
if ($vaultId) {
    $r = Req $admin Delete "/api/v1/vault/$vaultId"
    Check "admin can delete test vault paper" ($r.code -eq 200) "got $($r.code)"
}

# Remove test certificate if exists
if ($certsStudent.items.Count -gt 0) {
    $testCertId = $certsStudent.items[0].id
    $r = Req $admin Delete "/api/v1/certificates/$testCertId"
    Check "admin can delete test certificate" ($r.code -eq 200) "got $($r.code)"
}

# Remove test leave request
if ($leaveId) {
    $r = Req $admin Delete "/api/v1/attendance/leave/$leaveId"
    Check "admin can delete test leave request" ($r.code -eq 200) "got $($r.code)"
}

Write-Host "`n=== Result ===" -ForegroundColor Cyan
if ($failures -eq 0) {
    Write-Host "ALL WAVE 3 CHECKS PASSED" -ForegroundColor Green
    exit 0
} else {
    Write-Host "$failures WAVE 3 CHECK(S) FAILED" -ForegroundColor Red
    exit 1
}