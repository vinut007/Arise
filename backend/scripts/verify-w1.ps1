# ============================================================================
# verify-w1.ps1 - Wave 1 features: Student Home feed, timetable + countdown,
# pre-exam check and the mistake book / flashcard deck.
#
# Run:  powershell -ExecutionPolicy Bypass -File backend\scripts\verify-w1.ps1
# Requires: API on :3001, PostgreSQL on 127.0.0.1:5432
#
# Covers: auth + role gates, tenant isolation, cohort scoping (a student only
# sees their own week), overlap conflicts (409), notification read-state,
# precheck blocking rules and the mistake-book answer-visibility gate.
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

Write-Host "`n=== EduPro Wave 1 verification ===" -ForegroundColor Cyan

# ---------------------------------------------------------------- sessions
$student  = Login-Session "student001@sunrise.demo" "Student@1234"
$student2 = Login-Session "student050@sunrise.demo" "Student@1234"
$teacher  = Login-Session "teacher1@sunrise.demo" "Teacher@1234"
$admin    = Login-Session "admin@sunrise.demo" "Admin@1234"
$super    = Login-Session "super@edupro.demo" "Super@1234"
$anon     = New-Object Microsoft.PowerShell.Commands.WebRequestSession

Check "student can log in"       ($null -ne $student)
Check "student2 can log in"      ($null -ne $student2)
Check "teacher can log in"       ($null -ne $teacher)
Check "admin can log in"         ($null -ne $admin)
Check "super admin can log in"   ($null -ne $super)
if ($null -eq $student -or $null -eq $teacher -or $null -eq $admin) {
    Write-Host "Aborting: sessions could not be established." -ForegroundColor Red
    exit 1
}

# ===========================================================================
# 1. Student Home feed
# ===========================================================================
Write-Host "`n-- Home feed --" -ForegroundColor Cyan

# Deterministic inbox: make student001's notifications unread again (earlier
# runs and manual testing may have consumed them).
Sql "UPDATE notifications SET read_at = NULL WHERE user_id = (SELECT id FROM users WHERE email = 'student001@sunrise.demo');" | Out-Null

$feedRes = Req $student Get "/api/v1/home/feed"
$feed = Json $feedRes
Check "GET /home/feed returns 200"            ($feedRes.code -eq 200 -and $null -ne $feed)
Check "feed has notifications array"          ($null -ne $feed.PSObject.Properties["notifications"])
Check "feed seeds sunrise demo inbox"         (@($feed.notifications).Count -gt 0)
Check "feed reports unread_count"             ($null -ne $feed.PSObject.Properties["unread_count"])
Check "feed has events array"                 ($null -ne $feed.PSObject.Properties["events"])
Check "feed has prep_papers array"            ($null -ne $feed.PSObject.Properties["prep_papers"])
Check "feed carries server_now"               ($null -ne $feed.PSObject.Properties["server_now"])

$firstNotif = @($feed.notifications) | Where-Object { $null -eq $_.read_at } | Select-Object -First 1
if ($firstNotif) {
    $r = Req $student Post "/api/v1/home/notifications/$($firstNotif.id)/read"
    Check "mark one notification read"         ($r.code -eq 200)
    $feed2 = Json (Req $student Get "/api/v1/home/feed")
    $still = @($feed2.notifications) | Where-Object { $_.id -eq $firstNotif.id -and $null -eq $_.read_at }
    Check "read state persists"                (@($still).Count -eq 0)
} else {
    Check "mark one notification read"         $false "no unread notification"
    Check "read state persists"                $false "no unread notification"
}

$r = Req $student Post "/api/v1/home/notifications/read-all"
$feed3 = Json (Req $student Get "/api/v1/home/feed")
Check "mark all read"                          ($r.code -eq 200 -and $feed3.unread_count -eq 0)

# Inbox privacy: student2 sees their own rows only.
$feedS2 = Json (Req $student2 Get "/api/v1/home/feed")
$ids1 = @($feed3.notifications | ForEach-Object { $_.id })
$ids2 = @($feedS2.notifications | ForEach-Object { $_.id })
$shared = @($ids1 | Where-Object { $ids2 -contains $_ })
Check "inboxes are per-user (no shared rows)" (@($shared).Count -eq 0)

