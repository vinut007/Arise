-- ============================================================================
-- 0003_sessions.sql — server-side login sessions
--
-- Design choices:
--   * the raw token NEVER reaches the database — only its SHA-256 hash, so a
--     dump of this table cannot be replayed as a live login
--   * sessions are revocable server-side (logout, "sign out everywhere")
--   * expiry is stored, not encoded in the token, so it can be extended
-- ============================================================================

CREATE TABLE sessions (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id      UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    token_hash   TEXT NOT NULL UNIQUE,
    ip_address   VARCHAR(60),
    user_agent   TEXT,
    expires_at   TIMESTAMPTZ NOT NULL,
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_sessions_user ON sessions (user_id);
-- supports the nightly "delete expired rows" sweep
CREATE INDEX idx_sessions_expires ON sessions (expires_at);

-- ---------------------------------------------------------------------------
-- Login throttling lives on users (failed_login_count / locked_until already
-- exist in 0001). This index makes the "am I locked out?" lookup cheap.
-- ---------------------------------------------------------------------------
CREATE INDEX idx_users_email_lower ON users (lower(email));
