-- ============================================================================
-- 0017_wave2_polish.sql - ordering for chat messages + demo data cleanup.
--
-- 1. `chat_messages.seq` gives a stable insertion-order tie-breaker when two
--    messages land in the same instant (seeded demo conversations).
-- 2. The legacy placeholder teacher `teach1@sunrise.demo` (from seed/demo.sql,
--    no usable password) duplicates the real `teacher1@sunrise.demo` in the
--    demo college. Its existing feedback is merged into the real account and
--    the placeholder membership is retired so faculty lists stay clean.
-- ============================================================================

ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS seq BIGSERIAL;

CREATE INDEX IF NOT EXISTS idx_chat_messages_seq
    ON chat_messages (room_id, created_at DESC, seq DESC);

-- Merge legacy DBMS feedback into the real Rajesh Kumar account where it does
-- not collide with an existing (student, teacher, course, period) scorecard.
UPDATE teacher_feedback f
SET teacher_id = (SELECT id FROM users WHERE email = 'teacher1@sunrise.demo')
WHERE f.teacher_id = (SELECT id FROM users WHERE email = 'teach1@sunrise.demo')
  AND EXISTS (SELECT 1 FROM users WHERE email = 'teacher1@sunrise.demo')
  AND NOT EXISTS (
      SELECT 1 FROM teacher_feedback other
      WHERE other.student_id = f.student_id
        AND other.teacher_id = (SELECT id FROM users WHERE email = 'teacher1@sunrise.demo')
        AND other.course = f.course
        AND other.period = f.period
  );

-- Retire the placeholder account's membership.
UPDATE college_memberships
SET status = 'rejected',
    decided_at = NOW(),
    decision_note = 'Legacy placeholder seed, superseded by teacher1@sunrise.demo'
WHERE user_id = (SELECT id FROM users WHERE email = 'teach1@sunrise.demo')
  AND role = 'teacher'
  AND EXISTS (SELECT 1 FROM users WHERE email = 'teacher1@sunrise.demo');

UPDATE users
SET status = 'suspended'
WHERE email = 'teach1@sunrise.demo'
  AND EXISTS (SELECT 1 FROM users WHERE email = 'teacher1@sunrise.demo');
