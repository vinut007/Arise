-- ============================================================================
-- 0002_public_content.sql — posts, events, top-student rankings
--
-- Feeds the PUBLIC college pages (no login required):
--   /colleges/[slug]/posts     → posts (visibility='public', status='published')
--   /colleges/[slug]/events    → events (visibility='public', status<>draft)
--   /colleges/[slug]/rankings  → top_students ∩ members with allow_public_ranking
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Posts (college announcements / teacher posts)
-- ---------------------------------------------------------------------------
CREATE TABLE posts (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id    UUID NOT NULL REFERENCES colleges (id) ON DELETE CASCADE,
    author_id    UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    author_role  VARCHAR(30) NOT NULL
                 CHECK (author_role IN ('college_admin', 'teacher', 'member')),
    post_type    VARCHAR(30) NOT NULL DEFAULT 'text'
                 CHECK (post_type IN ('text', 'image', 'video', 'audio',
                                      'document', 'announcement', 'event', 'poll')),
    title        VARCHAR(255),
    content      TEXT NOT NULL DEFAULT '',
    visibility   VARCHAR(20) NOT NULL DEFAULT 'public'
                 CHECK (visibility IN ('public', 'college', 'community')),
    status       VARCHAR(20) NOT NULL DEFAULT 'published'
                 CHECK (status IN ('draft', 'published', 'archived', 'removed')),
    is_pinned    BOOLEAN NOT NULL DEFAULT FALSE,
    published_at TIMESTAMPTZ,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Public college feed lookup
CREATE INDEX idx_posts_public ON posts (tenant_id, is_pinned DESC, published_at DESC)
    WHERE status = 'published' AND visibility = 'public';
CREATE INDEX idx_posts_tenant ON posts (tenant_id, created_at DESC);

CREATE TRIGGER trg_posts_updated_at BEFORE UPDATE ON posts
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Media attached to posts (storage keys; media_assets table arrives with the
-- media-upload module — validated, scanned, 50 MB policy enforced there)
CREATE TABLE post_media (
    id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    post_id   UUID NOT NULL REFERENCES posts (id) ON DELETE CASCADE,
    media_key TEXT NOT NULL,
    media_type VARCHAR(20) NOT NULL
               CHECK (media_type IN ('image', 'video', 'audio', 'document')),
    position  INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX idx_post_media_post ON post_media (post_id, position);

-- Likes (authenticated users only; anonymous visitors can view but not like)
CREATE TABLE post_likes (
    post_id    UUID NOT NULL REFERENCES posts (id) ON DELETE CASCADE,
    user_id    UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (post_id, user_id)
);

-- Comments
CREATE TABLE comments (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    post_id    UUID NOT NULL REFERENCES posts (id) ON DELETE CASCADE,
    user_id    UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    parent_id  UUID REFERENCES comments (id) ON DELETE CASCADE,
    content    TEXT NOT NULL,
    status     VARCHAR(20) NOT NULL DEFAULT 'published'
               CHECK (status IN ('published', 'hidden', 'removed')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_comments_post ON comments (post_id, created_at);
CREATE TRIGGER trg_comments_updated_at BEFORE UPDATE ON comments
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------------
-- Events (public: /colleges/[slug]/events)
-- ---------------------------------------------------------------------------
CREATE TABLE events (
    id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id              UUID NOT NULL REFERENCES colleges (id) ON DELETE CASCADE,
    organizer_id           UUID NOT NULL REFERENCES users (id),
    title                  VARCHAR(255) NOT NULL,
    description            TEXT,
    category               VARCHAR(40) NOT NULL DEFAULT 'academic'
                           CHECK (category IN ('technical', 'cultural', 'sports',
                                               'academic', 'social', 'exhibition')),
    participation_mode     VARCHAR(20) NOT NULL DEFAULT 'individual'
                           CHECK (participation_mode IN ('individual', 'team')),
    venue                  VARCHAR(255),
    city                   VARCHAR(100),
    cover_media_key        TEXT,
    registration_opens_at  TIMESTAMPTZ,
    registration_closes_at TIMESTAMPTZ,
    starts_at              TIMESTAMPTZ NOT NULL,
    ends_at                TIMESTAMPTZ,
    max_participants       INTEGER,
    requires_approval      BOOLEAN NOT NULL DEFAULT TRUE,
    visibility             VARCHAR(20) NOT NULL DEFAULT 'public'
                           CHECK (visibility IN ('public', 'college')),
    status                 VARCHAR(30) NOT NULL DEFAULT 'draft'
                           CHECK (status IN ('draft', 'published',
                                             'registration_closed', 'in_progress',
                                             'completed', 'cancelled', 'archived')),
    created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_events_public ON events (tenant_id, starts_at DESC)
    WHERE visibility = 'public'
      AND status IN ('published', 'registration_closed', 'in_progress',
                     'completed', 'cancelled');
CREATE TRIGGER trg_events_updated_at BEFORE UPDATE ON events
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Registrations ("Add Me" participation) — teacher exports these to CSV
CREATE TABLE event_registrations (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id     UUID NOT NULL REFERENCES events (id) ON DELETE CASCADE,
    tenant_id    UUID NOT NULL REFERENCES colleges (id) ON DELETE CASCADE,
    student_id   UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    status       VARCHAR(20) NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending', 'approved', 'rejected',
                                   'waitlisted', 'cancelled')),
    team_name    VARCHAR(150),
    registered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    decided_by   UUID REFERENCES users (id),
    decided_at   TIMESTAMPTZ,
    -- duplicate registration prevention
    UNIQUE (event_id, student_id)
);

CREATE INDEX idx_event_reg_event_status ON event_registrations (event_id, status);
CREATE INDEX idx_event_reg_student ON event_registrations (student_id);

-- ---------------------------------------------------------------------------
-- Top students (curated public rankings — rank 1 / 2 / 3 highlights)
--
-- Privacy: the public query INNER JOINs college_memberships and requires
--   m.allow_public_ranking = TRUE AND m.status = 'approved'
-- so any student can opt out and instantly disappear from public pages.
-- ---------------------------------------------------------------------------
CREATE TABLE top_students (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id      UUID NOT NULL REFERENCES colleges (id) ON DELETE CASCADE,
    membership_id  UUID NOT NULL REFERENCES college_memberships (id) ON DELETE CASCADE,
    batch_year     VARCHAR(20) NOT NULL,           -- e.g. '2027'
    course         VARCHAR(150) NOT NULL,          -- e.g. 'BCA'
    class_section  VARCHAR(50),                    -- e.g. 'A'
    rank           INTEGER NOT NULL CHECK (rank BETWEEN 1 AND 100),
    achievement    VARCHAR(255),                   -- e.g. 'College topper'
    score          NUMERIC(6, 2),
    max_score      NUMERIC(6, 2),
    note           TEXT,
    status         VARCHAR(20) NOT NULL DEFAULT 'published'
                   CHECK (status IN ('draft', 'published', 'archived')),
    created_by     UUID REFERENCES users (id),
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- One rank per (college, batch, course, section); COALESCE so NULL section
-- still conflicts correctly (plain UNIQUE ignores NULLs in PostgreSQL)
CREATE UNIQUE INDEX uq_top_students_rank
    ON top_students (tenant_id, batch_year, course,
                     COALESCE(class_section, ''), rank);

CREATE INDEX idx_top_students_public
    ON top_students (tenant_id, batch_year, course, rank)
    WHERE status = 'published';

CREATE TRIGGER trg_top_students_updated_at BEFORE UPDATE ON top_students
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
