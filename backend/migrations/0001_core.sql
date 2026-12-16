-- ============================================================================
-- 0001_core.sql — identities, tenants (colleges), memberships, audit
--
-- Security model:
--   * users            = platform login accounts (no college data)
--   * colleges         = tenants; `status='approved' AND public_visible`
--                        controls appearance in the PUBLIC directory
--   * memberships      = user↔college role link; RLS-enforced tenant isolation
--   * audit_logs       = append-only trail of sensitive actions
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm; -- fuzzy college name search

-- ---------------------------------------------------------------------------
-- Users (platform accounts)
-- ---------------------------------------------------------------------------
CREATE TABLE users (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email              VARCHAR(255) NOT NULL UNIQUE,
    phone              VARCHAR(30),
    password_hash      TEXT NOT NULL,              -- Argon2id, never plaintext
    full_name          VARCHAR(255) NOT NULL,
    is_super_admin     BOOLEAN NOT NULL DEFAULT FALSE,
    status             VARCHAR(30) NOT NULL DEFAULT 'active'
                       CHECK (status IN ('active', 'suspended', 'deleted')),
    email_verified_at  TIMESTAMPTZ,
    failed_login_count INTEGER NOT NULL DEFAULT 0, -- lockout protection
    locked_until       TIMESTAMPTZ,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_users_status ON users (status);

-- ---------------------------------------------------------------------------
-- Colleges = tenants
-- ---------------------------------------------------------------------------
CREATE TABLE colleges (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name                VARCHAR(255) NOT NULL,
    slug                VARCHAR(150) NOT NULL UNIQUE,   -- public URL: /colleges/{slug}
    official_email      VARCHAR(255),
    phone               VARCHAR(30),
    address             TEXT,
    website             VARCHAR(255),
    affiliation_number  VARCHAR(100),

    -- Public profile (rendered on /colleges/[slug] without login)
    tagline             VARCHAR(255),
    description         TEXT,
    city                VARCHAR(100),
    state               VARCHAR(100),
    country             VARCHAR(100) NOT NULL DEFAULT 'India',
    established_year    INTEGER,
    logo_storage_key    TEXT,
    cover_storage_key   TEXT,
    public_visible      BOOLEAN NOT NULL DEFAULT FALSE, -- TRUE only after approval

    status              VARCHAR(30) NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending', 'approved', 'rejected', 'suspended')),
    rejection_reason    TEXT,
    approved_at         TIMESTAMPTZ,
    created_by          UUID REFERENCES users (id),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_colleges_status ON colleges (status);
CREATE INDEX idx_colleges_city ON colleges (city);
-- Fast public directory search: ILIKE '%term%' uses the trigram index
CREATE INDEX idx_colleges_name_trgm ON colleges USING gin (name gin_trgm_ops);
-- Covering index for the public listing query
CREATE INDEX idx_colleges_public ON colleges (name, city)
    WHERE status = 'approved' AND public_visible;

-- ---------------------------------------------------------------------------
-- College memberships: a user can belong to different colleges with
-- different roles (teacher in one, student in another) — never one global role.
-- ---------------------------------------------------------------------------
CREATE TABLE college_memberships (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id             UUID NOT NULL REFERENCES colleges (id) ON DELETE CASCADE,
    user_id               UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    role                  VARCHAR(30) NOT NULL
                          CHECK (role IN ('college_admin', 'teacher', 'student')),
    status                VARCHAR(30) NOT NULL DEFAULT 'pending'
                          CHECK (status IN ('pending', 'approved', 'rejected', 'suspended')),

    -- Institutional identity: generated SERVER-SIDE after approval.
    -- Format example: COL024-BCA-2027-A-000125 (tenant-prefix + course + batch + section + seq)
    institutional_id      VARCHAR(100),

    -- Enrollment request data (students supply at signup)
    requested_course      VARCHAR(150),
    requested_academic_year VARCHAR(20),
    requested_class       VARCHAR(50),
    requested_section     VARCHAR(20),

    -- Student privacy control for public rankings (/colleges/[slug]/rankings)
    allow_public_ranking  BOOLEAN NOT NULL DEFAULT TRUE,

    -- Approval decision
    decided_by            UUID REFERENCES users (id),
    decided_at            TIMESTAMPTZ,
    decision_note         TEXT,

    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE (tenant_id, user_id)
);

-- One institutional ID per college (partial: only assigned rows)
CREATE UNIQUE INDEX uq_membership_inst_id
    ON college_memberships (tenant_id, institutional_id)
    WHERE institutional_id IS NOT NULL;

CREATE INDEX idx_memberships_user ON college_memberships (user_id);
CREATE INDEX idx_memberships_tenant_role_status
    ON college_memberships (tenant_id, role, status);
-- Enrollment approval queue lookup
CREATE INDEX idx_memberships_pending
    ON college_memberships (tenant_id, created_at)
    WHERE status = 'pending';

-- ---------------------------------------------------------------------------
-- Auth tokens (email verification, password reset) — stored hashed, single-use
-- ---------------------------------------------------------------------------
CREATE TABLE auth_tokens (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    kind       VARCHAR(30) NOT NULL
               CHECK (kind IN ('verify_email', 'reset_password')),
    token_hash TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at    TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_auth_tokens_user ON auth_tokens (user_id, kind);

-- ---------------------------------------------------------------------------
-- Audit log (append-only): who changed what, when, old → new value
-- ---------------------------------------------------------------------------
CREATE TABLE audit_logs (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   UUID REFERENCES colleges (id),
    actor_id    UUID REFERENCES users (id),
    action      VARCHAR(100) NOT NULL,      -- e.g. 'exam.result.publish'
    entity_type VARCHAR(100),
    entity_id   VARCHAR(100),
    old_value   JSONB,
    new_value   JSONB,
    ip_address  VARCHAR(60),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_audit_tenant_time ON audit_logs (tenant_id, created_at DESC);
CREATE INDEX idx_audit_actor ON audit_logs (actor_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- updated_at maintenance
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_users_updated_at BEFORE UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_colleges_updated_at BEFORE UPDATE ON colleges
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_memberships_updated_at BEFORE UPDATE ON college_memberships
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
