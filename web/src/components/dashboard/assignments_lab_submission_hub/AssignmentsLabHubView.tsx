"use client";

import { useState, useEffect } from "react";
import { Upload } from "lucide-react";

export default function AssignmentsLabHubView() {
  const [role, setRole] = useState("");
  const [loading, setLoading] = useState(true);
  const [assignments, setAssignments] = useState([]);
  const [assignmentsLoadError, setAssignmentsLoadError] = useState("");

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

  if (loading) return <p className="p-gutter-xl text-center">Loading…</p>;

  return (
    <main className="flex-1 p-gutter-md sm:p-gutter-xl max-w-[1280px] w-full mx-auto flex flex-col gap-gutter-xl">
      <div className="flex items-center justify-between gap-4 px-4">
        <h1 className="font-title text-title-lg text-light-on-surface">Assignments & Labs</h1>
        <button className="px-4 py-2 rounded bg-light-primary text-light-on-primary">
          Submit Assignment
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-xl items-start">
        <section aria-label="Assignment briefs" className="lg:col-span-7 flex flex-col gap-4">
          <article className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <span className="px-2 py-1 rounded bg-warning-container text-on-warning-container text-label-md">Due 16 Dec 11:59 PM</span>
              <h2 className="font-title text-title-lg text-light-on-surface">OS Lab 4 — Banker&apos;s Algorithm Simulation</h2>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Prof. Kavita Rao — Submit C/C++ source or PDF lab report
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-title-md text-light-primary" aria-hidden="true">code</span>
              <div>
                <span id="uploaded-lab-name" className="text-label-md text-light-on-surface truncate">bankers_algo_aarav.cpp</span>
                <span className="text-mono text-mono-sm text-light-on-surface-variant">Ready to submit 14 KB</span>
              </div>
            </div>
            <label htmlFor="lab-file" className="cursor-pointer">
              <span>Choose File</span>
              <input
                id="lab-file"
                type="file"
                className="sr-only"
                onChange={(e) => {
                  if (e.target?.files?.[0]) {
                    document.getElementById("uploaded-lab-name")!.textContent = e.target.files[0].name;
                  }
                }}
              />
            </label>
            <div className="flex items-center gap-4">
              <span className="text-body-sm text-light-on-surface-variant">
                Rubric: 10 pts Safety Check  10 pts Edge Cases
              </span>
              <button
                onClick={() => {
                  document.getElementById("assign-toast-msg")!.textContent =
                    "Submitted bankers_algo_aarav.cpp — similarity check queued.";
                  document.getElementById("assign-toast")!.hidden = false;
                }}
                className="px-4 py-2 rounded bg-light-primary text-light-on-primary"
              >
                Submit Assignment
              </button>
            </div>
          </article>

          <article className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <span className="px-2 py-1 rounded bg-success-container text-on-success-container text-label-md">Graded</span>
              <h3 className="font-title text-title-md text-light-on-surface">DBMS Lab 3 — ER Diagram &amp; SQL Joins</h3>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Prof. Arjun Nair: &ldquo;Clean 3NF normalization and indexed foreign keys.&rdquo;
              </p>
            </div>
            <span className="font-mono text-headline-md text-success tabular-nums">18 / 20</span>
          </article>
        </section>

        <section aria-label="Teacher brief composer" className="lg:col-span-5 bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 flex flex-col gap-6">
          <h2 className="font-title text-title-lg text-light-on-surface">Teacher Quick Brief</h2>
          <p className="font-body text-body-sm text-light-on-surface-variant">
            Publish a new lab or project deadline to BCA-II-A with automatic similarity check.
          </p>
          <div className="flex flex-col gap-3">
            <input
              id="brief-title"
              type="text"
              value="OS Lab 5 — Page Replacement FIFO vs LRU"
              className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-body text-body-sm text-light-on-surface focus:border-primary"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                id="brief-due"
                type="text"
                value="22 Dec 2026"
                className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-body text-body-sm text-light-on-surface focus:border-primary"
              />
              <input
                id="brief-marks"
                type="number"
                value="20"
                className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-mono text-mono-md text-light-on-surface tabular-nums focus"
              />
            </div>
            <button
              className="w-full px-4 py-2 rounded border border-light-outline-variant bg-light-surface-container-low text-light-on-surface text-label-lg hover:bg-light-surface-container-high transition-colors"
            >
              Publish Brief to Class
            </button>
          </div>
        </section>
      </div>
    </main>
  );
}