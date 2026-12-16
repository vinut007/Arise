"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Radio,
  Timer,
  Users,
  X,
} from "lucide-react";
import {
  appGet,
  appPost,
  fmtDateTime,
  type ExamMonitor,
  type MonitorStudent,
} from "@/lib/app-api";
import { ConfirmButton } from "@/components/dashboard/MembersView";
import { useToast } from "@/components/dashboard/Toast";

/** How often the monitor re-syncs with the server while it is open. */
const POLL_MS = 5000;
/** A student with no autosave for this long is flagged as stalled. */
const STALLED_AFTER_MS = 180_000;

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** `h:mm:ss` (or `mm:ss`) countdown from a millisecond delta. */
function countdown(ms: number): string {
  if (ms <= 0) return "00:00";
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

/** "12s ago" / "3m ago" — measured on the server clock, so no skew. */
function ago(iso: string | null, serverNow: number): string {
  if (!iso) return "never";
  const secs = Math.max(
    0,
    Math.round((serverNow - new Date(iso).getTime()) / 1000),
  );
  if (secs < 60) return `${secs}s ago`;
  if (secs < 3600) return `${Math.floor(secs / 60)}m ago`;
  return `${Math.floor(secs / 3600)}h ago`;
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

function filterStudents(list: MonitorStudent[], needle: string): MonitorStudent[] {
  const n = needle.trim().toLowerCase();
  if (!n) return list;
  return list.filter(
    (s) =>
      s.student_name.toLowerCase().includes(n) ||
      s.email.toLowerCase().includes(n) ||
      (s.institutional_id ?? "").toLowerCase().includes(n),
  );
}

function urgencyClass(leftMs: number): string {
  if (leftMs <= 60_000) return "chip-danger";
  if (leftMs <= 300_000) return "chip-warning";
  return "chip";
}

/**
 * The teacher's real-time window into a running paper: the full eligible
 * roster (including students who never opened it), server-owned countdowns,
 * answer progress, stalls, late joiners and a per-question progress grid.
 */
export default function LiveMonitor({
  examId,
  query,
  onEnded,
}: {
  examId: string;
  query: string;
  onEnded: () => void;
}) {
  const toast = useToast();
  const [data, setData] = useState<ExamMonitor | null>(null);
  const [failed, setFailed] = useState(false);
  const [auto, setAuto] = useState(true);
  const [fetchedAt, setFetchedAt] = useState(() => Date.now());
  const [tick, setTick] = useState(() => Date.now());

  const load = useCallback(async () => {
    const res = await appGet<ExamMonitor>(`/api/v1/exams/${examId}/monitor`);
    if (res) {
      setData(res);
      setFetchedAt(Date.now());
      setFailed(false);
    } else {
      setFailed(true);
    }
  }, [examId]);

  useEffect(() => {
    const __t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(__t);
  }, [load]);

  useEffect(() => {
    if (!auto) return;
    const id = window.setInterval(() => void load(), POLL_MS);
    return () => window.clearInterval(id);
  }, [auto, load]);

  // One tick per second keeps every countdown honest between polls.
  useEffect(() => {
    const id = window.setInterval(() => setTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const serverNow = data
    ? new Date(data.server_now).getTime() + Math.max(0, tick - fetchedAt)
    : tick;

  const filtered = useMemo(
    () => filterStudents(data?.students ?? [], query),
    [data, query],
  );
  const writing = useMemo(
    () =>
      filtered
        .filter((s) => s.status === "in_progress")
        .sort((a, b) => {
          const left = (s: MonitorStudent) =>
            s.deadline_at ? new Date(s.deadline_at).getTime() : Number.MAX_VALUE;
          return left(a) - left(b);
        }),
    [filtered],
  );
  const waiting = useMemo(
    () => filtered.filter((s) => s.status === "not_started"),
    [filtered],
  );

  async function endAttempt(student: MonitorStudent) {
    if (!student.attempt_id) return;
    const res = await appPost<{ ok: boolean }>(
      `/api/v1/exams/${examId}/attempts/${student.attempt_id}/end`,
    );
    if (!res.ok) {
      toast.push("error", res.error ?? "Could not end this attempt.");
      return;
    }
    toast.push(
      "success",
      `${student.student_name}'s attempt was ended and evaluated.`,
    );
    void load();
    onEnded();
  }

  if (!data) {
    return (
      <div className="panel flex flex-col items-center gap-3 p-14">
        {failed ? (
          <>
            <AlertTriangle size={22} className="text-warning" />
            <p className="text-sm font-semibold text-ink">
              The live monitor could not connect
            </p>
            <p className="max-w-xs text-center text-xs text-muted">
              Check your connection — the room keeps polling and will recover
              automatically.
            </p>
            <button onClick={() => void load()} className="btn btn-secondary">
              Try again
            </button>
          </>
        ) : (
          <>
            <Loader2 size={22} className="animate-spin text-brand" />
            <p className="text-sm font-semibold text-ink">
              Connecting to the live room…
            </p>
          </>
        )}
      </div>
    );
  }

  const exam = data.exam;
  const s = data.summary;
  const startMs = new Date(exam.start_at).getTime();
  const endMs = new Date(exam.end_at).getTime();
  const span = Math.max(1, endMs - startMs);
  const windowPct = Math.min(100, Math.max(0, ((serverNow - startMs) / span) * 100));
  const eligible = Math.max(1, s.eligible);
  const seg = (n: number) => `${Math.min(100, (n / eligible) * 100)}%`;
  const closingIn = endMs - serverNow;
  const alerts = {
    missing: s.missing,
    stalled: s.stalled,
    late: s.late,
  };

  return (
    <div className="space-y-4">
      {/* --------------------------- session strip --------------------------- */}
      <div className="panel overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className={`chip ${
                data.phase === "open"
                  ? "chip-success"
                  : data.phase === "scheduled"
                    ? "chip-warning"
                    : ""
              }`}
            >
              {data.phase === "open" && (
                <span
                  className="h-1.5 w-1.5 animate-pulse rounded-full bg-success"
                  aria-hidden
                />
              )}
              {data.phase === "open"
                ? "Room open"
                : data.phase === "scheduled"
                  ? "Not open yet"
                  : "Window closed"}
            </span>
            <span className="text-[0.66rem] text-muted">
              {fmtDateTime(exam.start_at)} → {fmtDateTime(exam.end_at)}
            </span>
            <span className="chip">{exam.duration_minutes} min</span>
            {data.can_manage ? (
              <span className="chip chip-brand">You can intervene</span>
            ) : (
              <span className="chip">Read-only monitor</span>
            )}
          </div>
          <div className="flex items-center gap-3">
            <div className="text-right">
              <p className="text-[0.58rem] font-bold uppercase tracking-wider text-muted">
                {data.phase === "scheduled"
                  ? "Opens in"
                  : data.phase === "closed"
                    ? "Closed"
                    : "Closes in"}
              </p>
              <p className="font-display text-lg font-extrabold tabular-nums leading-tight text-ink">
                {data.phase === "closed" ? "—" : countdown(closingIn)}
              </p>
            </div>
            <button
              onClick={() => setAuto((v) => !v)}
              role="switch"
              aria-checked={auto}
              aria-label="Toggle live refresh"
              className="inline-flex items-center gap-1.5 text-[0.64rem] font-semibold text-muted transition hover:text-ink"
            >
              <span
                className={`flex h-4 w-8 items-center rounded-full px-0.5 transition ${
                  auto ? "bg-success" : "bg-surface-2 ring-1 ring-line"
                }`}
              >
                <span
                  className={`h-3 w-3 rounded-full bg-white shadow transition ${
                    auto ? "translate-x-4" : "translate-x-0"
                  }`}
                />
              </span>
              Auto
            </button>
          </div>
        </div>
        <div className="h-1.5 w-full bg-surface-2">
          <div
            className={`h-full transition-all duration-1000 ${
              data.phase === "open" ? "bg-brand" : "bg-line"
            }`}
            style={{ width: `${windowPct}%` }}
          />
        </div>
      </div>

      {/* ----------------------------- alerts ------------------------------- */}
      {(alerts.missing > 0 || alerts.stalled > 0 || alerts.late > 0) && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-2xl border border-warning/30 bg-warning/5 px-4 py-3">
          <span className="flex items-center gap-1.5 text-[0.7rem] font-bold text-warning">
            <AlertTriangle size={13} /> Needs attention
          </span>
          {alerts.missing > 0 && (
            <span className="text-[0.7rem] font-semibold text-muted">
              <b className="text-ink">{alerts.missing}</b> still haven&apos;t
              opened the paper
            </span>
          )}
          {alerts.stalled > 0 && (
            <span className="text-[0.7rem] font-semibold text-muted">
              <b className="text-ink">{alerts.stalled}</b> writing but idle 3+
              minutes
            </span>
          )}
          {alerts.late > 0 && (
            <span className="text-[0.7rem] font-semibold text-muted">
              <b className="text-ink">{alerts.late}</b> joined 15+ minutes late
            </span>
          )}
        </div>
      )}

      {/* -------------------------- participation --------------------------- */}
      <div className="panel px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 text-[0.68rem] font-bold text-ink">
            <Users size={13} className="text-brand" /> Participation
          </p>
          <p className="text-[0.64rem] font-semibold text-muted">
            {s.participation_pct}% started · {s.writing} writing ·{" "}
            {s.submitted} done · {s.not_started} not started
          </p>
        </div>
        <div className="mt-2.5 flex h-2.5 w-full overflow-hidden rounded-full bg-line">
          <div
            className="h-full bg-brand transition-all duration-500"
            style={{ width: seg(s.writing) }}
            title={`${s.writing} writing`}
          />
          <div
            className="h-full bg-success transition-all duration-500"
            style={{ width: seg(s.submitted) }}
            title={`${s.submitted} submitted`}
          />
        </div>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[0.6rem] font-semibold text-muted">
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-brand" /> Writing now
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-success" /> Submitted
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-line ring-1 ring-line" />{" "}
            Not started
          </span>
          <span className="ml-auto">
            Avg progress {s.avg_progress}% · avg time left{" "}
            {countdown(s.avg_seconds_left * 1000)}
          </span>
        </div>
      </div>

      {/* ------------------------- writing now ------------------------------ */}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="panel overflow-hidden lg:col-span-2">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <p className="flex items-center gap-1.5 text-[0.68rem] font-bold text-ink">
              <Radio size={13} className="text-success" /> Writing now
              <span className="chip chip-warning !py-0">{writing.length}</span>
            </p>
            <p className="text-[0.6rem] text-muted">
              Sorted by most urgent deadline
            </p>
          </div>

          {s.eligible === 0 ? (
            <div className="px-5 py-12 text-center">
              <p className="font-display text-sm font-extrabold text-ink">
                No students match this audience yet
              </p>
              <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-muted">
                Enrol students in the class group before the room can open.
              </p>
            </div>
          ) : writing.length === 0 ? (
            <div className="px-5 py-12 text-center">
              <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-surface-2 text-muted">
                <Activity size={22} />
              </span>
              <p className="mt-3 font-display text-sm font-extrabold text-ink">
                No one is writing right now
              </p>
              <p className="mx-auto mt-1 max-w-xs text-xs leading-relaxed text-muted">
                {query
                  ? "No writing student matches your search."
                  : "Attempts appear here the moment a student starts, with their server-owned deadline."}
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-line">
              {writing.map((st) => {
                const deadlineMs = st.deadline_at
                  ? new Date(st.deadline_at).getTime()
                  : serverNow;
                const leftMs = deadlineMs - serverNow;
                const stalled = st.flags.includes("stalled");
                return (
                  <li key={st.student_id} className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 text-[0.6rem] font-bold text-white">
                        {initials(st.student_name)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-1.5 truncate text-sm font-bold text-ink">
                          <span className="truncate">{st.student_name}</span>
                          {st.flags.includes("late") && (
                            <span className="chip chip-warning !py-0 !text-[0.55rem]">
                              late
                            </span>
                          )}
                          {stalled && (
                            <span className="chip chip-danger !py-0 !text-[0.55rem]">
                              idle
                            </span>
                          )}
                        </p>
                        <p className="truncate text-[0.64rem] text-muted">
                          {st.institutional_id ?? st.email} · started{" "}
                          {ago(st.started_at, serverNow)}
                        </p>
                      </div>

                      <span className={`chip ${urgencyClass(leftMs)}`}>
                        <Timer size={9} /> {countdown(leftMs)}
                      </span>

                      <span className="text-[0.64rem] font-semibold text-muted">
                        {st.answered_count}/{st.questions_count}
                      </span>
                      <div className="w-24">
                        <div className="h-1.5 overflow-hidden rounded-full bg-line">
                          <div
                            className="h-full rounded-full bg-brand transition-all duration-500"
                            style={{ width: `${st.progress_pct}%` }}
                          />
                        </div>
                      </div>
                      <span className="w-9 text-right text-[0.62rem] font-bold tabular-nums text-ink">
                        {st.progress_pct}%
                      </span>

                      <span className="w-20 text-right text-[0.6rem] text-muted">
                        {st.last_saved_at
                          ? `saved ${ago(st.last_saved_at, serverNow)}`
                          : "no autosave"}
                      </span>

                      {data.can_manage && st.attempt_id && (
                        <ConfirmButton
                          onConfirm={() => void endAttempt(st)}
                          className="!text-danger"
                        >
                          <X size={11} /> End
                        </ConfirmButton>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* ---------------------- waiting + activity ---------------------- */}
        <div className="space-y-4">
          <div className="panel overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <p className="text-[0.68rem] font-bold text-ink">Not started</p>
              <span className="chip !py-0">{s.not_started}</span>
            </div>
            {waiting.length === 0 ? (
              <p className="px-4 py-5 text-center text-[0.66rem] text-muted">
                Everyone has opened the paper.
              </p>
            ) : (
              <ul className="max-h-72 divide-y divide-line overflow-y-auto scrollbar-thin">
                {waiting.map((st) => (
                  <li key={st.student_id} className="flex items-center gap-2 px-4 py-2.5">
                    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-surface-2 text-[0.55rem] font-bold text-muted">
                      {initials(st.student_name)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[0.75rem] font-bold text-ink">
                        {st.student_name}
                      </p>
                      <p className="truncate text-[0.6rem] text-muted">
                        {st.institutional_id ?? st.email}
                      </p>
                    </div>
                    {st.flags.includes("missing") ? (
                      <span className="chip chip-danger !py-0 !text-[0.55rem]">
                        missing
                      </span>
                    ) : (
                      <span className="text-[0.58rem] text-muted">
                        {ago(exam.start_at, serverNow)}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="panel overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <p className="text-[0.68rem] font-bold text-ink">
                Activity
              </p>
              <span className="text-[0.58rem] text-muted">latest first</span>
            </div>
            {data.events.length === 0 ? (
              <p className="px-4 py-5 text-center text-[0.66rem] text-muted">
                No activity yet.
              </p>
            ) : (
              <ul className="max-h-56 space-y-2 overflow-y-auto px-4 py-3 scrollbar-thin">
                {data.events.map((e, i) => (
                  <li key={`${e.at}-${i}`} className="flex items-center gap-2 text-[0.66rem]">
                    <span
                      className={`grid h-5 w-5 shrink-0 place-items-center rounded-full ${
                        e.type === "submitted"
                          ? "bg-success/15 text-success"
                          : "bg-brand/10 text-brand"
                      }`}
                    >
                      {e.type === "submitted" ? (
                        <CheckCircle2 size={11} />
                      ) : (
                        <Activity size={11} />
                      )}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-ink">
                      <b className="font-bold">{e.student_name}</b>{" "}
                      {e.type === "submitted" ? "submitted" : "started"}
                    </span>
                    <span className="shrink-0 tabular-nums text-muted">
                      {ago(e.at, serverNow)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>

      {/* ------------------------ question progress ------------------------- */}
      <div className="panel px-4 py-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[0.68rem] font-bold text-ink">
            Question progress
          </p>
          <p className="text-[0.6rem] text-muted">
            Answered across the {writing.length} live attempt
            {writing.length === 1 ? "" : "s"} — a flat bar means the whole room
            is stuck on that item
          </p>
        </div>

        {writing.length === 0 || data.questions.length === 0 ? (
          <p className="mt-3 rounded-xl border border-line bg-surface-2/30 px-3 py-3 text-center text-[0.66rem] text-muted">
            Per-question progress appears as soon as a student starts writing.
          </p>
        ) : (
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {data.questions.map((q) => {
              const denom = q.writing || writing.length;
              const pctDone = denom > 0 ? Math.round((q.answered / denom) * 100) : 0;
              return (
                <div
                  key={q.question_id}
                  className="flex items-center gap-2.5 rounded-xl border border-line bg-surface-2/30 px-3 py-2"
                >
                  <span className="w-8 shrink-0 text-[0.6rem] font-bold text-muted">
                    Q{q.position}
                  </span>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-line">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        pctDone >= 80
                          ? "bg-success"
                          : pctDone >= 40
                            ? "bg-brand"
                            : "bg-warning"
                      }`}
                      style={{ width: `${pctDone}%` }}
                    />
                  </div>
                  <span className="w-14 shrink-0 text-right text-[0.6rem] font-bold tabular-nums text-ink">
                    {q.answered}/{denom}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
