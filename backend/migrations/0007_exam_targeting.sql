-- ============================================================================
-- 0007_exam_targeting.sql
--
-- Professional exam targeting + scheduling:
--   * exams.group_id lets a paper be scoped to a teacher's class group
--     (the real classroom) instead of relying on free-text course strings.
--   * Existing exams keep group_id = NULL and continue to target by
--     course / class / section (normalised, case-insensitive).
-- ============================================================================

ALTER TABLE exams
    ADD COLUMN IF NOT EXISTS group_id UUID REFERENCES class_groups (id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_exams_group
    ON exams (group_id)
    WHERE group_id IS NOT NULL;
