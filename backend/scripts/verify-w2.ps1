# ============================================================================
# verify-w2.ps1 - Wave 2 features: class chat, secret-ballot voting,
# confidential faculty feedback and the class feed.
#
# Run:  powershell -ExecutionPolicy Bypass -File backend\scripts\verify-w2.ps1
# Requires: API on :3001, PostgreSQL on 127.0.0.1:5432
#
# Covers: role gates (401/403/422), cohort scoping, tenant isolation, unread
# tracking, the one-ballot rule, ballot anonymity, feedback uniqueness and
# anonymity, feed visibility, image URL validation and demo seed integrity.
# All temporary rows are removed in the finally block.
# ============================================================================

[Console]::OutputEncoding = [Text.Encoding]::UTF8
$OutputEncoding = [Text.Encoding]::UTF8
if ($env:EDURO_API) { $API = $env:EDURO_API } else { $API = "http://127.0.0.1:3001" }
$PSQL = "C:\Program Files\PostgreSQL\18\bin\psql.exe"
$failures = 0
$stamp = Get-Date -Format "yyyyMMddHHmmss"
$verifyEmail = "verify.tenant.$stamp@edupro.test"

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

function Prop($obj, [string]$name) {
    if ($null -eq $obj) { return $false }
    return ($obj.PSObject.Properties.Name -contains $name)
}

function Sql([string]$sql) {
    & $PSQL -U postgres -h 127.0.0.1 -d edupro -w -t -A -c $sql 2>&1
}

function SqlScalar([string]$sql) {
    $out = & $PSQL -U postgres -h 127.0.0.1 -d edupro -w -t -A -c $sql 2>&1
    return (($out | Out-String).Trim())
}

$tenant = "10000000-0000-4000-8000-000000000001"
$testPollTitle = "Verification Election $stamp"
$testCourse = "Verification course $stamp"
$chatBody = "Verification question $stamp"
$chatReply = "Verification answer $stamp"

Write-Host "`n=== EduPro Wave 2 verification ===" -ForegroundColor Cyan

# Temporary second-tenant admin: same password hash as the demo college admin.
Sql "DELETE FROM audit_logs WHERE actor_id IN (SELECT id FROM users WHERE email LIKE 'verify.tenant.%@edupro.test');" | Out-Null
Sql "DELETE FROM users WHERE email LIKE 'verify.tenant.%@edupro.test';" | Out-Null
Sql "INSERT INTO users (email, password_hash, full_name, status) SELECT '$verifyEmail', password_hash, 'Verify Tenant Admin', 'active' FROM users WHERE email = 'admin@sunrise.demo';" | Out-Null
Sql "INSERT INTO college_memberships (tenant_id, user_id, role, status) SELECT c.id, u.id, 'college_admin', 'approved' FROM colleges c, users u WHERE c.slug = 'nexa-ica' AND u.email = '$verifyEmail';" | Out-Null

