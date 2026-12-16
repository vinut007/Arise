-- ============================================================================
-- 0024_wave3_seed.sql - Demo data for assignments, attendance, leave,
--                       re-evaluation appeals and the paper vault
-- ============================================================================
-- Every INSERT is guarded so the migration stays idempotent and never fails
-- when the referenced exam attempt/question rows are absent.

-- ---------------------------------------------------------------------------
-- 1. Assignment submissions (student001-003) + one graded sample
-- ---------------------------------------------------------------------------
INSERT INTO assignment_submissions
  (tenant_id, course, class_level, section, student_id, title, file_name,
   file_type, file_size_bytes, similarity_score, status)
SELECT c.id, v.course, v.class_level, 'A', u.id, v.title, v.file_name,
       v.file_type, v.size, v.sim, v.status
FROM colleges c
CROSS JOIN (VALUES
  ('student001@sunrise.demo', 'Operating Systems', 'II Year',
   'Deadlock Detection Lab Report', 'deadlock_lab_report.pdf', 'pdf', 412000, 4.2, 'pending'),
  ('student002@sunrise.demo', 'Data Structures', 'II Year',
   'Graph Traversal Implementation', 'graph_traversal.cpp', 'cpp', 18400, 7.8, 'pending'),
  ('student003@sunrise.demo', 'DBMS', 'II Year',
   'Normalization Practice Sheet', 'normalization_sheet.pdf', 'pdf', 265000, 2.1, 'graded')
) AS v(email, course, class_level, title, file_name, file_type, size, sim, status)
JOIN users u ON u.email = v.email
WHERE c.slug = 'sunrise-college'
  AND NOT EXISTS (
    SELECT 1 FROM assignment_submissions s
    WHERE s.tenant_id = c.id AND s.student_id = u.id AND s.title = v.title
  );

INSERT INTO assignment_grades (submission_id, awarded_marks, feedback, graded_by)
SELECT s.id, 18.0, 'Correct normalization to 3NF; add a short justification for the partial dependency case.',
       t.id
FROM assignment_submissions s
JOIN users t ON t.email = 'teacher1@sunrise.demo'
WHERE s.title = 'Normalization Practice Sheet'
  AND NOT EXISTS (SELECT 1 FROM assignment_grades g WHERE g.submission_id = s.id);

-- ---------------------------------------------------------------------------
-- 2. Attendance log: student001 at ~85%, student002 below the 75% threshold
-- ---------------------------------------------------------------------------
INSERT INTO attendance_log (tenant_id, course, class_level, section, student_id, attended, marked_by)
SELECT c.id, v.course, 'II Year', 'A', u.id, v.attended, t.id
FROM colleges c
CROSS JOIN (VALUES
  ('Operating Systems', 1, true),  ('Operating Systems', 2, true),
  ('Operating Systems', 3, true),  ('Operating Systems', 4, true),
  ('Operating Systems', 5, true),  ('Operating Systems', 6, true),
  ('Operating Systems', 7, true),  ('Operating Systems', 8, false),
  ('Operating Systems', 9, true),  ('Operating Systems', 10, true),
  ('Data Structures', 1, true),    ('Data Structures', 2, true),
  ('Data Structures', 3, false),   ('Data Structures', 4, true),
  ('Data Structures', 5, true),    ('Data Structures', 6, true),
  ('Data Structures', 7, true),    ('Data Structures', 8, true),
  ('Data Structures', 9, true),    ('Data Structures', 10, true),
  ('DBMS', 1, true),               ('DBMS', 2, true),
  ('DBMS', 3, true),               ('DBMS', 4, false),
  ('DBMS', 5, true),               ('DBMS', 6, true),
  ('DBMS', 7, true),               ('DBMS', 8, true),
  ('DBMS', 9, true),               ('DBMS', 10, true)
) AS v(course, seq, attended)
JOIN users u ON u.email = 'student001@sunrise.demo'
JOIN users t ON t.email = 'teacher1@sunrise.demo'
WHERE c.slug = 'sunrise-college'
  AND NOT EXISTS (
    SELECT 1 FROM attendance_log a
    WHERE a.tenant_id = c.id AND a.student_id = u.id AND a.course = v.course
  );