# Anonymous callers are rejected.
$anonFeed = Req $anon Get "/api/v1/home/feed"
Check "anonymous home feed is 401/403"         ($anonFeed.code -eq 401 -or $anonFeed.code -eq 403)

# ===========================================================================
# 2. Timetable
# ===========================================================================
Write-Host "`n-- Timetable --" -ForegroundColor Cyan

$ttRes = Req $student Get "/api/v1/timetable"
$tt = Json $ttRes
Check "GET /timetable returns 200"             ($ttRes.code -eq 200 -and $null -ne $tt)
Check "student sees their week"                ($null -ne $tt.slots -and @($tt.slots).Count -gt 0)
Check "student cannot manage slots"            (-not $tt.can_manage)
Check "next_exams countdown present"           ($null -ne $tt.PSObject.Properties["next_exams"])
Check "slots are Mon-Fri only"                 (@($tt.slots | Where-Object { $_.day_of_week -lt 1 -or $_.day_of_week -gt 5 }).Count -eq 0)
Check "slot times ordered"                     (@($tt.slots | Where-Object { $_.end_time -le $_.start_time }).Count -eq 0)

# Staff see the manage flag and the same tenant's slots.
$ttT = Json (Req $teacher Get "/api/v1/timetable")
Check "teacher can manage slots"              ($ttT.can_manage -eq $true)
$ttA = Json (Req $admin Get "/api/v1/timetable")
Check "admin can manage slots"                ($ttA.can_manage -eq $true)

# A student must never see another cohort's period (BCA II Year A only here).
$foreign = @($tt.slots | Where-Object {
    $_.course -ne "BCA" -or $_.class_level -ne "II Year" -or $_.section -ne "A"
})
Check "student cohort scoping (BCA II A only)" (@($foreign).Count -eq 0)

# Write rules -------------------------------------------------------------
$badWrite = Json (Req $student Post "/api/v1/timetable" @{
    course = "BCA"; class_level = "II Year"; section = "A"
    day_of_week = 1; start_time = "14:00"; end_time = "15:00"; subject = "Sneaky"
})
$badCode = (Req $student Post "/api/v1/timetable" @{
    course = "BCA"; class_level = "II Year"; section = "A"
    day_of_week = 1; start_time = "14:00"; end_time = "15:00"; subject = "Sneaky"
}).code
Check "student cannot create a slot"           ($badCode -eq 401 -or $badCode -eq 403)

$anonCode = (Req $anon Post "/api/v1/timetable" @{
    course = "BCA"; class_level = "II Year"; section = "A"
    day_of_week = 1; start_time = "14:00"; end_time = "15:00"; subject = "Sneaky"
}).code
Check "anonymous cannot create a slot"         ($anonCode -eq 401 -or $anonCode -eq 403)

# Teacher creates a unique slot, then an overlapping one must 409.
$stamp = Get-Date -Format "HHmmss"
$payload = @{
    course = "BCA"; class_level = "II Year"; section = "A"
    day_of_week = 5; start_time = "15:00"; end_time = "16:00"
    subject = "VERIFYW1 $stamp"; teacher_name = "Verify"; room = "V-1"
}
$created = Json (Req $teacher Post "/api/v1/timetable" $payload)
Check "teacher creates a slot"                ($null -ne $created -and $created.ok -eq $true)
$slotId = if ($created) { $created.id } else { $null }

$overlapCode = (Req $teacher Post "/api/v1/timetable" @{
    course = "BCA"; class_level = "II Year"; section = "A"
    day_of_week = 5; start_time = "15:30"; end_time = "16:30"
    subject = "VERIFYW1 overlap"
}).code
Check "overlapping slot is rejected (409)"     ($overlapCode -eq 409)

$ghostCode = (Req $teacher Post "/api/v1/timetable" @{
    course = "NOPE"; class_level = "Ghost"; section = "Z"
    day_of_week = 3; start_time = "10:00"; end_time = "11:00"
    subject = "VERIFYW1 ghost"
}).code
Check "unknown cohort is rejected (422)"       ($ghostCode -eq 422)

