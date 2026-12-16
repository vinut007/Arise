-- ============================================================================
-- 0016_chat_subject_rooms.sql - subject doubt rooms per cohort.
-- The first chat cut had one room per cohort. The Stitch screen lists several
-- subject threads, so each timetable subject now gets its own room, while the
-- general cohort room stays for announcements. Also repairs the faculty-lounge
-- demo seed, whose name lookup missed the college's full name.
-- ============================================================================

ALTER TABLE chat_rooms ADD COLUMN IF NOT EXISTS subject VARCHAR(150);

DROP INDEX IF EXISTS idx_chat_rooms_scope;
CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_rooms_scope
    ON chat_rooms (
        tenant_id,
        kind,
        lower(trim(COALESCE(course, ''))),
        lower(trim(COALESCE(class_level, ''))),
        lower(trim(COALESCE(section, ''))),
        lower(trim(COALESCE(subject, '')))
    );

-- One room per subject taught to a cohort (from the real timetable).
INSERT INTO chat_rooms (tenant_id, kind, name, course, class_level, section, subject)
SELECT DISTINCT t.tenant_id,
       'class',
       t.course || ' ' || t.class_level || ' ' || t.section || ' - ' || trim(t.subject),
       t.course,
       t.class_level,
       t.section,
       trim(t.subject)
FROM timetable_slots t
JOIN colleges c ON c.id = t.tenant_id
WHERE c.slug = 'sunrise-college'
  AND trim(COALESCE(t.subject, '')) <> ''
ON CONFLICT DO NOTHING;

-- Seed two subject threads so the student's room list is alive.
INSERT INTO chat_messages (room_id, sender_id, body)
SELECT r.id, u.id, v.body
FROM chat_rooms r
CROSS JOIN (VALUES
    ('teacher1@sunrise.demo',
     'Tomorrow we finish normalization with a timed 10-mark question. Revise the BCNF decomposition steps.'),
    ('student002@sunrise.demo',
     'Sir, should we write the closure of attributes for every decomposition?'),
    ('teacher1@sunrise.demo',
     'Yes - show the closure once, then the dependency check. Keep it under six lines per table.')
) AS v(email, body)
JOIN users u ON u.email = v.email
WHERE r.course = 'BCA' AND r.class_level = 'II Year' AND r.section = 'A'
  AND r.subject = 'DBMS'
  AND NOT EXISTS (
      SELECT 1 FROM chat_messages m WHERE m.room_id = r.id AND m.body = v.body
  );

INSERT INTO chat_messages (room_id, sender_id, body)
SELECT r.id, u.id, v.body
FROM chat_rooms r
CROSS JOIN (VALUES
    ('student005@sunrise.demo',
     'Which scheduling algorithm is expected for the Banker''s algorithm numerical?'),
    ('teacher1@sunrise.demo',
     'Safe-sequence first, then the resource-allocation graph. Do not mix the two methods in one answer.'),
    ('student007@sunrise.demo',
     'Got it. Is the tutorial sheet also part of the internal marks?'),
    ('teacher1@sunrise.demo',
     'Yes, tutorial sheet 3 counts for five marks.')
) AS v(email, body)
JOIN users u ON u.email = v.email
WHERE r.course = 'BCA' AND r.class_level = 'II Year' AND r.section = 'A'
  AND r.subject = 'Computer Networks'
  AND NOT EXISTS (
      SELECT 1 FROM chat_messages m WHERE m.room_id = r.id AND m.body = v.body
  );

-- Faculty lounge demo conversation (previous seed matched a short college name).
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
  AND r.tenant_id = (SELECT id FROM colleges WHERE slug = 'sunrise-college')
  AND NOT EXISTS (
      SELECT 1 FROM chat_messages m WHERE m.room_id = r.id AND m.body = v.body
  );
