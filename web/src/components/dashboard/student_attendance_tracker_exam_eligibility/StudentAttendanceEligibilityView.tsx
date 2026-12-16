"use client";

import { useState, useEffect } from "react";
import { CalendarDays } from "lucide-react";

export default function StudentAttendanceEligibilityView() {
  const [role, setRole] = useState("");
  const [loading, setLoading] = useState(true);
  const [attendanceData, setAttendanceData] = useState(null);
  const [attendanceLoadError, setAttendanceLoadError] = useState("");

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

  useEffect(() => {
    let alive = true;
    fetch("/api/v1/attendance/summary", { credentials: "include" })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((data) => {
        if (alive) setAttendanceData(data);
        if (alive) setAttendanceLoadError("");
      })
      .catch((e) => {
        if (alive) setAttendanceLoadError("Could not load attendance. Please retry.");
        console.error(e);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  if (loading) return <p className="p-gutter-xl text-center">Loading…</p>;

  return (
    <main className="flex-1 p-gutter-md sm:p-gutter-xl max-w-[1280px] w-full mx-auto flex flex-col gap-gutter-xl">
      <div className="flex items-center justify-between gap-4 px-4">
        <h1 className="font-title text-title-lg text-light-on-surface">Attendance & Eligibility</h1>
        <span className="px-3 py-1 rounded bg-success-container text-on-success-container text-label-md">
          Hall Ticket Eligible
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-xl items-start">
        <section aria-label="Overall attendance status" className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="text-label-md text-light-on-surface-variant">Cumulative Semester Attendance</span>
            <span className="font-display text-display-lg text-light-on-surface tabular-nums">84.2%</span>
            <span className="font-body text-body-sm text-success">9.2% above 75% minimum</span>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <div>
              <span className="text-label-md text-light-on-surface-variant">Classes Attended</span>
              <span className="font-title text-title-md text-light-on-surface tabular-nums">128 / 152</span>
            </div>
            <div>
              <span className="px-2 py-1 rounded bg-warning-container text-on-warning-container text-label-md">Watchlist Subject</span>
              <span className="font-title text-title-md tabular-nums">DBMS 73.7%</span>
            </div>
          </div>
        </section>

        <section aria-label="Subject-wise attendance" className="lg:col-span-7 bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 flex flex-col gap-6">
          <h2 className="font-title text-title-lg text-light-on-surface">Subject-Wise Attendance</h2>
          <span className="text-label-md text-light-on-surface-variant">Min Required: 75%</span>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-light-outline-variant text-light-on-surface-variant">
                  <th className="py-2 pr-4 text-label-md">Subject</th>
                  <th className="py-2 px-4 text-label-md">Attended</th>
                  <th className="py-2 px-4 text-label-md">Percentage</th>
                  <th className="py-2 pl-4 text-right text-label-md">Eligibility</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant">
                <tr>
                  <td className="py-3 pr-4">
                    <div className="flex flex-col">
                      <span className="text-label-lg text-light-on-surface">Operating Systems</span>
                      <span className="text-body-sm text-light-on-surface-variant">Prof. Kavita Rao</span>
                    </div>
                  </td>
                  <td className="py-3 px-4 font-mono text-mono-md text-light-on-surface tabular-nums">36 / 40</td>
                  <td className="py-3 px-4 font-mono text-mono-md text-light-on-surface tabular-nums">90.0%</td>
                  <td className="py-3 pl-4 text-right">
                    <span className="px-2 py-1 rounded bg-success-container text-on-success-container text-label-md">Eligible</span>
                  </td>
                </tr>
                <tr>
                  <td className="py-3 pr-4">
                    <div className="flex flex-col">
                      <span className="text-label-lg text-light-on-surface">Data Structures</span>
                      <span className="text-body-sm text-light-on-surface-variant">Prof. Kavita Rao</span>
                    </div>
                  </td>
                  <td className="py-3 px-4 font-mono text-mono-md text-light-on-surface tabular-nums">34 / 38</td>
                  <td className="py-3 px-4 font-mono text-mono-md text-light-on-surface tabular-nums">89.5%</td>
                  <td className="py-3 pl-4 text-right">
                    <span className="px-2 py-1 rounded bg-success-container text-on-success-container text-label-md">Eligible</span>
                  </td>
                </tr>
                <tr>
                  <td className="py-3 pr-4">
                    <div className="flex flex-col">
                      <span className="text-label-lg text-light-on-surface">Database Systems (DBMS)</span>
                      <span className="text-body-sm text-light-on-surface-variant">Prof. Arjun Nair Need 2 more</span>
                    </div>
                  </td>
                  <td className="py-3 px-4 font-mono text-mono-md text-light-on-surface tabular-nums warning">28 / 38</td>
                  <td className="py-3 px-4 font-mono text-mono-md text-light-on-surface tabular-nums">73.7%</td>
                  <td className="py-3 pl-4 text-right">
                    <span className="px-2 py-1 rounded bg-warning-container text-on-warning-container text-label-md">Borderline</span>
                  </td>
                </tr>
                <tr>
                  <td className="py-3 pr-4">
                    <div className="flex flex-col">
                      <span className="text-label-lg text-light-on-surface">Computer Networks</span>
                      <span className="text-body-sm text-light-on-surface-variant">Prof. Meera Iyer</span>
                    </div>
                  </td>
                  <td className="py-3 px-4 font-mono text-mono-md text-light-on-surface tabular-nums">30 / 36</td>
                  <td className="py-3 px-4 font-mono text-mono-md text-light-on-surface tabular-nums">83.3%</td>
                  <td className="py-3 pl-4 text-right">
                    <span className="px-2 py-1 rounded bg-success-container text-on-success-container text-label-md">Eligible</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section aria-label="Digital leave request" className="lg:col-span-5 bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 flex flex-col gap-6">
          <h2 className="font-title text-title-lg text-light-on-surface">Submit Leave Request</h2>
          <p className="font-body text-body-sm text-light-on-surface-variant">
            Approved medical or college event-duty leaves count toward your 75% threshold.
          </p>
          <div className="flex flex-col gap-3">
            <label htmlFor="leave-type" className="text-label-lg text-light-on-surface">Leave Type</label>
            <select
              id="leave-type"
              className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-body text-body-sm text-light-on-surface focus:border-primary focus:outline-none"
            >
              <option value="Medical Leave">Medical Leave (Doctor Note)</option>
              <option value="Event Duty">College Event / Hackathon Duty</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="leave-subject" className="text-label-lg text-light-on-surface">Subject</label>
              <select
                id="leave-subject"
                className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-body text-body-sm text-light-on-surface focus:border-primary focus:outline-none"
              >
                <option value="DBMS">DBMS</option>
                <option value="All Classes">All Classes</option>
                <option value="Operating Systems">Operating Systems</option>
              </select>
            </div>
            <div>
              <label htmlFor="leave-dates" className="text-label-lg text-light-on-surface">Date(s)</label>
              <input
                id="leave-dates"
                type="text"
                value="12 Dec 2026"
                className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-body text-body-sm text-light-on-surface focus:border-primary focus:outline-none"
              />
            </div>
          </div>
          <div className="flex gap-3">
            <textarea
              id="leave-reason"
              rows={2}
              className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-body text-body-sm text-light-on-surface focus:border-primary focus:outline-none"
            />
            <button
              onClick={() => {
                document.getElementById("att-toast-msg")!.textContent =
                  "Medical Leave request for DBMS sent to faculty.";
                document.getElementById("att-toast")!.hidden = false;
              }}
              className="px-4 py-2 rounded bg-light-primary text-light-on-primary text-label-lg hover:bg-light-primary-container transition-colors"
            >
              Send for Teacher Approval
            </button>
          </div>
          <div className="pt-3 border-t border-light-outline-variant">
            <span className="text-label-md text-light-on-surface-variant">Recent Requests</span>
            <div id="leave-history" className="flex flex-col gap-2">
              <div className="p-2 rounded bg-light-surface-container-low flex items-center justify-between">
                <div className="flex flex-col">
                  <span className="text-label-md text-light-on-surface">Medical Leave 04 Dec</span>
                  <span className="text-body-sm text-light-on-surface-variant">Operating Systems</span>
                </div>
                <span className="px-2 py-1 rounded bg-success-container text-on-success-container text-label-md">Approved</span>
              </div>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}