$dayCode = (Req $teacher Post "/api/v1/timetable" @{
    course = "BCA"; class_level = "II Year"; section = "A"
    day_of_week = 9; start_time = "10:00"; end_time = "11:00"
    subject = "VERIFYW1 bad day"
}).code
Check "day outside Mon-Fri is rejected"        ($dayCode -eq 422)

# Update + delete, then cleanup.
if ($slotId) {
    $upd = Req $teacher Put "/api/v1/timetable/$slotId" @{
        course = "BCA"; class_level = "II Year"; section = "A"
        day_of_week = 5; start_time = "16:00"; end_time = "17:00"
        subject = "VERIFYW1 $stamp moved"; teacher_name = "Verify"; room = "V-2"
    }
    Check "owner updates a slot"               ($upd.code -eq 200)
    $updCode = (Req $student Put "/api/v1/timetable/$slotId" @{
        course = "BCA"; class_level = "II Year"; section = "A"
        day_of_week = 5; start_time = "16:00"; end_time = "17:00"
        subject = "hijack"
    }).code
    Check "student cannot update a slot"       ($updCode -eq 401 -or $updCode -eq 403)
    $del = Req $teacher Delete "/api/v1/timetable/$slotId"
    Check "owner deletes the slot"             ($del.code -eq 200)
    $gone = (Req $teacher Get "/api/v1/timetable/$slotId").code
    Check "deleted slot is gone"               ($gone -eq 404)
} else {
    Check "owner updates a slot"               $false "no slot created"
    Check "student cannot update a slot"       $false "no slot created"
    Check "owner deletes the slot"             $false "no slot created"
    Check "deleted slot is gone"               $false "no slot created"
}

# ===========================================================================
# 3. Pre-exam check
# ===========================================================================
Write-Host "`n-- Pre-exam check --" -ForegroundColor Cyan

$preList = Json (Req $student Get "/api/v1/exams/student/exams")
$examList = if ($preList) { @($preList.items) } else { @() }
Check "student exam list loads"                ($examList.Count -gt 0)

$target = $examList | Where-Object { $_.status -eq "published" } | Select-Object -First 1
if (-not $target) { $target = $examList | Select-Object -First 1 }

if ($target) {
    $pcRes = Req $student Get "/api/v1/precheck/exams/$($target.id)"
    $pc = Json $pcRes
    Check "GET /precheck/exams/{id} returns 200" ($pcRes.code -eq 200 -and $null -ne $pc)
    Check "precheck reports a phase"           ($pc.phase -in @("scheduled", "open", "closed"))
    Check "precheck carries server_now"        ($null -ne $pc.server_now)
    Check "precheck counts questions"          ($null -ne $pc.questions_count)
    Check "precheck exposes attempts_left"     ($null -ne $pc.attempts_left)
    Check "precheck exposes blocked_reason"    ($null -ne $pc.PSObject.Properties["blocked_reason"])
    Check "precheck exposes can_start"         ($null -ne $pc.can_start)
    Check "precheck includes cohort fields"    ($null -ne $pc.exam.course -and $null -ne $pc.exam.class_level)

    # The payload must never leak marking internals.
    $raw = (Req $student Get "/api/v1/precheck/exams/$($target.id)").body
    Check "no rubric in precheck payload"      (-not ($raw -match '"rubric"'))
    Check "no tolerance in precheck payload"   (-not ($raw -match '"tolerance"'))
    Check "no correct_answer in precheck"      (-not ($raw -match '"correct_answer"'))
} else {
    Check "GET /precheck/exams/{id} works"     $false "no exams"
    foreach ($n in @("precheck reports a phase", "precheck carries server_now",
                     "precheck counts questions", "precheck exposes attempts_left",
                     "precheck exposes blocked_reason", "precheck exposes can_start",
                     "precheck includes cohort fields", "no rubric in precheck payload",
                     "no tolerance in precheck payload", "no correct_answer in precheck")) {
        Check $n $false "no exams"
    }
}

