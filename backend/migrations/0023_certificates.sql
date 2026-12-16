-- ============================================================================
-- 0023_certificates.sql - Verified certificates & exam hall tickets
-- ============================================================================

-- Issue-verifiable certificates. `verification_code` is the public proof a
-- recruiter or student can quote; it never exposes internal ids.
CREATE TABLE IF NOT EXISTS certificates (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         UUID NOT NULL REFERENCES colleges (id) ON DELETE CASCADE,
  student_id        UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  title             VARCHAR(255) NOT NULL,
  course            VARCHAR(150) NOT NULL,
  exam_name         VARCHAR(255) NOT NULL,
  score             VARCHAR(50) NOT NULL,
  issued_on         DATE NOT NULL DEFAULT CURRENT_DATE,
  verification_code VARCHAR(32) NOT NULL UNIQUE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_certificates_student
  ON certificates (student_id, tenant_id);
CREATE INDEX IF NOT EXISTS idx_certificates_tenant
  ON certificates (tenant_id);

-- Demo certificates for the seeded roster so the screen is never empty.
INSERT INTO certificates (tenant_id, student_id, title, course, exam_name, score, issued_on, verification_code)
SELECT c.id, u.id, 'Certificate of Merit', 'BCA II Year', v.exam_name, v.score,
       DATE '2026-12-20', v.code
FROM colleges c
CROSS JOIN (VALUES
  ('student001@sunrise.demo', 'Operating Systems Mid-Term',  '85/100', 'EDU-CERT-A118OS'),
  ('student002@sunrise.demo', 'Data Structures Lab',         '92/100', 'EDU-CERT-A104DS'),
  ('student003@sunrise.demo', 'DBMS Mid-Term',               '78/100', 'EDU-CERT-A122DB')
) AS v(email, exam_name, score, code)
JOIN users u ON u.email = v.email
WHERE c.slug = 'sunrise-college'
  AND NOT EXISTS (
    SELECT 1 FROM certificates ct
    WHERE ct.tenant_id = c.id AND ct.verification_code = v.code
  );
