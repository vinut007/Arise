-- ============================================================================
-- 0014_feedback.sql - confidential student-to-admin faculty feedback.
-- Students submit ratings to the College Admin; teachers only ever read
-- anonymized scorecards. Anonymous rows hide the student identity even from
-- the admin review screen (the row still exists for actioning, but the name is
-- masked), and the unique key prevents double-rating the same teacher/course.
-- ============================================================================

CREATE TABLE IF NOT EXISTS teacher_feedback (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   UUID NOT NULL REFERENCES colleges (id) ON DELETE CASCADE,
    student_id  UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    teacher_id  UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    course      VARCHAR(150) NOT NULL,
    period      VARCHAR(40) NOT NULL DEFAULT '2026-27',
    rating      SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
    clarity     SMALLINT NOT NULL DEFAULT 4 CHECK (clarity BETWEEN 1 AND 5),
    engagement  SMALLINT NOT NULL DEFAULT 4 CHECK (engagement BETWEEN 1 AND 5),
    comment     TEXT NOT NULL DEFAULT '',
    anonymous   BOOLEAN NOT NULL DEFAULT TRUE,
    status      VARCHAR(20) NOT NULL DEFAULT 'submitted'
                CHECK (status IN ('submitted', 'reviewed', 'flagged')),
    reviewed_by UUID REFERENCES users (id) ON DELETE SET NULL,
    reviewed_at TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (student_id, teacher_id, course, period)
);

CREATE INDEX IF NOT EXISTS idx_teacher_feedback_tenant
    ON teacher_feedback (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_teacher_feedback_teacher
    ON teacher_feedback (teacher_id, course);

-- Demo scorecards: 24 students x 4 teachers, skipping student001's DBMS row so
-- the demo student still has a pending evaluation to submit.
WITH t AS (
    SELECT u.id,
           u.full_name,
           row_number() OVER (ORDER BY u.email) AS rn
    FROM users u
    JOIN college_memberships m ON m.user_id = u.id
    WHERE m.tenant_id = '10000000-0000-4000-8000-000000000001'
      AND m.role = 'teacher'
      AND m.status = 'approved'
), s AS (
    SELECT u.id, u.email,
           row_number() OVER (ORDER BY u.email) AS rn
    FROM users u
    JOIN college_memberships m ON m.user_id = u.id
    WHERE m.tenant_id = '10000000-0000-4000-8000-000000000001'
      AND m.role = 'student'
      AND m.status = 'approved'
    ORDER BY u.email
    LIMIT 24
)
INSERT INTO teacher_feedback
    (tenant_id, student_id, teacher_id, course, period, rating, clarity,
     engagement, comment, anonymous, status)
SELECT '10000000-0000-4000-8000-000000000001',
       s.id,
       t.id,
       CASE t.rn WHEN 1 THEN 'DBMS'
                 WHEN 2 THEN 'Operating Systems'
                 WHEN 3 THEN 'Java Programming'
                 ELSE 'Soft Skills' END,
       '2026-27',
       CASE WHEN (s.rn * 3 + t.rn) % 13 = 0 THEN 2
            ELSE 3 + ((s.rn + t.rn) % 3) END,
       CASE WHEN (s.rn * 3 + t.rn) % 13 = 0 THEN 2
            ELSE 3 + ((s.rn + t.rn) % 3) END,
       CASE WHEN (s.rn * 3 + t.rn) % 13 = 0 THEN 2
            ELSE 3 + ((s.rn * 2 + t.rn) % 3) END,
       CASE WHEN (s.rn * 3 + t.rn) % 13 = 0
            THEN 'The pace is too fast for me and I am not able to follow the derivations. More worked examples would help.'
            ELSE CASE (s.rn + t.rn) % 6
                WHEN 0 THEN 'Explains concepts with practical examples; the weekly problem sets really help.'
                WHEN 1 THEN 'Very approachable after class. Would like a few more solved examples before tests.'
                WHEN 2 THEN 'Classes start on time and the notes are well organized.'
                WHEN 3 THEN 'The pace is fast in the last period; a short recap at the start would help.'
                WHEN 4 THEN 'Doubt sessions are useful. Please share slides before the lecture when possible.'
                ELSE 'Good mix of theory and lab work. The feedback on assignments is clear.'
            END
       END,
       (s.rn % 3 = 0),
       CASE WHEN (s.rn * 3 + t.rn) % 13 = 0 THEN 'flagged'
            WHEN (s.rn + t.rn) % 7 = 0 THEN 'reviewed'
            ELSE 'submitted' END
FROM s
CROSS JOIN t
WHERE NOT (s.email = 'student001@sunrise.demo' AND t.rn = 1)
  AND NOT EXISTS (
      SELECT 1 FROM teacher_feedback f
      WHERE f.tenant_id = '10000000-0000-4000-8000-000000000001'
  );
