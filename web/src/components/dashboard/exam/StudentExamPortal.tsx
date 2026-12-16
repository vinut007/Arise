"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpenCheck,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ClipboardCheck,
  Clock,
  CloudOff,
  Expand,
  Flag,
  GraduationCap,
  Loader2,
  LogOut,
  Maximize2,
  Minimize2,
  Monitor,
  Play,
  RefreshCw,
  Send,
  ShieldCheck,
  Timer,
  Trophy,
  Wifi,
  X,
  XCircle,
} from "lucide-react";
import {
  answerToText,
  appGet,
  appPost,
  fmtDateTime,
  fmtMarks,
  type AttemptPayload,
  type AttemptQuestion,
  type AttemptSummary,
  type SaveAnswerResponse,
  type StartAttemptResponse,
  type StudentExam,
} from "@/lib/app-api";
import { loadPrecheck, type PrecheckData } from "@/lib/features/precheck";
import { useToast } from "@/components/dashboard/Toast";

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

type SaveState = "idle" | "saving" | "saved" | "error";

function isAnswered(answer: unknown): boolean {
  if (answer === null || answer === undefined) return false;
  if (typeof answer === "string") return answer.trim().length > 0;
  if (Array.isArray(answer)) return answer.length > 0;
  if (typeof answer === "object") return Object.keys(answer).length > 0;
  return true;
}

function defaultAnswer(q: AttemptQuestion): unknown {
  if (q.qtype === "multiple_select") return [];
  if (q.qtype === "ordering") return q.items?.map((i) => i.id) ?? [];
  if (q.qtype === "matching") return {};
  return null;
}

function timerLabel(seconds: number): string {
  const s = Math.max(0, seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}

function examWindowState(exam: StudentExam): "upcoming" | "open" | "closed" {
  const now = Date.now();
  if (now < new Date(exam.start_at).getTime()) return "upcoming";
  if (now > new Date(exam.end_at).getTime()) return "closed";
  return "open";
}

// ---------------------------------------------------------------------------
// student exams list
// ---------------------------------------------------------------------------

export default function StudentExamPortal() {
  const toast = useToast();
  const [exams, setExams] = useState<StudentExam[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [starting, setStarting] = useState<string | null>(null);
  const [confirmStart, setConfirmStart] = useState<StudentExam | null>(null);
  const [runnerId, setRunnerId] = useState<string | null>(null);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setRefreshing(true);
    const data = await appGet<{ items: StudentExam[] }>(
      "/api/v1/exams/student/exams",
    );
    setExams(data?.items ?? []);
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    const __t = window.setTimeout(() => void load(true), 0);
    return () => window.clearTimeout(__t);
  }, [load]);

  async function begin(exam: StudentExam) {
    if (exam.attempt?.status === "in_progress") {
      setStarting(exam.id);
      const res = await appPost<StartAttemptResponse>(
        `/api/v1/exams/student/exams/${exam.id}/start`,
      );
      setStarting(null);
      if (!res.ok || !res.data) {
        toast.push("error", res.error ?? "Could not resume this attempt.");
        return;
      }
      setRunnerId(res.data.attempt_id);
      setConfirmStart(null);
      return;
    }
    setConfirmStart(exam);
  }

  async function startConfirmed(exam: StudentExam) {
    setStarting(exam.id);
    const res = await appPost<StartAttemptResponse>(
      `/api/v1/exams/student/exams/${exam.id}/start`,
    );
    setStarting(null);
    if (!res.ok || !res.data) {
      toast.push("error", res.error ?? "Could not start this exam.");
      return;
    }
    setConfirmStart(null);
    setRunnerId(res.data.attempt_id);
    if (res.data.resumed) {
      toast.push("info", "Resumed your attempt — the server clock is still running.");
    }
  }

  if (runnerId) {
    return (
      <ExamRunner
        attemptId={runnerId}
        onExit={() => {
          setRunnerId(null);
          void load(true);
        }}
      />
    );
  }

  const live = exams.find((e) => e.attempt?.status === "in_progress");
  const results = exams.filter(
    (e) => e.attempt?.result_visible && e.attempt.status !== "in_progress",
  ).length;
  const upcoming = exams.filter(
    (e) => examWindowState(e) === "upcoming" && !e.attempt,
  ).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="kicker">Student exam portal</p>
          <h2 className="mt-1 font-display text-xl font-extrabold tracking-tight text-ink">
            Your examinations
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            Server-timed papers with answer autosave, reconnect recovery and
            instant objective results. The clock keeps running even if you close
            the tab.
          </p>
        </div>
        <button
          onClick={() => void load()}
          disabled={refreshing}
          className="btn btn-secondary"
        >
          {refreshing ? (
            <Loader2 size={14} className="animate-spin" />
          ) : (
            <RefreshCw size={14} />
          )}
          Refresh
        </button>
      </div>

      <div className="grid gap-2.5 sm:grid-cols-3">
        <SummaryTile
          icon={Timer}
          label="Live now"
          value={live ? live.title : "No active attempt"}
          hint={live ? "Server clock running" : "Start when you are ready"}
          tone={live ? "warning" : "neutral"}
        />
        <SummaryTile
          icon={CalendarClock}
          label="Upcoming"
          value={`${upcoming} paper${upcoming === 1 ? "" : "s"}`}
          hint="Opens automatically at the scheduled time"
        />
        <SummaryTile
          icon={Trophy}
          label="Results released"
          value={`${results}`}
          hint="Published by your college"
          tone={results > 0 ? "success" : "neutral"}
        />
      </div>

      {loading ? (
        <div className="grid gap-3 md:grid-cols-2">
          {[0, 1].map((i) => (
            <div key={i} className="panel h-56 animate-pulse p-5">
              <div className="h-3 w-24 rounded bg-surface-2" />
              <div className="mt-3 h-5 w-3/4 rounded bg-surface-2" />
              <div className="mt-2 h-3 w-1/2 rounded bg-surface-2" />
              <div className="mt-6 h-9 w-full rounded-xl bg-surface-2" />
            </div>
          ))}
        </div>
      ) : exams.length === 0 ? (
        <div className="panel px-6 py-14 text-center">
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-brand-soft text-brand">
            <BookOpenCheck size={24} />
          </span>
          <h3 className="mt-4 font-display text-lg font-extrabold text-ink">
            No papers assigned yet
          </h3>
          <p className="mx-auto mt-1 max-w-md text-sm leading-relaxed text-muted">
            When a teacher publishes an exam for your course, class and section,
            it appears here with its schedule and duration.
          </p>
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {exams.map((exam) => (
            <StudentExamCard
              key={exam.id}
              exam={exam}
              starting={starting === exam.id}
              onBegin={() => void begin(exam)}
            />
          ))}
        </div>
      )}

      {confirmStart && (
        <PrecheckFlow
          exam={confirmStart}
          busy={starting === confirmStart.id}
          onClose={() => setConfirmStart(null)}
          onStart={() => void startConfirmed(confirmStart)}
        />
      )}
    </div>
  );
}

function SummaryTile({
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
    <div className="flex flex-col gap-1 rounded-lg border border-line bg-surface p-4">
      <p className="text-xs font-medium text-muted">{label}</p>
      <p className="truncate text-[1.05rem] font-semibold leading-snug text-ink">
        {value}
      </p>
      <p
        className={`text-[0.72rem] leading-relaxed ${
          tone === "warning"
            ? "text-warning"
            : tone === "success"
              ? "text-success"
              : "text-muted"
        }`}
      >
        {hint}
      </p>
    </div>
  );
}

function CalendarClock(props: { size?: number | string; className?: string }) {
  return <Clock {...props} />;
}

