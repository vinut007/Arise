-- ============================================================================
-- demo.sql — local development seed data
--
-- Run:  psql -U postgres -h 127.0.0.1 -d edupro -f seed/demo.sql
--
-- Deliberately includes privacy test cases:
--   * college 3 is 'pending'      → must NOT appear in public search
--   * post 3 is a draft           → must NOT appear in public feed
--   * event 2 is a draft          → must NOT appear in public events
--   * student 5 opted out of rank → must NOT appear in public rankings
--   * student 6 is pending        → must NOT appear anywhere approved
--
-- NOTE: password hashes are placeholders until the auth module exists;
-- login testing starts once `hash_password` is available.
-- ============================================================================

BEGIN;

-- RLS bypass for seeding (owner toggles FORCE off, restores at the end)
ALTER TABLE college_memberships NO FORCE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- Users
-- ---------------------------------------------------------------------------
INSERT INTO users (id, email, phone, password_hash, full_name, is_super_admin, email_verified_at) VALUES
 ('00000000-0000-4000-8000-000000000001', 'super@edupro.demo',    NULL, 'PLACEHOLDER-HASH', 'Platform Super Admin', TRUE,  NOW()),
 ('00000000-0000-4000-8000-000000000002', 'admin1@sunrise.demo',  '9876500001', 'PLACEHOLDER-HASH', 'Dr. Anitha Rao',      FALSE, NOW()),
 ('00000000-0000-4000-8000-000000000003', 'teach1@sunrise.demo',  '9876500002', 'PLACEHOLDER-HASH', 'Prof. Rajesh Kumar',  FALSE, NOW()),
 ('00000000-0000-4000-8000-000000000004', 'teach2@nxta.demo',     '9876500003', 'PLACEHOLDER-HASH', 'Prof. Meera Iyer',    FALSE, NOW()),
 ('00000000-0000-4000-8000-000000000005', 'admin2@nxta.demo',     '9876500004', 'PLACEHOLDER-HASH', 'Prof. David Mathew',  FALSE, NOW()),
 ('00000000-0000-4000-8000-000000000010', 'student1@sunrise.demo','9876500010', 'PLACEHOLDER-HASH', 'Rahul Kumar',         FALSE, NOW()),
 ('00000000-0000-4000-8000-000000000011', 'student2@sunrise.demo','9876500011', 'PLACEHOLDER-HASH', 'Priya Sharma',        FALSE, NOW()),
 ('00000000-0000-4000-8000-000000000012', 'student3@sunrise.demo','9876500012', 'PLACEHOLDER-HASH', 'Arun Kumar',          FALSE, NOW()),
 ('00000000-0000-4000-8000-000000000013', 'student4@sunrise.demo','9876500013', 'PLACEHOLDER-HASH', 'Sneha Rao',           FALSE, NOW()),
 ('00000000-0000-4000-8000-000000000014', 'student5@sunrise.demo','9876500014', 'PLACEHOLDER-HASH', 'Vikram Singh',        FALSE, NOW()),
 ('00000000-0000-4000-8000-000000000015', 'student6@sunrise.demo','9876500015', 'PLACEHOLDER-HASH', 'Ananya Das',          FALSE, NOW());

-- ---------------------------------------------------------------------------
-- Colleges (tenants)
-- ---------------------------------------------------------------------------
INSERT INTO colleges (id, name, slug, official_email, phone, address, website,
                      affiliation_number, tagline, description, city, state,
                      established_year, status, public_visible, approved_at, created_by) VALUES
 ('10000000-0000-4000-8000-000000000001',
  'Sunrise College of Engineering & Technology',
  'sunrise-college',
  'info@sunrise.demo', '080-40001000',
  '42 Residency Road, Bangalore, Karnataka 560025',
  'https://sunrise.demo', 'AICTE-2011-KA-4471',
  'Excellence in engineering education since 1999',
  E'Sunrise College of Engineering & Technology is a co-educational institution\naffiliated to the State Technological University, offering undergraduate and\npostgraduate programmes in Computer Science, Electronics, Mechanical and\nCivil Engineering. The campus spans 25 acres with modern laboratories,\na central library housing 48,000 volumes, and dedicated research centres\nfor Artificial Intelligence and Renewable Energy.\n\nOur industry-linked curriculum, 1:18 faculty ratio and 94% placement record\nmake us one of the fastest-growing colleges in the region.',
  'Bangalore', 'Karnataka', 1999, 'approved', TRUE, NOW(), '00000000-0000-4000-8000-000000000001'),

 ('10000000-0000-4000-8000-000000000002',
  'Nexa Institute of Computer Applications',
  'nexa-ica',
  'office@nxta.demo', '044-40002000',
  '18 GST Road, Chennai, Tamil Nadu 600032',
  'https://nxta.demo', 'UGC-2015-TN-2210',
  'Focused. Practical. Industry-ready.',
  E'Nexa Institute of Computer Applications specialises in BCA, MCA and\ndiploma programmes with a practice-first teaching model. Students work on\nreal client projects from the second semester, supported by a dedicated\nplacement cell and 350+ hiring partners.',
  'Chennai', 'Tamil Nadu', 2015, 'approved', TRUE, NOW(), '00000000-0000-4000-8000-000000000001'),

 -- pending college: must never show up in public results
 ('10000000-0000-4000-8000-000000000003',
  'Greenfield Polytechnic College',
  'greenfield-poly',
  'contact@greenfield.demo', '022-40003000',
  '7 MIDC Road, Mumbai, Maharashtra 400088',
  NULL, 'MSBTE-2024-MH-9981',
  'New college awaiting approval',
  'This college is still pending platform verification.',
  'Mumbai', 'Maharashtra', 2024, 'pending', FALSE, NULL, '00000000-0000-4000-8000-000000000001');

