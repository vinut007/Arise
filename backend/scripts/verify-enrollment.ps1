# ============================================================================
# verify-enrollment.ps1 — three-level approval + QR invitation verification
#
# Run:  powershell -ExecutionPolicy Bypass -File backend\scripts\verify-enrollment.ps1
# Requires: API on :3001 (migration 0006 applied on boot)
#
# Flow: teacher creates a class group -> public QR join page info -> student
# registers via invitation (pending) -> duplicate reg-number rejected ->
# login blocked until approval -> teacher approves (Student ID minted,
# account activated) -> pause/regenerate invite semantics. Plus teacher
# registration approved by College Admin, and college registration approved
# by Super Admin with an EDU-COL code. Fixtures cleaned via psql.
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
                -ContentType "application/json" -Body ($body | ConvertTo-Json -Depth 8) `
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
        DELETE FROM audit_logs WHERE tenant_id IN (SELECT id FROM colleges WHERE slug LIKE 'verify%');
        DELETE FROM audit_logs WHERE actor_id IN (SELECT id FROM users WHERE email IN ('verify.enroll.student@sunrise.demo','verify.enroll.other@sunrise.demo','verify.enroll.teacher@sunrise.demo','verify.college@verify.edu'));
        DELETE FROM class_groups WHERE course = 'VERIFYCOURSE';
        DELETE FROM colleges WHERE slug LIKE 'verify%';
        DELETE FROM users WHERE email IN ('verify.enroll.student@sunrise.demo','verify.enroll.other@sunrise.demo','verify.enroll.teacher@sunrise.demo','verify.college@verify.edu');
"@ | Out-Null
}

Write-Host "`n== EduPro enrollment approval verification ==" -ForegroundColor Cyan
Write-Host "API: $API`n"

Cleanup-Fixtures

$health = Req $null "GET" "/api/v1/health"
Check "health endpoint responds" ($health.code -eq 200)

$teacher = Login-Session "teacher1@sunrise.demo" "Teacher@1234"
Check "teacher login" ($null -ne $teacher)
$admin = Login-Session "admin@sunrise.demo" "Admin@1234"
Check "college admin login" ($null -ne $admin)
$super = Login-Session "super@edupro.demo" "Super@1234"
Check "super admin login" ($null -ne $super)
$anon = New-Object Microsoft.PowerShell.Commands.WebRequestSession

if (-not ($teacher -and $admin -and $super)) {
    Write-Host "`nCannot continue without sessions." -ForegroundColor Yellow
    exit 1
}

# ---------------------------------------------------------------------------
# 1. teacher creates a classroom group with a QR invitation
# ---------------------------------------------------------------------------
$create = Req $teacher "POST" "/api/v1/app/class-groups" @{
    course = "VERIFYCOURSE"; class_level = "II Year"; section = "A"
    subject = "Verify Subject"; scope = "subject"
    max_students = 5; expires_in_days = 7
}
Check "teacher creates class group" ($create.code -eq 200) "code=$($create.code) body=$($create.body)"
$group = Json $create
Check "group code minted" ($group.group_code -match "^EDU-GRP-")
Check "invite token issued" ([bool]$group.invite_token)
$token = $group.invite_token
$gid = $group.id

# ---------------------------------------------------------------------------
# 2. public join page info + student registration (pending)
# ---------------------------------------------------------------------------
$info = Json (Req $anon "GET" "/api/v1/public/join/$token")
Check "join info is public" ($null -ne $info -and $info.available -eq $true)
Check "join info identifies the group automatically" ($info.group.course -eq "VERIFYCOURSE" -and $info.group.subject -eq "Verify Subject")
Check "seats_left reported" ([int]$info.group.seats_left -eq 5) "seats=$($info.group.seats_left)"

$join = Req $anon "POST" "/api/v1/public/join/$token" @{
    full_name = "Verify Enroll Student"
    email = "verify.enroll.student@sunrise.demo"
    password = "VerifyStud@123"
    college_reg_number = "VERIFY-REG-1"
}
Check "student registers via invitation" ($join.code -eq 200) "code=$($join.code) body=$($join.body)"
$joinJson = Json $join
$requestId = $joinJson.request_id
Check "request is pending" ($joinJson.status -eq "pending")

$dup = Req $anon "POST" "/api/v1/public/join/$token" @{
    full_name = "Verify Other Student"
    email = "verify.enroll.other@sunrise.demo"
    password = "VerifyStud@123"
    college_reg_number = "VERIFY-REG-1"
}
Check "duplicate registration number rejected" ($dup.code -eq 409) "code=$($dup.code)"

$preLogin = Login-Session "verify.enroll.student@sunrise.demo" "VerifyStud@123"
Check "student cannot sign in before approval" ($null -eq $preLogin)

# ---------------------------------------------------------------------------
# 3. teacher approves -> Student ID minted, account activated
# ---------------------------------------------------------------------------
$requests = Json (Req $teacher "GET" "/api/v1/app/teacher/requests")
$foundReq = @($requests.items) | Where-Object { $_.id -eq $requestId }
Check "teacher sees the pending request" ($null -ne $foundReq)

$approve = Req $teacher "POST" "/api/v1/app/teacher/requests/$requestId/approve"
$approveJson = Json $approve
Check "teacher approves the student" ($approve.code -eq 200) "code=$($approve.code) body=$($approve.body)"
Check "permanent Student ID minted" ([bool]$approveJson.institutional_id -and $approveJson.institutional_id -match "STU") "id=$($approveJson.institutional_id)"

