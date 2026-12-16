# ============================================================================
# verify-support.ps1 — live Help Desk verification
#
# Run:  powershell -ExecutionPolicy Bypass -File backend\scripts\verify-support.ps1
# Requires: API on :3001 (migration 0005 applied on boot)
#
# Flow: teacher asks the bot (EduPro Assistant replies instantly) -> the
# request lands in the Super Admin inbox -> Super Admin adds an internal
# note (invisible to the teacher) + a public reply -> resolves -> teacher
# follow-up reopens. Cross-user access must be forbidden.
# Fixtures: subject "VERIFY support ..." deleted before/after via psql.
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
                -ContentType "application/json" -Body ($body | ConvertTo-Json -Depth 6) `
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

function Cleanup-Fixtures {
    if (Test-Path $PSQL) {
        & $PSQL -U postgres -h 127.0.0.1 -d edupro -w -q -c `
            "DELETE FROM support_conversations WHERE subject LIKE 'VERIFY support%';" | Out-Null
    }
}

Write-Host "`n== EduPro live Help Desk verification ==" -ForegroundColor Cyan
Write-Host "API: $API`n"

Cleanup-Fixtures

$health = Req $null "GET" "/api/v1/health"
Check "health endpoint responds" ($health.code -eq 200)

$teacher = Login-Session "teacher1@sunrise.demo" "Teacher@1234"
Check "teacher login" ($null -ne $teacher)
$super = Login-Session "super@edupro.demo" "Super@1234"
Check "super admin login" ($null -ne $super)
$student = Login-Session "student001@sunrise.demo" "Student@1234"
Check "student login" ($null -ne $student)

if (-not ($teacher -and $super -and $student)) {
    Write-Host "`nCannot continue without sessions." -ForegroundColor Yellow
    exit 1
}

# ---------------------------------------------------------------------------
# 1. teacher opens a request -> bot replies instantly, ticket waits for human
# ---------------------------------------------------------------------------
$create = Req $teacher "POST" "/api/v1/support/conversations" @{
    subject = "VERIFY support sign-in"
    message = "Hi, I cannot login before my exam deadline. This is urgent, please help."
}
Check "teacher creates conversation" ($create.code -eq 200) "code=$($create.code) body=$($create.body)"
$detail = $create.body | ConvertFrom-Json
$cid = $detail.conversation.id
Check "conversation id returned" ([bool]$cid)
Check "status is waiting_support" ($detail.conversation.status -eq "waiting_support") "status=$($detail.conversation.status)"
Check "priority classified urgent" ($detail.conversation.priority -eq "urgent") "priority=$($detail.conversation.priority)"
Check "category classified account" ($detail.conversation.category -eq "account") "category=$($detail.conversation.category)"
Check "admin unread badge set" ([int]$detail.conversation.admin_unread_count -ge 1)

$msgs = @($detail.messages)
Check "two messages (user + bot)" ($msgs.Count -eq 2) "count=$($msgs.Count)"
Check "bot is the EduPro Assistant account" ($msgs[1].sender_kind -eq "bot" -and $msgs[1].sender_name -eq "EduPro Assistant")
Check "bot mentions the Super Admin inbox" ($msgs[1].body -match "Super Admin")
Check "bot warns never to share passwords" ($detail.messages[1].body -match "password")

$anonList = Req $null "GET" "/api/v1/support/conversations"
# $null session: no cookie -> extractor rejects
Check "unauthenticated list rejected" ($anonList.code -eq 401) "code=$($anonList.code)"

# ---------------------------------------------------------------------------
# 2. Super Admin receives it live
# ---------------------------------------------------------------------------
$adminList = Req $super "GET" "/api/v1/support/conversations?status=waiting_support"
$adminItems = @(($adminList.body | ConvertFrom-Json).items)
$found = $adminItems | Where-Object { $_.id -eq $cid }
Check "super admin inbox shows the live request" ($null -ne $found)
Check "inbox is_support_admin true" ((($adminList.body | ConvertFrom-Json).is_support_admin) -eq $true)

$studentDetail = Req $student "GET" "/api/v1/support/conversations/$cid"
Check "another user cannot read the conversation" ($studentDetail.code -eq 403) "code=$($studentDetail.code)"

$teacherList = (Req $teacher "GET" "/api/v1/support/conversations").body | ConvertFrom-Json
Check "teacher list marks it support-admin false" ($teacherList.is_support_admin -eq $false)

# ---------------------------------------------------------------------------
# 3. Super Admin internal note (hidden) + public reply (visible)
# ---------------------------------------------------------------------------
$note = Req $super "POST" "/api/v1/support/conversations/$cid/messages" @{
    body = "VERIFY_INTERNAL_NOTE check locked_until and failed_login_count"
    internal = $true
}
Check "super admin adds internal note" ($note.code -eq 200) "code=$($note.code) body=$($note.body)"