try {
    # ------------------------------------------------------------ sessions
    $student  = Login-Session "student001@sunrise.demo" "Student@1234"
    $student2 = Login-Session "student002@sunrise.demo" "Student@1234"
    $teacher  = Login-Session "teacher1@sunrise.demo" "Teacher@1234"
    $teacher2 = Login-Session "teacher2@sunrise.demo" "Teacher@1234"
    $admin    = Login-Session "admin@sunrise.demo" "Admin@1234"
    $super    = Login-Session "super@edupro.demo" "Super@1234"
    $tenantAd = Login-Session $verifyEmail "Admin@1234"
    $anon     = New-Object Microsoft.PowerShell.Commands.WebRequestSession

    Check "student can log in"          ($null -ne $student)
    Check "student2 can log in"         ($null -ne $student2)
    Check "teacher can log in"          ($null -ne $teacher)
    Check "teacher2 can log in"         ($null -ne $teacher2)
    Check "college admin can log in"    ($null -ne $admin)
    Check "super admin can log in"      ($null -ne $super)
    Check "second-tenant admin can log in" ($null -ne $tenantAd)
    if ($null -eq $student -or $null -eq $teacher -or $null -eq $admin -or $null -eq $teacher2) {
        Write-Host "Aborting: sessions could not be established." -ForegroundColor Red
        exit 1
    }

    $teacherId = SqlScalar "SELECT id FROM users WHERE email = 'teacher1@sunrise.demo';"

    # =======================================================================
    # 1. Migrations and demo seeds
    # =======================================================================
    Write-Host "`n-- Schema and seeds --" -ForegroundColor Cyan
    $migrations = SqlScalar "SELECT COUNT(*) FROM _sqlx_migrations WHERE version BETWEEN 12 AND 16;"
    Check "migrations 0012-0016 applied"        ($migrations -eq "5") "got $migrations"
    $subjectRooms = SqlScalar "SELECT COUNT(*) FROM chat_rooms WHERE subject IS NOT NULL;"
    Check "subject doubt rooms exist"           ([int]$subjectRooms -gt 0) "got $subjectRooms"
    $facultyMsgs = SqlScalar "SELECT COUNT(*) FROM chat_messages m JOIN chat_rooms r ON r.id = m.room_id WHERE r.kind = 'faculty';"
    Check "faculty lounge has a conversation"   ([int]$facultyMsgs -ge 3) "got $facultyMsgs"
    $dbmsMsgs = SqlScalar "SELECT COUNT(*) FROM chat_messages m JOIN chat_rooms r ON r.id = m.room_id WHERE r.subject = 'DBMS' AND r.course = 'BCA' AND r.class_level = 'II Year' AND r.section = 'A';"
    Check "DBMS thread has demo messages"       ([int]$dbmsMsgs -ge 3) "got $dbmsMsgs"
    $pollSeeds = SqlScalar "SELECT COUNT(*) FROM polls WHERE title IN ('Class President Election - BCA II Year A', 'Cultural Secretary - BCA II Year A');"
    Check "two demo elections seeded"           ($pollSeeds -eq "2") "got $pollSeeds"
    $closedTally = SqlScalar "SELECT string_agg(cnt::text, '|' ORDER BY position) FROM (SELECT o.position, COUNT(v.id) AS cnt FROM polls p JOIN poll_options o ON o.poll_id = p.id LEFT JOIN poll_votes v ON v.option_id = o.id WHERE p.title = 'Class President Election - BCA II Year A' GROUP BY o.position) s;"
    Check "closed election tally is 6|4|2"      ($closedTally -eq "6|4|2") "got $closedTally"
    $openBallots = SqlScalar "SELECT COUNT(*) FROM poll_ballots b JOIN polls p ON p.id = b.poll_id WHERE p.title = 'Cultural Secretary - BCA II Year A';"
    Check "open election has 7 demo ballots"    ($openBallots -eq "7") "got $openBallots"
    $feedbackSeeds = SqlScalar "SELECT COUNT(*) FROM teacher_feedback;"
    Check "faculty feedback demo rows exist"    ([int]$feedbackSeeds -ge 100) "got $feedbackSeeds"
    $feedSeeds = SqlScalar "SELECT COUNT(*) FROM class_feed_posts WHERE tenant_id = '$tenant';"
    Check "class feed demo posts exist"         ([int]$feedSeeds -ge 3) "got $feedSeeds"
    $voteColumns = SqlScalar "SELECT COUNT(*) FROM information_schema.columns WHERE table_name = 'poll_votes' AND column_name IN ('voter_id', 'student_id', 'user_id');"
    Check "poll_votes carries no voter link"    ($voteColumns -eq "0") "got $voteColumns"
    $ballotColumns = SqlScalar "SELECT COUNT(*) FROM information_schema.columns WHERE table_name = 'poll_ballots' AND column_name IN ('option_id', 'candidate_id');"
    Check "poll_ballots carries no choice"      ($ballotColumns -eq "0") "got $ballotColumns"

    # =======================================================================
    # 2. Class chat
    # =======================================================================
    Write-Host "`n-- Class chat --" -ForegroundColor Cyan
    $r = Req $anon Get "/api/v1/chat/rooms"
    Check "anonymous chat list is rejected"     ($r.code -eq 401) "got $($r.code)"
    $r = Req $super Get "/api/v1/chat/rooms"
    Check "super admin without college is rejected" ($r.code -eq 403) "got $($r.code)"

    $roomsRes = Req $student Get "/api/v1/chat/rooms"
    $rooms = Json $roomsRes
    Check "student room list returns 200"       ($roomsRes.code -eq 200 -and $null -ne $rooms)
    Check "student room list is not empty"      (@($rooms.rooms).Count -gt 0)
    $badRooms = @($rooms.rooms | Where-Object {
        $_.kind -ne "class" -or $_.course -ne "BCA" -or
        $_.class_level -ne "II Year" -or $_.section -ne "A"
    })
    Check "student only sees own cohort rooms"  ($badRooms.Count -eq 0) "leaked $($badRooms.Count)"
    $facultyVisible = @($rooms.rooms | Where-Object { $_.kind -eq "faculty" })
    Check "faculty lounge hidden from students" ($facultyVisible.Count -eq 0)

    $teacherRes = Req $teacher Get "/api/v1/chat/rooms"
    $teacherRooms = Json $teacherRes
    Check "teacher room list returns 200"       ($teacherRes.code -eq 200 -and $null -ne $teacherRooms)
    $faculty = @($teacherRooms.rooms | Where-Object { $_.kind -eq "faculty" }) | Select-Object -First 1
    Check "teacher sees the faculty lounge"     ($null -ne $faculty)
    $adminRooms = Json (Req $admin Get "/api/v1/chat/rooms")
    $adminFaculty = @($adminRooms.rooms | Where-Object { $_.kind -eq "faculty" })
    Check "college admin sees the faculty lounge" ($adminFaculty.Count -eq 1)

    $tenantRoomsRes = Req $tenantAd Get "/api/v1/chat/rooms"
    $tenantRooms = Json $tenantRoomsRes
    Check "second-tenant room list returns 200" ($tenantRoomsRes.code -eq 200 -and $null -ne $tenantRooms)
    Check "second tenant sees no foreign rooms" (@($tenantRooms.rooms).Count -eq 0) "got $(@($tenantRooms.rooms).Count)"

    if ($faculty) {
        $r = Req $student Get "/api/v1/chat/rooms/$($faculty.id)/messages"
        Check "student cannot read faculty lounge" ($r.code -eq 403) "got $($r.code)"
        $r = Req $student Post "/api/v1/chat/rooms/$($faculty.id)/messages" @{ body = "should not land" }
        Check "student cannot post to faculty lounge" ($r.code -eq 403) "got $($r.code)"
        $fr = Req $teacher Get "/api/v1/chat/rooms/$($faculty.id)/messages"
        $fm = Json $fr
        Check "teacher reads the faculty lounge" ($fr.code -eq 200 -and @($fm.messages).Count -ge 3)
        $r = Req $tenantAd Get "/api/v1/chat/rooms/$($faculty.id)/messages"
        Check "foreign admin cannot read Sunrise lounge" ($r.code -eq 403) "got $($r.code)"
    } else {
        Check "student cannot read faculty lounge" $false "no faculty room"
        Check "student cannot post to faculty lounge" $false "no faculty room"
        Check "teacher reads the faculty lounge" $false "no faculty room"
        Check "foreign admin cannot read Sunrise lounge" $false "no faculty room"
    }

    $otherRoom = SqlScalar "SELECT id FROM chat_rooms WHERE course = 'BCA' AND class_level = 'II Year' AND section = 'A' AND subject IS NULL LIMIT 1;"
    $r = Req $student2 Get "/api/v1/chat/rooms/$otherRoom/messages"
    Check "cross-cohort room read is rejected"  ($r.code -eq 403) "got $($r.code)"
    $r = Req $student2 Post "/api/v1/chat/rooms/$otherRoom/messages" @{ body = "intruder $stamp" }
    Check "cross-cohort room post is rejected"  ($r.code -eq 403) "got $($r.code)"

    $ownRoom = @($rooms.rooms)[0]
    $r = Req $tenantAd Get "/api/v1/chat/rooms/$($ownRoom.id)/messages"
    Check "foreign admin cannot read Sunrise class room" ($r.code -eq 403) "got $($r.code)"
    $r = Req $student Post "/api/v1/chat/rooms/$($ownRoom.id)/messages" @{ body = $chatBody }
    $sent = Json $r
    Check "student posts a message"             ($r.code -eq 200 -and $sent.ok -eq $true) "got $($r.code)"
    Check "sent message is marked mine"         ($sent.message.mine -eq $true)
    $thread = Json (Req $student Get "/api/v1/chat/rooms/$($ownRoom.id)/messages")
    $found = @($thread.messages | Where-Object { $_.body -eq $chatBody })
    Check "message round-trips through the thread" ($found.Count -eq 1)
    Check "message carries the real sender name" ($found[0].sender_name -eq "Aarav Sharma") "got $($found[0].sender_name)"

    $r = Req $student Post "/api/v1/chat/rooms/$($ownRoom.id)/messages" @{ body = "   " }
    Check "empty message is rejected"           ($r.code -eq 422) "got $($r.code)"
    $r = Req $student Post "/api/v1/chat/rooms/$($ownRoom.id)/messages" @{ body = ("x" * 2001) }
    Check "overlong message is rejected"        ($r.code -eq 422) "got $($r.code)"

    $r = Req $teacher Post "/api/v1/chat/rooms/$($ownRoom.id)/messages" @{ body = $chatReply }
    Check "teacher replies in the class room"   ($r.code -eq 200) "got $($r.code)"
    $roomsAfter = Json (Req $student Get "/api/v1/chat/rooms")
    $targetRoom = @($roomsAfter.rooms | Where-Object { $_.id -eq $ownRoom.id })[0]
    Check "teacher reply raises the unread badge" ($targetRoom.unread -ge 1) "got $($targetRoom.unread)"
    $r = Req $student Post "/api/v1/chat/rooms/$($ownRoom.id)/read"
    $roomsRead = Json (Req $student Get "/api/v1/chat/rooms")
    $readRoom = @($roomsRead.rooms | Where-Object { $_.id -eq $ownRoom.id })[0]
    Check "mark read returns 200"               ($r.code -eq 200)
    Check "mark read clears the unread badge"   ($readRoom.unread -eq 0) "got $($readRoom.unread)"

    $r = Req $teacher Post "/api/v1/chat/rooms/$($ownRoom.id)/messages" @{ body = "$chatReply again" }
    $roomsAgain = Json (Req $student Get "/api/v1/chat/rooms")
    $againRoom = @($roomsAgain.rooms | Where-Object { $_.id -eq $ownRoom.id })[0]
    Check "new message re-raises the unread badge" ($againRoom.unread -ge 1) "got $($againRoom.unread)"
    Sql "UPDATE chat_room_reads SET last_read_at = NOW() WHERE room_id = '$($ownRoom.id)' AND user_id = (SELECT id FROM users WHERE email = 'student001@sunrise.demo');" | Out-Null

    # =======================================================================
    # 3. Secret-ballot voting
    # =======================================================================
    Write-Host "`n-- Secret-ballot voting --" -ForegroundColor Cyan
    $r = Req $anon Get "/api/v1/polls"
    Check "anonymous poll list is rejected"     ($r.code -eq 401) "got $($r.code)"
    $r = Req $super Get "/api/v1/polls"
    Check "non-member poll list is rejected"    ($r.code -eq 403) "got $($r.code)"

    # Self-heal: the seeded demo poll must be OPEN with a future deadline for
    # the visibility checks below, no matter what earlier runs did to it.
    Sql "UPDATE polls SET status = 'open', closed_at = NULL, closes_at = NOW() + INTERVAL '3 days' WHERE title = 'Cultural Secretary - BCA II Year A'" | Out-Null
    Sql "DELETE FROM poll_ballots WHERE poll_id = (SELECT id FROM polls WHERE title = 'Cultural Secretary - BCA II Year A') AND voter_id = (SELECT id FROM users WHERE email = 'student001@sunrise.demo')" | Out-Null

    $pollsRes = Req $student Get "/api/v1/polls"
    $polls = Json $pollsRes
    Check "student poll list returns 200"       ($pollsRes.code -eq 200 -and $null -ne $polls)
    $foreignPolls = @($polls.polls | Where-Object {
        $_.course -ne "BCA" -or $_.class_level -ne "II Year" -or $_.section -ne "A"
    })
    Check "student only sees own cohort polls"  ($foreignPolls.Count -eq 0) "leaked $($foreignPolls.Count)"
    $openPoll = @($polls.polls | Where-Object { $_.title -eq "Cultural Secretary - BCA II Year A" }) | Select-Object -First 1
    Check "seeded open poll is visible"         ($null -ne $openPoll)
    if ($openPoll) {
        Check "demo student has not voted yet"  ($openPoll.has_voted -eq $false)
        Check "open poll hides results from students" ($openPoll.results_visible -eq $false)
        $leakedVotes = @($openPoll.options | Where-Object { $null -ne $_.votes })
        Check "open poll omits option tallies"  ($leakedVotes.Count -eq 0)
        $r = Req $student Get "/api/v1/polls/$($openPoll.id)/results"
        Check "open results endpoint returns 409" ($r.code -eq 409) "got $($r.code)"
    } else {
        Check "demo student has not voted yet" $false
        Check "open poll hides results from students" $false
        Check "open poll omits option tallies" $false
        Check "open results endpoint returns 409" $false
    }

    $teacherPolls = Json (Req $teacher Get "/api/v1/polls")
    Check "teacher can manage polls"            ($teacherPolls.can_manage -eq $true)
    $teacherOpen = @($teacherPolls.polls | Where-Object { $_.title -eq "Cultural Secretary - BCA II Year A" }) | Select-Object -First 1
    Check "teacher sees tallies while poll is open" ($teacherOpen.results_visible -eq $true)
    Check "teacher sees close control on own poll" ($teacherOpen.can_close -eq $true)

    $r = Req $student2 Get "/api/v1/polls"
    $polls2 = Json $r
    $leak2 = @($polls2.polls | Where-Object { $_.course -eq "BCA" })
    Check "other cohort does not see BCA polls" ($leak2.Count -eq 0) "leaked $($leak2.Count)"
    $r = Req $student Post "/api/v1/polls" @{ title = "Nope"; course = "BCA"; class_level = "II Year"; section = "A"; options = @(@{ name = "A" }, @{ name = "B" }) }
    Check "student cannot create polls"         ($r.code -eq 403) "got $($r.code)"
    $r = Req $tenantAd Get "/api/v1/polls"
    $tenantPolls = Json $r
    Check "second tenant poll list is empty"    ($r.code -eq 200 -and @($tenantPolls.polls).Count -eq 0) "got $(@($tenantPolls.polls).Count)"

    $r = Req $teacher Post "/api/v1/polls" @{ title = "Bad cohort $stamp"; course = "ZZZ"; class_level = "IX"; section = "Q"; options = @(@{ name = "A" }, @{ name = "B" }) }
    Check "poll for a fake cohort is rejected"  ($r.code -eq 422) "got $($r.code)"
    $r = Req $teacher Post "/api/v1/polls" @{ title = "One candidate $stamp"; course = "BCA"; class_level = "II Year"; section = "A"; options = @(@{ name = "A" }) }
    Check "single-candidate poll is rejected"   ($r.code -eq 422) "got $($r.code)"

    $optA = "Verify Alpha $stamp"
    $optB = "Verify Beta $stamp"
    $createRes = Req $teacher Post "/api/v1/polls" @{
        title = $testPollTitle
        description = "Created by verify-w2.ps1"
        course = "BCA"
        class_level = "II Year"
        section = "A"
        closes_at = (Get-Date).AddDays(2).ToUniversalTime().ToString("o")
        options = @(
            @{ name = $optA; seat_label = "S-01"; manifesto = "Alpha manifesto" },
            @{ name = $optB; seat_label = "S-02"; manifesto = "Beta manifesto" }
        )
    }
    $created = Json $createRes
    $pollId = $created.id
    Check "teacher creates a class poll"        ($createRes.code -eq 200 -and $null -ne $pollId) "got $($createRes.code)"
    $fresh = @((Json (Req $student Get "/api/v1/polls")).polls | Where-Object { $_.id -eq $pollId }) | Select-Object -First 1
    Check "new poll reaches the cohort"         ($null -ne $fresh)
    if ($fresh) {
        Check "new poll starts open"            ($fresh.status -eq "open")
        Check "new poll hides tallies"          ($fresh.results_visible -eq $false)
        $eligible = SqlScalar "SELECT COUNT(*) FROM college_memberships WHERE tenant_id = '$tenant' AND role = 'student' AND status = 'approved' AND requested_course = 'BCA' AND requested_class = 'II Year' AND requested_section = 'A';"
        Check "new poll reports the real electorate" ([int]$fresh.eligible -eq [int]$eligible) "got $($fresh.eligible), want $eligible"
        $freshOpts = @($fresh.options)
        Check "new poll has two candidates"      ($freshOpts.Count -eq 2)
    } else {
        Check "new poll starts open" $false
        Check "new poll hides tallies" $false
        Check "new poll reports the real electorate" $false
        Check "new poll has two candidates" $false
    }

    $r = Req $student2 Post "/api/v1/polls/$pollId/vote" @{ option_id = "11111111-1111-4111-8111-111111111111" }
    Check "other cohort cannot vote in the poll" ($r.code -eq 403) "got $($r.code)"
    $r = Req $admin Post "/api/v1/polls/$pollId/vote" @{ option_id = "11111111-1111-4111-8111-111111111111" }
    Check "college admin cannot vote"           ($r.code -eq 403) "got $($r.code)"
    $r = Req $student Post "/api/v1/polls/$pollId/vote" @{ option_id = "11111111-1111-4111-8111-111111111111" }
    Check "unknown candidate is rejected"       ($r.code -eq 422) "got $($r.code)"

    $optAId = SqlScalar "SELECT id FROM poll_options WHERE poll_id = '$pollId' AND name = '$optA';"
    $voteRes = Req $student Post "/api/v1/polls/$pollId/vote" @{ option_id = $optAId }
    $vote = Json $voteRes
    Check "student casts a secret ballot"       ($voteRes.code -eq 200 -and $vote.ok -eq $true) "got $($voteRes.code)"
    Check "ballot returns an anonymous receipt" ($vote.receipt_code -like "BALLOT-*") "got $($vote.receipt_code)"
    $r = Req $student Post "/api/v1/polls/$pollId/vote" @{ option_id = $optAId }
    Check "second ballot is rejected with 409"  ($r.code -eq 409) "got $($r.code)"
    $ballots = SqlScalar "SELECT COUNT(*) FROM poll_ballots WHERE poll_id = '$pollId';"
    $votes = SqlScalar "SELECT COUNT(*) FROM poll_votes WHERE poll_id = '$pollId';"
    Check "database stores exactly one ballot"  ($ballots -eq "1") "got $ballots"
    Check "database stores exactly one anonymous vote" ($votes -eq "1") "got $votes"
    $dbReceipt = SqlScalar "SELECT receipt_code FROM poll_ballots WHERE poll_id = '$pollId';"
    Check "stored receipt matches the returned one" ($dbReceipt -eq $vote.receipt_code)
    $dbOption = SqlScalar "SELECT o.name FROM poll_votes v JOIN poll_options o ON o.id = v.option_id WHERE v.poll_id = '$pollId';"
    Check "anonymous vote points at the chosen candidate" ($dbOption -eq $optA) "got $dbOption"
    $auditBallot = SqlScalar "SELECT COUNT(*) FROM audit_logs WHERE action = 'poll.ballot_cast' AND new_value::text LIKE '%$optA%';"
    Check "audit log never names the chosen candidate" ($auditBallot -eq "0") "got $auditBallot"

    $r = Req $student Post "/api/v1/polls/$pollId/close"
    Check "student cannot close the poll"       ($r.code -eq 403) "got $($r.code)"
    $r = Req $teacher2 Post "/api/v1/polls/$pollId/close"
    Check "another teacher cannot close it"     ($r.code -eq 403) "got $($r.code)"
    $r = Req $teacher Post "/api/v1/polls/$pollId/close"
    Check "creator closes the poll"             ($r.code -eq 200) "got $($r.code)"
    $r = Req $teacher Post "/api/v1/polls/$pollId/close"
    Check "closing twice is rejected"           ($r.code -eq 409) "got $($r.code)"

    $resultsRes = Req $student Get "/api/v1/polls/$pollId/results"
    $results = Json $resultsRes
    Check "closed results are visible to students" ($resultsRes.code -eq 200 -and $results.poll.status -eq "closed")
    $winner = @($results.options | Where-Object { $_.name -eq $optA })
    Check "winner tally is published"           ($winner.Count -eq 1 -and $winner[0].votes -eq 1) "got $($winner[0].votes)"
    Check "published tally matches ballots cast" ($results.total_votes -eq 1 -and $results.ballots_cast -eq 1)
    $closedStudentPoll = @((Json (Req $student Get "/api/v1/polls")).polls | Where-Object { $_.id -eq $pollId }) | Select-Object -First 1
    Check "closed poll unlocks results in the list" ($closedStudentPoll.results_visible -eq $true)

    # =======================================================================
    # 4. Confidential faculty feedback
    # =======================================================================
    Write-Host "`n-- Faculty feedback --" -ForegroundColor Cyan
    $r = Req $anon Get "/api/v1/feedback/targets"
    Check "anonymous feedback targets are rejected" ($r.code -eq 401) "got $($r.code)"
    $targetsRes = Req $student Get "/api/v1/feedback/targets"
    $targets = Json $targetsRes
    Check "student feedback targets return 200" ($targetsRes.code -eq 200 -and $null -ne $targets)
    $approvedTeachers = SqlScalar "SELECT COUNT(*) FROM college_memberships WHERE tenant_id = '$tenant' AND role = 'teacher' AND status = 'approved';"
    Check "student sees the approved faculty"   ([int]$targets.targets.Count -eq [int]$approvedTeachers) "got $(@($targets.targets).Count), want $approvedTeachers"
    Check "feedback period is current"          ($targets.period -eq "2026-27") "got $($targets.period)"
    $myTarget = @($targets.targets | Where-Object { $_.teacher_id -eq $teacherId }) | Select-Object -First 1
    Check "teacher1 appears in the target list" ($null -ne $myTarget)
    Check "every target has a reviewable course" (@($targets.targets | Where-Object { @($_.courses).Count -eq 0 }).Count -eq 0)
    $r = Req $super Get "/api/v1/feedback/targets"
    Check "non-member cannot load feedback targets" ($r.code -eq 403) "got $($r.code)"

    $r = Req $student Post "/api/v1/feedback" @{ teacher_id = $teacherId; course = $testCourse; rating = 0 }
    Check "rating 0 is rejected"                ($r.code -eq 422) "got $($r.code)"
    $r = Req $student Post "/api/v1/feedback" @{ teacher_id = $teacherId; course = $testCourse; rating = 6 }
    Check "rating 6 is rejected"                ($r.code -eq 422) "got $($r.code)"
    $r = Req $student Post "/api/v1/feedback" @{ teacher_id = $teacherId; course = $testCourse; rating = 4; clarity = 9 }
    Check "clarity outside 1-5 is rejected"     ($r.code -eq 422) "got $($r.code)"
    $r = Req $student Post "/api/v1/feedback" @{ teacher_id = $teacherId; course = $testCourse; rating = 4; comment = ("y" * 1201) }
    Check "overlong comment is rejected"        ($r.code -eq 422) "got $($r.code)"
    $r = Req $student Post "/api/v1/feedback" @{ teacher_id = "11111111-1111-4111-8111-111111111111"; course = $testCourse; rating = 4 }
    Check "feedback for an unknown teacher is rejected" ($r.code -eq 422) "got $($r.code)"

    $comment = "Explain BCNF decomposition with a worked example. $stamp"
    $submitRes = Req $student Post "/api/v1/feedback" @{
        teacher_id = $teacherId
        course = $testCourse
        rating = 5
        clarity = 5
        engagement = 4
        comment = $comment
        anonymous = $true
    }
    $submitted = Json $submitRes
    $feedbackId = $submitted.id
    Check "student submits confidential feedback" ($submitRes.code -eq 200 -and $null -ne $feedbackId) "got $($submitRes.code)"
    $r = Req $student Post "/api/v1/feedback" @{
        teacher_id = $teacherId
        course = $testCourse
        rating = 3
        anonymous = $true
    }
    Check "duplicate feedback is rejected with 409" ($r.code -eq 409) "got $($r.code)"
    $dbFeedback = SqlScalar "SELECT rating || ':' || clarity || ':' || engagement || ':' || anonymous || ':' || status FROM teacher_feedback WHERE id = '$feedbackId';"
    Check "feedback stored with all dimensions" ($dbFeedback -eq "5:5:4:true:submitted") "got $dbFeedback"
    $auditFeedback = SqlScalar "SELECT COUNT(*) FROM audit_logs WHERE action = 'feedback.submitted' AND entity_id = '$feedbackId';"
    Check "no de-anonymizing audit row is written" ($auditFeedback -eq "0") "got $auditFeedback"
    $mineRes = Req $student Get "/api/v1/feedback/mine"
    $mine = Json $mineRes
    Check "student feedback history returns 200" ($mineRes.code -eq 200)
    Check "history includes the new scorecard"  (@($mine.items | Where-Object { $_.id -eq $feedbackId }).Count -eq 1)

    $r = Req $teacher Post "/api/v1/feedback" @{ teacher_id = $teacherId; course = $testCourse; rating = 4 }
    Check "teacher cannot submit student feedback" ($r.code -eq 403) "got $($r.code)"
    $r = Req $admin Post "/api/v1/feedback" @{ teacher_id = $teacherId; course = $testCourse; rating = 4 }
    Check "admin cannot submit as a student"    ($r.code -eq 403) "got $($r.code)"

    $summaryRes = Req $teacher Get "/api/v1/feedback/summary"
    $summary = Json $summaryRes
    Check "teacher scorecard returns 200"       ($summaryRes.code -eq 200)
    if ($summary) {
        Check "scorecard reports a response count" ($summary.total -ge 1)
        Check "scorecard averages are numeric"  ($summary.avg_rating.GetType().Name -match "Double|Int|Decimal") "got $($summary.avg_rating.GetType().Name)"
        $leak = @($summary.recent_comments | Where-Object {
            ($_.PSObject.Properties.Name -contains "student_name") -or
            ($_.PSObject.Properties.Name -contains "student_id") -or
            ($_.PSObject.Properties.Name -contains "roll_number")
        })
        Check "comments carry no student identity" ($leak.Count -eq 0) "leaked $($leak.Count)"
    } else {
        Check "scorecard reports a response count" $false
        Check "scorecard averages are numeric" $false
        Check "comments carry no student identity" $false
    }
    $r = Req $student Get "/api/v1/feedback/summary"
    Check "student cannot open the teacher scorecard" ($r.code -eq 403) "got $($r.code)"

    $r = Req $student Get "/api/v1/feedback/review"
    Check "student cannot open the admin review queue" ($r.code -eq 403) "got $($r.code)"
    $r = Req $teacher Get "/api/v1/feedback/review"
    Check "teacher cannot open the admin review queue" ($r.code -eq 403) "got $($r.code)"
    $reviewRes = Req $admin Get "/api/v1/feedback/review"
    $review = Json $reviewRes
    Check "college admin opens the review queue" ($reviewRes.code -eq 200 -and $null -ne $review)
    $reviewRow = @($review.items | Where-Object { $_.id -eq $feedbackId }) | Select-Object -First 1
    Check "new scorecard is in the queue"       ($null -ne $reviewRow)
    if ($reviewRow) {
        Check "anonymous scorecard masks the student" ($reviewRow.student_name -eq "Anonymous") "got $($reviewRow.student_name)"
        Check "scorecard keeps the real teacher" ($reviewRow.teacher_name -eq "Prof. Rajesh Kumar") "got $($reviewRow.teacher_name)"
    } else {
        Check "anonymous scorecard masks the student" $false
        Check "scorecard keeps the real teacher" $false
    }
    Check "admin review summary counts scorecards" ($review.summary.total -ge 100) "got $($review.summary.total)"

    $r = Req $teacher2 Get "/api/v1/feedback/review"
    Check "another teacher cannot review faculty feedback" ($r.code -eq 403) "got $($r.code)"
    $r = Req $tenantAd Post "/api/v1/feedback/$feedbackId/review" @{ status = "reviewed" }
    Check "foreign admin cannot review Sunrise feedback" ($r.code -eq 404) "got $($r.code)"
    $r = Req $admin Post "/api/v1/feedback/$feedbackId/review" @{ status = "not-a-status" }
    Check "invalid review status is rejected"   ($r.code -eq 422) "got $($r.code)"
    $r = Req $admin Post "/api/v1/feedback/$feedbackId/review" @{ status = "reviewed" }
    Check "admin marks the scorecard reviewed"  ($r.code -eq 200) "got $($r.code)"
    $reviewed = SqlScalar "SELECT status || ':' || (reviewed_by IS NOT NULL) || ':' || (reviewed_at IS NOT NULL) FROM teacher_feedback WHERE id = '$feedbackId';"
    Check "review decision is persisted"        ($reviewed -eq "reviewed:true:true") "got $reviewed"
    $auditReview = SqlScalar "SELECT COUNT(*) FROM audit_logs WHERE action = 'feedback.reviewed' AND entity_id = '$feedbackId';"
    Check "admin review action is audited"      ($auditReview -eq "1") "got $auditReview"

    # =======================================================================
    # 5. Class feed
    # =======================================================================
    Write-Host "`n-- Class feed --" -ForegroundColor Cyan
    $r = Req $anon Get "/api/v1/feed"
    Check "anonymous feed is rejected"          ($r.code -eq 401) "got $($r.code)"
    $r = Req $super Get "/api/v1/feed"
    Check "non-member feed is rejected"         ($r.code -eq 403) "got $($r.code)"
    $feedRes = Req $student Get "/api/v1/feed"
    $feed = Json $feedRes
    Check "student feed returns 200"            ($feedRes.code -eq 200 -and $null -ne $feed)
    Check "student cannot publish to the feed"  ($feed.can_post -eq $false)
    $badFeed = @($feed.items | Where-Object {
        $_.visibility -eq "class" -and (
            $_.course -ne "BCA" -or $_.class_level -ne "II Year" -or $_.section -ne "A"
        )
    })
    Check "student feed is cohort-scoped"       ($badFeed.Count -eq 0) "leaked $($badFeed.Count)"
    $sunriseFeedIds = @($feed.items | ForEach-Object { $_.id })

    $tenantFeedRes = Req $tenantAd Get "/api/v1/feed"
    $tenantFeed = Json $tenantFeedRes
    Check "second-tenant feed returns 200"      ($tenantFeedRes.code -eq 200 -and $null -ne $tenantFeed)
    $foreign = @($tenantFeed.items | Where-Object { $sunriseFeedIds -contains $_.id })
    Check "second tenant sees no Sunrise posts" ($foreign.Count -eq 0) "leaked $($foreign.Count)"

    $r = Req $student Post "/api/v1/feed" @{ title = "Student post"; visibility = "college" }
    Check "student cannot publish a feed post"  ($r.code -eq 403) "got $($r.code)"
    $r = Req $teacher Post "/api/v1/feed" @{ title = "Bad image $stamp"; image_url = "javascript:alert(1)"; visibility = "college" }
    Check "non-http image URL is rejected"      ($r.code -eq 422) "got $($r.code)"
    $r = Req $teacher Post "/api/v1/feed" @{ title = "Fake cohort $stamp"; visibility = "class"; course = "ZZZ"; class_level = "IX"; section = "Q" }
    Check "post to a fake cohort is rejected"   ($r.code -eq 422) "got $($r.code)"
    $r = Req $teacher Post "/api/v1/feed" @{ title = "   "; visibility = "college" }
    Check "post without a title is rejected"    ($r.code -eq 422) "got $($r.code)"
    $r = Req $teacher Post "/api/v1/feed" @{ title = "Long body $stamp"; body = ("z" * 4001); visibility = "college" }
    Check "overlong feed body is rejected"      ($r.code -eq 422) "got $($r.code)"

    $classTitle = "Verification class event $stamp"
    $classPostRes = Req $teacher Post "/api/v1/feed" @{
        title = $classTitle
        body = "Class-scoped post created by verify-w2.ps1."
        image_url = "/feed/tech-fest.svg"
        visibility = "class"
        course = "BCA"
        class_level = "II Year"
        section = "A"
        event_date = (Get-Date).ToString("yyyy-MM-dd")
    }
    $classPost = Json $classPostRes
    $classPostId = $classPost.id
    Check "teacher publishes a class post"      ($classPostRes.code -eq 200 -and $null -ne $classPostId) "got $($classPostRes.code)"
    $feed1 = Json (Req $student Get "/api/v1/feed")
    Check "own cohort sees the class post"      (@($feed1.items | Where-Object { $_.id -eq $classPostId }).Count -eq 1)
    $feed2 = Json (Req $student2 Get "/api/v1/feed")
    Check "other cohort does not see the class post" (@($feed2.items | Where-Object { $_.id -eq $classPostId }).Count -eq 0)

    $collegeTitle = "Verification campus event $stamp"
    $collegePostRes = Req $teacher Post "/api/v1/feed" @{
        title = $collegeTitle
        body = "College-wide post created by verify-w2.ps1."
        image_url = "/feed/db-lab.svg"
        visibility = "college"
    }
    $collegePost = Json $collegePostRes
    $collegePostId = $collegePost.id
    Check "teacher publishes a college-wide post" ($collegePostRes.code -eq 200 -and $null -ne $collegePostId) "got $($collegePostRes.code)"
    Check "other cohort sees the college post"  (@((Json (Req $student2 Get "/api/v1/feed")).items | Where-Object { $_.id -eq $collegePostId }).Count -eq 1)
    Check "admin sees the college post"         (@((Json (Req $admin Get "/api/v1/feed")).items | Where-Object { $_.id -eq $collegePostId }).Count -eq 1)

    $r = Req $teacher2 Delete "/api/v1/feed/$classPostId"
    Check "another teacher cannot delete the post" ($r.code -eq 403) "got $($r.code)"
    $r = Req $admin Delete "/api/v1/feed/$classPostId"
    Check "college admin can remove a post"     ($r.code -eq 200) "got $($r.code)"
    Check "deleted post leaves the feed"        (@((Json (Req $student Get "/api/v1/feed")).items | Where-Object { $_.id -eq $classPostId }).Count -eq 0)

    $tenantPostRes = Req $tenantAd Post "/api/v1/feed" @{
        title = "Verification nexa event $stamp"
        body = "Second tenant post."
        visibility = "college"
    }
    $tenantPost = Json $tenantPostRes
    $tenantPostId = $tenantPost.id
    Check "second tenant publishes a college post" ($tenantPostRes.code -eq 200 -and $null -ne $tenantPostId) "got $($tenantPostRes.code)"
    Check "second tenant sees its own post"     (@((Json (Req $tenantAd Get "/api/v1/feed")).items | Where-Object { $_.id -eq $tenantPostId }).Count -eq 1)
    Check "Sunrise never sees the foreign post" (@((Json (Req $student Get "/api/v1/feed")).items | Where-Object { $_.id -eq $tenantPostId }).Count -eq 0)
    $r = Req $tenantAd Delete "/api/v1/feed/$tenantPostId"
    Check "author can delete its own post"      ($r.code -eq 200) "got $($r.code)"
    $r = Req $teacher Delete "/api/v1/feed/$collegePostId"
    Check "author deletes the campus post"      ($r.code -eq 200) "got $($r.code)"

    Write-Host "`n=== Result ===" -ForegroundColor Cyan
} finally {
    # ------------------------------------------------------------- cleanup
    Sql "DELETE FROM chat_messages WHERE body LIKE '%$stamp%';" | Out-Null
    Sql "DELETE FROM polls WHERE title = '$testPollTitle';" | Out-Null
    Sql "DELETE FROM teacher_feedback WHERE course = '$testCourse';" | Out-Null
    Sql "DELETE FROM class_feed_posts WHERE title LIKE '%$stamp%';" | Out-Null
    Sql "DELETE FROM chat_room_reads WHERE user_id IN (SELECT id FROM users WHERE email = '$verifyEmail');" | Out-Null
    Sql "DELETE FROM audit_logs WHERE actor_id IN (SELECT id FROM users WHERE email = '$verifyEmail');" | Out-Null
    Sql "DELETE FROM college_memberships WHERE user_id IN (SELECT id FROM users WHERE email = '$verifyEmail');" | Out-Null
    Sql "DELETE FROM users WHERE email = '$verifyEmail';" | Out-Null
}

if ($failures -eq 0) {
    Write-Host "ALL WAVE 2 CHECKS PASSED" -ForegroundColor Green
    exit 0
} else {
    Write-Host "$failures WAVE 2 CHECK(S) FAILED" -ForegroundColor Red
    exit 1
}
