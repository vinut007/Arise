-- ============================================================================
-- 0015_class_feed.sql - event photo feed for class groups.
-- Teachers and college admins publish posts; students see posts for their own
-- cohort plus college-wide posts. Images are static asset URLs (no external
-- CDN dependency), and the author or an admin can remove a post.
-- ============================================================================

CREATE TABLE IF NOT EXISTS class_feed_posts (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   UUID NOT NULL REFERENCES colleges (id) ON DELETE CASCADE,
    author_id   UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    title       VARCHAR(200) NOT NULL,
    body        TEXT NOT NULL DEFAULT '',
    image_url   TEXT,
    course      VARCHAR(150),
    class_level VARCHAR(50),
    section     VARCHAR(20),
    visibility  VARCHAR(20) NOT NULL DEFAULT 'class'
                CHECK (visibility IN ('class', 'college')),
    event_date  DATE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_class_feed_tenant
    ON class_feed_posts (tenant_id, created_at DESC);

INSERT INTO class_feed_posts
    (tenant_id, author_id, title, body, image_url, course, class_level,
     section, visibility, event_date)
SELECT c.id, u.id, v.title, v.body, v.image_url, v.course, v.class_level,
       v.section, v.visibility, v.event_date
FROM colleges c
CROSS JOIN (VALUES
    ('teacher1@sunrise.demo',
     'Tech Fest 2026 - day one highlights',
     'The BCA II Year A stall took second place in the department expo. Thanks to everyone who stayed back to set up the lab demos and to the volunteers who ran the help desk.',
     '/feed/tech-fest.svg', 'BCA', 'II Year', 'A', 'class', DATE '2026-12-10'),
    ('teacher1@sunrise.demo',
     'Database lab: normalized schema wall',
     'This week the lab wall is full of third-normal-form schemas from the DBMS worksheet. Drop by Lab 302 before Friday to review your corrections with the TA.',
     '/feed/db-lab.svg', 'BCA', 'II Year', 'A', 'class', DATE '2026-12-08'),
    ('teacher2@sunrise.demo',
     'Winter internship drive - registrations open',
     'Final-year and pre-final students can register for the winter internship drive through the placement desk. Shortlisted candidates will be notified after the aptitude round.',
     '/feed/internship.svg', NULL, NULL, NULL, 'college', DATE '2026-12-05')
) AS v(email, title, body, image_url, course, class_level, section, visibility, event_date)
JOIN users u ON u.email = v.email
WHERE c.slug = 'sunrise-college'
  AND NOT EXISTS (
      SELECT 1 FROM class_feed_posts f
      WHERE f.tenant_id = c.id AND f.title = v.title
  );
