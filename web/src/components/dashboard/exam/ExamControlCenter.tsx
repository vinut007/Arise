"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Eye,
  Flag,
  Gauge,
  Loader2,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Timer,
  Trophy,
  Users,
  X,
} from "lucide-react";
import LiveMonitor from "@/components/dashboard/exam/LiveMonitor";
import {
  answerToText,
  appGet,
  appPost,
  fmtDateTime,
  fmtMarks,
  QUESTION_TYPE_LABEL,
  type AttemptGradeDetail,
  type ExamOption,
  type ExamQuestion,
  type GradedAnswer,
  type SubmissionRow,
  type SubmissionsResponse,
} from "@/lib/app-api";
import { useToast } from "@/components/dashboard/Toast";
import { correctAnswerText, isManualType } from "@/components/dashboard/exam/QuestionEditor";

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

function pct(score: number | null, max: number): string {
  if (score === null || max <= 0) return "—";
  return `${Math.round((score / max) * 100)}%`;
}

function statusMeta(a: SubmissionRow): { label: string; className: string } {
  if (a.status === "in_progress")
    return { label: "Writing", className: "chip-warning" };
  if (a.status === "evaluated")
    return { label: "Graded", className: "chip-success" };
  if (a.status === "expired")
    return { label: "Expired", className: "chip-danger" };
  if (a.manual_pending > 0)
    return { label: "Awaiting marking", className: "chip-warning" };
  return { label: "Ready", className: "chip-brand" };
}

function optsFrom(config: Record<string, unknown>, key: string): ExamOption[] {
  const raw = config[key];
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const row = item as Record<string, unknown>;
      if (typeof row.id !== "string" || typeof row.text !== "string") return null;
      return { id: row.id, text: row.text };
    })
    .filter((x): x is ExamOption => x !== null);
}

function studentAnswerText(q: ExamQuestion, graded?: GradedAnswer): string {
  if (!graded || graded.answer === null || graded.answer === undefined) {
    return "No answer";
  }
  return answerToText(q.qtype, graded.answer, {
    options: optsFrom(q.config, "options"),
    items: optsFrom(q.config, "items"),
    config: {
      left: optsFrom(q.config, "left"),
      right: optsFrom(q.config, "right"),
    },
  });
}

// ---------------------------------------------------------------------------
// control centre
// ---------------------------------------------------------------------------

