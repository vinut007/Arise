"use client";

import { useState, useEffect, useCallback } from "react";
import { Camera, ShieldCheck, Users, CheckCircle2, Mic, Settings, Info } from "lucide-react";

export default function StudentGroupReadFrontCameraView() {
  const [role, setRole] = useState("");
  const [loading, setLoading] = useState(true);
  const [isActive, setIsActive] = useState(false);
  const [studentCount, setStudentCount] = useState(0);
  const [avgEngagement, setAvgEngagement] = useState(0);

  useEffect(() => {
    fetch("/api/v1/auth/me", { credentials: "include" })
      .then((r) => r.json())
      .then((d) => setRole(d.role ?? ""))
      .then(() => setLoading(false));
  }, []);

  if (loading) return <p className="p-gutter-xl text-center">Loading…</p>;

  const cameraLabel = isActive ? "Active" : "Inactive";
  const cameraStatus = isActive ? "Students visible to teacher" : "Camera disabled";

  return (
    <main className="flex-1 p-gutter-xl max-w-[1280px] w-full mx-auto flex flex-col gap-gutter-xl">
      <div className="flex items-center justify-between gap-4 px-4">
        <h1 className="font-title text-title-lg text-light-on-surface">
          Group Read &amp; Front Camera
        </h1>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-xl items-start">
        <section
          aria-label="Camera status"
          className="lg:col-span-6 bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 flex flex-col gap-4"
        >
          <h2 className="font-title text-title-lg text-light-on-surface">Front Camera Status</h2>
          <div className="flex items-center gap-4">
            <span className="material-symbols-outlined text-3xl" aria-hidden="true">
              {isActive ? "camera" : "camera-off"}
            </span>
            <div>
              <span className="font-title text-title-md text-light-on-surface">Camera {cameraLabel}</span>
              <span className="text-body-sm text-light-on-surface-variant">
                {cameraStatus}
              </span>
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-light-outline-variant">
            <p className="text-body-sm text-light-on-surface-variant">
              Front camera allows teacher to monitor student engagement during group activities. All feeds are encrypted and accessed only within the classroom session.
            </p>
          </div>
        </section>

        <section
          aria-label="Group engagement"
          className="lg:col-span-6 bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 flex flex-col gap-4"
        >
          <h2 className="font-title text-title-lg text-light-on-surface">Group Engagement</h2>
          <div className="grid grid-cols-2 gap-3">
            <div className="p-3 rounded border border-light-outline-variant bg-light-surface-container-low">
              <span className="font-medium text-light-on-surface">Students Online</span>
              <span className="font-large text-light-on-session">{studentCount}</span>
            </div>
            <div className="p-3 rounded border border-light-outline-variant bg-light-surface-container-low">
              <span className="font-medium text-light-on-surface">Avg. Engagement</span>
              <span className="font-large text-light-on-session text-success">
                {Math.round(avgEngagement)}%
              </span>
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-light-outline-variant space-y-2">
            <p className="text-caption text-body-sm text-light-on-surface-variant">
              Engagement tracked via active participation indicators.
            </p>
            <button
              onClick={() => setIsActive((a) => !a)}
              className="w-full px-4 py-2 rounded bg-light-primary text-light-on-primary text-label-lg hover:bg-light-primary-container transition-colors"
              disabled={isActive}
            >
              {isActive ? "Disable Camera" : "Enable Camera"}
            </button>
          </div>
        </section>
      </div>

      <section
        aria-label="Class insights"
        className="lg:col-span-12 bg-light-surface-container-low border border-light-outline-variant rounded-md p-6 flex flex-col gap-4"
      >
        <h2 className="font-title text-title-lg text-light-on-surface">Class Insights</h2>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <span className="text-label-sm text-light-on-surface">Session Duration</span>
            <div className="mt-2">
              <span className="font-medium text-light-on-surface">Current:</span> 18 min
              <span className="text-body-sm text-light-on-surface-variant">/ 45 min session</span>
            </div>
            <div className="mt-2">
              <span className="font-medium text-light-on-surface">Avg. per week:</span> 3.5 hrs
              <span className="text-body-sm text-light-on-surface-variant">/ 20 hr weekly goal</span>
            </div>
          </div>
          <div>
            <span className="text-label-sm text-light-on-surface">Participation</span>
            <div className="mt-2">
              <span className="font-medium text-light-on-surface">Active this week:</span> 28 / 30 students
              <span className="text-body-sm text-light-on-surface-variant">93% participation</span>
            </div>
            <div className="mt-2">
              <span className="font-medium text-light-on-surface">Questions asked:</span> 156 this week
              <span className="text-body-sm text-light-on-surface-variant">/ 200 goal</span>
            </div>
          </div>
        </div>
        <div className="mt-4 pt-3 border-t border-light-outline-variant">
          <p className="text-body-sm text-light-on-surface-variant">
            Data is stored locally and anonymized. Students may opt-out of camera monitoring in settings.
          </p>
        </div>
      </section>
    </main>
  );
}