# Staff are refused (students only).
if ($target) {
    $staffCode = (Req $teacher Get "/api/v1/precheck/exams/$($target.id)").code
    Check "teacher cannot use student precheck" ($staffCode -eq 401 -or $staffCode -eq 403)
    $adminCode = (Req $admin Get "/api/v1/precheck/exams/$($target.id)").code
    Check "admin cannot use student precheck"   ($adminCode -eq 401 -or $adminCode -eq 403)
    $anonCode2 = (Req $anon Get "/api/v1/precheck/exams/$($target.id)").code
    Check "anonymous precheck is rejected"      ($anonCode2 -eq 401 -or $anonCode2 -eq 403)

    $missingCode = (Req $student Get "/api/v1/precheck/exams/00000000-0000-0000-0000-000000000000").code
    Check "unknown exam precheck is 404"        ($missingCode -eq 404)
}

# ===========================================================================
# 4. Mistake book + flashcards
# ===========================================================================
Write-Host "`n-- Mistake book / flashcards --" -ForegroundColor Cyan

# Fixture: student017 owns one wrong answer on the demo Data Structures paper,
# whose results are NOT released yet. That lets us prove the visibility gate
# (mistakes only appear once results are released) and then exercise the deck.
# Flags are captured and restored at the end of this section.
$FIXTURE_EXAM = "4068adb7-fc1f-447f-89de-83c8d6452e99"
$FIXTURE_TITLE = "DEMO - Data Structures unit test"
$reviewer = Login-Session "student017@sunrise.demo" "Student@1234"
Check "fixture student can log in"             ($null -ne $reviewer)

$orig = ((Sql "SELECT show_correct_answers, show_result_immediately, COALESCE(results_published_at::text, 'NULL') FROM exams WHERE id = '$FIXTURE_EXAM';") | Select-Object -First 1).Trim()
$parts = @($orig -split '\|')
$mistBefore = Json (Req $reviewer Get "/api/v1/review/mistakes")
$gatedBefore = @($mistBefore.items | Where-Object { $_.exam_title -eq $FIXTURE_TITLE })
Check "unreleased results are hidden"          ($gatedBefore.Count -eq 0)

# Release the results so the mistake book may show the question.
Sql "UPDATE exams SET show_correct_answers = TRUE, show_result_immediately = TRUE WHERE id = '$FIXTURE_EXAM';" | Out-Null

$mistRes = Req $reviewer Get "/api/v1/review/mistakes"
$mist = Json $mistRes
Check "GET /review/mistakes returns 200"       ($mistRes.code -eq 200 -and $null -ne $mist)
Check "mistakes returns items array"           ($null -ne $mist.PSObject.Properties["items"])
Check "mistakes returns subjects filter"       ($null -ne $mist.PSObject.Properties["subjects"])
Check "mistakes returns topics filter"         ($null -ne $mist.PSObject.Properties["topics"])
Check "released mistake becomes visible"       (@($mist.items | Where-Object { $_.exam_title -eq $FIXTURE_TITLE }).Count -gt 0)

$rawM = (Req $reviewer Get "/api/v1/review/mistakes").body
Check "no rubric in mistakes payload"          (-not ($rawM -match '"rubric"'))
Check "no tolerance in mistakes payload"       (-not ($rawM -match '"tolerance"'))
Check "no case_sensitive in mistakes payload"  (-not ($rawM -match '"case_sensitive"'))

$cardsRes = Req $reviewer Get "/api/v1/review/flashcards"
$cards = Json $cardsRes
Check "GET /review/flashcards returns 200"     ($cardsRes.code -eq 200 -and $null -ne $cards)
Check "deck reports due_count"                 ($null -ne $cards.PSObject.Properties["due_count"])
Check "deck reports total_count"               ($null -ne $cards.PSObject.Properties["total_count"])
Check "deck reports learned_count"             ($null -ne $cards.PSObject.Properties["learned_count"])
Check "deck carries server_now"                ($null -ne $cards.PSObject.Properties["server_now"])

$dueRes = Req $reviewer Get "/api/v1/review/flashcards?due=true"
$dueCards = Json $dueRes
Check "due-only deck loads"                    ($dueRes.code -eq 200 -and $null -ne $dueCards)

