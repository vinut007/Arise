-- ============================================================================
-- 0019_wave3_attendance.sql - Attendance Tracker & Exam Eligibility
-- ============================================================================

-- 1. Leave requests table
CREATE TABLE IF NOT EXISTS leave_requests (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES colleges (id) ON DELETE CASCADE,
  student_id      UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  leave_type      VARCHAR(30)   NOT NULL,
  subject         VARCHAR(150)  NOT NULL,
  date            DATE          NOT NULL,
  reason          TEXT,
  status          VARCHAR(20)   NOT NULL DEFAULT 'pending',
  approved_by     UUID REFERENCES users (id),
  approved_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_leave_requests_student
  ON leave_requests (student_id, status);
CREATE INDEX IF NOT EXISTS idx_leave_requests_status
  ON leave_requests (status);

-- 2. Attendance log table (populated by roll call)
CREATE TABLE IF NOT EXISTS attendance_log (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES colleges (id) ON DELETE CASCADE,
  course          VARCHAR(150)  NOT NULL,
  class_level     VARCHAR(50)   NOT NULL,
  section         VARCHAR(20)   NOT NULL DEFAULT 'A',
  student_id      UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  attended        BOOLEAN       NOT NULL DEFAULT false,
  marked_at       TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  marked_by       UUID REFERENCES users (id)
);

CREATE INDEX IF NOT EXISTS idx_attendance_log_student_course
  ON attendance_log (student_id, course);
CREATE INDEX IF NOT EXISTS idx_attendance_log_course_section
  ON attendance_log (course, class_level, section, attended);

-- ============================================================================
-- 0020_wave3_re_eval.sql - Re-evaluation & Grace Marks Queue
-- ============================================================================

-- 1. Re-evaluation appeals / flagged answers
CREATE TABLE IF NOT EXISTS re_evaluation_appeals (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES colleges (id) ON DELETE CASCADE,
  student_id      UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  attempt_id      UUID NOT NULL REFERENCES exam_attempts (id) ON DELETE CASCADE,
  question_id     UUID NOT NULL REFERENCES exam_questions (id) ON DELETE CASCADE,
  original_score  DOUBLE PRECISION NOT NULL,
  student_note    TEXT,
  teacher_score   DOUBLE PRECISION,
  teacher_note    TEXT,
  status          VARCHAR(20)   NOT NULL DEFAULT 'pending',
  reviewed_by     UUID REFERENCES users (id),
  reviewed_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_re_eval_appeals_student
  ON re_evaluation_appeals (student_id);
CREATE INDEX IF NOT EXISTS idx_re_eval_appeals_attempt
  ON re_evaluation_appeals (attempt_id);
CREATE INDEX IF NOT EXISTS idx_re_eval_appeals_status
  ON re_evaluation_appeals (status);

-- 2. Grace marks on exam attempts
ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS grace_marks DOUBLE PRECISION NOT NULL DEFAULT 0;

-- ============================================================================
-- 0021_wave3_vault.sql - Question/Answer Paper Vault
-- ============================================================================

-- 1. Published papers / vault entries
CREATE TABLE IF NOT EXISTS vault_papers (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES colleges (id) ON DELETE CASCADE,
  teacher_id      UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  title           VARCHAR(255)  NOT NULL,
  difficulty      VARCHAR(20)   NOT NULL,
  target_class    VARCHAR(100)  NOT NULL,
  qp_file_name    VARCHAR(255)  NOT NULL,
  answer_key_file_name VARCHAR(255) NOT NULL,
  status          VARCHAR(20)   NOT NULL DEFAULT 'private',
  published_at    TIMESTAMPTZ,
  published_to    VARCHAR(100),
  created_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_vault_papers_teacher
  ON vault_papers (teacher_id);
CREATE INDEX IF NOT EXISTS idx_vault_papers_class
  ON vault_papers (target_class, status);
CREATE INDEX IF NOT EXISTS idx_vault_papers_difficulty
  ON vault_papers (difficulty);

-- 2. Bulk question import tracking
CREATE TABLE IF NOT EXISTS bulk_question_import (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES colleges (id) ON DELETE CASCADE,
  teacher_id      UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  csv_file_name   VARCHAR(255)  NOT NULL,
  status          VARCHAR(20)   NOT NULL DEFAULT 'pending',
  easy_count      INTEGER NOT NULL DEFAULT 0,
  medium_count    INTEGER NOT NULL DEFAULT 0,
  hard_count      INTEGER NOT NULL DEFAULT 0,
  total_questions INTEGER NOT NULL DEFAULT 0,
  verified_at     TIMESTAMPTZ,
  completed_at    TIMESTAMPTZ,
  created_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bulk_import_teacher
  ON bulk_question_import (teacher_id);
