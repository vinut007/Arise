"use client";

import { useState, useCallback, useEffect } from "react";
import { CalendarDays, ShieldCheck } from "lucide-react";

export default function TeacherAttendanceRollCallLeaveApprovalsView() {
  const [role, setRole] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/v1/auth/me", { credentials: "include" })
      .then((r) => r.json())
      .then((d) => setRole(d.role ?? ""))
      .then(() => setLoading(false));
  }, []);

  if (loading) return <p className="p-gutter-xl text-center">Loading…</p>;

  return (
    <main className="flex-1 p-gutter-md sm:p-gutter-xl max-w-[1280px] w-full mx-auto flex flex-col gap-gutter-xl">
      <div className="flex items-center justify-between gap-4 px-4">
        <h1 className="font-title text-title-lg text-light-on-surface">Attendance Roll Call & Leave Approvals</h1>
        <button className="px-4 py-2 rounded bg-light-primary text-light-on-primary">
          Save Roll Call
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-xl items-start">
        <section
          aria-label="Daily roll call"
          className="lg:col-span-7 bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 flex flex-col gap-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-light-outline-variant pb-4">
            <div>
              <h2 className="font-title text-title-lg text-light-on-surface">1-Tap Class Roll Call</h2>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Tap P / A / L or open QR check-in for students.
              </p>
            </div>
            <div>
              <button className="px-3 py-1 rounded border border-light-outline-variant bg-light-surface-container-low text-label-md">
                QR Check-in
              </button>
              <button className="px-3 py-1 rounded bg-light-primary text-light-on-primary text-label-md">
                Save Roll Call
              </button>
            </div>
          </div>

          <div className="divide-y divide-light-outline-variant">
            <div className="py-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="text-label-lg text-light-on-surface">Aarav Mehta  SUN-26-0118</span>
                <span className="text-body-sm text-light-on-surface-variant">Overall: 90.0%  Eligible</span>
              </div>
              <div className="inline-flex gap-2">
                <button className="px-2 py-1 rounded bg-success-container text-on-success-container text-label-md">Present</button>
                <button className="px-2 py-1 rounded border border-light-outline-variant text-light-on-surface-variant text-label-md">Absent</button>
              </div>
            </div>

            <div className="py-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="text-label-lg text-light-on-surface">Ananya Sharma  SUN-26-0104</span>
                <span className="text-body-sm text-light-on-surface-variant">Overall: 92.5%  Eligible</span>
              </div>
              <div className="inline-flex gap-2">
                <button className="px-2 py-1 rounded bg-success-container text-on-success-container text-label-md">Present</button>
                <button className="px-2 py-1 rounded border border-light-outline-variant text-light-on-surface-variant text-label-md">Absent</button>
              </div>
            </div>

            <div className="py-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="text-label-lg text-light-on-surface" style={{ color: "var(--warning)" }}>Rohan Kulkarni  SUN-26-0109</span>
                <span className="text-body-sm text-light-on-surface-variant">Overall: 73.7%  Watchlist</span>
              </div>
              <div className="inline-flex gap-2">
                <button className="px-2 py-1 rounded border border-light-outline-variant bg-light-surface-container-low text-light-on-surface-variant text-label-md">Present</button>
                <button className="px-2 py-1 rounded bg-light-error-container text-light-on-error-container text-label-md">Absent</button>
              </div>
            </div>

            <div className="py-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="text-label-lg text-light-on-surface">Priya Nair  SUN-26-0122</span>
                <span className="text-body-sm text-light-on-surface-variant">Overall: 86.0%  Eligible</span>
              </div>
              <div className="inline-flex gap-2">
                <button className="px-2 py-1 rounded bg-success-container text-on-success-container text-label-md">Present</button>
                <button className="px-2 py-1 rounded border border-light-outline-variant text-light-on-surface-variant text-label-md">Absent</button>
              </div>
            </div>
          </div>
        </section>

        <section
          aria-label="Student leave approvals"
          className="lg:col-span-5 bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 flex flex-col gap-6"
        >
          <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
            <h2 className="font-title text-title-lg text-light-on-surface">Leave Approval Queue</h2>
            <span className="px-2 py-1 rounded bg-warning-container text-on-warning-container text-label-md tabular-nums">2 Pending</span>
          </div>

          <div className="flex flex-col gap-4">
            <article className="p-4 rounded-md bg-light-surface-container-low border border-light-outline-variant flex flex-col gap-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-label-lg text-light-on-surface">Aarav Mehta  Event Duty</span>
                <span className="text-mono text-mono-sm text-light-on-surface-variant">12 Dec</span>
              </div>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Represented Sunrise College at Inter-College Tech Symposium (DBMS).
              </p>
              <div className="flex items-center justify-end gap-2">
                <button className="px-2 py-1 rounded border border-light-outline-variant text-label-md text-light-on-surface">Reject</button>
                <button className="px-2 py-1 rounded bg-light-primary text-light-on-primary text-label-md">Approve Leave</button>
              </div>
            </article>

            <article className="p-4 rounded-md bg-light-surface-container-low border border-light-outline-variant flex flex-col gap-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-label-lg text-light-on-surface">Rohan Kulkarni  Medical</span>
                <span className="text-mono text-mono-sm text-light-on-surface-variant">10–11 Dec</span>
              </div>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Doctor note attached for viral fever (2 lectures missed).
              </p>
              <div className="flex items-center justify-end gap-2">
                <button className="px-2 py-1 rounded border border-light-outline-variant text-label-md text-light-on-surface">Reject</button>
                <button className="px-2 py-1 rounded bg-light-primary text-light-on-primary text-label-md">Approve Leave</button>
              </div>
            </article>
          </div>
        </section>
      </div>
    </main>
  );
}