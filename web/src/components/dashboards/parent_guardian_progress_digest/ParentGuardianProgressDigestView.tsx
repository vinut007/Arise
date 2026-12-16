"use client";

import { useState, useEffect, useCallback } from "react";
import { Users, Shield, Calendar, Award, Folder, Mail, Settings, Info } from "lucide-react";

export default function ParentGuardianProgressDigestView() {
  const [role, setRole] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    fetch("/api/v1/auth/me", { credentials: "include" })
      .then((r) => r.json())
      .then((d) => {
        if (alive) setRole(d.role ?? "");
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  // Mock progress data
  const progressData = [
    {
      studentName: "Aarav Sharma",
      studentId: "SUN-26-0118",
      grade: "BCA II Year",
      attendance: 92,
      attendanceTarget: 75,
      courses: 5,
      passed: 4,
      currentMonth: "Dec 2026",
      lastUpdated: "20 Dec 2026",
    },
    {
      studentName: "Shaurya Sharma",
      studentId: "SUN-26-0104",
      grade: "BCA II Year",
      attendance: 88,
      attendanceTarget: 75,
      courses: 5,
      passed: 5,
      currentMonth: "Dec 2026",
      lastUpdated: "20 Dec 2026",
    },
    {
      studentName: "Ansh Sharma",
      studentId: "SUN-26-0122",
      grade: "BCA II Year",
      attendance: 76,
      attendanceTarget: 75,
      courses: 5,
      passed: 3,
      currentMonth: "Dec 2026",
      lastUpdated: "19 Dec 2026",
    },
  ];

  const attendanceByGrade = useCallback(() => {
    const data = progressData;
    const above = data.filter((p) => p.attendance >= p.attendanceTarget);
    const below = data.filter((p) => p.attendance < p.attendanceTarget);
    return { above, below };
  }, [progressData]);

  if (loading) return <p className="p-gutter-xl text-center">Loading…</p>;

  return (
    <main className="flex-1 p-gutter-xl max-w-[1280px] w-full mx-auto flex flex-col gap-gutter-xl">
      <div className="flex items-center justify-between gap-4 px-4">
        <h1 className="font-title text-title-lg text-light-on-surface">
          Parent &amp; Guardian Progress Digest
        </h1>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-xl items-start">
        <section
          aria-label="Progress overview"
          className="lg:col-span-6 bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 flex flex-col gap-4"
        >
          <h2 className="font-title text-title-lg text-light-on-surface">Progress Overview</h2>
          <div className="grid grid-cols-2 gap-3">
            <div className="p-3 rounded border border-light-outline-variant bg-light-surface-container-low">
              <span className="font-medium text-light-on-surface">Total Students</span>
              <span className="font-large text-light-on-surface">{progressData.length}</span>
            </div>
            <div className="p-3 rounded border border-light-outline-variant bg-light-surface-container-low">
              <span className="font-medium text-light-on-surface">Above Target</span>
              <span className="font-large text-light-on-surface text-success">{attendanceByGrade().above.length}</span>
            </div>
            <div className="p-3 rounded border border-light-outline-variant bg-light-surface-container-low">
              <span className="font-medium text-light-on-surface">Below Target</span>
              <span className="font-large text-light-on-surface text-light-on-surface-variant">{attendanceByGrade().below.length}</span>
            </div>
          </div>

          <div className="mt-4 pt-4 border-t border-light-outline-variant">
            <p className="text-body-sm text-light-on-surface-variant">
              All progress data is confidential and available through the parent portal.
            </p>
          </div>
        </section>

        <section
          aria-label="Detailed progress"
          className="lg:col-span-6 bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 flex flex-col gap-4"
        >
          <h2 className="font-title text-title-lg text-light-on-surface">Student Progress Details</h2>
          {progressData.map((student) => (
            <div
              key={student.studentId}
              className="p-4 rounded border border-light-outline-variant flex items-center justify-between gap-3 hover:bg-light-surface-container-high transition-colors"
            >
              <div className="flex items-center gap-3">
                <span className="font-medium text-light-on-surface">{student.studentName}</span>
                <span className="font-mono text-mono-sm text-light-on-surface-variant">({student.studentId})</span>
              </div>
              <div className="text-right">
                <span className="font-mono text-md text-light-on-surface tabular-nums">
                  {student.attendance}%
                </span> /
                <span className="text-body-sm text-light-on-surface-variant">{student.attendanceTarget}%</span>
              </div>
              <div className="w-24 h-2 rounded bg-success-container overflow-hidden">
                <div
                  className="h-2 bg-light-on-success"
                  style={{
                    width: `${Math.min(100, Math.max(0, (student.attendance / student.attendanceTarget) * 100))}%`,
                  }}
                ></div>
              </div>
              <p className="text-caption text-body-sm text-light-on-surface-variant">
                {student.courses} courses • {student.passed} passed
              </p>
            </div>
          ))}
        </section>
      </div>

      <section
        aria-label="Actions"
        className="lg:col-span-12 bg-light-surface-container-low border border-light-outline-variant rounded-md p-6 flex flex-col gap-4"
      >
        <h2 className="font-title text-title-lg text-light-on-surface">Share Progress</h2>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <button
              className="w-full px-4 py-2 rounded bg-light-primary text-light-on-primary text-label-lg hover:bg-light-primary-container transition-colors"
            >
              Download PDF Report
            </button>
          </div>
          <div>
            <button
              className="w-full px-4 py-2 rounded border border-light-outline-variant text-light-on-surface text-label-lg hover:bg-light-surface-container-high transition-colors"
            >
              Email to Guardian
            </button>
          </div>
        </div>
      </section>
    </main>
  );
}