function StudentExamCard({
  exam,
  starting,
  onBegin,
}: {
  exam: StudentExam;
  starting: boolean;
  onBegin: () => void;
}) {
  const windowState = examWindowState(exam);
  const attempt = exam.attempt;
  const inProgress = attempt?.status === "in_progress";
  const submitted =
    attempt && attempt.status !== "in_progress" ? attempt : null;
  const attemptsLeft = Math.max(0, exam.attempts_allowed - exam.attempts_used);
  const canStart =
    windowState === "open" &&
    exam.status === "published" &&
    attemptsLeft > 0 &&
    !inProgress;

  const percentage =
    submitted?.result_visible &&
    submitted.score !== null &&
    submitted.max_marks
      ? Math.round((submitted.score / submitted.max_marks) * 100)
      : null;
  const passed =
    percentage !== null && submitted !== null && submitted.score !== null
      ? submitted.score >= exam.passing_marks
      : null;

  return (
    <div className="panel flex h-full flex-col p-4 transition hover:border-brand/30">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="chip chip-brand !py-0.5">{exam.subject}</span>
        <span className="chip !py-0.5 capitalize">{exam.exam_type}</span>
        {inProgress ? (
          <span className="chip chip-warning !py-0.5">
            <Clock size={9} /> In progress
          </span>
        ) : submitted?.result_visible ? (
          <span className="chip chip-success !py-0.5">
            <CheckCircle2 size={9} /> Result released
          </span>
        ) : submitted ? (
          <span className="chip !py-0.5">
            <Loader2 size={9} /> Awaiting evaluation
          </span>
        ) : windowState === "upcoming" ? (
          <span className="chip !py-0.5">Upcoming</span>
        ) : windowState === "closed" ? (
          <span className="chip !py-0.5">Closed</span>
        ) : (
          <span className="chip chip-success !py-0.5">Open now</span>
        )}
      </div>

      <h3 className="mt-2.5 font-display text-base font-extrabold leading-snug text-ink">
        {exam.title}
      </h3>
      <p className="mt-0.5 text-[0.7rem] text-muted">
        {fmtDateTime(exam.start_at)} → {fmtDateTime(exam.end_at)}
      </p>

      <div className="mt-3 grid grid-cols-3 gap-1.5">
        <MiniStat label="Duration" value={`${exam.duration_minutes}m`} />
        <MiniStat label="Questions" value={String(exam.questions_count)} />
        <MiniStat label="Marks" value={fmtMarks(exam.total_marks)} />
      </div>

      {exam.instructions && (
        <p className="mt-3 line-clamp-2 text-[0.68rem] leading-relaxed text-muted">
          {exam.instructions}
        </p>
      )}

      {submitted?.result_visible && percentage !== null ? (
        <div className="mt-3 rounded-xl border border-line bg-surface-2/40 p-3">
          <div className="flex items-center justify-between">
            <span className="text-[0.64rem] font-bold uppercase tracking-wider text-muted">
              Your result
            </span>
            <span
              className={`chip !py-0.5 ${
                passed ? "chip-success" : "chip-danger"
              }`}
            >
              {passed ? "Passed" : "Below pass mark"}
            </span>
          </div>
          <div className="mt-1.5 flex items-end gap-2">
            <span className="font-display text-2xl font-extrabold leading-none text-ink">
              {percentage}%
            </span>
            <span className="pb-0.5 text-[0.68rem] text-muted">
              {fmtMarks(submitted.score ?? 0)} / {fmtMarks(submitted.max_marks ?? 0)}{" "}
              marks
            </span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line">
            <div
              className={`h-full rounded-full ${passed ? "bg-success" : "bg-danger"}`}
              style={{ width: `${Math.min(100, percentage)}%` }}
            />
          </div>
        </div>
      ) : submitted ? (
        <div className="mt-3 rounded-xl border border-line bg-surface-2/40 p-3 text-[0.68rem] leading-relaxed text-muted">
          Submitted {submitted.submitted_at ? fmtDateTime(submitted.submitted_at) : ""}.
          {submitted.manual_pending > 0
            ? ` ${submitted.manual_pending} descriptive answer${
                submitted.manual_pending === 1 ? "" : "s"
              } awaiting teacher marking.`
            : " Your result will appear when the college releases it."}
        </div>
      ) : null}

      <div className="mt-auto flex items-center justify-between gap-2 pt-3">
        <span className="text-[0.62rem] text-muted">
          {exam.attempts_used}/{exam.attempts_allowed} attempt
          {exam.attempts_allowed === 1 ? "" : "s"} used
        </span>
        {inProgress ? (
          <button
            onClick={onBegin}
            disabled={starting}
            className="btn btn-primary !bg-warning !text-slate-950"
          >
            {starting ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <Play size={14} />
            )}
            Resume exam
          </button>
        ) : submitted && attemptsLeft > 0 ? (
          <button
            onClick={onBegin}
            disabled={starting || !canStart}
            className="btn btn-secondary"
          >
            {starting ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <Play size={14} />
            )}
            New attempt
          </button>
        ) : submitted ? (
          <span className="chip !py-0.5">Attempts used</span>
        ) : canStart ? (
          <button
            onClick={onBegin}
            disabled={starting}
            className="btn btn-primary"
          >
            {starting ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <Play size={14} />
            )}
            Start exam
          </button>
        ) : windowState === "upcoming" ? (
          <span className="text-[0.64rem] font-semibold text-muted">
            Opens {fmtDateTime(exam.start_at)}
          </span>
        ) : (
          <span className="text-[0.64rem] font-semibold text-muted">
            {windowState === "closed" ? "Window closed" : "Not available"}
          </span>
        )}
      </div>
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-line bg-surface-2/40 px-2 py-1.5 text-center">
      <p className="text-[0.56rem] font-bold uppercase tracking-wider text-muted">
        {label}
      </p>
      <p className="mt-0.5 font-display text-xs font-extrabold text-ink">{value}</p>
    </div>
  );
}