$studentSession = Login-Session "verify.enroll.student@sunrise.demo" "VerifyStud@123"
Check "student can sign in after approval" ($null -ne $studentSession)

$groups = Json (Req $teacher "GET" "/api/v1/app/class-groups")
$myGroup = @($groups.items) | Where-Object { $_.id -eq $gid }
Check "approved count is 1" ([int]$myGroup.approved_count -eq 1) "approved=$($myGroup.approved_count)"

# ---------------------------------------------------------------------------
# 4. pause + regenerate invitation semantics
# ---------------------------------------------------------------------------
$pause = Req $teacher "POST" "/api/v1/app/class-groups/$gid/toggle" @{ active = $false }
Check "teacher pauses invitations" (($pause.code -eq 200) -and ((Json $pause).is_active -eq $false))
$pausedInfo = Json (Req $anon "GET" "/api/v1/public/join/$token")
Check "paused invite reports unavailable" ($pausedInfo.available -eq $false)
$pausedJoin = Req $anon "POST" "/api/v1/public/join/$token" @{
    full_name = "Verify Late Student"; email = "verify.enroll.late@sunrise.demo"; password = "VerifyStud@123"
}
Check "join blocked while paused" ($pausedJoin.code -eq 409) "code=$($pausedJoin.code)"

$regen = Req $teacher "POST" "/api/v1/app/class-groups/$gid/regenerate" @{}
$newToken = (Json $regen).invite_token
Check "invite regenerated" ([bool]$newToken -and $newToken -ne $token)
$oldInfo = Req $anon "GET" "/api/v1/public/join/$token"
Check "old link invalidated" ($oldInfo.code -eq 404) "code=$($oldInfo.code)"
$newInfo = Json (Req $anon "GET" "/api/v1/public/join/$newToken")
Check "new link open (regenerate resumes)" ($newInfo.available -eq $true)

# ---------------------------------------------------------------------------
# 5. teacher registration -> College Admin approval -> Teacher ID + login
# ---------------------------------------------------------------------------
$treg = Req $anon "POST" "/api/v1/auth/register-teacher" @{
    full_name = "Verify Teacher"
    email = "verify.enroll.teacher@sunrise.demo"
    password = "VerifyTeach@123"
    college_slug = "sunrise-college"
    employee_id = "VERIFY-EMP-1"
    department = "Computer Science"
    designation = "Assistant Professor"
}
Check "teacher submits registration" ($treg.code -eq 200) "code=$($treg.code) body=$($treg.body)"
Check "teacher request pending" ((Json $treg).status -eq "pending")

$preLoginT = Login-Session "verify.enroll.teacher@sunrise.demo" "VerifyTeach@123"
Check "teacher cannot sign in before approval" ($null -eq $preLoginT)

$members = Json (Req $admin "GET" "/api/v1/app/members?role=teacher&status=pending&page_size=50")
$pendingTeacher = @($members.items) | Where-Object { $_.email -eq "verify.enroll.teacher@sunrise.demo" }
Check "college admin sees pending teacher (with employee id)" ($null -ne $pendingTeacher -and $pendingTeacher.employee_id -eq "VERIFY-EMP-1")

$tApprove = Req $admin "POST" "/api/v1/app/members/$($pendingTeacher.id)/approve" @{}
$tApproveJson = Json $tApprove
Check "college admin approves teacher" ($tApprove.code -eq 200) "code=$($tApprove.code) body=$($tApprove.body)"
Check "Teacher ID minted" ($tApproveJson.institutional_id -match "TCH") "id=$($tApproveJson.institutional_id)"

$teacherSession = Login-Session "verify.enroll.teacher@sunrise.demo" "VerifyTeach@123"
Check "teacher can sign in after approval" ($null -ne $teacherSession)

# ---------------------------------------------------------------------------
# 6. college registration -> Super Admin request-info -> approve (EDU-COL)
# ---------------------------------------------------------------------------
$creg = Req $anon "POST" "/api/v1/public/register-college" @{
    name = "VERIFY College of Testing"
    email = "verify.college@verify.edu"
    principal_name = "Dr Verify Principal"
    password = "VerifyColl@123"
    state = "Karnataka"; city = "Bengaluru"
    affiliation_number = "VERIFY-AICTE-1"
}
Check "college submits registration" ($creg.code -eq 200) "code=$($creg.code) body=$($creg.body)"
$cregJson = Json $creg
$collegeId = $cregJson.college_id
Check "college pending" ($cregJson.status -eq "pending")

$preLoginC = Login-Session "verify.college@verify.edu" "VerifyColl@123"
Check "college admin blocked before approval" ($null -eq $preLoginC)

$askInfo = Req $super "POST" "/api/v1/app/colleges/$collegeId/request-info" @{ note = "Please share your affiliation certificate." }
Check "super admin requests more info" ($askInfo.code -eq 200) "code=$($askInfo.code)"

$cApprove = Req $super "POST" "/api/v1/app/colleges/$collegeId/approve"
$cApproveJson = Json $cApprove
Check "super admin approves college" ($cApprove.code -eq 200) "code=$($cApprove.code) body=$($cApprove.body)"
Check "EDU-COL code minted" ($cApproveJson.college_code -match "^EDU-COL-") "code=$($cApproveJson.college_code)"

$collegeAdminSession = Login-Session "verify.college@verify.edu" "VerifyColl@123"
Check "college admin activated after approval" ($null -ne $collegeAdminSession)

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
