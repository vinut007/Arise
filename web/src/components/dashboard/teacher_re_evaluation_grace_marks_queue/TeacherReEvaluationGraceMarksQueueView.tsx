"use client";

import { useCallback, useEffect, useState } from "react";
import { ShieldCheck, Folders } from "lucide-react";

type Appeal = {
  id: string;
  exam_title: string | null;
  subject: string | null;
  original_marks: number;
  awarded_marks: number | null;
  justification: string | null;
  feedback: string | null;
  status: string;
  student_name: string | null;
  student_id: string;
  created_at: string;
};

export default function TeacherReEvaluationGraceMarksQueueView() {
  const [role, setRole] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [appeals, setAppeals] = useState<Appeal[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [newScore, setNewScore] = useState("8");
  const [decisionNote, setDecisionNote] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  const [resolving, setResolving] = useState(false);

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

  const loadAppeals = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/reevaluation", { credentials: "include" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setAppeals(data.items ?? []);
      setLoadError("");
    } catch {
      setLoadError("Could not load the appeals queue. Please retry.");
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => void loadAppeals(), 0);
    return () => window.clearTimeout(t);
  }, [loadAppeals]);

  const canResolve = role === "teacher" || role === "college_admin";
  const selected =
    appeals.find((a) => a.id === selectedId) ?? appeals[0] ?? null;

  const resolveAppeal = useCallback(
    async (approved: boolean) => {
      if (!selected || resolving) return;
      const score = Number(newScore);
      if (approved && (!Number.isFinite(score) || score < 0)) {
        setToast("Enter a valid adjusted score before approving.");
        return;
      }
      setResolving(true);
      try {
        const res = await fetch(`/api/v1/reevaluation/${selected.id}/resolve`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            decision: approved ? "approved" : "rejected",
            awarded_marks: approved ? score : null,
            feedback: decisionNote,
          }),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => null);
          throw new Error(err?.error ?? `HTTP ${res.status}`);
        }
        setToast(
          approved
            ? `Approved score update (${score} marks) and notified student.`
            : "Kept original marks and closed re-evaluation request.",
        );
        setDecisionNote("");
        await loadAppeals();
      } catch (e) {
        setToast(e instanceof Error ? e.message : "Could not resolve this appeal.");
      } finally {
        setResolving(false);
      }
    },
    [selected, resolving, newScore, decisionNote, loadAppeals],
  );

  const pending = appeals.filter((a) => a.status === "pending");

  if (loading) return <p className="p-gutter-xl text-center">Loading…</p>;

  return (
    <main className="flex-1 p-gutter-md sm:p-gutter-xl max-w-[1280px] w-full mx-auto flex flex-col gap-gutter-xl">
      <div className="flex items-center justify-between gap-4 px-4">
        <h1 className="font-title text-title-lg text-light-on-surface">Re-evaluation &amp; Grace Marks</h1>
      </div>

      {toast && (
        <div
          role="status"
          className="mx-4 px-4 py-3 rounded border border-light-primary bg-light-secondary-container/40 text-body-sm text-light-on-surface"
        >
          {toast}
          <button
            onClick={() => setToast(null)}
            className="ml-3 underline text-label-sm"
            aria-label="Dismiss notification"
          >
            Dismiss
          </button>
        </div>
      )}

      {loadError && (
        <p role="alert" className="mx-4 text-body-sm text-light-error">
          {loadError}
          <button onClick={() => void loadAppeals()} className="ml-3 underline">
            Retry
          </button>
        </p>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-xl items-start">
        <section aria-label="Pending appeals" className="lg:col-span-4 bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 flex flex-col gap-4">
          <h2 className="font-title text-title-md text-light-on-surface">Flagged Answers</h2>
          <span className="px-2 py-1 rounded bg-warning-container text-on-warning-container text-label-md tabular-nums">
            {pending.length} Pending
          </span>
          <div className="space-y-3">
            {appeals.length === 0 && !loadError && (
              <p className="text-body-sm text-light-on-surface-variant">
                No re-evaluation appeals right now.
              </p>
            )}
            {appeals.map((a, i) => {
              const isActive = selected?.id === a.id;
              return (
                <button
                  key={a.id}
                  onClick={() => setSelectedId(a.id)}
                  className={
                    "w-full px-4 py-2 rounded border text-left " +
                    (isActive
                      ? "border-light-primary bg-light-secondary-container/40"
                      : "border-light-outline-variant bg-light-surface-container-low hover:bg-light-surface-container-high")
                  }
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-label text-label-lg text-light-on-surface">
                      {a.student_name ?? `Student ${i + 1}`}
                    </span>
                    <span className="font-mono text-mono-sm text-light-on-surface-variant">
                      {a.original_marks} marks
                    </span>
                  </div>
                  <span className="text-body-sm text-light-on-surface-variant">
                    {a.subject ?? "Exam"} · {a.status}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <section aria-label="Rubric review" className="lg:col-span-8 bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 flex flex-col gap-6">
          {selected ? (
            <>
              <h2 className="font-title text-title-lg text-light-on-surface">
                {selected.student_name ?? "Student"}
                {selected.exam_title ? ` — ${selected.exam_title}` : ""}
              </h2>
              <div className="text-body-sm text-light-on-surface-variant">
                {selected.justification
                  ? `Student Note: "${selected.justification}"`
                  : "No written justification was provided."}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div>
                  <span className="text-label-md text-light-on-surface-variant">Student&apos;s Flagged Answer</span>
                  <p className="text-sm text-light-on-surface text-pretty mt-1">
                    Original score: {selected.original_marks} marks
                    {selected.awarded_marks !== null
                      ? ` · Revised score: ${selected.awarded_marks} marks`
                      : ""}
                  </p>
                </div>
                <div>
                  <span className="text-label-md text-success">Review Decision</span>
                  <p className="text-sm text-light-on-surface text-pretty">
                    Status: {selected.status}
                    {selected.feedback ? ` · Note: ${selected.feedback}` : ""}
                  </p>
                </div>
              </div>

              {canResolve && selected.status === "pending" ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-light-outline-variant">
                  <div>
                    <label htmlFor="rev-new-score" className="text-label-lg text-light-on-surface">
                      Adjusted Score / Grace Marks
                    </label>
                    <input
                      id="rev-new-score"
                      type="number"
                      min="0"
                      max="100"
                      value={newScore}
                      onChange={(e) => setNewScore(e.target.value)}
                      className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-mono text-mono-md text-light-on-surface tabular-nums focus"
                    />
                  </div>
                  <div>
                    <label htmlFor="rev-note" className="text-label-lg text-light-on-surface">
                      Teacher Decision Note
                    </label>
                    <input
                      id="rev-note"
                      type="text"
                      value={decisionNote}
                      onChange={(e) => setDecisionNote(e.target.value)}
                      placeholder="Why the score changed (or didn't)"
                      className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-body text-body-sm text-light-on-surface focus"
                    />
                  </div>
                </div>
              ) : (
                <p className="text-body-sm text-light-on-surface-variant pt-3 border-t border-light-outline-variant">
                  {selected.status !== "pending"
                    ? "This appeal has already been resolved."
                    : "Only teachers and college admins can resolve appeals."}
                </p>
              )}

              {canResolve && selected.status === "pending" && (
                <div className="flex gap-3 pt-3">
                  <button
                    onClick={() => void resolveAppeal(false)}
                    disabled={resolving}
                    className="px-4 py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest text-label-lg text-light-on-surface hover:bg-light-surface-container-low disabled:opacity-50"
                  >
                    Keep Original Marks
                  </button>
                  <button
                    onClick={() => void resolveAppeal(true)}
                    disabled={resolving}
                    className="px-4 py-2 rounded bg-light-primary text-light-on-primary text-label-lg hover:bg-light-primary-container transition-colors duration-state-change disabled:opacity-50"
                  >
                    {resolving ? "Saving…" : "Approve Score Update"}
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="flex flex-col items-center gap-3 py-10 text-center">
              <Folders size={36} className="text-light-on-surface-variant" aria-hidden="true" />
              <p className="text-body-sm text-light-on-surface-variant">
                {loadError ? "Queue unavailable." : "No appeals in the queue."}
              </p>
              <ShieldCheck size={20} className="text-success" aria-hidden="true" />
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