export default function ExamControlCenter({
  examId,
  onBack,
}: {
  examId: string;
  onBack: () => void;
}) {
  const toast = useToast();
  const [data, setData] = useState<SubmissionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<"live" | "submissions">("live");
  const [query, setQuery] = useState("");
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [grading, setGrading] = useState<SubmissionRow | null>(null);
  const [publishOpen, setPublishOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);

  const load = useCallback(
    async (quiet = false) => {
      if (!quiet) setRefreshing(true);
      const res = await appGet<SubmissionsResponse>(
        `/api/v1/exams/${examId}/submissions`,
      );
      if (!res) {
        if (!quiet) toast.push("error", "Could not load the control centre.");
      } else {
        setData(res);
        setLastUpdated(new Date());
      }
      setLoading(false);
      setRefreshing(false);
    },
    [examId, toast],
  );

  useEffect(() => {
    const __t = window.setTimeout(() => void load(true), 0);
    return () => window.clearTimeout(__t);
  }, [load]);

  useEffect(() => {
    if (!autoRefresh) return;
    const id = window.setInterval(() => void load(true), 15000);
    return () => window.clearInterval(id);
  }, [autoRefresh, load]);

  const attempts = data?.attempts ?? [];
  const live = useMemo(
    () => attempts.filter((a) => a.status === "in_progress"),
    [attempts],
  );
  const submitted = useMemo(
    () => attempts.filter((a) => a.status !== "in_progress"),
    [attempts],
  );
  const pendingManual = useMemo(
    () => submitted.reduce((n, a) => n + a.manual_pending, 0),
    [submitted],
  );
  const graded = useMemo(
    () => submitted.filter((a) => a.status === "evaluated").length,
    [submitted],
  );
  const average = useMemo(() => {
    const scored = submitted.filter((a) => a.score !== null && a.status === "evaluated");
    if (scored.length === 0) return null;
    return scored.reduce((sum, a) => sum + (a.score ?? 0), 0) / scored.length;
  }, [submitted]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const rows = tab === "live" ? live : submitted;
    if (!needle) return rows;
    return rows.filter(
      (a) =>
        a.student_name.toLowerCase().includes(needle) ||
        a.email.toLowerCase().includes(needle) ||
        (a.institutional_id ?? "").toLowerCase().includes(needle),
    );
  }, [tab, live, submitted, query]);

  const exam = data?.exam;

  function exportCsv() {
    if (!exam || attempts.length === 0) return;
    const escape = (v: unknown) => {
      const s = String(v ?? "");
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const header = [
      "Student",
      "Email",
      "Institutional ID",
      "Status",
      "Score",
      "Max marks",
      "Percentage",
      "Manual pending",
      "Auto submitted",
      "Started at",
      "Submitted at",
      "Answered",
      "Questions",
    ];
    const rows = attempts.map((a) => [
      a.student_name,
      a.email,
      a.institutional_id ?? "",
      a.status,
      a.score ?? "",
      a.max_marks,
      a.score !== null ? pct(a.score, a.max_marks) : "",
      a.manual_pending,
      a.auto_submitted ? "yes" : "no",
      a.started_at,
      a.submitted_at ?? "",
      a.answered_count,
      a.questions_count,
    ]);
    const csv = [header, ...rows]
      .map((r) => r.map(escape).join(","))
      .join("\r\n");
    const blob = new Blob([`\uFEFF${csv}`], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${exam.title.replace(/[^\w\-]+/g, "-").toLowerCase()}-submissions.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast.push("success", `Exported ${attempts.length} attempt rows.`);
  }

  async function publishResults() {
    setPublishing(true);
    const res = await appPost<{ ok: boolean }>(
      `/api/v1/exams/${examId}/publish-results`,
    );
    setPublishing(false);
    if (!res.ok) {
      toast.push("error", res.error ?? "Could not release results.");
      return;
    }
    setPublishOpen(false);
    toast.push("success", "Results released to students.");
    void load(true);
  }

  if (loading) {
    return (
      <div className="panel flex flex-col items-center gap-3 p-14">
        <Loader2 size={24} className="animate-spin text-brand" />
        <p className="text-sm font-semibold text-ink">Loading control centre…</p>
      </div>
    );
  }

  if (!data || !exam) {
    return (
      <div className="panel p-10 text-center">
        <AlertTriangle size={22} className="mx-auto text-warning" />
        <h3 className="mt-2 font-display text-lg font-extrabold text-ink">
          Exam unavailable
        </h3>
        <p className="mt-1 text-sm text-muted">
          It may belong to another college or have been removed.
        </p>
        <button onClick={onBack} className="btn btn-secondary mt-4">
          <ArrowLeft size={14} /> Back to exams
        </button>
      </div>
    );
  }

  const resultsPublished = Boolean(exam.results_published_at);

  return (
    <div className="space-y-4">
      {/* header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <button
            onClick={onBack}
            className="mt-0.5 grid h-9 w-9 place-items-center rounded-xl border border-line bg-surface text-muted transition hover:text-ink"
            aria-label="Back to all exams"
          >
            <ArrowLeft size={16} />
          </button>
          <div>
            <p className="kicker">Exam control centre</p>
            <h2 className="mt-0.5 font-display text-xl font-extrabold tracking-tight text-ink">
              {exam.title}
            </h2>
            <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted">
              <span>{exam.subject}</span>
              <span aria-hidden>·</span>
              <span>
                {exam.course} · {exam.class}
                {exam.section !== "All" ? ` · Sec ${exam.section}` : ""}
              </span>
              <span aria-hidden>·</span>
              <span>{fmtDateTime(exam.start_at)} → {fmtDateTime(exam.end_at)}</span>
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {resultsPublished ? (
            <span className="chip chip-success">
              <CheckCircle2 size={10} /> Results released
            </span>
          ) : (
            <button
              onClick={() => setPublishOpen(true)}
              className="btn btn-primary"
            >
              <Send size={14} /> Publish results
            </button>
          )}
          <button onClick={exportCsv} className="btn btn-secondary" disabled={attempts.length === 0}>
            <Download size={14} /> CSV
          </button>
        </div>
      </div>

      {/* meta row */}
      <div className="panel flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="chip">{exam.duration_minutes} min</span>
          <span className="chip">{fmtMarks(exam.total_marks)} marks</span>
          <span className="chip">{data.eligible_total} eligible</span>
          <span className="chip">{exam.attempts_allowed} attempt{exam.attempts_allowed === 1 ? "" : "s"}</span>
          {exam.negative_marking && (
            <span className="chip chip-warning">Negative marking</span>
          )}
          {resultsPublished && (
            <span className="chip chip-success">
              Released {fmtDateTime(exam.results_published_at as string)}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setAutoRefresh((v) => !v)}
            role="switch"
            aria-checked={autoRefresh}
            className="inline-flex items-center gap-1.5 text-[0.64rem] font-semibold text-muted transition hover:text-ink"
          >
            <span
              className={`flex h-4 w-8 items-center rounded-full px-0.5 transition ${
                autoRefresh ? "bg-success" : "bg-surface-2 ring-1 ring-line"
              }`}
            >
              <span
                className={`h-3 w-3 rounded-full bg-white shadow transition ${
                  autoRefresh ? "translate-x-4" : "translate-x-0"
                }`}
              />
            </span>
            Live refresh
          </button>
          <button
            onClick={() => void load()}
            disabled={refreshing}
            className="btn btn-ghost !px-2 !py-1 !text-[0.68rem]"
          >
            {refreshing ? (
              <Loader2 size={12} className="animate-spin" />
            ) : (
              <RefreshCw size={12} />
            )}
            Refresh
          </button>
          {lastUpdated && (
            <span className="hidden text-[0.6rem] text-muted sm:inline">
              Updated {lastUpdated.toLocaleTimeString("en-IN", {
                hour: "numeric",
                minute: "2-digit",
                second: "2-digit",
              })}
            </span>
          )}
        </div>
      </div>

      {/* stats */}
      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 lg:grid-cols-6">
        <StatTile icon={Users} label="Eligible" value={String(data.eligible_total)} hint="Approved students" />
        <StatTile icon={Activity} label="Started" value={String(data.started_total)} hint={`${Math.round((data.started_total / Math.max(1, data.eligible_total)) * 100)}% participation`} />
        <StatTile icon={Timer} label="Writing now" value={String(live.length)} hint="Server-timed attempts" tone={live.length > 0 ? "warning" : "neutral"} />
        <StatTile icon={ClipboardCheck} label="Submitted" value={String(submitted.length)} hint={`${data.not_started} not started`} />
        <StatTile icon={Flag} label="Awaiting marking" value={String(pendingManual)} hint={`${graded} fully graded`} tone={pendingManual > 0 ? "warning" : "success"} />
        <StatTile icon={Gauge} label="Average" value={average !== null ? fmtMarks(Math.round(average * 10) / 10) : "—"} hint="Graded attempts" />
      </div>

      {/* tabs + search */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1 rounded-xl border border-line bg-surface-2/50 p-1">
          <button
            onClick={() => setTab("live")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              tab === "live" ? "bg-surface text-ink shadow-sm" : "text-muted hover:text-ink"
            }`}
          >
            <Activity size={13} /> Live monitor
            <span className={`chip !py-0 !text-[0.56rem] ${live.length ? "chip-warning" : ""}`}>
              {live.length}
            </span>
          </button>
          <button
            onClick={() => setTab("submissions")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              tab === "submissions" ? "bg-surface text-ink shadow-sm" : "text-muted hover:text-ink"
            }`}
          >
            <ClipboardCheck size={13} /> Submissions
            <span className="chip !py-0 !text-[0.56rem]">{submitted.length}</span>
          </button>
        </div>
        <div className="relative w-full sm:w-64">
          <Search
            size={14}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
          />
          <input
            className="input !py-1.5 !pl-8"
            placeholder="Search student or ID…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search students"
          />
        </div>
      </div>

      {/* live monitor: full roster, server clock, per-question progress */}
      {tab === "live" ? (
        <LiveMonitor
          examId={examId}
          query={query}
          onEnded={() => void load(true)}
        />
      ) : (
        <div className="panel overflow-hidden">
          {submitted.length === 0 ? (
            <div className="px-5 py-14 text-center">
              <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-surface-2 text-muted">
                <ClipboardCheck size={22} />
              </span>
              <p className="mt-3 font-display text-base font-extrabold text-ink">
                No submissions yet
              </p>
              <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-muted">
                Submitted attempts land here for objective grading and manual
                rubric marking.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[46rem] text-left">
                <thead>
                  <tr className="border-b border-line bg-surface-2/40 text-[0.6rem] font-bold uppercase tracking-wider text-muted">
                    <th className="px-4 py-2.5">Student</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5 text-right">Score</th>
                    <th className="px-3 py-2.5 text-right">%</th>
                    <th className="px-3 py-2.5">Submitted</th>
                    <th className="px-3 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {filtered.map((a) => {
                    const status = statusMeta(a);
                    return (
                      <tr key={a.id} className="transition hover:bg-surface-2/40">
                        <td className="px-4 py-2.5">
                          <p className="text-[0.78rem] font-bold text-ink">
                            {a.student_name}
                          </p>
                          <p className="text-[0.62rem] text-muted">
                            {a.institutional_id ?? a.email}
                          </p>
                        </td>
                        <td className="px-3 py-2.5">
                          <span className={`chip !py-0.5 ${status.className}`}>
                            {status.label}
                          </span>
                          {a.auto_submitted && (
                            <span className="ml-1 chip chip-warning !py-0.5">
                              auto
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-[0.72rem] font-bold text-ink">
                          {a.score !== null
                            ? `${fmtMarks(a.score)} / ${fmtMarks(a.max_marks)}`
                            : "—"}
                        </td>
                        <td className="px-3 py-2.5 text-right text-[0.7rem] font-semibold text-muted">
                          {pct(a.score, a.max_marks)}
                        </td>
                        <td className="px-3 py-2.5 text-[0.66rem] text-muted">
                          {a.submitted_at ? fmtDateTime(a.submitted_at) : "—"}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <button
                            onClick={() => setGrading(a)}
                            className={`btn !px-2.5 !py-1 !text-[0.66rem] ${
                              a.manual_pending > 0 ? "btn-primary" : "btn-secondary"
                            }`}
                          >
                            <Eye size={11} />
                            {a.manual_pending > 0 ? "Grade" : "Review"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {filtered.length === 0 && (
                <p className="px-4 py-8 text-center text-xs text-muted">
                  No submissions match “{query}”.
                </p>
              )}
            </div>
          )}
        </div>
      )}

      <div className="flex items-start gap-2 rounded-xl border border-line bg-surface-2/30 px-3.5 py-2.5">
        <ShieldCheck size={14} className="mt-0.5 shrink-0 text-success" />
        <p className="text-[0.66rem] leading-relaxed text-muted">
          Students never receive answer keys, accepted answers or rubrics while
          the exam is live. Releasing results is a separate, audited action; it
          is blocked until every descriptive answer is graded.
        </p>
      </div>

      {grading && (
        <GradingPanel
          examId={examId}
          attempt={grading}
          onClose={() => setGrading(null)}
          onGraded={() => {
            setGrading(null);
            void load(true);
          }}
        />
      )}

      {publishOpen && (
        <div
          className="fixed inset-0 z-[80] grid place-items-center overflow-y-auto bg-slate-950/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Publish results"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setPublishOpen(false);
          }}
        >
          <div className="w-full max-w-md overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl">
            <div className="px-5 pt-5">
              <span className="grid h-11 w-11 place-items-center rounded-2xl bg-brand-soft text-brand">
                <Trophy size={20} />
              </span>
              <h3 className="mt-3 font-display text-lg font-extrabold text-ink">
                Release results?
              </h3>
              <p className="mt-1 text-sm leading-relaxed text-muted">
                Marks, percentages, pass/fail and ranks become visible to every
                student in this exam. The action is recorded in the audit log.
              </p>
              {pendingManual > 0 ? (
                <div className="mt-3 flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/5 px-3 py-2.5">
                  <AlertTriangle size={14} className="mt-0.5 shrink-0 text-warning" />
                  <p className="text-[0.68rem] leading-relaxed text-muted">
                    <span className="font-bold text-ink">
                      {pendingManual} answer{pendingManual === 1 ? "" : "s"}
                    </span>{" "}
                    still need manual marking. Results cannot be released yet.
                  </p>
                </div>
              ) : (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <span className="chip">{submitted.length} attempts</span>
                  <span className="chip">{graded} graded</span>
                  {average !== null && (
                    <span className="chip">Average {fmtMarks(Math.round(average * 10) / 10)}</span>
                  )}
                </div>
              )}
            </div>
            <div className="mt-4 flex items-center justify-end gap-2 border-t border-line bg-surface-2/40 px-5 py-3">
              <button
                onClick={() => setPublishOpen(false)}
                className="btn btn-secondary"
                disabled={publishing}
              >
                Cancel
              </button>
              <button
                onClick={() => void publishResults()}
                disabled={publishing || pendingManual > 0}
                className="btn btn-primary"
              >
                {publishing ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Send size={14} />
                )}
                Release results
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function StatTile({
  icon: Icon,
  label,
  value,
  hint,
  tone = "neutral",
}: {
  icon: React.ComponentType<{ size?: number | string; className?: string }>;
  label: string;
  value: string;
  hint: string;
  tone?: "neutral" | "warning" | "success";
}) {
  return (
    <div className="panel p-3.5">
      <div className="flex items-center justify-between">
        <p className="text-[0.58rem] font-bold uppercase tracking-wider text-muted">
          {label}
        </p>
        <span
          className={`grid h-6 w-6 place-items-center rounded-lg ${
            tone === "warning"
              ? "bg-warning/10 text-warning"
              : tone === "success"
                ? "bg-success/10 text-success"
                : "bg-brand-soft text-brand"
          }`}
        >
          <Icon size={12} />
        </span>
      </div>
      <p className="mt-1 font-display text-2xl font-extrabold leading-none text-ink tabular-nums">
        {value}
      </p>
      <p className="mt-1 text-[0.6rem] text-muted">{hint}</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// grading panel
// ---------------------------------------------------------------------------

function GradingPanel({
  examId,
  attempt,
  onClose,
  onGraded,
}: {
  examId: string;
  attempt: SubmissionRow;
  onClose: () => void;
  onGraded: () => void;
}) {
  const toast = useToast();
  const [detail, setDetail] = useState<AttemptGradeDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [marks, setMarks] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<Record<string, string>>({});

  useEffect(() => {
    let alive = true;
    (async () => {
      const res = await appGet<AttemptGradeDetail>(
        `/api/v1/exams/${examId}/attempts/${attempt.id}`,
      );
      if (!alive) return;
      if (!res) {
        setError("Could not load this attempt.");
        setLoading(false);
        return;
      }
      setDetail(res);
      const draft: Record<string, string> = {};
      const fb: Record<string, string> = {};
      for (const q of res.questions) {
        if (!isManualType(q.qtype)) continue;
        const answer = res.answers.find((a) => a.question_id === q.id);
        draft[q.id] =
          answer?.awarded_marks !== null && answer?.awarded_marks !== undefined
            ? String(answer.awarded_marks)
            : "";
        fb[q.id] = answer?.feedback ?? "";
      }
      setMarks(draft);
      setFeedback(fb);
      setLoading(false);
    })();
    return () => {
      alive = false;
    };
  }, [examId, attempt.id]);

  const manual = detail?.questions.filter((q) => isManualType(q.qtype)) ?? [];
  const enteredTotal = manual.reduce((sum, q) => {
    const v = Number(marks[q.id]);
    return sum + (Number.isFinite(v) ? v : 0);
  }, 0);
  const manualMax = manual.reduce((sum, q) => sum + q.marks, 0);

  async function saveGrades() {
    if (!detail) return;
    setError(null);
    const grades = manual.map((q) => {
      const raw = marks[q.id]?.trim() ?? "";
      const value = raw === "" ? 0 : Number(raw);
      return {
        question_id: q.id,
        awarded_marks: value,
        feedback: feedback[q.id]?.trim() || null,
      };
    });
    for (const g of grades) {
      const q = manual.find((x) => x.id === g.question_id);
      if (!q) continue;
      if (!Number.isFinite(g.awarded_marks) || g.awarded_marks < 0 || g.awarded_marks > q.marks) {
        setError(`Marks for question must be between 0 and ${fmtMarks(q.marks)}.`);
        return;
      }
    }
    setSaving(true);
    const res = await appPost<{ ok: boolean }>(
      `/api/v1/exams/${examId}/attempts/${attempt.id}/grade`,
      { grades },
    );
    setSaving(false);
    if (!res.ok) {
      setError(res.error ?? "Could not save the grades.");
      toast.push("error", res.error ?? "Could not save the grades.");
      return;
    }
    toast.push("success", `Grades saved for ${attempt.student_name}.`);
    onGraded();
  }

  return (
    <div
      className="fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto bg-slate-950/60 p-3 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`Grade ${attempt.student_name}`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="my-2 w-full max-w-4xl overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl sm:my-6">
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="flex items-start gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 text-xs font-bold text-white">
              {attempt.student_name
                .split(/\s+/)
                .slice(0, 2)
                .map((p) => p[0]?.toUpperCase() ?? "")
                .join("")}
            </span>
            <div>
              <p className="kicker">Evaluation</p>
              <h3 className="font-display text-lg font-extrabold text-ink">
                {attempt.student_name}
              </h3>
              <p className="text-[0.68rem] text-muted">
                {attempt.institutional_id ?? attempt.email} · submitted{" "}
                {attempt.submitted_at ? fmtDateTime(attempt.submitted_at) : "—"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="chip">
              {attempt.score !== null
                ? `${fmtMarks(attempt.score)} / ${fmtMarks(attempt.max_marks)}`
                : `${fmtMarks(attempt.max_marks)} marks`}
            </span>
            <button
              onClick={onClose}
              className="grid h-8 w-8 place-items-center rounded-lg border border-line text-muted transition hover:text-ink"
              aria-label="Close grading"
            >
              <X size={15} />
            </button>
          </div>
        </div>

        <div className="max-h-[70vh] space-y-3 overflow-y-auto px-4 py-4 scrollbar-thin sm:px-5">
          {loading ? (
            <div className="flex flex-col items-center gap-2 py-12">
              <Loader2 size={22} className="animate-spin text-brand" />
              <p className="text-sm font-semibold text-ink">Loading answers…</p>
            </div>
          ) : !detail ? (
            <p className="py-10 text-center text-sm text-danger">
              {error ?? "Attempt unavailable."}
            </p>
          ) : (
            detail.questions.map((q, i) => {
              const answer = detail.answers.find((a) => a.question_id === q.id);
              const manualQ = isManualType(q.qtype);
              const autoAward = answer?.awarded_marks;
              return (
                <div key={q.id} className="rounded-xl border border-line bg-surface p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="grid h-5 w-5 place-items-center rounded-full bg-surface-2 text-[0.6rem] font-bold text-muted">
                        {i + 1}
                      </span>
                      <span className="chip chip-brand !py-0 !text-[0.58rem]">
                        {QUESTION_TYPE_LABEL[q.qtype]}
                      </span>
                      <span className="chip !py-0 !text-[0.58rem]">
                        {fmtMarks(q.marks)} mark{q.marks === 1 ? "" : "s"}
                      </span>
                      {answer?.flagged && (
                        <span className="chip chip-warning !py-0 !text-[0.58rem]">
                          <Flag size={8} /> flagged
                        </span>
                      )}
                    </div>
                    {manualQ ? (
                      <span className="chip chip-warning !py-0 !text-[0.58rem]">
                        Manual rubric
                      </span>
                    ) : (
                      <span
                        className={`chip !py-0 !text-[0.58rem] ${
                          autoAward !== null && autoAward !== undefined
                            ? autoAward > 0
                              ? "chip-success"
                              : "chip-danger"
                            : ""
                        }`}
                      >
                        {autoAward !== null && autoAward !== undefined
                          ? `Auto: ${fmtMarks(autoAward)} / ${fmtMarks(q.marks)}`
                          : "Auto: not graded"}
                      </span>
                    )}
                  </div>

                  <p className="mt-2 whitespace-pre-wrap text-sm font-semibold leading-snug text-ink">
                    {q.prompt}
                  </p>

                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    <div className="rounded-lg border border-line bg-surface-2/40 p-2.5">
                      <p className="text-[0.56rem] font-bold uppercase tracking-wider text-muted">
                        Student answer
                      </p>
                      <p
                        className={`mt-1 whitespace-pre-wrap text-[0.72rem] leading-relaxed ${
                          studentAnswerText(q, answer) === "No answer"
                            ? "italic text-muted"
                            : "text-ink"
                        }`}
                      >
                        {studentAnswerText(q, answer)}
                      </p>
                    </div>
                    {!manualQ && (
                      <div className="rounded-lg border border-line bg-success/5 p-2.5">
                        <p className="text-[0.56rem] font-bold uppercase tracking-wider text-muted">
                          Answer key
                        </p>
                        <p className="mt-1 text-[0.72rem] font-medium leading-relaxed text-ink">
                          {correctAnswerText(q)}
                        </p>
                      </div>
                    )}
                    {manualQ && (
                      <div className="rounded-lg border border-line bg-surface-2/40 p-2.5">
                        <p className="text-[0.56rem] font-bold uppercase tracking-wider text-muted">
                          Rubric
                        </p>
                        <p className="mt-1 whitespace-pre-wrap text-[0.7rem] leading-relaxed text-muted">
                          {typeof q.config.rubric === "string"
                            ? q.config.rubric
                            : "No rubric supplied. Award marks on your professional judgement."}
                        </p>
                        {typeof q.config.word_limit === "number" && (
                          <p className="mt-1 text-[0.6rem] text-muted">
                            Suggested limit: {q.config.word_limit} words
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {manualQ && (
                    <div className="mt-2.5 grid gap-2 sm:grid-cols-[9rem_minmax(0,1fr)]">
                      <div>
                        <label className="label mb-1 text-[0.62rem]">
                          Awarded / {fmtMarks(q.marks)}
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={q.marks}
                          step={0.5}
                          className="input !py-1.5"
                          value={marks[q.id] ?? ""}
                          onChange={(e) =>
                            setMarks((prev) => ({ ...prev, [q.id]: e.target.value }))
                          }
                          placeholder="0"
                          aria-label={`Marks for question ${i + 1}`}
                        />
                      </div>
                      <div>
                        <label className="label mb-1 text-[0.62rem]">
                          Feedback to student · optional
                        </label>
                        <input
                          className="input !py-1.5"
                          value={feedback[q.id] ?? ""}
                          onChange={(e) =>
                            setFeedback((prev) => ({ ...prev, [q.id]: e.target.value }))
                          }
                          placeholder="What was strong, what to improve…"
                        />
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        <div className="border-t border-line bg-surface px-4 py-3 sm:px-5">
          {error && (
            <p className="mb-2 rounded-lg bg-danger/10 px-3 py-2 text-xs font-semibold text-danger">
              {error}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[0.66rem] text-muted">
              {manual.length === 0
                ? "This paper is fully auto-graded."
                : `Manual marks entered: ${fmtMarks(enteredTotal)} / ${fmtMarks(manualMax)}`}
            </span>
            <div className="flex items-center gap-2">
              <button onClick={onClose} className="btn btn-secondary" disabled={saving}>
                Close
              </button>
              {manual.length > 0 && (
                <button
                  onClick={() => void saveGrades()}
                  disabled={saving || loading}
                  className="btn btn-primary"
                >
                  {saving ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <Check size={14} />
                  )}
                  Save grades
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
