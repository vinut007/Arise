-- ============================================================================
-- 0009_timetable.sql — weekly class timetable slots (Mon–Fri) with the
-- cohort/group targeting the exam engine uses, plus demo slots for the
-- Sunrise College demo cohort.
-- ============================================================================

CREATE TABLE IF NOT EXISTS timetable_slots (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   UUID NOT NULL REFERENCES colleges (id) ON DELETE CASCADE,
    group_id    UUID REFERENCES class_groups (id) ON DELETE CASCADE,
    course      VARCHAR(150) NOT NULL,
    class_level VARCHAR(50)  NOT NULL,
    section     VARCHAR(20)  NOT NULL DEFAULT 'All',
    day_of_week SMALLINT     NOT NULL CHECK (day_of_week BETWEEN 1 AND 5),
    start_time  TIME         NOT NULL,
    end_time    TIME         NOT NULL,
    subject     VARCHAR(150) NOT NULL,
    teacher_name VARCHAR(255),
    room        VARCHAR(100),
    created_by  UUID REFERENCES users (id),
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    CHECK (end_time > start_time)
);

CREATE INDEX IF NOT EXISTS idx_timetable_tenant_day
    ON timetable_slots (tenant_id, day_of_week, start_time);

-- Demo week for BCA / II Year / A (idempotent: only when the tenant has none).
INSERT INTO timetable_slots
    (tenant_id, course, class_level, section, day_of_week,
     start_time, end_time, subject, teacher_name, room)
SELECT c.id, v.course, v.class_level, v.section, v.dow,
       v.st::time, v.et::time, v.subject,
       COALESCE((SELECT full_name FROM users WHERE email = 'teacher1@sunrise.demo'),
                'Faculty'),
       v.room
FROM colleges c
CROSS JOIN (VALUES
    ('BCA', 'II Year', 'A', 1::smallint, '09:00', '10:00', 'Data Structures',        '101'),
    ('BCA', 'II Year', 'A', 1::smallint, '10:15', '11:15', 'DBMS',                   '102'),
    ('BCA', 'II Year', 'A', 2::smallint, '09:00', '10:00', 'Mathematics',            '101'),
    ('BCA', 'II Year', 'A', 2::smallint, '11:30', '13:00', 'Java Programming Lab',   'Lab-2'),
    ('BCA', 'II Year', 'A', 3::smallint, '09:00', '10:00', 'DBMS',                   '102'),
    ('BCA', 'II Year', 'A', 3::smallint, '10:15', '11:15', 'Computer Networks',      '103'),
    ('BCA', 'II Year', 'A', 4::smallint, '09:00', '10:00', 'Java Programming',       '101'),
    ('BCA', 'II Year', 'A', 4::smallint, '11:30', '13:00', 'Data Structures Lab',    'Lab-1'),
    ('BCA', 'II Year', 'A', 5::smallint, '09:00', '10:00', 'Soft Skills',            '104'),
    ('BCA', 'II Year', 'A', 5::smallint, '10:15', '11:15', 'Mathematics Tutorial',   '104')
) AS v(course, class_level, section, dow, st, et, subject, room)
WHERE c.slug = 'sunrise-college'
  AND NOT EXISTS (SELECT 1 FROM timetable_slots t WHERE t.tenant_id = c.id);
