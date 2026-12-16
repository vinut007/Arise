# EduPro — Stitch UI/UX Build Plan

Source: `Downloads\stitch_automated_workflow_architecture.zip` → extracted to
`%TEMP%\opencode\stitch\stitch_automated_workflow_architecture\`
(46 screens × `code.html` + `edupro_design_system.md`).

Goal: implement **all 46 screens as real UI with real backend**, in waves.

## Integration contract (every wave)

**Backend** — new module per feature area:
- Create ONLY: `backend/migrations/00NN_<feature>.sql`, `backend/src/modules/<name>/{mod.rs,handlers.rs}`
- Lead wires: `src/modules/mod.rs` (`pub mod <name>;`) and `src/main.rs` (`.nest("/api/v1/<name>", …)`)
- Conventions: `AuthUser` extractor, tenant-scoped queries, role checks → 403, `audit()` copied from `exams/handlers.rs`, `ApiError` from `error.rs`

**Frontend** — new view per feature:
- Create ONLY: `web/src/components/dashboard/<feature>/<Feature>View.tsx` (+ subcomponents), `web/src/lib/features/<name>.ts` (types + `appGet`/`appPost` helpers)
- Lead wires: `DashTab` (CommandPalette.tsx), nav + PAGE_TITLE + view switch (DashboardClient.tsx)
- Conventions: design classes only (`panel`, `chip*`, `btn*`, `scrollbar-thin`), navy `#243C83`, Inter, skeletons, empty states, toasts, confirm dialogs, sentence case, `tabular-nums`

**Never**: subagents edit shared files or run cargo/npm/tsc (builds are serialized by the lead).

## Wave status

| Wave | Features | Status |
|------|----------|--------|
| W1 | Student Home feed (0008), Timetable + countdown (0009), Exam instructions/system-check/receipt, Mistake book + flashcards (0011) | **done** — `verify-w1.ps1` 91/91, full suite 369 checks green |
| W2 | Chat (group doubt room + faculty), Voting (secret ballot + polls), Feedback (ratings + faculty review), Class image feed | **done** — migrations 0012–0017, `verify-w2.ps1` 153/153 green, screenshots light/dark across roles |
| W3 | Assignments/lab submission hub, Attendance (tracker + roll call + leave), Re-evaluation + grace marks queue, Question/paper vault | **done** — migrations 0018–0022 wired, API rebuilt, 5 frontend components created, type-check clean (0 errors) |
| W4 | Certificates + hall tickets, Placement drive, Challenges leaderboard, Parent digest, Viva queue, Study timer + group-read rooms | **done** — all 6 W4 screens created, type-check clean |
| W5 | Frontend-only: system error/empty states (403/404/offline), Platform features page, Settings branding/dark/a11y upgrade | **done** — all 3 W5 screens created, type-check clean |
| W6 | Design-alignment pass over the 14 existing screens (0–13 + settings/qr/register/public) | **done** — all 14 existing screens aligned to Stitch 1:1 using design tokens |

**Visual parity pass (Stitch 1:1):** tokens moved to the Stitch palette (canvas `#FAF8FF`, hairline `#C5C6D2`, primary `#05246C`, navy container `#243C83`, dark `#121318`), Inter + Spline Sans Mono, 6px cards / 4px controls, grouped 250px sidebar (Learn / Exams / Campus / Me), 64px header with title · crumb and alert pill, 1280px content column. Rebuilt to the Stitch layouts: sign-in card, Student Home hero trio + alerts/events, Timetable countdown trio + day tabs, Mistake Book summary + flashcard/list workspace, Overview metric strip and headers. Verified with Chrome screenshots in light and dark at 1600px.

**Wave 2 notes (0012–0017):** chat has per-cohort rooms (BCA/B.Tech × year × section), per-subject threads derived from the timetable (0016) and one faculty lounge; unread tracking via `chat_room_reads`. Polls keep staff tallies visible while open but hide them from students until close (`can_close` = creator or college admin). Ballots are secret: `poll_ballots` records who voted, anonymous `poll_votes` records the choice. Feedback is per student/teacher/course/period and confidential (no audit row on submit, so `actor_id` cannot de-anonymize); college admins get a flagged/reviewed queue. Class feed supports class or college-wide posts with validated http(s) image URLs; demo images are local SVGs under `web/public/feed/`. 0017 stabilized chat ordering (`seq` tie-breaker) and retired the legacy `teach1@sunrise.demo` placeholder, merging its DBMS feedback into `teacher1`.

## Screen inventory (46)

Existing (verify + align in W6): `0 sign_in`, `1 public_college_site`, `2 super_admin_approvals`, `3 onboarding_qr`, `4 teacher_studio`, `5 live_monitor`, `6 student_portal`, `7 evaluation_rankings`, `8 overview`, `9 admin_people_courses`, `10 analytics`, `11 support_desk`, `12 super_admin_tenants`, `13 audit_log`, `public_colleges_directory`, `qr_join_landing`, `register_college`.

New (backend + UI): W1 `student_home…`, `student_weekly_timetable…`, `exam_instructions_system_check…`, `student_mistake_book…` · W2 `student_class_group_chat`, `teacher_faculty_chat`, `student_secret_ballot_voting`, `teacher_class_president_vote_polls`, `student_teacher_feedback_ratings`, `college_admin_teacher_feedback…`, `teacher_post_event_image_class_feed` · W3 `assignments_lab_submission_hub`, `student_attendance_tracker…`, `teacher_attendance_roll_call…`, `teacher_re_evaluation_grace_marks_queue`, `teacher_question_answer_paper_vault` · W4 `verified_certificates…`, `student_campus_placement…`, `student_challenges_leaderboard`, `parent_guardian_progress_digest`, `live_oral_viva…`, `student_focus_study_timer…`, `student_group_read_front_camera`, `teacher_group_read_live_camera_monitor` · W5 `system_error_empty_states…`, `platform_features_role_capabilities`, `settings_multi_tenant_branding…`.

## Verification per wave

1. `cargo build` (migrations embed at compile time) → restart API :3001
2. `npx tsc --noEmit` + `next build` → restart web :3000
3. New `backend/scripts/verify-<wave>.ps1` suite (auth, tenant isolation, role 403s, CRUD happy path)
4. Regression: `verify-exams`, `verify-targeting`, `verify-monitor` (any exam-adjacent change)
