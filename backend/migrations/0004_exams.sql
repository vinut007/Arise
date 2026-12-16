-- ============================================================================
-- 0004_exams.sql — examinations, questions, attempts, answers
--
-- Design notes:
--   * exam_questions.config holds type-specific JSON (options, answer keys,
--     rubrics, matching pairs). The teacher API sees it; the student API
--     never returns answer keys.
--   * exam_attempts stores the per-attempt randomized question/option order,
--     so every student sees a stable order and grading maps by option ID.
--   * timers are owned by the server: deadline_at is written at attempt start
--     and autosave/submit are rejected after it.
-- ============================================================================

CREATE TABLE exams (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               UUID NOT NULL REFERENCES colleges (id) ON DELETE CASCADE,
    created_by              UUID REFERENCES users (id),

    title                   VARCHAR(255) NOT NULL,
    subject                 VARCHAR(150) NOT NULL,
    course                  VARCHAR(150) NOT NULL,
    class_level             VARCHAR(50) NOT NULL,
    section                 VARCHAR(20) NOT NULL DEFAULT 'All',
    academic_year           VARCHAR(20),
    exam_type               VARCHAR(30) NOT NULL DEFAULT 'internal'
                            CHECK (exam_type IN ('internal', 'midterm', 'semester',
                                                 'practice', 'mock', 'final')),
    instructions            TEXT,

    duration_minutes        INTEGER NOT NULL DEFAULT 60 CHECK (duration_minutes BETWEEN 1 AND 600),
    total_marks             DOUBLE PRECISION NOT NULL DEFAULT 0,
    passing_marks           DOUBLE PRECISION NOT NULL DEFAULT 0,
    attempts_allowed        INTEGER NOT NULL DEFAULT 1 CHECK (attempts_allowed BETWEEN 1 AND 10),

    -- behaviour settings
    negative_marking        BOOLEAN NOT NULL DEFAULT FALSE,
    shuffle_questions       BOOLEAN NOT NULL DEFAULT TRUE,
    shuffle_options         BOOLEAN NOT NULL DEFAULT TRUE,
    show_one_question_at_a_time BOOLEAN NOT NULL DEFAULT FALSE,
    allow_previous_navigation   BOOLEAN NOT NULL DEFAULT TRUE,
    autosave                BOOLEAN NOT NULL DEFAULT TRUE,
    show_result_immediately BOOLEAN NOT NULL DEFAULT FALSE,
    show_correct_answers    BOOLEAN NOT NULL DEFAULT FALSE,
    late_entry_allowed      BOOLEAN NOT NULL DEFAULT FALSE,

    start_at                TIMESTAMPTZ NOT NULL,
    end_at                  TIMESTAMPTZ NOT NULL,

    status                  VARCHAR(20) NOT NULL DEFAULT 'draft'
                            CHECK (status IN ('draft', 'published', 'closed')),
    published_at            TIMESTAMPTZ,
    closed_at               TIMESTAMPTZ,
    results_published_at    TIMESTAMPTZ,

    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_exams_tenant_status ON exams (tenant_id, status, start_at DESC);
CREATE INDEX idx_exams_window ON exams (start_at, end_at) WHERE status = 'published';

CREATE TRIGGER trg_exams_updated_at BEFORE UPDATE ON exams
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------------
-- Questions
-- ---------------------------------------------------------------------------
CREATE TABLE exam_questions (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    exam_id         UUID NOT NULL REFERENCES exams (id) ON DELETE CASCADE,
    position        INTEGER NOT NULL DEFAULT 0,
    section_title   VARCHAR(150) NOT NULL DEFAULT 'Questions',

    qtype           VARCHAR(30) NOT NULL
                    CHECK (qtype IN ('mcq', 'multiple_select', 'true_false',
                                     'fill_blank', 'matching', 'ordering',
                                     'numerical', 'short_answer', 'long_answer',
                                     'essay')),
    prompt          TEXT NOT NULL,
    marks           DOUBLE PRECISION NOT NULL DEFAULT 1 CHECK (marks > 0),
    negative_marks  DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (negative_marks >= 0),
    difficulty      VARCHAR(10) NOT NULL DEFAULT 'medium'
                    CHECK (difficulty IN ('easy', 'medium', 'hard')),
    topic           VARCHAR(150),
    explanation     TEXT,

    -- type-specific: options/correct ids, accepted answers, pairs, tolerance,
    -- word_limit, rubric. Never sent to the student browser verbatim.
    config          JSONB NOT NULL DEFAULT '{}'::jsonb,

    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_exam_questions_exam ON exam_questions (exam_id, position);
CREATE INDEX idx_exam_questions_topic ON exam_questions (topic) WHERE topic IS NOT NULL;

-- ---------------------------------------------------------------------------
-- Attempts
-- ---------------------------------------------------------------------------
CREATE TABLE exam_attempts (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    exam_id         UUID NOT NULL REFERENCES exams (id) ON DELETE CASCADE,
    tenant_id       UUID NOT NULL REFERENCES colleges (id) ON DELETE CASCADE,
    student_id      UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,

    status          VARCHAR(20) NOT NULL DEFAULT 'in_progress'
                    CHECK (status IN ('in_progress', 'submitted', 'expired', 'evaluated')),

    question_order  JSONB NOT NULL DEFAULT '[]'::jsonb,
    option_order    JSONB NOT NULL DEFAULT '{}'::jsonb,

    started_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deadline_at     TIMESTAMPTZ NOT NULL,
    submitted_at    TIMESTAMPTZ,
    auto_submitted  BOOLEAN NOT NULL DEFAULT FALSE,

    score           DOUBLE PRECISION,
    max_marks       DOUBLE PRECISION NOT NULL DEFAULT 0,
    manual_pending  INTEGER NOT NULL DEFAULT 0,

    graded_at       TIMESTAMPTZ,
    graded_by       UUID REFERENCES users (id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_exam_attempts_exam ON exam_attempts (exam_id, status);
CREATE INDEX idx_exam_attempts_student ON exam_attempts (student_id, created_at DESC);
-- Deadline sweeper: finds live attempts that passed their server deadline.
CREATE INDEX idx_exam_attempts_deadline ON exam_attempts (deadline_at)
    WHERE status = 'in_progress';
-- At most one live attempt per student per exam (resume instead of duplicates).
CREATE UNIQUE INDEX uq_exam_attempt_active
    ON exam_attempts (exam_id, student_id) WHERE status = 'in_progress';

-- ---------------------------------------------------------------------------
-- Answers (one row per question per attempt; autosave upserts in place)
-- ---------------------------------------------------------------------------
CREATE TABLE exam_answers (
    attempt_id      UUID NOT NULL REFERENCES exam_attempts (id) ON DELETE CASCADE,
    question_id     UUID NOT NULL REFERENCES exam_questions (id) ON DELETE CASCADE,

    answer          JSONB,
    flagged         BOOLEAN NOT NULL DEFAULT FALSE,
    revision        INTEGER NOT NULL DEFAULT 1,
    saved_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    awarded_marks   DOUBLE PRECISION,
    feedback        TEXT,
    graded_by       UUID REFERENCES users (id),
    graded_at       TIMESTAMPTZ,

    PRIMARY KEY (attempt_id, question_id)
);

CREATE INDEX idx_exam_answers_attempt ON exam_answers (attempt_id);
CREATE INDEX idx_exam_answers_flagged ON exam_answers (attempt_id) WHERE flagged;
