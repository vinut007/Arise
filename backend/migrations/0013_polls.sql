-- ============================================================================
-- 0013_polls.sql - class elections and staff polls with secret ballots.
-- Privacy model: poll_ballots records WHO has voted (one row per student) so
-- re-voting is impossible; poll_votes stores only WHAT was chosen and has no
-- link back to the voter. Individual ballots therefore cannot be reconstructed,
-- even by a college admin.
-- ============================================================================

CREATE TABLE IF NOT EXISTS polls (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   UUID NOT NULL REFERENCES colleges (id) ON DELETE CASCADE,
    title       VARCHAR(200) NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    course      VARCHAR(150) NOT NULL,
    class_level VARCHAR(50) NOT NULL,
    section     VARCHAR(20) NOT NULL,
    status      VARCHAR(20) NOT NULL DEFAULT 'open'
                CHECK (status IN ('open', 'closed')),
    closes_at   TIMESTAMPTZ,
    created_by  UUID REFERENCES users (id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    closed_at   TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_polls_tenant ON polls (tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS poll_options (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    poll_id    UUID NOT NULL REFERENCES polls (id) ON DELETE CASCADE,
    name       VARCHAR(160) NOT NULL,
    seat_label VARCHAR(40),
    manifesto  TEXT NOT NULL DEFAULT '',
    position   INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS poll_ballots (
    poll_id      UUID NOT NULL REFERENCES polls (id) ON DELETE CASCADE,
    voter_id     UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    receipt_code VARCHAR(40) NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (poll_id, voter_id)
);

CREATE TABLE IF NOT EXISTS poll_votes (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    poll_id    UUID NOT NULL REFERENCES polls (id) ON DELETE CASCADE,
    option_id  UUID NOT NULL REFERENCES poll_options (id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_poll_votes_poll ON poll_votes (poll_id);

-- Two demo elections for BCA II Year A.
INSERT INTO polls (tenant_id, title, description, course, class_level, section, status, closes_at, created_by, closed_at)
SELECT c.id, v.title, v.description, 'BCA', 'II Year', 'A', v.status, v.closes_at, u.id, v.closed_at
FROM colleges c
JOIN users u ON u.email = 'teacher1@sunrise.demo'
CROSS JOIN (VALUES
    ('Class President Election - BCA II Year A',
     'Choose the class representative for the current semester. One vote per student; the ballot is secret.',
     'closed', NOW() - INTERVAL '1 day', NOW() - INTERVAL '1 day'),
    ('Cultural Secretary - BCA II Year A',
     'Pick the cultural secretary for the annual fest. Voting closes this Friday at 5 PM.',
     'open', NOW() + INTERVAL '3 days', NULL::TIMESTAMPTZ)
) AS v(title, description, status, closes_at, closed_at)
WHERE c.slug = 'sunrise-college'
  AND NOT EXISTS (SELECT 1 FROM polls p WHERE p.tenant_id = c.id AND p.title = v.title);

INSERT INTO poll_options (poll_id, name, seat_label, manifesto, position)
SELECT p.id, v.name, v.seat_label, v.manifesto, v.position
FROM polls p
CROSS JOIN (VALUES
    ('Class President Election - BCA II Year A', 'Riya Sharma', 'S-08',
     'Weekly peer study circles, extended evening lab hours, and transparent attendance leave tracking.', 1),
    ('Class President Election - BCA II Year A', 'Kabir Verma', 'S-19',
     'Monthly inter-class coding hackathons, alumni placement mock interviews, and a shared question bank.', 2),
    ('Class President Election - BCA II Year A', 'Diya Menon', 'S-24',
     'Quiet study room bookings, a class notice board that actually updates, and open office hours with faculty.', 3),
    ('Cultural Secretary - BCA II Year A', 'Aarav Mehta', 'S-02',
     'A two-day fest with a tech expo, open-mic night, and inter-college gaming finals.', 1),
    ('Cultural Secretary - BCA II Year A', 'Isha Nair', 'S-11',
     'Focus on music and dance showcases with a budget published to every class member.', 2),
    ('Cultural Secretary - BCA II Year A', 'Rohan Das', 'S-27',
     'A low-cost fest centered on department exhibitions and alumni mentorship sessions.', 3)
) AS v(title, name, seat_label, manifesto, position)
WHERE p.title = v.title
  AND NOT EXISTS (SELECT 1 FROM poll_options o WHERE o.poll_id = p.id);

-- Seed participation from other students so the demo looks alive. The demo
-- student (student001) deliberately keeps an uncast ballot in the open poll.
INSERT INTO poll_ballots (poll_id, voter_id, receipt_code)
SELECT p.id, u.id, 'BALLOT-' || upper(substr(md5(p.id::text || u.id::text), 1, 6))
FROM polls p
CROSS JOIN LATERAL (
    SELECT u.id
    FROM users u
    JOIN college_memberships m ON m.user_id = u.id
    WHERE m.tenant_id = p.tenant_id
      AND m.role = 'student'
      AND m.status = 'approved'
      AND lower(trim(m.requested_course)) = lower(p.course)
      AND lower(trim(m.requested_class)) = lower(p.class_level)
      AND lower(trim(m.requested_section)) = lower(p.section)
      AND u.email <> 'student001@sunrise.demo'
    ORDER BY u.email
    LIMIT CASE WHEN p.title = 'Class President Election - BCA II Year A' THEN 12 ELSE 7 END
) u
WHERE p.title IN (
    'Class President Election - BCA II Year A',
    'Cultural Secretary - BCA II Year A'
)
ON CONFLICT DO NOTHING;

-- Anonymous tally for the closed election: 6 / 4 / 2.
WITH p AS (
    SELECT id FROM polls WHERE title = 'Class President Election - BCA II Year A'
), o AS (
    SELECT id, row_number() OVER (ORDER BY position) AS rn
    FROM poll_options WHERE poll_id = (SELECT id FROM p)
)
INSERT INTO poll_votes (poll_id, option_id)
SELECT p.id, o.id
FROM p, o, LATERAL generate_series(1, CASE o.rn WHEN 1 THEN 6 WHEN 2 THEN 4 ELSE 2 END) g
WHERE NOT EXISTS (SELECT 1 FROM poll_votes v WHERE v.poll_id = p.id);

-- Anonymous tally for the open poll: 3 / 2 / 2.
WITH p AS (
    SELECT id FROM polls WHERE title = 'Cultural Secretary - BCA II Year A'
), o AS (
    SELECT id, row_number() OVER (ORDER BY position) AS rn
    FROM poll_options WHERE poll_id = (SELECT id FROM p)
)
INSERT INTO poll_votes (poll_id, option_id)
SELECT p.id, o.id
FROM p, o, LATERAL generate_series(1, CASE o.rn WHEN 1 THEN 3 WHEN 2 THEN 2 ELSE 2 END) g
WHERE NOT EXISTS (SELECT 1 FROM poll_votes v WHERE v.poll_id = p.id);