# Mutating endpoints run against the fixture mistake.
$item = @($mist.items) | Where-Object { $_.exam_title -eq $FIXTURE_TITLE } | Select-Object -First 1
if ($item) {
    $q = $item.question_id

    $gradeRes = Req $reviewer Post "/api/v1/review/flashcards/$q/grade" @{ quality = 4 }
    $grade = Json $gradeRes
    Check "grading a flashcard works"          ($gradeRes.code -eq 200 -and $null -ne $grade -and $grade.box -ge 1)
    Check "grade moves the Leitner box"        ($grade.box -in 1..5)
    Check "grade returns next due days"        ($null -ne $grade.PSObject.Properties["next_due_days"])

    $badGrade = (Req $reviewer Post "/api/v1/review/flashcards/$q/grade" @{ quality = 99 }).code
    Check "quality outside 0-5 is rejected"    ($badGrade -eq 422)

    $masterRes = Req $reviewer Post "/api/v1/review/flashcards/$q/master"
    $master = Json $masterRes
    Check "mastering a card works"             ($masterRes.code -eq 200 -and $master.mastered -eq $true)

    $unmasterRes = Req $reviewer Post "/api/v1/review/flashcards/$q/unmaster"
    $unmaster = Json $unmasterRes
    Check "unmastering a card works"           ($unmasterRes.code -eq 200 -and $unmaster.mastered -eq $false)

    $addRes = Req $reviewer Post "/api/v1/review/flashcards/$q/add"
    $add = Json $addRes
    Check "adding a mistake to the deck works" ($addRes.code -eq 200 -and $add.ok -eq $true)

    $staffGrade = (Req $teacher Post "/api/v1/review/flashcards/$q/grade" @{ quality = 5 }).code
    Check "teacher cannot grade student cards" ($staffGrade -eq 401 -or $staffGrade -eq 403 -or $staffGrade -eq 404)
} else {
    foreach ($n in @("grading a flashcard works", "grade moves the Leitner box",
                     "grade returns next due days", "quality outside 0-5 is rejected",
                     "mastering a card works", "unmastering a card works",
                     "adding a mistake to the deck works",
                     "teacher cannot grade student cards")) {
        Check $n $false "fixture mistake did not appear"
    }
}

$anonMist = (Req $anon Get "/api/v1/review/mistakes").code
Check "anonymous mistakes are rejected"        ($anonMist -eq 401 -or $anonMist -eq 403)

# Restore the exam's original release flags.
if ($parts.Count -ge 3) {
    $pub = if ($parts[2] -eq "NULL") { "NULL" } else { "'$($parts[2])'" }
    Sql "UPDATE exams SET show_correct_answers = '$($parts[0])', show_result_immediately = '$($parts[1])', results_published_at = $pub WHERE id = '$FIXTURE_EXAM';" | Out-Null
    $after = ((Sql "SELECT show_correct_answers, show_result_immediately FROM exams WHERE id = '$FIXTURE_EXAM';") | Select-Object -First 1).Trim()
    Check "fixture flags restored"             ($after -eq "$($parts[0])|$($parts[1])")
} else {
    Check "fixture flags restored"             $false "could not read original flags"
}

# ===========================================================================
# 5. Migration sanity
# ===========================================================================
Write-Host "`n-- Migrations --" -ForegroundColor Cyan

$nNotif = (Sql "SELECT COUNT(*) FROM notifications;")
Check "notifications table seeded"             ([int]$nNotif -gt 0)
$nSlots = (Sql "SELECT COUNT(*) FROM timetable_slots;")
Check "timetable seeded"                       ([int]$nSlots -gt 0)
$nFlash = (Sql "SELECT COUNT(*) FROM flashcard_reviews;")
Check "flashcard_reviews table exists"         ($LASTEXITCODE -eq 0)

# ===========================================================================
# summary
# ===========================================================================
Write-Host ""
if ($failures -eq 0) {
    Write-Host "ALL CHECKS PASSED" -ForegroundColor Green
} else {
    Write-Host "$failures CHECK(S) FAILED" -ForegroundColor Red
}
Write-Host ""
exit $failures
