-- ============================================================================
-- 0020_wave3_vault.sql - Question/Answer Paper Vault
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

-- ============================================================================
-- 0022_wave3_seed.sql - Demo data for Wave 3 tables
-- ============================================================================
-- Seed data lives in 0024_wave3_seed.sql (single, idempotent source of
-- truth). This migration only creates the Wave-3 schema above.

-- Bulk question import seeded
INSERT INTO bulk_question_import (tenant_id, teacher_id, csv_file_name, status, easy_count, medium_count, hard_count, total_questions)
SELECT
  c.id,
  (SELECT u.id FROM users u WHERE u.email = t.teacher_email),
  'questions_import.csv',
  'pending',
  12, 20, 8, 40
FROM colleges c
JOIN (VALUES
  ('teacher1@sunrise.demo','Prof. Rajesh Kumar'),
  ('teacher2@sunrise.demo','Prof. Meera Iyer')
) AS t(teacher_email, teacher_name)
ON true
WHERE c.slug = 'sunrise-college'
  AND NOT EXISTS (
    SELECT 1 FROM bulk_question_import b
    WHERE b.tenant_id = c.id
      AND b.teacher_id = (SELECT u.id FROM users u WHERE u.email = t.teacher_email)
  );
