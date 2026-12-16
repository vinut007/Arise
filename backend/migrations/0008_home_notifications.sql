-- ============================================================================
-- 0008_home_notifications.sql — personal inbox for the Student Home feed.
-- Notifications are per-user rows created by the platform (approvals,
-- published papers, released results, support replies). They are separate
-- from audit_logs: this table is user-facing, tenant-scoped and read-state
-- tracked.
-- ============================================================================

CREATE TABLE IF NOT EXISTS notifications (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id  UUID NOT NULL REFERENCES colleges (id) ON DELETE CASCADE,
    user_id    UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    kind       VARCHAR(40) NOT NULL DEFAULT 'info',
    title      VARCHAR(255) NOT NULL,
    body       TEXT NOT NULL,
    link_tab   VARCHAR(40),
    read_at    TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user
    ON notifications (user_id, created_at DESC);

-- Demo inbox for the Sunrise College demo students (idempotent).
INSERT INTO notifications (tenant_id, user_id, kind, title, body, link_tab)
SELECT c.id, u.id, n.kind, n.title, n.body, n.link_tab
FROM colleges c
JOIN users u ON u.email LIKE 'student%@sunrise.demo'
CROSS JOIN (VALUES
    ('exam',      'New paper published',
     'DBMS Internal Test has been published for your class. Check the window before you start.', 'exams'),
    ('result',    'Results released',
     'Your Data Structures results are now available in Results & Analytics.', 'analytics'),
    ('enrollment','Enrollment approved',
     'Your class group membership was approved and your Student ID has been created.', 'overview'),
    ('support',   'Support replied',
     'A support agent replied to your ticket. Open Help & Support to continue the conversation.', 'help')
) AS n(kind, title, body, link_tab)
WHERE c.slug = 'sunrise-college'
  AND NOT EXISTS (
      SELECT 1 FROM notifications nt
      WHERE nt.user_id = u.id AND nt.title = n.title
  );
