"use client";

import { useState, useCallback, useEffect } from "react";
import { MapPin, GraduationCap, BarChart3 } from "lucide-react";

export default function StudentCampusPlacementAutoResumeView() {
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

  // Mock placement data
  const placements = [
    {
      id: "1",
      company: "TechCorp Analytics",
      role: "Data Analyst Intern",
      branch: "BCA",
      status: "Selected",
      stipend: "₹ 25,000/month",
      applied: "12 Dec 2026",
    },
    {
      id: "2",
      company: "CodeNest Solutions",
      role: "Junior Developer",
      branch: "B.Tech",
      status: "Interview Scheduled",
      stipend: "₹ 20,000/month",
      applied: "05 Dec 2026",
    },
    {
      id: "3",
      company: "QuantWave Finance",
      role: "Quant Analyst Co-op",
      branch: "MCA",
      status: "Rejected",
      stipend: "₹ 30,000/month",
      applied: "20 Nov 2026",
    },
  ];

  const appliedCount = useCallback(() => {
    const applied = placements.filter((p) => p.status !== "Rejected");
    return applied.length;
  }, [placements]);

  if (loading) return <p className="p-gutter-xl text-center">Loading…</p>;

  return (
    <main className="flex-1 p-gutter-xl max-w-[1280px] w-full mx-auto flex flex-col gap-gutter-xl">
      <div className="flex items-center justify-between gap-4 px-4">
        <h1 className="font-title text-title-lg text-light-on-surface">
          Campus Placement &amp; Auto Resume
        </h1>
        <div className="flex items-center gap-2 bg-light-surface-container-low rounded-pill px-3 py-1">
          <span className="text-label-sm text-light-on-surface-variant">Placements</span>
          <span className="font-medium text-lg text-light-on-surface">{appliedCount()}</span>
          <span className="text-body-xs text-light-on-surface-variant">selected</span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-xl items-start">
        <section
          aria-label="Placement opportunities"
          className="lg:col-span-8 bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 flex flex-col gap-4"
        >
          <h2 className="font-title text-title-lg text-light-on-surface">Available Opportunities</h2>
          <div className="space-y-3">
            {placements.map((placement) => (
              <div key={placement.id} className="space-y-1">
                <div
                  className="p-3 rounded border border-light-outline-variant flex items-center justify-between gap-2 hover:bg-light-surface-container-high transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <span className="material-symbols-outlined text-lg" aria-hidden="true">briefcase</span>
                    <div>
                      <span className="font-medium text-light-on-surface">{placement.company}</span>
                      <span className="text-body-sm text-light-on-surface-variant">{placement.role}</span>
                    </div>
                  </div>
                  <span className="px-2 py-1 rounded bg-success-container text-on-success-container text-label-xs">
                    {placement.status}
                  </span>
                </div>
                <div className="text-body-sm text-light-on-surface-variant">
                  <span>Branch: </span><span className="font-medium">{placement.branch}</span>
                  <span>│</span>
                  <span>Stipend: </span><span className="font-medium">{placement.stipend}</span>
                  <span>│</span>
                  <span>Applied: </span><span className="font-medium">{placement.applied}</span>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section
          aria-label="Auto resume builder"
          className="lg:col-span-4 bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 flex flex-col gap-4"
        >
          <h2 className="font-title text-title-lg text-light-on-surface">Auto Resume Builder</h2>
          <p className="text-body-sm text-light-on-surface-variant">
            Your resume is automatically updated with placement applications and skills.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-label-sm text-light-on-surface">Courses</label>
              <select
                className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1 font-body text-body-sm text-light-on-surface focus:border-primary"
              >
                <option value="BCA">BCA</option>
                <option value="B.Tech">B.Tech</option>
                <option value="MCA">MCA</option>
              </select>
            </div>
            <div>
              <label className="text-label-sm text-light-on-surface">Target Roles</label>
              <select
                className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-2 py-1 font-body text-body-sm text-light-on-surface focus:border-primary"
              >
                <option value="Developer">Developer</option>
                <option value="Analyst">Analyst</option>
                <option value="Designer">Designer</option>
              </select>
            </div>
          </div>
          <button
            className="w-full px-4 py-2 rounded bg-light-primary text-light-on-primary text-label-lg hover:bg-light-primary-container transition-colors"
          >
            Build Resume
          </button>
        </section>
      </div>
    </main>
  );
}