-- ============================================================================
-- 0011_review.sql — spaced-repetition state for the student's mistake book.
-- The mistakes themselves are derived from evaluated exam_answers; this table
-- only tracks each flashcard's Leitner box and next due date per user.
-- ============================================================================

CREATE TABLE IF NOT EXISTS flashcard_reviews (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id        UUID NOT NULL REFERENCES colleges (id) ON DELETE CASCADE,
    user_id          UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    question_id      UUID NOT NULL REFERENCES exam_questions (id) ON DELETE CASCADE,
    box              SMALLINT NOT NULL DEFAULT 1 CHECK (box BETWEEN 1 AND 5),
    last_grade       SMALLINT,
    last_reviewed_at TIMESTAMPTZ,
    next_due_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    mastered_at      TIMESTAMPTZ,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, question_id)
);

CREATE INDEX IF NOT EXISTS idx_flashcards_due
    ON flashcard_reviews (user_id, next_due_at)
    WHERE mastered_at IS NULL;