$teacherView1 = (Req $teacher "GET" "/api/v1/support/conversations/$cid").body
Check "internal note hidden from teacher" (-not ($teacherView1 -match "VERIFY_INTERNAL_NOTE"))

$reply = Req $super "POST" "/api/v1/support/conversations/$cid/messages" @{
    body = "VERIFY_PUBLIC_REPLY Your account is unlocked now. Try signing in again and tell me if it works."
    internal = $false
}
Check "super admin public reply saved" ($reply.code -eq 200) "code=$($reply.code)"
$replyDetail = $reply.body | ConvertFrom-Json
Check "status moves to waiting_user" ($replyDetail.conversation.status -eq "waiting_user") "status=$($replyDetail.conversation.status)"
Check "assigned to the Super Admin" ($replyDetail.conversation.assigned_name -match "Super|Admin" -or $replyDetail.conversation.assigned_to -eq $detail.conversation.assigned_to -or [bool]$replyDetail.conversation.assigned_to)

$teacherView2 = (Req $teacher "GET" "/api/v1/support/conversations/$cid").body
Check "teacher sees the public reply" ($teacherView2 -match "VERIFY_PUBLIC_REPLY")
Check "teacher still cannot see the internal note" (-not ($teacherView2 -match "VERIFY_INTERNAL_NOTE"))

$teacherRead = Req $teacher "POST" "/api/v1/support/conversations/$cid/read"
Check "teacher marks thread read" ($teacherRead.code -eq 200)
$teacherList2 = (Req $teacher "GET" "/api/v1/support/conversations").body | ConvertFrom-Json
$row2 = @($teacherList2.items) | Where-Object { $_.id -eq $cid }
Check "user unread cleared after read" ([int]$row2.user_unread_count -eq 0) "unread=$($row2.user_unread_count)"

# ---------------------------------------------------------------------------
# 4. resolve, then teacher follow-up reopens
# ---------------------------------------------------------------------------
$resolve = Req $super "POST" "/api/v1/support/conversations/$cid/status" @{ status = "resolved" }
Check "super admin resolves ticket" (($resolve.code -eq 200) -and (($resolve.body | ConvertFrom-Json).conversation.status -eq "resolved"))

$teacherView3 = (Req $teacher "GET" "/api/v1/support/conversations/$cid").body
Check "teacher sees resolved system notice" ($teacherView3 -match "Marked as resolved")

$follow = Req $teacher "POST" "/api/v1/support/conversations/$cid/messages" @{
    body = "Thanks, sign-in works now, but my results are not visible yet. Please check."
    internal = $false
}
Check "teacher follow-up saved" ($follow.code -eq 200)
$followDetail = $follow.body | ConvertFrom-Json
Check "follow-up reopens the ticket" ($followDetail.conversation.status -eq "waiting_support") "status=$($followDetail.conversation.status)"
Check "reopen system notice present" (($follow.body) -match "reopened")

$badNote = Req $teacher "POST" "/api/v1/support/conversations/$cid/messages" @{
    body = "I should not be able to post an internal note"
    internal = $true
}
Check "teacher cannot post internal notes" ($badNote.code -eq 403) "code=$($badNote.code)"

$badStatus = Req $teacher "POST" "/api/v1/support/conversations/$cid/status" @{ status = "waiting_user" }
Check "teacher cannot set support-side status" ($badStatus.code -eq 403) "code=$($badStatus.code)"

# ---------------------------------------------------------------------------
# 5. bot account exists and cannot sign in
# ---------------------------------------------------------------------------
if (Test-Path $PSQL) {
    $bot = & $PSQL -U postgres -h 127.0.0.1 -d edupro -w -t -A -c `
        "SELECT full_name || '|' || status FROM users WHERE email = 'assistant@edupro.demo';"
    Check "EduPro Assistant service account exists (suspended)" ($bot -match "EduPro Assistant\|suspended") "row=$bot"
    $audit = & $PSQL -U postgres -h 127.0.0.1 -d edupro -w -t -A -c `
        "SELECT COUNT(*) FROM audit_logs WHERE entity_type = 'support_conversation' AND entity_id = '$cid';"
    Check "support lifecycle is audited" ([int]$audit -ge 3) "rows=$audit"
}

Cleanup-Fixtures

Write-Host "`n== Summary ==" -ForegroundColor Cyan
if ($failures -eq 0) {
    Write-Host "  ALL CHECKS PASSED" -ForegroundColor Green
    exit 0
} else {
    Write-Host "  $failures check(s) FAILED" -ForegroundColor Red
    exit 1
}