-- ---------------------------------------------------------------------------
-- Memberships (roles inside colleges)
-- ---------------------------------------------------------------------------
INSERT INTO college_memberships
 (id, tenant_id, user_id, role, status, institutional_id,
  requested_course, requested_academic_year, requested_class, requested_section,
  allow_public_ranking, decided_by, decided_at) VALUES
 -- Sunrise
 ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000002', 'college_admin', 'approved', 'SUNC-ADM-0001',
  NULL, NULL, NULL, NULL, TRUE, '00000000-0000-4000-8000-000000000001', NOW()),
 ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000003', 'teacher', 'approved', 'SUNC-TCH-0001',
  NULL, NULL, NULL, NULL, TRUE, '00000000-0000-4000-8000-000000000002', NOW()),
 -- students (approved)
 ('20000000-0000-4000-8000-000000000010', '10000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000010', 'student', 'approved', 'SUNC-BCA-2027-A-000010',
  'BCA', '2027', 'II Year', 'A', TRUE, '00000000-0000-4000-8000-000000000002', NOW()),
 ('20000000-0000-4000-8000-000000000011', '10000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000011', 'student', 'approved', 'SUNC-BCA-2027-A-000011',
  'BCA', '2027', 'II Year', 'A', TRUE, '00000000-0000-4000-8000-000000000002', NOW()),
 ('20000000-0000-4000-8000-000000000012', '10000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000012', 'student', 'approved', 'SUNC-BCA-2027-B-000012',
  'BCA', '2027', 'II Year', 'B', TRUE, '00000000-0000-4000-8000-000000000002', NOW()),
 ('20000000-0000-4000-8000-000000000013', '10000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000013', 'student', 'approved', 'SUNC-BCA-2027-A-000013',
  'BCA', '2027', 'II Year', 'A', TRUE, '00000000-0000-4000-8000-000000000002', NOW()),
 -- opted OUT of public rankings (privacy test case)
 ('20000000-0000-4000-8000-000000000014', '10000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000014', 'student', 'approved', 'SUNC-BCA-2027-A-000014',
  'BCA', '2027', 'II Year', 'A', FALSE, '00000000-0000-4000-8000-000000000002', NOW()),
 -- pending enrollment request (must not be visible as approved)
 ('20000000-0000-4000-8000-000000000015', '10000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000015', 'student', 'pending', NULL,
  'BCA', '2027', 'II Year', 'A', TRUE, NULL, NULL),
 -- Nexa
 ('20000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000002',
  '00000000-0000-4000-8000-000000000005', 'college_admin', 'approved', 'NXA-ADM-0001',
  NULL, NULL, NULL, NULL, TRUE, '00000000-0000-4000-8000-000000000001', NOW()),
 ('20000000-0000-4000-8000-000000000006', '10000000-0000-4000-8000-000000000002',
  '00000000-0000-4000-8000-000000000004', 'teacher', 'approved', 'NXA-TCH-0001',
  NULL, NULL, NULL, NULL, TRUE, '00000000-0000-4000-8000-000000000005', NOW());

