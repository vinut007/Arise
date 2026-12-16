"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  BarChart3,
  ClipboardCheck,
  Download,
  Flag,
  Gauge,
  Loader2,
  Trophy,
  Users,
} from "lucide-react";
import {
  appGet,
  fmtMarks,
  type ExamListItem,
  type StudentExam,
  type SubmissionRow,
  type SubmissionsResponse,
} from "@/lib/app-api";
import { useToast } from "@/components/dashboard/Toast";
import type { DashTab } from "@/components/dashboard/CommandPalette";

function pct(score: number | null, max: number): number | null {
  if (score === null || max <= 0) return null;
  return Math.round((score / max) * 1000) / 10;
}

function Stat({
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
    <div className="flex flex-col gap-1 rounded-lg border border-line bg-surface p-5">
      <p className="text-xs font-medium text-muted">{label}</p>
      <p
        className={`font-display text-[1.75rem] font-semibold leading-none tabular-nums ${
          tone === "warning"
            ? "text-warning"
            : tone === "success"
              ? "text-success"
              : "text-ink"
        }`}
      >
        {value}
      </p>
      <p className="text-[0.72rem] leading-relaxed text-muted">{hint}</p>
    </div>
  );
}

export default function AnalyticsView({
  role,
  onNavigate,
}: {
  role: string;
  onNavigate: (tab: DashTab) => void;
}) {
  if (role === "student") return <StudentAnalytics onNavigate={onNavigate} />;
  return <StaffAnalytics onNavigate={onNavigate} />;
}

/* ------------------------------- student -------------------------------- */