INSERT INTO attendance_log (tenant_id, course, class_level, section, student_id, attended, marked_by)
SELECT c.id, v.course, 'II Year', 'A', u.id, v.attended, t.id
FROM colleges c
CROSS JOIN (VALUES
  ('Operating Systems', 1, true),  ('Operating Systems', 2, false),
  ('Operating Systems', 3, false), ('Operating Systems', 4, true),
  ('Operating Systems', 5, false), ('Operating Systems', 6, false),
  ('Data Structures', 1, false),   ('Data Structures', 2, false),
  ('Data Structures', 3, true),    ('Data Structures', 4, false),
  ('Data Structures', 5, false),   ('Data Structures', 6, false)
) AS v(course, seq, attended)
JOIN users u ON u.email = 'student002@sunrise.demo'
JOIN users t ON t.email = 'teacher1@sunrise.demo'
WHERE c.slug = 'sunrise-college'
  AND NOT EXISTS (
    SELECT 1 FROM attendance_log a
    WHERE a.tenant_id = c.id AND a.student_id = u.id AND a.course = v.course
  );

-- ---------------------------------------------------------------------------
-- 3. Leave requests
-- ---------------------------------------------------------------------------
INSERT INTO leave_requests (tenant_id, student_id, leave_type, subject, date, reason, status)
SELECT c.id, u.id, v.leave_type, v.subject, v.date::date, v.reason, v.status
FROM colleges c
CROSS JOIN (VALUES
  ('student001@sunrise.demo', 'Medical Leave', 'Operating Systems', '2026-12-22',
   'Fever with doctor prescription attached.', 'pending'),
  ('student001@sunrise.demo', 'Event Duty', 'College Tech Fest', '2026-12-10',
   'Representing the college at the inter-college hackathon.', 'approved'),
  ('student002@sunrise.demo', 'Medical Leave', 'Data Structures', '2026-12-24',
   'Dental procedure scheduled.', 'pending')
) AS v(email, leave_type, subject, date, reason, status)
JOIN users u ON u.email = v.email
WHERE c.slug = 'sunrise-college'
  AND NOT EXISTS (
    SELECT 1 FROM leave_requests l
    WHERE l.tenant_id = c.id AND l.student_id = u.id
      AND l.subject = v.subject AND l.date = v.date::date
  );

-- ---------------------------------------------------------------------------
-- 4. Re-evaluation appeals (needs at least one attempt + question row)
-- ---------------------------------------------------------------------------
INSERT INTO re_evaluation_appeals
  (tenant_id, student_id, attempt_id, question_id, original_score,
   student_note, status)
SELECT c.id, a.student_id, a.id, q.id, 6.0,
       'I included the safe sequence matrix step-by-step in paragraph 2.',
       'pending'
FROM colleges c
JOIN exam_attempts a ON a.student_id IN (
    SELECT id FROM users WHERE email = 'student001@sunrise.demo'
)
JOIN exam_questions q ON q.exam_id = a.exam_id
WHERE c.slug = 'sunrise-college'
  AND NOT EXISTS (
    SELECT 1 FROM re_evaluation_appeals ra
    WHERE ra.tenant_id = c.id AND ra.attempt_id = a.id AND ra.question_id = q.id
  )
LIMIT 1;

-- ---------------------------------------------------------------------------
-- 5. Paper vault sets (teacher1 + one already published for students)
-- ---------------------------------------------------------------------------
INSERT INTO vault_papers
  (tenant_id, teacher_id, title, difficulty, target_class,
   qp_file_name, answer_key_file_name, status, published_at, published_to)
SELECT c.id, t.id, v.title, v.difficulty, v.target_class,
       v.qp, v.key, v.status,
       CASE WHEN v.status = 'published' THEN NOW() END,
       CASE WHEN v.status = 'published' THEN v.target_class END
FROM colleges c
JOIN users t ON t.email = 'teacher1@sunrise.demo'
CROSS JOIN (VALUES
  ('OS Kernel & Deadlock Hard Practice Set', 'Hard', 'BCA-II-A',
   'Question_Paper_Hard_Set.pdf', 'Answer_Key_Solutions.pdf', 'private'),
  ('Virtual Memory & Page Faults Master Bank', 'Hard', 'BCA-II-A',
   'Question_Paper_Virtual_Memory.pdf', 'Answer_Key_Virtual_Memory.pdf', 'private'),
  ('Previous Year Questions - Operating Systems', 'Previous Year', 'BCA-II-A',
   'OS_Previous_Year_Questions.pdf', 'OS_Previous_Year_Answers.pdf', 'published'),
  ('DBMS Normalization Quick Drill', 'Medium', 'BCA-II-B',
   'DBMS_Normalization_Drill.pdf', 'DBMS_Normalization_Key.pdf', 'private')
) AS v(title, difficulty, target_class, qp, key, status)
WHERE c.slug = 'sunrise-college'
  AND NOT EXISTS (
    SELECT 1 FROM vault_papers p
    WHERE p.tenant_id = c.id AND p.teacher_id = t.id AND p.title = v.title
  );