-- ---------------------------------------------------------------------------
-- Posts (2 public + 1 draft privacy case)
-- ---------------------------------------------------------------------------
INSERT INTO posts (id, tenant_id, author_id, author_role, post_type, title, content,
                   visibility, status, is_pinned, published_at) VALUES
 ('30000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000003', 'teacher', 'announcement',
  'Semester exam timetable published — Jan 2027',
  E'The end-semester examination timetable for even semester 2026-27 is now published. Exams begin 12 January 2027. Students must download their admit cards from the student dashboard. Hall tickets will not be issued at the examination hall.',
  'public', 'published', TRUE, NOW() - INTERVAL '2 days'),

 ('30000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000002', 'college_admin', 'text',
  'Inter-College Hackathon 2027 — registrations open',
  E'Our Department of Computer Science is hosting a 24-hour inter-college hackathon on 8 February 2027. Teams of up to 4 students can register. Prize pool ₹75,000. Industry mentors from leading product companies will judge the final round.',
  'public', 'published', FALSE, NOW() - INTERVAL '5 days'),

 -- draft: privacy test case, must not be served
 ('30000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000002', 'college_admin', 'announcement',
  'INTERNAL: staff meeting notes',
  'This draft must never appear on the public feed.',
  'public', 'draft', FALSE, NULL);

-- ---------------------------------------------------------------------------
-- Events (1 public + 1 draft privacy case)
-- ---------------------------------------------------------------------------
INSERT INTO events (id, tenant_id, organizer_id, title, description, category,
                    participation_mode, venue, city, registration_closes_at,
                    starts_at, ends_at, max_participants, requires_approval,
                    visibility, status) VALUES
 ('40000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000003',
  'Inter-College Art Competition 2027',
  E'A state-level drawing, painting and digital art competition open to students of all recognised colleges. Categories: solo art, group mural and digital design. Materials for digital category must be brought by participants. Judging by a panel of three professional artists.',
  'cultural', 'individual', 'Main Auditorium', 'Bangalore',
  NOW() + INTERVAL '20 days', NOW() + INTERVAL '30 days', NOW() + INTERVAL '30 days' + INTERVAL '6 hours',
  200, TRUE, 'public', 'published'),

 -- draft: privacy test case
 ('40000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000003',
  'INTERNAL faculty retreat',
  'Draft event — must never appear publicly.',
  'academic', 'individual', 'Staff Room', 'Bangalore',
  NULL, NOW() + INTERVAL '60 days', NULL, 30, TRUE, 'college', 'draft');

-- registrations for the public event
INSERT INTO event_registrations (id, event_id, tenant_id, student_id, status) VALUES
 ('50000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000010', 'approved'),
 ('50000000-0000-4000-8000-000000000002', '40000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000011', 'pending');

-- ---------------------------------------------------------------------------
-- Top students (rank 1/2/3 public; student 5 opted out — must not appear)
-- ---------------------------------------------------------------------------
INSERT INTO top_students (id, tenant_id, membership_id, batch_year, course,
                          class_section, rank, achievement, score, max_score,
                          status, created_by) VALUES
 ('60000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001',
  '20000000-0000-4000-8000-000000000010', '2027', 'BCA', 'A', 1,
  'College topper — even semester', 96.0, 100.0, 'published',
  '00000000-0000-4000-8000-000000000002'),
 ('60000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001',
  '20000000-0000-4000-8000-000000000011', '2027', 'BCA', 'A', 2,
  'Gold medal — college level', 93.0, 100.0, 'published',
  '00000000-0000-4000-8000-000000000002'),
 ('60000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001',
  '20000000-0000-4000-8000-000000000012', '2027', 'BCA', 'B', 3,
  'Bronze medal — section B', 91.0, 100.0, 'published',
  '00000000-0000-4000-8000-000000000002'),
 -- opted-out student: row exists but public query must exclude it
 ('60000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000001',
  '20000000-0000-4000-8000-000000000014', '2027', 'BCA', 'A', 4,
  'Would show if not opted out', 89.0, 100.0, 'published',
  '00000000-0000-4000-8000-000000000002');

-- restore RLS enforcement
ALTER TABLE college_memberships FORCE ROW LEVEL SECURITY;

COMMIT;

-- Quick verification (all should match expectations)
SELECT 'colleges public' AS check, COUNT(*)::text AS value FROM colleges WHERE status='approved' AND public_visible
UNION ALL SELECT 'posts public', COUNT(*)::text FROM posts WHERE status='published' AND visibility='public'
UNION ALL SELECT 'events public', COUNT(*)::text FROM events WHERE status='published' AND visibility='public'
UNION ALL SELECT 'rankings public', COUNT(*)::text FROM top_students tm
    JOIN college_memberships m ON m.id = tm.membership_id
    WHERE tm.status='published' AND m.allow_public_ranking AND m.status='approved';
-- expected: 2, 2, 1, 3