function StudentAnalytics({ onNavigate }: { onNavigate: (tab: DashTab) => void }) {
  const toast = useToast();
  const [exams, setExams] = useState<StudentExam[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    (async () => {
      const data = await appGet<{ items: StudentExam[] }>("/api/v1/exams/student/exams");
      if (!alive) return;
      setExams(data?.items ?? []);
      setLoading(false);
    })();
    return () => {
      alive = false;
    };
  }, []);

  const released = useMemo(
    () => exams.filter((e) => e.attempt?.result_visible === true),
    [exams],
  );
  const percentages = useMemo(
    () =>
      released
        .map((e) => pct(e.attempt?.score ?? null, e.total_marks))
        .filter((v): v is number => v !== null),
    [released],
  );
  const average = percentages.length
    ? Math.round((percentages.reduce((a, b) => a + b, 0) / percentages.length) * 10) / 10
    : null;
  const best = percentages.length ? Math.max(...percentages) : null;
  const passed = percentages.filter((p, i) => {
    const exam = released[i];
    return exam ? (exam.attempt?.score ?? -1) >= exam.passing_marks : false;
  }).length;

  function exportCsv() {
    const escape = (v: unknown) => {
      const s = String(v ?? "");
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const rows = exams.map((e) => [
      e.title,
      e.subject,
      e.attempt?.status ?? "not started",
      e.attempt?.score ?? "",
      e.total_marks,
      pct(e.attempt?.score ?? null, e.total_marks) ?? "",
      e.attempt?.result_visible ? "yes" : "no",
      e.attempt?.submitted_at ?? "",
    ]);
    const csv = [
      ["Exam", "Subject", "Status", "Score", "Max marks", "Percentage", "Result released", "Submitted"],
      ...rows,
    ]
      .map((r) => r.map(escape).join(","))
      .join("\r\n");
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "my-exam-results.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast.push("success", `Exported ${exams.length} exam rows.`);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="kicker">Performance</p>
          <h2 className="mt-1 font-display text-xl font-extrabold tracking-tight text-ink">
            Results &amp; analytics
          </h2>
          <p className="mt-1 text-sm text-muted">
            Your released results at a glance. Scores appear here as soon as
            your college publishes them.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={exportCsv} disabled={exams.length === 0} className="btn btn-secondary">
            <Download size={14} /> CSV
          </button>
          <button onClick={() => onNavigate("exams")} className="btn btn-primary">
            My exams <ArrowRight size={14} />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <Stat icon={ClipboardCheck} label="Papers assigned" value={String(exams.length)} hint="Visible in your portal" />
        <Stat icon={Trophy} label="Results released" value={String(released.length)} hint="Published by your college" tone={released.length ? "success" : "neutral"} />
        <Stat icon={Gauge} label="Average" value={average !== null ? `${average}%` : "—"} hint={`${passed} passed`} tone="success" />
        <Stat icon={BarChart3} label="Best score" value={best !== null ? `${best}%` : "—"} hint="Highest released percentage" />
      </div>

      {loading ? (
        <div className="panel flex items-center gap-2 px-4 py-10 text-sm text-muted">
          <Loader2 size={16} className="animate-spin text-brand" /> Loading your results…
        </div>
      ) : exams.length === 0 ? (
        <div className="panel px-6 py-14 text-center">
          <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-brand-soft text-brand">
            <BarChart3 size={22} />
          </span>
          <h3 className="mt-3 font-display text-base font-extrabold text-ink">No results yet</h3>
          <p className="mx-auto mt-1 max-w-sm text-sm text-muted">
            When a teacher publishes an exam for your class, it appears in the
            portal with a server-timed attempt.
          </p>
        </div>
      ) : (
        <div className="panel overflow-x-auto">
          <table className="w-full min-w-[42rem] text-left">
            <thead>
              <tr className="border-b border-line bg-surface-2/40 text-[0.6rem] font-bold uppercase tracking-wider text-muted">
                <th className="px-4 py-2.5">Exam</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5 text-right">Score</th>
                <th className="px-3 py-2.5 text-right">%</th>
                <th className="px-3 py-2.5 text-right">Outcome</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {exams.map((e) => {
                const visible = e.attempt?.result_visible === true;
                const p = pct(e.attempt?.score ?? null, e.total_marks);
                const ok = visible && (e.attempt?.score ?? -1) >= e.passing_marks;
                return (
                  <tr key={e.id} className="transition hover:bg-surface-2/40">
                    <td className="px-4 py-2.5">
                      <p className="text-[0.78rem] font-bold text-ink">{e.title}</p>
                      <p className="text-[0.62rem] text-muted">{e.subject}</p>
                    </td>
                    <td className="px-3 py-2.5">
                      <span className={`chip !py-0.5 capitalize ${visible ? "chip-success" : ""}`}>
                        {(e.attempt?.status ?? "not started").replace(/_/g, " ")}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-[0.72rem] font-bold text-ink">
                      {visible && e.attempt?.score != null
                        ? `${fmtMarks(e.attempt.score)} / ${fmtMarks(e.total_marks)}`
                        : "—"}
                    </td>
                    <td className="px-3 py-2.5 text-right text-[0.7rem] font-semibold text-muted">
                      {visible && p !== null ? `${p}%` : "—"}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      {visible ? (
                        <span className={`chip !py-0.5 ${ok ? "chip-success" : "chip-danger"}`}>
                          {ok ? "Passed" : "Below pass"}
                        </span>
                      ) : (
                        <span className="text-[0.64rem] text-muted">Awaiting release</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* -------------------------------- staff --------------------------------- */

function StaffAnalytics({ onNavigate }: { onNavigate: (tab: DashTab) => void }) {
  const toast = useToast();
  const [rows, setRows] = useState<(SubmissionRow & { exam_title: string; subject: string; passing_marks: number })[]>([]);
  const [exams, setExams] = useState<ExamListItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    (async () => {
      const list = await appGet<{ items: ExamListItem[] }>("/api/v1/exams");
      const items = list?.items ?? [];
      if (!alive) return;
      setExams(items);
      const published = items.filter((e) => e.status === "published" || e.status === "closed");
      const settled = await Promise.allSettled(
        published.map((e) => appGet<SubmissionsResponse>(`/api/v1/exams/${e.id}/submissions`)),
      );
      if (!alive) return;
      const flat: (SubmissionRow & { exam_title: string; subject: string; passing_marks: number })[] = [];
      settled.forEach((res, i) => {
        if (res.status !== "fulfilled" || !res.value) return;
        const exam = published[i];
        for (const a of res.value.attempts) {
          flat.push({ ...a, exam_title: exam.title, subject: exam.subject, passing_marks: exam.passing_marks });
        }
      });
      setRows(flat);
      setLoading(false);
    })();
    return () => {
      alive = false;
    };
  }, []);

  const evaluated = useMemo(() => rows.filter((r) => r.status === "evaluated" && r.score !== null), [rows]);
  const pendingManual = useMemo(() => rows.reduce((n, r) => n + r.manual_pending, 0), [rows]);
  const passRate = useMemo(() => {
    if (evaluated.length === 0) return null;
    const passed = evaluated.filter((r) => (r.score ?? -1) >= r.passing_marks).length;
    return Math.round((passed / evaluated.length) * 100);
  }, [evaluated]);
  const avgPct = useMemo(() => {
    const values = evaluated.map((r) => pct(r.score, r.max_marks)).filter((v): v is number => v !== null);
    if (values.length === 0) return null;
    return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10;
  }, [evaluated]);

  const subjects = useMemo(() => {
    const map = new Map<string, { subject: string; attempts: number; evaluated: number; pcts: number[] }>();
    for (const r of rows) {
      const entry = map.get(r.subject) ?? { subject: r.subject, attempts: 0, evaluated: 0, pcts: [] };
      entry.attempts += 1;
      if (r.status === "evaluated" && r.score !== null) {
        entry.evaluated += 1;
        const p = pct(r.score, r.max_marks);
        if (p !== null) entry.pcts.push(p);
      }
      map.set(r.subject, entry);
    }
    return [...map.values()]
      .map((s) => ({
        ...s,
        avg: s.pcts.length ? Math.round((s.pcts.reduce((a, b) => a + b, 0) / s.pcts.length) * 10) / 10 : null,
      }))
      .sort((a, b) => b.attempts - a.attempts);
  }, [rows]);

  const perExam = useMemo(() => {
    const map = new Map<string, { title: string; subject: string; rows: typeof rows; passing: number }>();
    for (const r of rows) {
      const entry = map.get(r.exam_title) ?? { title: r.exam_title, subject: r.subject, rows: [], passing: r.passing_marks };
      entry.rows.push(r);
      map.set(r.exam_title, entry);
    }
    return [...map.values()].map((e) => {
      const graded = e.rows.filter((r) => r.status === "evaluated" && r.score !== null);
      const pcts = graded.map((r) => pct(r.score, r.max_marks)).filter((v): v is number => v !== null);
      const passed = graded.filter((r) => (r.score ?? -1) >= e.passing).length;
      return {
        title: e.title,
        subject: e.subject,
        submissions: e.rows.length,
        graded: graded.length,
        avg: pcts.length ? Math.round((pcts.reduce((a, b) => a + b, 0) / pcts.length) * 10) / 10 : null,
        passRate: graded.length ? Math.round((passed / graded.length) * 100) : null,
      };
    });
  }, [rows]);

  const top = useMemo(
    () =>
      evaluated
        .map((r) => ({ ...r, p: pct(r.score, r.max_marks) ?? 0 }))
        .sort((a, b) => b.p - a.p)
        .slice(0, 8),
    [evaluated],
  );

  function exportCsv() {
    const escape = (v: unknown) => {
      const s = String(v ?? "");
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csv = [
      ["Exam", "Subject", "Student", "Institutional ID", "Status", "Score", "Max marks", "Percentage", "Passing marks", "Outcome"],
      ...rows.map((r) => [
        r.exam_title,
        r.subject,
        r.student_name,
        r.institutional_id ?? "",
        r.status,
        r.score ?? "",
        r.max_marks,
        pct(r.score, r.max_marks) ?? "",
        r.passing_marks,
        r.score !== null && r.status === "evaluated" ? (r.score >= r.passing_marks ? "pass" : "fail") : "",
      ]),
    ]
      .map((r) => r.map(escape).join(","))
      .join("\r\n");
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "edupro-results.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast.push("success", `Exported ${rows.length} result rows.`);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="kicker">Performance</p>
          <h2 className="mt-1 font-display text-xl font-extrabold tracking-tight text-ink">
            Results &amp; analytics
          </h2>
          <p className="mt-1 text-sm text-muted">
            Pass rates, subject averages and top performers across published
            papers. Live attempts are excluded from averages until graded.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={exportCsv} disabled={rows.length === 0} className="btn btn-secondary">
            <Download size={14} /> CSV
          </button>
          <button onClick={() => onNavigate("exams")} className="btn btn-primary">
            Exam control centre <ArrowRight size={14} />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <Stat icon={ClipboardCheck} label="Papers tracked" value={String(exams.length)} hint="Drafts, published & closed" />
        <Stat icon={Users} label="Submissions" value={String(rows.length)} hint="Across published papers" />
        <Stat icon={Gauge} label="Average" value={avgPct !== null ? `${avgPct}%` : "—"} hint={`${evaluated.length} fully graded`} tone="success" />
        <Stat icon={Flag} label="Awaiting marking" value={String(pendingManual)} hint="Descriptive answers" tone={pendingManual > 0 ? "warning" : "success"} />
      </div>

      {loading ? (
        <div className="panel flex items-center gap-2 px-4 py-10 text-sm text-muted">
          <Loader2 size={16} className="animate-spin text-brand" /> Aggregating results…
        </div>
      ) : rows.length === 0 ? (
        <div className="panel px-6 py-14 text-center">
          <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-brand-soft text-brand">
            <BarChart3 size={22} />
          </span>
          <h3 className="mt-3 font-display text-base font-extrabold text-ink">No results yet</h3>
          <p className="mx-auto mt-1 max-w-sm text-sm text-muted">
            Publish an exam and let students submit — pass rates, subject
            averages and rankings build themselves here.
          </p>
        </div>
      ) : (
        <>
          <div className="grid gap-3 lg:grid-cols-2">
            <div className="panel overflow-hidden">
              <div className="border-b border-line px-4 py-3">
                <p className="font-display text-sm font-bold text-ink">Subject-wise performance</p>
              </div>
              <ul className="divide-y divide-line">
                {subjects.map((s) => (
                  <li key={s.subject} className="px-4 py-3">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold text-ink">{s.subject}</span>
                      <span className="text-xs font-semibold text-muted">
                        {s.evaluated}/{s.attempts} graded
                      </span>
                    </div>
                    <div className="meter mt-2">
                      <span style={{ width: `${s.avg ?? 0}%` }} />
                    </div>
                    <p className="mt-1 text-[0.64rem] text-muted">
                      Average {s.avg !== null ? `${s.avg}%` : "—"}
                    </p>
                  </li>
                ))}
              </ul>
            </div>

            <div className="panel overflow-hidden">
              <div className="flex items-center gap-2 border-b border-line px-4 py-3">
                <Trophy size={14} className="text-brand" />
                <p className="font-display text-sm font-bold text-ink">Top performers</p>
                {passRate !== null && (
                  <span className="chip chip-success ml-auto">Pass rate {passRate}%</span>
                )}
              </div>
              <ul className="divide-y divide-line">
                {top.length === 0 ? (
                  <li className="px-4 py-8 text-center text-xs text-muted">
                    No fully graded attempts yet.
                  </li>
                ) : (
                  top.map((r) => (
                    <li key={r.id} className="flex items-center gap-3 px-4 py-2.5">
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#243c83] to-[#3b5bdb] text-[0.58rem] font-bold text-white">
                        {r.student_name.split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? "").join("")}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[0.78rem] font-bold text-ink">{r.student_name}</p>
                        <p className="truncate text-[0.62rem] text-muted">
                          {r.institutional_id ?? r.email} · {r.exam_title}
                        </p>
                      </div>
                      <span className="font-display text-sm font-extrabold text-ink">{r.p}%</span>
                    </li>
                  ))
                )}
              </ul>
            </div>
          </div>

          <div className="panel overflow-x-auto">
            <table className="w-full min-w-[44rem] text-left">
              <thead>
                <tr className="border-b border-line bg-surface-2/40 text-[0.6rem] font-bold uppercase tracking-wider text-muted">
                  <th className="px-4 py-2.5">Exam</th>
                  <th className="px-3 py-2.5 text-right">Submissions</th>
                  <th className="px-3 py-2.5 text-right">Graded</th>
                  <th className="px-3 py-2.5 text-right">Average</th>
                  <th className="px-3 py-2.5 text-right">Pass rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {perExam.map((e) => (
                  <tr key={e.title} className="transition hover:bg-surface-2/40">
                    <td className="px-4 py-2.5">
                      <p className="text-[0.78rem] font-bold text-ink">{e.title}</p>
                      <p className="text-[0.62rem] text-muted">{e.subject}</p>
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{e.submissions}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{e.graded}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{e.avg !== null ? `${e.avg}%` : "—"}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{e.passRate !== null ? `${e.passRate}%` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
