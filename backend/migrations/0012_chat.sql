-- ============================================================================
-- 0012_chat.sql - class doubt rooms + faculty lounge.
-- Rooms are tenant-scoped. Students only see the room that matches their
-- approved cohort; teachers/admins see their college's class rooms and the
-- faculty lounge. Messages carry the real sender; reads are per user so the
-- unread badge is accurate without tracking anyone else's activity.
-- ============================================================================

CREATE TABLE IF NOT EXISTS chat_rooms (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   UUID NOT NULL REFERENCES colleges (id) ON DELETE CASCADE,
    kind        VARCHAR(20) NOT NULL CHECK (kind IN ('class', 'faculty')),
    name        VARCHAR(160) NOT NULL,
    course      VARCHAR(150),
    class_level VARCHAR(50),
    section     VARCHAR(20),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_rooms_scope
    ON chat_rooms (
        tenant_id,
        kind,
        lower(trim(COALESCE(course, ''))),
        lower(trim(COALESCE(class_level, ''))),
        lower(trim(COALESCE(section, '')))
    );

CREATE TABLE IF NOT EXISTS chat_messages (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id    UUID NOT NULL REFERENCES chat_rooms (id) ON DELETE CASCADE,
    sender_id  UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    body       TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_messages_room
    ON chat_messages (room_id, created_at DESC);

CREATE TABLE IF NOT EXISTS chat_room_reads (
    room_id      UUID NOT NULL REFERENCES chat_rooms (id) ON DELETE CASCADE,
    user_id      UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    last_read_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (room_id, user_id)
);

-- One class doubt room per approved cohort + one faculty lounge per college.
INSERT INTO chat_rooms (tenant_id, kind, name, course, class_level, section)
SELECT DISTINCT
       m.tenant_id,
       'class',
       m.requested_course || ' - ' || m.requested_class || ' ' || m.requested_section
           || ' doubt room',
       m.requested_course,
       m.requested_class,
       m.requested_section
FROM college_memberships m
JOIN colleges c ON c.id = m.tenant_id
WHERE c.slug = 'sunrise-college'
  AND m.role = 'student'
  AND m.status = 'approved'
  AND COALESCE(trim(m.requested_course), '') <> ''
  AND COALESCE(trim(m.requested_class), '') <> ''
  AND COALESCE(trim(m.requested_section), '') <> ''
ON CONFLICT DO NOTHING;

INSERT INTO chat_rooms (tenant_id, kind, name)
SELECT c.id, 'faculty', c.name || ' faculty lounge'
FROM colleges c
WHERE c.slug = 'sunrise-college'
ON CONFLICT DO NOTHING;

-- Demo conversation: BCA II Year A doubt room.
INSERT INTO chat_messages (room_id, sender_id, body)
SELECT r.id, u.id, v.body
FROM chat_rooms r
CROSS JOIN (VALUES
    ('teacher1@sunrise.demo', 'Reminder: tomorrow''s DBMS doubt session moves to Lab 302 at 3:00 PM. Bring your normalized schemas.'),
    ('student002@sunrise.demo', 'Sir, for Q4 in the normalization worksheet, is BCNF expected or is 3NF enough?'),
    ('teacher1@sunrise.demo', 'Aim for BCNF and state the functional dependencies you used. 3NF is fine only if you justify the trade-off.'),
    ('student005@sunrise.demo', 'Thank you sir. Will the midterm include the ER-to-relational mapping question?'),
    ('teacher1@sunrise.demo', 'Yes - one mapping question, same pattern as the practice set.')
) AS v(email, body)
JOIN users u ON u.email = v.email
WHERE r.name = 'BCA - II Year A doubt room'
  AND NOT EXISTS (
      SELECT 1 FROM chat_messages m WHERE m.room_id = r.id AND m.body = v.body
  );

-- Demo conversation: BCA II Year B doubt room.
INSERT INTO chat_messages (room_id, sender_id, body)
SELECT r.id, u.id, v.body
FROM chat_rooms r
CROSS JOIN (VALUES
    ('teacher2@sunrise.demo', 'Lab submissions for Java Programming close Friday 5 PM. Push your source to the class repository.'),
    ('student020@sunrise.demo', 'Ma''am, is the linked-list task part of this week''s submission?'),
    ('teacher2@sunrise.demo', 'Yes, both tasks. The rubric is pinned in the resources tab.')
) AS v(email, body)
JOIN users u ON u.email = v.email
WHERE r.name = 'BCA - II Year B doubt room'
  AND NOT EXISTS (
      SELECT 1 FROM chat_messages m WHERE m.room_id = r.id AND m.body = v.body
  );

-- Demo conversation: faculty lounge.
INSERT INTO chat_messages (room_id, sender_id, body)
SELECT r.id, u.id, v.body
FROM chat_rooms r
CROSS JOIN (VALUES
    ('teacher2@sunrise.demo', 'Faculty meeting moved to 4:30 PM in the seminar hall. Agenda: internal assessment timelines.'),
    ('teacher3@sunrise.demo', 'Sharing the revised invigilation roster after the meeting.'),
    ('teacher1@sunrise.demo', 'Noted. I will bring the DBMS question paper blueprint.')
) AS v(email, body)
JOIN users u ON u.email = v.email
WHERE r.kind = 'faculty'
  AND r.name = 'Sunrise College of Engineering faculty lounge'
  AND NOT EXISTS (
      SELECT 1 FROM chat_messages m WHERE m.room_id = r.id AND m.body = v.body
  );
