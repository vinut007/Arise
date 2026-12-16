-- ============================================================================
-- 0005_support.sql — live help desk (chatbot first response + Super Admin inbox)
--
-- Design notes:
--   * `EduPro Assistant` is a dedicated service account. It is suspended and
--     its password hash is not a usable credential, so nobody can sign in as
--     the bot; automated messages reference this account for a clear audit
--     trail.
--   * A conversation belongs to its requester. The platform Super Admin can
--     read and resolve every conversation; everyone else can only access
--     their own (enforced again in the API handlers).
--   * Messages have a database sequence because NOW() is constant inside a
--     transaction — ordering by (created_at, seq) keeps bot/admin/user
--     messages in the exact order they were written.
--   * `visibility = 'internal'` messages are Super Admin notes: stored in the
--     thread for the support team, filtered out for the requester.
-- ============================================================================

INSERT INTO users (
    id, email, phone, password_hash, full_name, is_super_admin, status, email_verified_at
) VALUES (
    '00000000-0000-4000-8000-000000000900',
    'assistant@edupro.demo',
    NULL,
    'DISABLED-SERVICE-ACCOUNT',
    'EduPro Assistant',
    FALSE,
    'suspended',
    NOW()
)
ON CONFLICT DO NOTHING;

CREATE TABLE support_conversations (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id           UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    tenant_id         UUID REFERENCES colleges (id) ON DELETE SET NULL,

    requester_name    VARCHAR(255) NOT NULL,
    requester_email   VARCHAR(255) NOT NULL,
    requester_role    VARCHAR(30) NOT NULL DEFAULT 'member',

    subject           VARCHAR(160) NOT NULL,
    category          VARCHAR(30) NOT NULL DEFAULT 'other'
                      CHECK (category IN ('account', 'exam', 'results',
                                          'approval', 'technical', 'other')),
    priority          VARCHAR(20) NOT NULL DEFAULT 'normal'
                      CHECK (priority IN ('low', 'normal', 'high', 'urgent')),

    status            VARCHAR(30) NOT NULL DEFAULT 'open'
                      CHECK (status IN ('open', 'waiting_support',
                                        'waiting_user', 'resolved', 'closed')),

    assigned_to       UUID REFERENCES users (id) ON DELETE SET NULL,

    last_message_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_sender_kind  VARCHAR(20) NOT NULL DEFAULT 'user'
                      CHECK (last_sender_kind IN ('user', 'bot', 'admin', 'system')),
    user_unread_count INTEGER NOT NULL DEFAULT 0 CHECK (user_unread_count >= 0),
    admin_unread_count INTEGER NOT NULL DEFAULT 0 CHECK (admin_unread_count >= 0),

    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_support_conv_user
    ON support_conversations (user_id, last_message_at DESC);
CREATE INDEX idx_support_conv_status
    ON support_conversations (status, last_message_at DESC);
CREATE INDEX idx_support_conv_tenant
    ON support_conversations (tenant_id, last_message_at DESC);
CREATE INDEX idx_support_conv_assigned
    ON support_conversations (assigned_to, last_message_at DESC)
    WHERE assigned_to IS NOT NULL;

CREATE TRIGGER trg_support_conv_updated_at BEFORE UPDATE ON support_conversations
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE support_messages (
    seq              BIGINT GENERATED ALWAYS AS IDENTITY,
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id  UUID NOT NULL REFERENCES support_conversations (id) ON DELETE CASCADE,

    sender_id        UUID REFERENCES users (id) ON DELETE SET NULL,
    sender_kind      VARCHAR(20) NOT NULL
                     CHECK (sender_kind IN ('user', 'bot', 'admin', 'system')),
    sender_name      VARCHAR(255) NOT NULL,
    body             TEXT NOT NULL
                     CHECK (char_length(btrim(body)) BETWEEN 1 AND 5000),

    visibility       VARCHAR(20) NOT NULL DEFAULT 'user'
                     CHECK (visibility IN ('user', 'internal')),

    created_at       TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX idx_support_messages_thread
    ON support_messages (conversation_id, seq);

CREATE TRIGGER trg_support_messages_updated_at BEFORE UPDATE ON support_messages
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
