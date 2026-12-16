"use client";

import { useState, useEffect, useCallback } from "react";
import { Calendar, ShieldCheck, Users, Folder, CheckCircle2, Clock, MessageCircle } from "lucide-react";

export default function LiveOralViva1On1QueueView() {
  const [role, setRole] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/v1/auth/me", { credentials: "include" })
      .then((r) => r.json())
      .then((d) => setRole(d.role ?? ""))
      .then(() => setLoading(false));
  }, []);

  if (loading) return <p className="p-gutter-xl text-center">Loading…</p>;

  // Mock viva queue data
  const vivaQueue = [
    {
      id: "1",
      studentName: "Aarav Sharma",
      studentId: "SUN-26-0118",
      course: "OS Mid-Term",
      vivaDate: "22 Dec 2026",
      vivaTime: "10:00 AM",
      panel: ["Prof. Kavita Rao", "Prof. Arjun Nair"],
      status: "pending",
      duration: "20 min",
    },
    {
      id: "2",
      studentName: "Rohan Kulkarni",
      studentId: "SUN-26-0109",
      course: "DBMS Exam",
      vivaDate: "23 Dec 2026",
      vivaTime: "2:00 PM",
      panel: ["Prof. Meera Iyer"],
      status: "pending",
      duration: "15 min",
    },
    {
      id: "3",
      studentName: "Ananya Sharma",
      studentId: "SUN-26-0104",
      course: "Data Structures",
      vivaDate: "23 Dec 2026",
      vivaTime: "3:30 PM",
      panel: ["Prof. Kavita Rao", "Prof. Meera Iyer"],
      status: "in-progress",
      duration: "25 min",
    },
  ];

  const completedCount = vivaQueue.filter((v) => v.status === "completed").length;
  const startedCount = vivaQueue.filter((v) => v.status === "in-progress").length;

  return (
    <main className="flex-1 p-gutter-xl max-w-[1280px] w-full mx-auto flex flex-col gap-gutter-xl">
      <div className="flex items-center justify-between gap-4 px-4">
        <h1 className="font-title text-title-lg text-light-on-surface">
          Oral Viva &amp; 1-on-1 Queue
        </h1>
        <div className="flex items-center gap-4">
          <span className="text-label-sm text-light-on-surface-variant">Pending</span>
          <span className="font-medium text-lg text-light-on-surface">{ vivaQueue.filter((v) => v.status === "pending").length }</span>
          <span className="text-body-xs text-light-on-surface-variant">upcoming</span>
          <span className="text-label-sm text-light-on-surface-variant">In-progress</span>
          <span className="font-medium text-lg text-light-on-surface">{startedCount}</span>
          <span className="text-body-xs text-light-on-surface-variant">current</span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-xl items-start">
        <section
          aria-label="Viva queue"
          className="lg:col-span-8 bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 flex flex-col gap-4"
        >
          <h2 className="font-title text-title-lg text-light-on-surface">Upcoming Vivas</h2>
          <div className="space-y-3">
            { vivaQueue.map((viva) => (
              <div
                key={ viva.id }
                className="p-4 rounded border border-light-outline-variant flex items-start justify-between gap-3 hover:bg-light-surface-container-high transition-colors"
              >
                <div className="flex flex-col gap-2">
                  <h3 className="font-title text-title-sm text-light-on-surface">{ viva.studentName } ({ viva.studentId })</h3>
                  <p className="text-body-sm text-light-on-surface-variant">
                    { viva.course } • { viva.vivaDate } at { viva.vivaTime }
                  </p>
                  <p className="text-caption text-body-sm text-light-on-surface-variant">
                    Panel: { viva.panel.join(", ") } • { viva.duration }
                  </p>
                </div>
                <span
                  className={`px-2 py-1 rounded text-xs ${ viva.status === "pending" ? "bg-light-primary text-light-on-primary" : viva.status === "in-progress" ? "bg-warning-container text-on-warning-container" : "bg-success-container text-on-success-container" }`}
                >
                  { viva.status }
                </span>
              </div>
            ))}
          </div>
        </section>

        <section
          aria-label="Viva stats"
          className="lg:col-span-4 bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 flex flex-col gap-4"
        >
          <h2 className="font-title text-title-lg text-light-on-surface">Viva Statistics</h2>
          <div className="grid grid-cols-2 gap-3">
            <div className="p-3 rounded border border-light-outline-variant bg-light-surface-container-low">
              <span className="font-medium text-light-on-surface">Total Vivas</span>
              <span className="font-large text-light-on-surface">{ vivaQueue.length }</span>
            </div>
            <div className="p-3 rounded border border-light-outline-variant bg-light-surface-container-low">
              <span className="font-medium text-light-on-surface">Completed</span>
              <span className="font-large text-light-on-surface text-success">{ completedCount }</span>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 mt-3">
            <div className="p-3 rounded border border-light-outline-variant bg-light-surface-container-low">
              <span className="font-medium text-light-on-surface">Pending</span>
              <span className="font-large text-light-on-surface text-light-on-surface-variant">{ vivaQueue.filter((v) => v.status === "pending").length }</span>
            </div>
            <div className="p-3 rounded border border-light-outline-variant bg-light-surface-container-low">
              <span className="font-medium text-light-on-surface">In-progress</span>
              <span className="font-large text-light-on-surface text-light-on-surface-variant">{ startedCount }</span>
            </div>
          </div>
          <div className="mt-3 pt-3 border-t border-light-outline-variant">
            <p className="text-caption text-body-sm text-light-on-surface-variant">
              Vivas conducted via secure video conference with panel evaluation.
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}