-- ============================================================================
-- 0006_enrollment.sql — three-level approval + invitation-based enrollment
--
-- Hierarchy: Super Admin approves colleges -> College Admin approves
-- teachers -> Teacher creates class groups and approves students who join
-- through the group's QR / invitation link.
--
--   * colleges.college_code      e.g. EDU-COL-00001, minted on approval
--   * college_memberships        gains teacher profile fields (employee id,
--                                department, designation, qualification) and
--                                an optional class_groups link for students
--                                who arrived via an invitation
--   * class_groups               teacher-created subject/class groups that
--                                own the QR invitation (token + expiry +
--                                registration limit + pause state)
--   * enrollment_requests        one row per student join attempt against a
--                                group; the teacher approves/rejects these
--   * enrollments                approved student<->group relationships
--                                (a student may hold several, one account)
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Colleges: platform code + needs_information status
-- ---------------------------------------------------------------------------
ALTER TABLE colleges ADD COLUMN college_code VARCHAR(20);

CREATE UNIQUE INDEX uq_colleges_code
    ON colleges (college_code) WHERE college_code IS NOT NULL;

ALTER TABLE colleges DROP CONSTRAINT IF EXISTS colleges_status_check;
ALTER TABLE colleges ADD CONSTRAINT colleges_status_check
    CHECK (status IN ('pending', 'approved', 'rejected', 'suspended', 'needs_information'));

-- ---------------------------------------------------------------------------
-- Classroom groups (created by teachers)
-- ---------------------------------------------------------------------------
CREATE TABLE class_groups (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id        UUID NOT NULL REFERENCES colleges (id) ON DELETE CASCADE,
    teacher_id       UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,

    group_code       VARCHAR(20) NOT NULL UNIQUE,   -- EDU-GRP-00125
    course           VARCHAR(150) NOT NULL,
    class_level      VARCHAR(50) NOT NULL,
    section          VARCHAR(20) NOT NULL DEFAULT 'A',
    subject          VARCHAR(150),
    scope            VARCHAR(20) NOT NULL DEFAULT 'subject'
                     CHECK (scope IN ('subject', 'class')),

    max_students     INTEGER NOT NULL DEFAULT 60 CHECK (max_students BETWEEN 1 AND 500),

    invite_token     VARCHAR(64) NOT NULL UNIQUE,
    invite_expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '30 days'),
    is_active        BOOLEAN NOT NULL DEFAULT TRUE,

    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CHECK (scope = 'class' OR (subject IS NOT NULL AND btrim(subject) <> ''))
);

CREATE INDEX idx_class_groups_teacher ON class_groups (teacher_id, created_at DESC);
CREATE INDEX idx_class_groups_tenant ON class_groups (tenant_id, created_at DESC);

CREATE TRIGGER trg_class_groups_updated_at BEFORE UPDATE ON class_groups
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------------
-- Membership profile fields (teachers) + invitation link (students)
-- ---------------------------------------------------------------------------
ALTER TABLE college_memberships ADD COLUMN employee_id   VARCHAR(50);
ALTER TABLE college_memberships ADD COLUMN department    VARCHAR(100);
ALTER TABLE college_memberships ADD COLUMN designation   VARCHAR(100);
ALTER TABLE college_memberships ADD COLUMN qualification VARCHAR(150);
ALTER TABLE college_memberships ADD COLUMN group_id      UUID REFERENCES class_groups (id) ON DELETE SET NULL;

CREATE INDEX idx_memberships_group ON college_memberships (group_id)
    WHERE group_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- Enrollment requests (student join attempts, teacher-approved)
-- ---------------------------------------------------------------------------
CREATE TABLE enrollment_requests (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL REFERENCES colleges (id) ON DELETE CASCADE,
    group_id            UUID NOT NULL REFERENCES class_groups (id) ON DELETE CASCADE,
    user_id             UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    membership_id       UUID REFERENCES college_memberships (id) ON DELETE SET NULL,

    college_reg_number  VARCHAR(50),
    status              VARCHAR(20) NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending', 'approved', 'rejected')),
    decided_by          UUID REFERENCES users (id),
    decided_at          TIMESTAMPTZ,
    decision_note       TEXT,

    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_enroll_req_group ON enrollment_requests (group_id, status, created_at DESC);
CREATE INDEX idx_enroll_req_tenant ON enrollment_requests (tenant_id, status, created_at DESC);
CREATE INDEX idx_enroll_req_user ON enrollment_requests (user_id, created_at DESC);

-- One live (pending/approved) request per college registration number.
CREATE UNIQUE INDEX uq_enroll_req_reg_number
    ON enrollment_requests (tenant_id, college_reg_number)
    WHERE college_reg_number IS NOT NULL AND status <> 'rejected';

CREATE TRIGGER trg_enroll_req_updated_at BEFORE UPDATE ON enrollment_requests
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------------
-- Enrollments (approved student <-> group)
-- ---------------------------------------------------------------------------
CREATE TABLE enrollments (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   UUID NOT NULL REFERENCES colleges (id) ON DELETE CASCADE,
    group_id    UUID NOT NULL REFERENCES class_groups (id) ON DELETE CASCADE,
    user_id     UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    status      VARCHAR(20) NOT NULL DEFAULT 'active'
                CHECK (status IN ('active', 'suspended', 'removed')),
    enrolled_by UUID REFERENCES users (id),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX uq_enrollments_active
    ON enrollments (group_id, user_id) WHERE status = 'active';
CREATE INDEX idx_enrollments_user ON enrollments (user_id, status);
CREATE INDEX idx_enrollments_group ON enrollments (group_id, status);

CREATE TRIGGER trg_enrollments_updated_at BEFORE UPDATE ON enrollments
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
