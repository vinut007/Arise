"use client";

import { useState, useCallback, useEffect } from "react";
import { ShieldCheck, Users, Building2, BarChart3, Award, CalendarDays } from "lucide-react";

export default function PlatformFeaturesRoleCapabilitiesView() {
  const [role, setRole] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/v1/auth/me", { credentials: "include" })
      .then((r) => r.json())
      .then((d) => setRole(d.role ?? ""))
      .then(() => setLoading(false));
  }, []);

  if (loading) return <p className="p-gutter-xl text-center">Loading…</p>;

  const roleCapabilities = {
    teacher: {
      canCreateAssignments: true,
      canGradeAssignments: true,
      canTakeAttendance: true,
      canReEvaluation: true,
      canViewVault: true,
      canViewStudents: false,
      canViewGrades: true,
    },
    student: {
      canCreateAssignments: false,
      canGradeAssignments: false,
      canTakeAttendance: false,
      canReEvaluation: false,
      canViewVault: false,
      canViewStudents: false,
      canViewGrades: true,
    },
    college_admin: {
      canCreateAssignments: true,
      canGradeAssignments: true,
      canTakeAttendance: true,
      canReEvaluation: true,
      canViewVault: true,
      canViewStudents: true,
      canViewGrades: true,
    },
    super_admin: {
      canCreateAssignments: true,
      canGradeAssignments: true,
      canTakeAttendance: true,
      canReEvaluation: true,
      canViewVault: true,
      canViewStudents: true,
      canViewGrades: true,
      canManageUsers: true,
      canManageTenants: true,
    },
  };

  return (
    <main className="flex-1 p-gutter-xl max-w-[1280px] w-full mx-auto flex flex-col gap-gutter-xl">
      <div className="flex items-center justify-between gap-4 px-4">
        <h1 className="font-title text-title-lg text-light-on-surface">Platform Features &amp; Role Capabilities</h1>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-xl items-start">
        <section
          aria-label="Role capabilities"
          className="lg:col-span-8 bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 flex flex-col gap-4"
        >
          <h2 className="font-title text-title-lg text-light-on-surface">Role-Based Features</h2>
          <div className="space-y-3">
            <div className="p-3 rounded border border-light-outline-variant bg-light-surface-container-low">
              <span className="font-medium text-light-on-surface">Teacher</span>
              <ul className="list-disc text-light-on-surface-pl-2 space-y-1">
                <li>Create &amp; manage assignments</li>
                <li>Grade assignments and provide feedback</li>
                <li>Take class attendance</li>
                <li>Process re-evaluation requests</li>
                <li>Access paper vault</li>
                <li>Cannot view student personal data</li>
                <li>View course grades</li>
              </ul>
            </div>

            <div className="p-3 rounded border border-light-outline-variant bg-light-surface-container-low">
              <span className="font-medium text-light-on-surface">Student</span>
              <ul className="list-disc text-light-on-surface-pl-2 space-y-1">
                <li>View course grades</li>
                <li>Submit assignments</li>
                <li>View attendance records</li>
                <li>Apply for re-evaluation</li>
                <li>Cannot grade or manage courses</li>
              </ul>
            </div>

            <div className="p-3 rounded border border-light-outline-variant bg-light-surface-container-low">
              <span className="font-medium text-light-on-surface">College Admin</span>
              <ul className="list-disc text-light-on-surface-pl-2 space-y-1">
                <li>All teacher capabilities</li>
                <li>View and manage all student records</li>
                <li>Manage course assignments</li>
                <li>Approve re-evaluation requests</li>
                <li>Access paper vault</li>
              </ul>
            </div>

            <div className="p-3 rounded border border-light-outline-variant bg-light-surface-container-low">
              <span className="font-medium text-light-on-surface">Super Admin</span>
              <ul className="list-disc text-light-on-surface-pl-2 space-y-1">
                <li>All capabilities across all roles</li>
                <li>Manage user accounts</li>
                <li>Manage institution tenants</li>
                <li>Platform-wide settings</li>
                <li>System configuration</li>
              </ul>
            </div>
          </div>
        </section>

        <section
          aria-label="Feature overview"
          className="lg:col-span-4 bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 flex flex-col gap-4"
        >
          <h2 className="font-title text-title-lg text-light-on-surface">Feature Availability by Role</h2>
          <div className="grid grid-cols-2 gap-3">
            <div className="p-3 rounded bg-light-surface-container-low">
              <span className="font-medium text-light-on-surface">Assignments</span>
              <div className="mt-1 text-xs">
                <span className="text-light-on-surface-variant teacher">Teacher: ✓</span>
                <span className="text-light-on-surface-variant student">Student: ✗</span>
                <span className="text-light-on-surface-variant college_admin">College Admin: ✓</span>
                <span className="text-light-on-surface-variant super_admin">Super Admin: ✓</span>
              </div>
            </div>
            <div className="p-3 rounded bg-light-surface-container-low">
              <span className="font-medium text-light-on-surface">Attendance</span>
              <div className="mt-1 text-xs">
                <span className="text-light-on-surface-variant teacher">Teacher: ✓</span>
                <span className="text-light-on-surface-variant student">Student: ✗</span>
                <span className="text-light-on-surface-variant college_admin">College Admin: ✓</span>
                <span className="text-light-on-surface-variant super_admin">Super Admin: ✓</span>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 mt-3">
            <div className="p-3 rounded bg-light-surface-container-low">
              <span className="font-medium text-light-on-surface">Re-evaluation</span>
              <div className="mt-1 text-xs">
                <span className="text-light-on-surface-variant teacher">Teacher: ✓</span>
                <span className="text-light-on-surface-variant student">Student: ✗</span>
              </div>
            </div>
            <div className="p-3 rounded bg-light-surface-container-low">
              <span className="font-medium text-light-on-surface">Paper Vault</span>
              <div className="mt-1 text-xs">
                <span className="text-light-on-surface-variant teacher">Teacher: ✓</span>
                <span className="text-light-on-surface-variant student">Student: ✗</span>
              </div>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}