function StartConfirm({
  exam,
  busy,
  onClose,
  onStart,
}: {
  exam: StudentExam;
  busy: boolean;
  onClose: () => void;
  onStart: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-[80] grid place-items-center overflow-y-auto bg-slate-950/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Start exam"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl">
        <div className="border-b border-line px-5 py-4">
          <div className="flex items-center gap-2">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-soft text-brand">
              <GraduationCap size={18} />
            </span>
            <div>
              <p className="kicker">Before you begin</p>
              <p className="text-[0.7rem] text-muted">{exam.subject}</p>
            </div>
          </div>
          <h3 className="mt-3 font-display text-lg font-extrabold text-ink">
            {exam.title}
          </h3>
        </div>

        <div className="space-y-3 px-5 py-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <MiniStat label="Duration" value={`${exam.duration_minutes}m`} />
            <MiniStat label="Questions" value={String(exam.questions_count)} />
            <MiniStat label="Marks" value={fmtMarks(exam.total_marks)} />
            <MiniStat label="Pass" value={fmtMarks(exam.passing_marks)} />
          </div>

          <div className="rounded-xl border border-line bg-surface-2/40 p-3">
            <p className="text-[0.66rem] font-bold text-ink">Exam rules</p>
            <p className="mt-1 whitespace-pre-wrap text-[0.68rem] leading-relaxed text-muted">
              {exam.instructions ||
                "Read each question carefully. Your answers save automatically."}
            </p>
          </div>

          <ul className="space-y-1.5">
            {[
              "The server starts your clock the moment you begin — closing the tab does not pause it.",
              "Every answer autosaves; if the connection drops, keep writing and it will retry.",
              "The paper submits automatically when the server deadline is reached.",
              "Answer keys and rubrics are never sent to this browser.",
            ].map((line) => (
              <li key={line} className="flex items-start gap-2 text-[0.68rem] text-muted">
                <ShieldCheck size={12} className="mt-0.5 shrink-0 text-success" />
                {line}
              </li>
            ))}
          </ul>
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-line bg-surface-2/40 px-5 py-3">
          <span className="text-[0.64rem] text-muted">
            Attempt {exam.attempts_used + 1} of {exam.attempts_allowed}
          </span>
          <div className="flex items-center gap-2">
            <button onClick={onClose} className="btn btn-secondary" disabled={busy}>
              Not yet
            </button>
            <button onClick={onStart} disabled={busy} className="btn btn-primary">
              {busy ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Play size={14} />
              )}
              Begin exam
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// pre-start check: instructions → device check → receipt
// ---------------------------------------------------------------------------

type PrecheckStep = "instructions" | "check" | "receipt";

type CheckItem = {
  id: string;
  label: string;
  hint: string;
  state: "pass" | "warn" | "fail";
};

/** Client-side readiness probe — the server clock stays authoritative. */
function runChecks(data: PrecheckData | null): CheckItem[] {
  const driftMs = data
    ? Math.abs(Date.now() - new Date(data.server_now).getTime())
    : 0;

  let storageOk = false;
  try {
    window.localStorage.setItem("__edupro_probe", "1");
    window.localStorage.removeItem("__edupro_probe");
    storageOk = true;
  } catch {
    storageOk = false;
  }

  const wide = typeof window !== "undefined" && window.innerWidth >= 1024;

  return [
    {
      id: "net",
      label: "Internet connection",
      hint: navigator.onLine
        ? "Online — every answer syncs as you type."
        : "You are offline — answers cannot sync right now.",
      state: navigator.onLine ? "pass" : "fail",
    },
    {
      id: "buffer",
      label: "Offline answer buffer",
      hint: storageOk
        ? "Browser storage ready — answers are queued if the network drops."
        : "Browser storage is blocked — a drop could lose recent answers.",
      state: storageOk ? "pass" : "fail",
    },
    {
      id: "clock",
      label: "Server clock sync",
      hint:
        driftMs <= 5000
          ? `In sync with the server (±${Math.round(driftMs / 1000)}s).`
          : `This device is ${Math.round(driftMs / 1000)}s off the server — the server timer still governs the exam.`,
      state: driftMs <= 5000 ? "pass" : driftMs <= 60_000 ? "warn" : "fail",
    },
    {
      id: "screen",
      label: "Browser & screen",
      hint: wide
        ? `${window.innerWidth}px wide — comfortable for any question type.`
        : `Screen is ${window.innerWidth}px wide — narrow, but every question still works.`,
      state: wide ? "pass" : "warn",
    },
    {
      id: "autosave",
      label: "Answer autosave",
      hint: data?.exam.autosave
        ? "Enabled — answers are saved on every change."
        : "Disabled for this paper — answers are stored until you submit.",
      state: data?.exam.autosave ? "pass" : "warn",
    },
  ];
}

const CHECK_ICON = {
  pass: CheckCircle2,
  warn: AlertTriangle,
  fail: XCircle,
} as const;

const CHECK_TONE = {
  pass: "text-success",
  warn: "text-warning",
  fail: "text-danger",
} as const;

function PrecheckFlow({
  exam,
  busy,
  onClose,
  onStart,
}: {
  exam: StudentExam;
  busy: boolean;
  onClose: () => void;
  onStart: () => void;
}) {
  const [data, setData] = useState<PrecheckData | null>(null);
  const [failed, setFailed] = useState(false);
  const [step, setStep] = useState<PrecheckStep>("instructions");
  const [checks, setChecks] = useState<CheckItem[]>([]);
  const [ack, setAck] = useState(false);
  const [tick, setTick] = useState(() => Date.now());
  const [fetchedAt, setFetchedAt] = useState(() => Date.now());

  useEffect(() => {
    let alive = true;
    void loadPrecheck(exam.id).then((res) => {
      if (!alive) return;
      if (res) {
        setData(res);
        setChecks(runChecks(res));
        setFetchedAt(Date.now());
      } else {
        setFailed(true);
      }
    });
    return () => {
      alive = false;
    };
  }, [exam.id]);

  useEffect(() => {
    const id = window.setInterval(() => setTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  if (failed) {
    // Precheck unavailable → fall back to the original confirmation.
    return (
      <StartConfirm exam={exam} busy={busy} onClose={onClose} onStart={onStart} />
    );
  }

  if (!data) {
    return (
      <div
        className="fixed inset-0 z-[80] grid place-items-center bg-slate-950/60 p-4 backdrop-blur-sm"
        role="dialog"
        aria-modal="true"
        aria-label="Pre-exam check"
      >
        <div className="w-full max-w-lg space-y-3 rounded-2xl border border-line bg-surface p-6 shadow-2xl">
          <div className="flex items-center gap-2">
            <Loader2 size={16} className="animate-spin text-brand" />
            <p className="text-sm font-bold text-ink">Running pre-exam check…</p>
          </div>
          <div className="skeleton h-4 w-3/4 rounded" />
          <div className="skeleton h-4 w-1/2 rounded" />
          <div className="skeleton h-24 w-full rounded-xl" />
        </div>
      </div>
    );
  }

  const now = new Date(data.server_now).getTime() + Math.max(0, tick - fetchedAt);
  const resume = data.has_in_progress;
  const blocked = !resume && !data.can_start && !!data.blocked_reason;
  const steps: { id: PrecheckStep; label: string }[] = [
    { id: "instructions", label: "Instructions" },
    { id: "check", label: "System check" },
    { id: "receipt", label: "Receipt" },
  ];
  const stepIndex = steps.findIndex((s) => s.id === step);
  const failing = checks.some((c) => c.state === "fail");

  return (
    <div
      className="fixed inset-0 z-[80] grid place-items-center overflow-y-auto bg-slate-950/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Pre-exam check"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="pop-in w-full max-w-2xl overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl">
        {/* ------------------------------ header ------------------------- */}
        <div className="border-b border-line px-5 py-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-soft text-brand">
                <GraduationCap size={18} />
              </span>
              <div>
                <p className="kicker">Pre-exam check</p>
                <p className="text-[0.7rem] text-muted">
                  {exam.subject} · {data.exam.exam_type}
                </p>
              </div>
            </div>
            <button
              onClick={onClose}
              className="text-muted transition hover:text-ink"
              aria-label="Close pre-exam check"
            >
              <X size={16} />
            </button>
          </div>
          <h3 className="mt-3 font-display text-lg font-extrabold text-ink">
            {data.exam.title}
          </h3>

          {/* stepper */}
          <ol className="mt-3 flex items-center gap-1.5">
            {steps.map((s, i) => {
              const active = s.id === step;
              const done = i < stepIndex;
              return (
                <li key={s.id} className="flex items-center gap-1.5">
                  <button
                    onClick={() => {
                      if (i < stepIndex) setStep(s.id);
                    }}
                    disabled={i > stepIndex}
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[0.6rem] font-bold transition ${
                      active
                        ? "bg-brand text-white"
                        : done
                          ? "bg-success/10 text-success"
                          : "bg-surface-2 text-muted"
                    } ${i < stepIndex ? "cursor-pointer" : "cursor-default"}`}
                  >
                    {done ? <Check size={10} /> : i + 1}
                    {s.label}
                  </button>
                  {i < steps.length - 1 && (
                    <ChevronRight size={11} className="text-muted" />
                  )}
                </li>
              );
            })}
          </ol>
        </div>

        {/* ------------------------------ body --------------------------- */}
        <div className="max-h-[58vh] overflow-y-auto scrollbar-thin px-5 py-4">
          {blocked && step !== "instructions" && (
            <div className="mb-3 rounded-xl border border-warning/30 bg-warning/[0.07] px-3.5 py-3">
              <p className="flex items-center gap-1.5 text-[0.7rem] font-bold text-warning">
                <AlertTriangle size={13} /> Cannot start yet
              </p>
              <p className="mt-1 text-[0.68rem] leading-relaxed text-muted">
                {data.blocked_reason}
              </p>
            </div>
          )}

          {step === "instructions" && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <MiniStat label="Duration" value={`${data.exam.duration_minutes}m`} />
                <MiniStat label="Questions" value={String(data.questions_count)} />
                <MiniStat label="Marks" value={fmtMarks(data.exam.total_marks)} />
                <MiniStat label="Pass" value={fmtMarks(data.exam.passing_marks)} />
              </div>

              <div className="rounded-xl border border-line bg-surface-2/40 p-3.5">
                <p className="text-[0.66rem] font-bold text-ink">
                  Instructions from your teacher
                </p>
                <p className="mt-1 whitespace-pre-wrap text-[0.68rem] leading-relaxed text-muted">
                  {data.exam.instructions ||
                    "Read each question carefully. Your answers save automatically."}
                </p>
              </div>

              <div className="rounded-xl border border-line p-3.5">
                <p className="text-[0.66rem] font-bold text-ink">Question mix</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {Object.entries(data.questions_by_type).length === 0 && (
                    <span className="text-[0.64rem] text-muted">
                      No questions attached yet — your teacher is still building
                      this paper.
                    </span>
                  )}
                  {Object.entries(data.questions_by_type).map(([type, n]) => (
                    <span key={type} className="chip chip-brand !py-0.5">
                      {type.replace("_", " ")} · {n}
                    </span>
                  ))}
                </div>
              </div>

              <ul className="space-y-1.5">
                {[
                  `Attempt ${data.attempts_used + 1} of ${data.exam.attempts_allowed} · ${
                    data.attempts_left
                  } left after this one.`,
                  data.exam.negative_marking
                    ? "Negative marking is ON — wrong answers deduct marks."
                    : "No negative marking — never leave a question blank.",
                  data.exam.shuffle_questions
                    ? "Questions appear in a shuffled order unique to you."
                    : "Questions appear in the paper's order.",
                  "The server starts your clock the moment you begin — closing the tab does not pause it.",
                  "The paper submits automatically when the server deadline is reached.",
                  "Answer keys and rubrics are never sent to this browser.",
                ].map((line) => (
                  <li key={line} className="flex items-start gap-2 text-[0.68rem] text-muted">
                    <ShieldCheck size={12} className="mt-0.5 shrink-0 text-success" />
                    {line}
                  </li>
                ))}
              </ul>

              {data.phase === "scheduled" && (
                <div className="rounded-xl border border-brand/30 bg-brand/[0.05] px-3.5 py-3 text-[0.68rem] text-muted">
                  This paper opens at{" "}
                  <b className="text-ink">{fmtDateTime(data.exam.start_at)}</b> — the
                  start button unlocks automatically at that moment.
                </div>
              )}
            </div>
          )}

          {step === "check" && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="text-[0.68rem] font-bold text-ink">
                  Device &amp; network check
                </p>
                <button
                  onClick={() => setChecks(runChecks(data))}
                  className="btn btn-ghost !px-2.5 !py-1.5 !text-[0.64rem]"
                >
                  <RefreshCw size={12} /> Re-check
                </button>
              </div>

              {checks.map((c) => {
                const Icon = CHECK_ICON[c.state];
                return (
                  <div
                    key={c.id}
                    className="flex items-start gap-3 rounded-xl border border-line px-3.5 py-3"
                  >
                    <span className={`mt-0.5 ${CHECK_TONE[c.state]}`}>
                      <Icon size={15} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[0.72rem] font-bold text-ink">{c.label}</p>
                      <p className="mt-0.5 text-[0.64rem] leading-relaxed text-muted">
                        {c.hint}
                      </p>
                    </div>
                    <span
                      className={`chip !py-0 ${
                        c.state === "pass"
                          ? "chip-success"
                          : c.state === "warn"
                            ? "chip-warning"
                            : "chip-danger"
                      }`}
                    >
                      {c.state === "pass" ? "Ready" : c.state === "warn" ? "Check" : "Blocked"}
                    </span>
                  </div>
                );
              })}

              <p className="flex items-start gap-2 text-[0.64rem] leading-relaxed text-muted">
                <Wifi size={12} className="mt-0.5 shrink-0 text-brand" />
                If anything fails, fix it and press Re-check — your exam has not
                started and no time has been used.
              </p>
            </div>
          )}

          {step === "receipt" && (
            <div className="space-y-3">
              <div className="rounded-xl border-2 border-dashed border-line px-4 py-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="kicker">Start receipt</p>
                    <p className="mt-1 font-display text-base font-extrabold text-ink">
                      {data.exam.title}
                    </p>
                    <p className="text-[0.64rem] text-muted">
                      {data.exam.subject} · {data.exam.course} {data.exam.class_level}
                      {data.exam.section && data.exam.section !== "All"
                        ? ` · Section ${data.exam.section}`
                        : ""}
                    </p>
                  </div>
                  <span className="chip chip-brand">
                    {resume ? "Resume" : `Attempt ${data.attempts_used + 1}`}
                  </span>
                </div>

                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-line pt-3 text-[0.66rem] sm:grid-cols-3">
                  <div>
                    <dt className="text-muted">Opens</dt>
                    <dd className="font-bold tabular-nums text-ink">
                      {fmtDateTime(data.exam.start_at)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted">Closes</dt>
                    <dd className="font-bold tabular-nums text-ink">
                      {fmtDateTime(data.exam.end_at)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted">Duration</dt>
                    <dd className="font-bold tabular-nums text-ink">
                      {data.exam.duration_minutes} min
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted">Questions</dt>
                    <dd className="font-bold tabular-nums text-ink">
                      {data.questions_count}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted">Total marks</dt>
                    <dd className="font-bold tabular-nums text-ink">
                      {fmtMarks(data.exam.total_marks)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted">Server time</dt>
                    <dd className="font-bold tabular-nums text-ink">
                      {new Date(now).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                        second: "2-digit",
                      })}
                    </dd>
                  </div>
                </dl>
              </div>

              {blocked ? (
                <div className="rounded-xl border border-warning/30 bg-warning/[0.07] px-3.5 py-3">
                  <p className="flex items-center gap-1.5 text-[0.7rem] font-bold text-warning">
                    <AlertTriangle size={13} /> Starting is locked
                  </p>
                  <p className="mt-1 text-[0.68rem] leading-relaxed text-muted">
                    {data.blocked_reason}
                  </p>
                </div>
              ) : (
                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-line px-3.5 py-3">
                  <input
                    type="checkbox"
                    checked={ack}
                    onChange={(e) => setAck(e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 rounded border-line accent-[#243C83]"
                  />
                  <span className="text-[0.66rem] leading-relaxed text-muted">
                    I have read the instructions, my device is ready, and I
                    understand the server clock starts the moment I press Start —
                    closing the tab will not pause it.
                  </span>
                </label>
              )}

              {failing && !blocked && (
                <p className="flex items-start gap-2 text-[0.64rem] text-danger">
                  <XCircle size={12} className="mt-0.5 shrink-0" />
                  One or more system checks failed. Go back to System check and
                  fix them before starting.
                </p>
              )}
            </div>
          )}
        </div>

        {/* ----------------------------- footer -------------------------- */}
        <div className="flex items-center justify-between gap-2 border-t border-line bg-surface-2/40 px-5 py-3">
          <span className="text-[0.62rem] text-muted tabular-nums">
            {step === "receipt"
              ? `Server time ${new Date(now).toLocaleTimeString()}`
              : `Attempt ${data.attempts_used + 1} of ${data.exam.attempts_allowed}`}
          </span>
          <div className="flex items-center gap-2">
            {step !== "instructions" && (
              <button
                onClick={() =>
                  setStep(step === "receipt" ? "check" : "instructions")
                }
                disabled={busy}
                className="btn btn-secondary"
              >
                <ArrowLeft size={14} /> Back
              </button>
            )}
            {step === "instructions" && (
              <>
                <button onClick={onClose} disabled={busy} className="btn btn-ghost">
                  Cancel
                </button>
                <button
                  onClick={() => setStep("check")}
                  disabled={busy}
                  className="btn btn-primary"
                >
                  System check <ChevronRight size={14} />
                </button>
              </>
            )}
            {step === "check" && (
              <button
                onClick={() => setStep("receipt")}
                disabled={busy}
                className="btn btn-primary"
              >
                Continue <ChevronRight size={14} />
              </button>
            )}
            {step === "receipt" && (
              <button
                onClick={onStart}
                disabled={busy || blocked || failing || !ack}
                className="btn btn-primary"
                title={
                  blocked
                    ? data.blocked_reason ?? undefined
                    : !ack
                      ? "Confirm the checklist first"
                      : undefined
                }
              >
                {busy ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Play size={14} />
                )}
                {resume ? "Resume exam" : "Start exam now"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// exam runner
// ---------------------------------------------------------------------------

function ExamRunner({
  attemptId,
  onExit,
}: {
  attemptId: string;
  onExit: () => void;
}) {
  const toast = useToast();
  const [data, setData] = useState<AttemptPayload | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [flags, setFlags] = useState<Set<string>>(new Set());
  const [index, setIndex] = useState(0);
  const [furthest, setFurthest] = useState(0);
  const [remaining, setRemaining] = useState(0);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [exitOpen, setExitOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [summary, setSummary] = useState<AttemptSummary | null>(null);
  const [fullscreen, setFullscreen] = useState(false);

  const dirtyRef = useRef<Map<string, { answer: unknown; flagged: boolean }>>(
    new Map(),
  );
  const flushingRef = useRef(false);
  const flushTimerRef = useRef<number | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const autoSubmittedRef = useRef(false);
  const submitRef = useRef<() => void>(() => {});
  const dataRef = useRef<AttemptPayload | null>(null);
  // Mirror render-time values into refs from an effect (refs must not be
  // written during render).
  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  const load = useCallback(async () => {
    const payload = await appGet<AttemptPayload>(
      `/api/v1/exams/student/attempts/${attemptId}`,
    );
    if (!payload) {
      setLoadError(
        "This attempt could not be loaded. It may have been submitted on another device.",
      );
      return;
    }
    setData(payload);
    setAnswers(payload.answers ?? {});
    setFlags(new Set(payload.flags ?? []));
    setRemaining(payload.remaining_seconds);
    setLoadError(null);
  }, [attemptId]);

  useEffect(() => {
    const __t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(__t);
  }, [load]);

  // ---------------- autosave ----------------

  const flush = useCallback(async () => {
    if (flushingRef.current) return;
    if (!dataRef.current) return;
    flushingRef.current = true;
    setSaveState("saving");
    try {
      while (dirtyRef.current.size > 0) {
        const entries = Array.from(dirtyRef.current.entries());
        let failed: string | null = null;
        for (const [qid, sent] of entries) {
          const res = await appPost<SaveAnswerResponse>(
            `/api/v1/exams/student/attempts/${attemptId}/answers`,
            {
              question_id: qid,
              answer: sent.answer,
              flagged: sent.flagged,
            },
          );
          if (!res.ok || !res.data?.saved) {
            failed = res.error ?? "network error";
            if (res.data?.status && res.data.status !== "in_progress") {
              // The server closed the attempt (deadline passed). Reload it.
              void load();
              return;
            }
            break;
          }
          if (dirtyRef.current.get(qid) === sent) {
            dirtyRef.current.delete(qid);
          }
          setLastSavedAt(new Date().toISOString());
        }
        if (failed) {
          setSaveState("error");
          if (retryTimerRef.current) window.clearTimeout(retryTimerRef.current);
          retryTimerRef.current = window.setTimeout(() => {
            retryTimerRef.current = null;
            void flush();
          }, 5000);
          return;
        }
        if (dirtyRef.current.size === 0) {
          setSaveState("saved");
        }
      }
    } finally {
      flushingRef.current = false;
    }
  }, [attemptId, load]);

  const queueSave = useCallback(
    (qid: string) => {
      const current = dataRef.current;
      if (!current) return;
      dirtyRef.current.set(qid, {
        answer: answers[qid] ?? defaultAnswer(
          current.questions.find((q) => q.id === qid) as AttemptQuestion,
        ),
        flagged: flags.has(qid),
      });
      setSaveState("saving");
      if (flushTimerRef.current) window.clearTimeout(flushTimerRef.current);
      flushTimerRef.current = window.setTimeout(() => {
        flushTimerRef.current = null;
        void flush();
      }, 700);
    },
    [answers, flags, flush],
  );

  useEffect(() => {
    const onOnline = () => {
      if (dirtyRef.current.size > 0) void flush();
    };
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("online", onOnline);
      if (flushTimerRef.current) window.clearTimeout(flushTimerRef.current);
      if (retryTimerRef.current) window.clearTimeout(retryTimerRef.current);
    };
  }, [flush]);

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      const active = dataRef.current?.attempt.status === "in_progress";
      if (active && !summary) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [summary]);

  // ---------------- submit ----------------

  const submitAttempt = useCallback(
    async (auto: boolean) => {
      if (submitting) return;
      setSubmitting(true);
      setSubmitOpen(false);
      try {
        // Wait for any in-flight save, then flush the remaining dirty answers.
        for (let i = 0; i < 60 && flushingRef.current; i += 1) {
          await new Promise((r) => window.setTimeout(r, 50));
        }
        if (dirtyRef.current.size > 0) {
          if (retryTimerRef.current) {
            window.clearTimeout(retryTimerRef.current);
            retryTimerRef.current = null;
          }
          await flush();
        }
        const res = await appPost<{ ok: boolean; attempt: AttemptSummary }>(
          `/api/v1/exams/student/attempts/${attemptId}/submit`,
        );
        if (!res.ok || !res.data) {
          toast.push("error", res.error ?? "Could not submit the exam. Retrying is safe.");
          setSubmitting(false);
          return;
        }
        setSummary(res.data.attempt);
        setData((prev) =>
          prev
            ? { ...prev, attempt: { ...prev.attempt, status: "submitted" } }
            : prev,
        );
        toast.push(
          auto ? "info" : "success",
          auto
            ? "Time is up — your answers were submitted automatically."
            : "Exam submitted. Your answers are locked.",
        );
      } finally {
        setSubmitting(false);
      }
    },
    [attemptId, flush, submitting, toast],
  );

  useEffect(() => {
    submitRef.current = () => void submitAttempt(true);
  }, [submitAttempt]);

  // ---------------- countdown (server-anchored) ----------------

  const deadlineIso = data?.attempt.deadline_at;
  const status = data?.attempt.status;
  useEffect(() => {
    if (!deadlineIso || status !== "in_progress") return;
    const deadline = new Date(deadlineIso).getTime();
    const anchor = dataRef.current?.server_now
      ? new Date(dataRef.current.server_now).getTime() - Date.now()
      : 0;
    const tick = () => {
      const left = Math.max(
        0,
        Math.floor((deadline - (Date.now() + anchor)) / 1000),
      );
      setRemaining(left);
      if (left <= 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        submitRef.current();
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [deadlineIso, status]);

  useEffect(() => {
    const onFs = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  // ---------------- keyboard navigation ----------------

  const total = data?.questions.length ?? 0;
  const current = data?.questions[index];
  const canGoPrev =
    index > 0 && (data?.exam.allow_previous_navigation ?? true);
  const canGoNext = index < total - 1;

  function goTo(next: number) {
    if (!data) return;
    if (next < 0 || next >= total) return;
    if (!data.exam.allow_previous_navigation && next < furthest) return;
    setIndex(next);
    setFurthest((f) => Math.max(f, next));
    setPaletteOpen(false);
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "ArrowRight" && canGoNext) {
        e.preventDefault();
        goTo(index + 1);
      }
      if (e.key === "ArrowLeft" && canGoPrev) {
        e.preventDefault();
        goTo(index - 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // ---------------- answer mutations ----------------

  function setAnswer(qid: string, value: unknown) {
    setAnswers((prev) => ({ ...prev, [qid]: value }));
    // queueSave reads `answers` via closure; pass the fresh value explicitly.
    const d = dataRef.current;
    if (!d) return;
    dirtyRef.current.set(qid, {
      answer: value,
      flagged: flags.has(qid),
    });
    setSaveState("saving");
    if (flushTimerRef.current) window.clearTimeout(flushTimerRef.current);
    flushTimerRef.current = window.setTimeout(() => {
      flushTimerRef.current = null;
      void flush();
    }, 700);
  }

  function toggleFlag(qid: string) {
    const next = new Set(flags);
    if (next.has(qid)) next.delete(qid);
    else next.add(qid);
    setFlags(next);
    const d = dataRef.current;
    if (!d) return;
    dirtyRef.current.set(qid, {
      answer: answers[qid] ?? defaultAnswer(
        d.questions.find((q) => q.id === qid) as AttemptQuestion,
      ),
      flagged: next.has(qid),
    });
    setSaveState("saving");
    if (flushTimerRef.current) window.clearTimeout(flushTimerRef.current);
    flushTimerRef.current = window.setTimeout(() => {
      flushTimerRef.current = null;
      void flush();
    }, 400);
  }

  function clearAnswer(q: AttemptQuestion) {
    setAnswer(q.id, defaultAnswer(q));
  }

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      toast.push("error", "Full screen is not available in this browser.");
    }
  }

  if (loadError) {
    return (
      <div className="panel p-10 text-center">
        <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-warning/10 text-warning">
          <AlertTriangle size={22} />
        </span>
        <h3 className="mt-3 font-display text-lg font-extrabold text-ink">
          Attempt unavailable
        </h3>
        <p className="mx-auto mt-1 max-w-md text-sm text-muted">{loadError}</p>
        <button onClick={onExit} className="btn btn-secondary mt-5">
          <ArrowLeft size={14} /> Back to exams
        </button>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="panel flex flex-col items-center gap-3 p-14 text-center">
        <Loader2 size={24} className="animate-spin text-brand" />
        <p className="text-sm font-semibold text-ink">Opening your paper…</p>
        <p className="text-xs text-muted">
          Syncing answers and the server deadline.
        </p>
      </div>
    );
  }

  if (summary || data.attempt.status !== "in_progress") {
    return (
      <AttemptResult
        exam={data.exam}
        attempt={summary ?? data.attempt}
        onExit={onExit}
      />
    );
  }

  const answeredCount = data.questions.filter((q) => isAnswered(answers[q.id])).length;
  const unansweredCount = total - answeredCount;
  const flaggedCount = flags.size;
  const lowTime = remaining <= 300;
  const critical = remaining <= 60;

  return (
    <div className="space-y-3">
      {/* sticky exam bar */}
      <div className="sticky top-[3.55rem] z-30 overflow-hidden rounded-2xl border border-line bg-surface/95 shadow-lg shadow-slate-950/5 backdrop-blur">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 sm:px-4">
          <div className="min-w-0">
            <p className="truncate font-display text-sm font-extrabold text-ink">
              {data.exam.title}
            </p>
            <p className="flex flex-wrap items-center gap-1.5 text-[0.62rem] text-muted">
              <span>{data.exam.subject}</span>
              <span aria-hidden>·</span>
              <SaveStatus state={saveState} lastSavedAt={lastSavedAt} />
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <span
              role="timer"
              aria-live={critical ? "assertive" : "off"}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-mono text-sm font-extrabold tabular-nums ${
                critical
                  ? "border-danger/40 bg-danger/10 text-danger"
                  : lowTime
                    ? "border-warning/40 bg-warning/10 text-warning"
                    : "border-line bg-surface-2/60 text-ink"
              }`}
            >
              <Timer size={14} />
              {timerLabel(remaining)}
            </span>
            <button
              onClick={() => void toggleFullscreen()}
              className="hidden h-8 w-8 place-items-center rounded-lg border border-line text-muted transition hover:text-ink sm:grid"
              aria-label={fullscreen ? "Exit full screen" : "Enter full screen"}
              title={fullscreen ? "Exit full screen" : "Full screen"}
            >
              {fullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            </button>
            <button
              onClick={() => setExitOpen(true)}
              className="hidden h-8 w-8 place-items-center rounded-lg border border-line text-muted transition hover:text-ink sm:grid"
              aria-label="Save and exit"
              title="Save & exit"
            >
              <LogOut size={14} />
            </button>
            <button
              onClick={() => setSubmitOpen(true)}
              className="btn btn-primary !px-3 !py-1.5 !text-xs"
            >
              <Send size={13} /> Submit
            </button>
          </div>
        </div>
        <div className="h-0.5 w-full bg-line">
          <div
            className={`h-full transition-all ${
              critical ? "bg-danger" : lowTime ? "bg-warning" : "bg-brand"
            }`}
            style={{
              width: `${Math.max(
                0,
                Math.min(100, (remaining / (data.exam.duration_minutes * 60)) * 100),
              )}%`,
            }}
          />
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_17rem]">
        {/* question panel */}
        <div className="panel min-w-0 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="chip chip-brand">
                Question {index + 1} of {total}
              </span>
              <span className="chip">{current?.section_title}</span>
              <span className="chip">
                {fmtMarks(current?.marks ?? 0)} mark
                {current?.marks === 1 ? "" : "s"}
              </span>
              {current?.difficulty && (
                <span className="chip capitalize">{current.difficulty}</span>
              )}
            </div>
            <button
              onClick={() => current && toggleFlag(current.id)}
              aria-pressed={current ? flags.has(current.id) : false}
              className={`chip transition ${
                current && flags.has(current.id)
                  ? "chip-warning"
                  : "hover:border-warning/40 hover:text-warning"
              }`}
            >
              <Flag size={10} />
              {current && flags.has(current.id) ? "Marked for review" : "Mark for review"}
            </button>
          </div>

          {current && (
            <div className="pt-4">
              <p className="whitespace-pre-wrap text-[0.95rem] font-semibold leading-relaxed text-ink">
                {current.prompt}
              </p>
              {current.topic && (
                <p className="mt-1 text-[0.62rem] text-muted">Topic: {current.topic}</p>
              )}

              <div className="mt-4">
                <AnswerInput
                  question={current}
                  value={answers[current.id]}
                  onChange={(value) => setAnswer(current.id, value)}
                />
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                <button
                  onClick={() => clearAnswer(current)}
                  className="btn btn-ghost !px-2 !py-1 !text-[0.68rem]"
                >
                  <X size={12} /> Clear answer
                </button>
                <span className="text-[0.62rem] text-muted">
                  {isAnswered(answers[current.id])
                    ? "Answer recorded"
                    : "Not answered yet"}
                </span>
              </div>
            </div>
          )}

          <div className="mt-4 flex items-center justify-between gap-2">
            <button
              onClick={() => goTo(index - 1)}
              disabled={!canGoPrev}
              className="btn btn-secondary"
            >
              <ArrowLeft size={14} /> Previous
            </button>
            <button
              onClick={() => setPaletteOpen(true)}
              className="btn btn-ghost lg:hidden"
            >
              Palette
            </button>
            {canGoNext ? (
              <button onClick={() => goTo(index + 1)} className="btn btn-primary">
                Next <ArrowRight size={14} />
              </button>
            ) : (
              <button
                onClick={() => setSubmitOpen(true)}
                className="btn btn-primary !bg-success"
              >
                <Send size={14} /> Submit paper
              </button>
            )}
          </div>
        </div>

        {/* palette desktop */}
        <aside className="hidden lg:block">
          <PaletteCard
            questions={data.questions}
            answers={answers}
            flags={flags}
            index={index}
            furthest={furthest}
            allowPrevious={data.exam.allow_previous_navigation}
            onJump={goTo}
            answeredCount={answeredCount}
            unansweredCount={unansweredCount}
            flaggedCount={flaggedCount}
          />
        </aside>
      </div>

      {/* palette mobile */}
      {paletteOpen && (
        <div
          className="fixed inset-0 z-[80] flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-sm lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Question palette"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setPaletteOpen(false);
          }}
        >
          <div className="pop-in max-h-[85vh] w-full overflow-y-auto rounded-t-2xl border border-line bg-surface p-4">
            <div className="mb-2 flex items-center justify-between">
              <p className="font-display text-sm font-extrabold text-ink">
                Question palette
              </p>
              <button
                onClick={() => setPaletteOpen(false)}
                className="grid h-8 w-8 place-items-center rounded-lg border border-line text-muted"
                aria-label="Close palette"
              >
                <X size={15} />
              </button>
            </div>
            <PaletteCard
              questions={data.questions}
              answers={answers}
              flags={flags}
              index={index}
              furthest={furthest}
              allowPrevious={data.exam.allow_previous_navigation}
              onJump={goTo}
              answeredCount={answeredCount}
              unansweredCount={unansweredCount}
              flaggedCount={flaggedCount}
              bare
            />
          </div>
        </div>
      )}

      {/* submit confirm */}
      {submitOpen && (
        <div
          className="fixed inset-0 z-[80] grid place-items-center bg-slate-950/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Submit exam"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setSubmitOpen(false);
          }}
        >
          <div className="w-full max-w-md overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl">
            <div className="px-5 pt-5">
              <span className="grid h-11 w-11 place-items-center rounded-2xl bg-brand-soft text-brand">
                <Send size={19} />
              </span>
              <h3 className="mt-3 font-display text-lg font-extrabold text-ink">
                Submit your paper?
              </h3>
              <p className="mt-1 text-sm leading-relaxed text-muted">
                Once submitted, answers are locked and cannot be changed. You
                still have {timerLabel(remaining)} on the server clock.
              </p>
              <div className="mt-3 grid grid-cols-3 gap-2">
                <MiniStat label="Answered" value={String(answeredCount)} />
                <MiniStat label="Unanswered" value={String(unansweredCount)} />
                <MiniStat label="Flagged" value={String(flaggedCount)} />
              </div>
              {unansweredCount > 0 && (
                <p className="mt-2.5 flex items-start gap-1.5 rounded-lg border border-warning/30 bg-warning/5 px-3 py-2 text-[0.68rem] font-semibold text-muted">
                  <AlertTriangle size={13} className="mt-0.5 shrink-0 text-warning" />
                  {unansweredCount} question{unansweredCount === 1 ? " is" : "s are"}{" "}
                  unanswered. Unanswered questions score zero.
                </p>
              )}
            </div>
            <div className="mt-4 flex items-center justify-end gap-2 border-t border-line bg-surface-2/40 px-5 py-3">
              <button
                onClick={() => setSubmitOpen(false)}
                className="btn btn-secondary"
                disabled={submitting}
              >
                Keep working
              </button>
              <button
                onClick={() => void submitAttempt(false)}
                disabled={submitting}
                className="btn btn-primary"
              >
                {submitting ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Check size={14} />
                )}
                Submit final
              </button>
            </div>
          </div>
        </div>
      )}

      {/* exit confirm */}
      {exitOpen && (
        <div
          className="fixed inset-0 z-[80] grid place-items-center bg-slate-950/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Save and exit"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setExitOpen(false);
          }}
        >
          <div className="w-full max-w-sm overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl">
            <div className="px-5 pt-5">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-warning/10 text-warning">
                <LogOut size={18} />
              </span>
              <h3 className="mt-3 font-display text-lg font-extrabold text-ink">
                Leave the exam screen?
              </h3>
              <p className="mt-1 text-sm leading-relaxed text-muted">
                Your answers are saved and the server clock keeps running. You
                can resume from the student portal until the deadline.
              </p>
            </div>
            <div className="mt-4 flex items-center justify-end gap-2 border-t border-line bg-surface-2/40 px-5 py-3">
              <button
                onClick={() => setExitOpen(false)}
                className="btn btn-secondary"
              >
                Stay
              </button>
              <button
                onClick={async () => {
                  if (flushTimerRef.current) {
                    window.clearTimeout(flushTimerRef.current);
                    flushTimerRef.current = null;
                  }
                  await flush();
                  onExit();
                }}
                className="btn btn-primary"
              >
                <SaveIcon /> Save &amp; exit
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SaveIcon() {
  return <Check size={14} />;
}

function SaveStatus({
  state,
  lastSavedAt,
}: {
  state: SaveState;
  lastSavedAt: string | null;
}) {
  if (state === "saving") {
    return (
      <span className="inline-flex items-center gap-1 text-brand">
        <Loader2 size={10} className="animate-spin" /> Saving…
      </span>
    );
  }
  if (state === "error") {
    return (
      <span className="inline-flex items-center gap-1 text-danger">
        <CloudOff size={10} /> Connection lost — retrying
      </span>
    );
  }
  if (state === "saved") {
    return (
      <span className="inline-flex items-center gap-1 text-success">
        <Check size={10} /> Saved
        {lastSavedAt
          ? ` · ${new Date(lastSavedAt).toLocaleTimeString("en-IN", {
              hour: "numeric",
              minute: "2-digit",
            })}`
          : ""}
      </span>
    );
  }
  return <span>Autosave on</span>;
}

// ---------------------------------------------------------------------------
// palette
// ---------------------------------------------------------------------------

function PaletteCard({
  questions,
  answers,
  flags,
  index,
  furthest,
  allowPrevious,
  onJump,
  answeredCount,
  unansweredCount,
  flaggedCount,
  bare = false,
}: {
  questions: AttemptQuestion[];
  answers: Record<string, unknown>;
  flags: Set<string>;
  index: number;
  furthest: number;
  allowPrevious: boolean;
  onJump: (index: number) => void;
  answeredCount: number;
  unansweredCount: number;
  flaggedCount: number;
  bare?: boolean;
}) {
  const sections = useMemo(() => {
    const map = new Map<string, { q: AttemptQuestion; i: number }[]>();
    questions.forEach((q, i) => {
      const list = map.get(q.section_title) ?? [];
      list.push({ q, i });
      map.set(q.section_title, list);
    });
    return Array.from(map.entries());
  }, [questions]);

  const body = (
    <div className="space-y-3">
      {sections.map(([title, items]) => (
        <div key={title}>
          <p className="mb-1.5 text-[0.6rem] font-bold uppercase tracking-wider text-muted">
            {title}
          </p>
          <div className="grid grid-cols-6 gap-1.5 lg:grid-cols-5">
            {items.map(({ q, i }) => {
              const answered = isAnswered(answers[q.id]);
              const flagged = flags.has(q.id);
              const locked = !allowPrevious && i < furthest && i !== index;
              return (
                <button
                  key={q.id}
                  onClick={() => onJump(i)}
                  disabled={locked}
                  aria-label={`Question ${i + 1}${answered ? ", answered" : ", unanswered"}${
                    flagged ? ", marked for review" : ""
                  }`}
                  aria-current={i === index ? "true" : undefined}
                  className={`relative grid h-8 place-items-center rounded-lg border text-[0.66rem] font-bold transition ${
                    i === index
                      ? "border-brand bg-brand text-white shadow-sm"
                      : flagged
                        ? "border-warning/50 bg-warning/10 text-warning"
                        : answered
                          ? "border-brand/30 bg-brand-soft text-brand"
                          : "border-line bg-surface text-muted hover:border-brand/40"
                  } ${locked ? "cursor-not-allowed opacity-40" : ""}`}
                >
                  {i + 1}
                  {flagged && (
                    <span className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-warning ring-2 ring-surface" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      ))}

      <div className="grid grid-cols-3 gap-1.5 border-t border-line pt-2.5">
        <PaletteStat label="Answered" value={answeredCount} tone="brand" />
        <PaletteStat label="Left" value={unansweredCount} />
        <PaletteStat label="Flagged" value={flaggedCount} tone="warning" />
      </div>

      <div className="space-y-1 text-[0.6rem] text-muted">
        <p className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded bg-brand" /> Current question
        </p>
        <p className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded border border-brand/40 bg-brand-soft" />{" "}
          Answered
        </p>
        <p className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded border border-warning/50 bg-warning/15" />{" "}
          Marked for review
        </p>
        <p className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded border border-line bg-surface" />{" "}
          Unanswered
        </p>
      </div>
    </div>
  );

  if (bare) return body;

  return <div className="panel sticky top-[9.5rem] p-3.5">{body}</div>;
}

function PaletteStat({
  label,
  value,
  tone = "neutral",
}: {
  label: string;
  value: number;
  tone?: "neutral" | "brand" | "warning";
}) {
  return (
    <div
      className={`rounded-lg px-2 py-1.5 text-center ${
        tone === "brand"
          ? "bg-brand-soft text-brand"
          : tone === "warning"
            ? "bg-warning/10 text-warning"
            : "bg-surface-2 text-muted"
      }`}
    >
      <p className="font-display text-sm font-extrabold leading-none">{value}</p>
      <p className="mt-0.5 text-[0.55rem] font-bold uppercase tracking-wider">
        {label}
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// answer inputs
// ---------------------------------------------------------------------------

function AnswerInput({
  question,
  value,
  onChange,
}: {
  question: AttemptQuestion;
  value: unknown;
  onChange: (value: unknown) => void;
}) {
  if (
    question.qtype === "mcq" ||
    question.qtype === "true_false" ||
    question.qtype === "multiple_select"
  ) {
    const options =
      question.options ??
      (question.qtype === "true_false"
        ? [
            { id: "A", text: "True" },
            { id: "B", text: "False" },
          ]
        : []);
    const multi = question.qtype === "multiple_select";
    const selected = multi
      ? Array.isArray(value)
        ? (value as string[])
        : []
      : typeof value === "string"
        ? [value]
        : [];

    return (
      <div className="space-y-2">
        {options.map((o) => {
          const checked = selected.includes(o.id);
          return (
            <label
              key={o.id}
              className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-3 transition ${
                checked
                  ? "border-brand bg-brand-soft/60 shadow-sm"
                  : "border-line bg-surface hover:border-brand/35 hover:bg-surface-2/40"
              }`}
            >
              <input
                type={multi ? "checkbox" : "radio"}
                name={`q-${question.id}`}
                className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--brand)]"
                checked={checked}
                onChange={() => {
                  if (multi) {
                    onChange(
                      checked
                        ? selected.filter((id) => id !== o.id)
                        : [...selected, o.id],
                    );
                  } else {
                    onChange(o.id);
                  }
                }}
              />
              <span className="flex min-w-0 items-start gap-2">
                <span
                  className={`grid h-5 w-5 shrink-0 place-items-center rounded-md text-[0.62rem] font-bold ${
                    checked
                      ? "bg-brand text-white"
                      : "bg-surface-2 text-muted"
                  }`}
                >
                  {o.id}
                </span>
                <span className="text-sm font-medium leading-snug text-ink">
                  {o.text}
                </span>
              </span>
            </label>
          );
        })}
        {multi && (
          <p className="text-[0.62rem] text-muted">
            Select every correct option. There is no partial credit unless the
            paper says otherwise.
          </p>
        )}
      </div>
    );
  }

  if (question.qtype === "fill_blank") {
    return (
      <div>
        <input
          className="input"
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Type your answer…"
          autoComplete="off"
          aria-label="Your answer"
        />
        <p className="mt-1 text-[0.62rem] text-muted">
          Spelling is checked against the accepted list; case may be ignored.
        </p>
      </div>
    );
  }

  if (question.qtype === "numerical") {
    return (
      <div className="max-w-xs">
        <input
          className="input font-mono"
          type="number"
          step="any"
          value={typeof value === "number" || typeof value === "string" ? value : ""}
          onChange={(e) =>
            onChange(e.target.value === "" ? null : e.target.value)
          }
          placeholder="Enter a number"
          aria-label="Numeric answer"
        />
      </div>
    );
  }

  if (question.qtype === "matching") {
    const left = question.config?.left ?? [];
    const right = question.config?.right ?? [];
    const chosen =
      value && typeof value === "object" && !Array.isArray(value)
        ? (value as Record<string, string>)
        : {};
    return (
      <div className="space-y-2">
        {left.map((l) => (
          <div
            key={l.id}
            className="flex flex-col gap-1.5 rounded-xl border border-line bg-surface px-3 py-2.5 sm:flex-row sm:items-center"
          >
            <span className="flex-1 text-sm font-medium text-ink">{l.text}</span>
            <select
              className="select w-full sm:w-64"
              value={chosen[l.id] ?? ""}
              onChange={(e) =>
                onChange({
                  ...chosen,
                  [l.id]: e.target.value,
                })
              }
              aria-label={`Match for ${l.text}`}
            >
              <option value="">Choose a match…</option>
              {right.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.text}
                </option>
              ))}
            </select>
          </div>
        ))}
        {left.length === 0 && (
          <p className="text-xs text-muted">No matching items configured.</p>
        )}
      </div>
    );
  }

  if (question.qtype === "ordering") {
    const items = question.items ?? [];
    const order =
      Array.isArray(value) && value.length > 0
        ? (value as string[])
        : items.map((i) => i.id);
    const textFor = (id: string) =>
      items.find((i) => i.id === id)?.text ?? id;
    const move = (from: number, dir: -1 | 1) => {
      const to = from + dir;
      if (to < 0 || to >= order.length) return;
      const copy = [...order];
      [copy[from], copy[to]] = [copy[to], copy[from]];
      onChange(copy);
    };
    return (
      <ol className="space-y-1.5">
        {order.map((id, i) => (
          <li
            key={id}
            className="flex items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2"
          >
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-surface-2 text-[0.62rem] font-bold text-muted">
              {i + 1}
            </span>
            <span className="min-w-0 flex-1 text-sm font-medium text-ink">
              {textFor(id)}
            </span>
            <button
              type="button"
              onClick={() => move(i, -1)}
              disabled={i === 0}
              className="grid h-7 w-7 place-items-center rounded-lg text-muted transition hover:bg-surface-2 hover:text-ink disabled:opacity-30"
              aria-label={`Move ${textFor(id)} up`}
            >
              <ChevronUp size={14} />
            </button>
            <button
              type="button"
              onClick={() => move(i, 1)}
              disabled={i === order.length - 1}
              className="grid h-7 w-7 place-items-center rounded-lg text-muted transition hover:bg-surface-2 hover:text-ink disabled:opacity-30"
              aria-label={`Move ${textFor(id)} down`}
            >
              <ChevronDown size={14} />
            </button>
          </li>
        ))}
      </ol>
    );
  }

  // descriptive
  const text = typeof value === "string" ? value : "";
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  const limit = question.word_limit;
  return (
    <div>
      <textarea
        className="input min-h-40 resize-y"
        value={text}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Write your answer here…"
        aria-label="Your answer"
      />
      <div className="mt-1 flex items-center justify-between text-[0.62rem] text-muted">
        <span>{words} words</span>
        {limit ? (
          <span className={words > limit ? "font-bold text-warning" : ""}>
            Suggested limit: {limit} words
          </span>
        ) : (
          <span>This answer is marked by a teacher.</span>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// result
// ---------------------------------------------------------------------------

function AttemptResult({
  exam,
  attempt,
  onExit,
}: {
  exam: AttemptPayload["exam"];
  attempt:
    | AttemptPayload["attempt"]
    | AttemptSummary;
  onExit: () => void;
}) {
  const evaluated = attempt.status === "evaluated";
  const visible = Boolean(attempt.result_visible) && evaluated;
  const score = "score" in attempt ? attempt.score : null;
  const maxMarks = attempt.max_marks ?? exam.total_marks;
  const percentage =
    visible && score !== null && maxMarks > 0
      ? Math.round((score / maxMarks) * 100)
      : null;
  const passed =
    percentage !== null && score !== null ? score >= exam.passing_marks : null;
  const manualPending = attempt.manual_pending ?? 0;

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="panel relative overflow-hidden p-6 text-center sm:p-8">
        <div aria-hidden className="absolute inset-0 hero-glow opacity-30" />
        <div className="relative">
          <span
            className={`mx-auto grid h-16 w-16 place-items-center rounded-2xl text-white shadow-xl ${
              visible
                ? passed
                  ? "bg-gradient-to-br from-emerald-500 to-teal-600 shadow-emerald-500/30"
                  : "bg-gradient-to-br from-rose-500 to-pink-600 shadow-rose-500/30"
                : "bg-gradient-to-br from-indigo-500 to-violet-600 shadow-indigo-500/30"
            }`}
          >
            {visible ? <Trophy size={28} /> : <Send size={26} />}
          </span>
          <h2 className="mt-4 font-display text-xl font-extrabold tracking-tight text-ink">
            {visible
              ? passed
                ? "Paper cleared"
                : "Paper submitted"
              : "Paper submitted"}
          </h2>
          <p className="mt-1 text-sm text-muted">{exam.title}</p>

          {visible && percentage !== null ? (
            <>
              <div className="mx-auto mt-5 max-w-xs">
                <div className="flex items-end justify-center gap-2">
                  <span className="font-display text-5xl font-extrabold leading-none text-ink">
                    {percentage}%
                  </span>
                  <span className="pb-1 text-xs text-muted">score</span>
                </div>
                <p className="mt-1 text-sm font-semibold text-ink">
                  {fmtMarks(score ?? 0)} / {fmtMarks(maxMarks)} marks
                </p>
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-line">
                  <div
                    className={`h-full rounded-full ${
                      passed ? "bg-success" : "bg-danger"
                    }`}
                    style={{ width: `${Math.min(100, percentage)}%` }}
                  />
                </div>
                <p
                  className={`mt-2 text-xs font-bold ${
                    passed ? "text-success" : "text-danger"
                  }`}
                >
                  {passed
                    ? `Passed · pass mark ${fmtMarks(exam.passing_marks)}`
                    : `Below the pass mark of ${fmtMarks(exam.passing_marks)}`}
                </p>
              </div>
            </>
          ) : (
            <div className="mx-auto mt-4 max-w-sm rounded-xl border border-line bg-surface-2/50 px-4 py-3 text-sm leading-relaxed text-muted">
              {manualPending > 0 ? (
                <>
                  <span className="font-bold text-ink">
                    {manualPending} descriptive answer
                    {manualPending === 1 ? "" : "s"}
                  </span>{" "}
                  are waiting for teacher marking. Your score appears after the
                  college releases results.
                </>
              ) : (
                "Your attempt is safely recorded. The college will release the result according to the exam schedule."
              )}
            </div>
          )}

          <div className="mt-5 flex flex-wrap items-center justify-center gap-2 text-[0.64rem] text-muted">
            <span className="chip">
              <Clock size={10} /> Submitted{" "}
              {attempt.submitted_at ? fmtDateTime(attempt.submitted_at) : ""}
            </span>
            {"auto_submitted" in attempt && attempt.auto_submitted && (
              <span className="chip chip-warning">Auto-submitted at deadline</span>
            )}
            <span className="chip">{exam.subject}</span>
          </div>
        </div>
      </div>

      <div className="flex justify-center">
        <button onClick={onExit} className="btn btn-primary">
          <ArrowLeft size={14} /> Back to my exams
        </button>
      </div>
    </div>
  );
}
