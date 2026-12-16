"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowRight,
  CalendarDays,
  ClipboardCheck,
  ClipboardList,
  FileText,
  Flag,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Timer,
  Users,
} from "lucide-react";
import {
  appGet,
  fmtDateTime,
  fmtMarks,
  type ExamListItem,
} from "@/lib/app-api";
import { useToast } from "@/components/dashboard/Toast";
import ExamStudio from "@/components/dashboard/exam/ExamStudio";
import ExamControlCenter from "@/components/dashboard/exam/ExamControlCenter";
import StudentExamPortal from "@/components/dashboard/exam/StudentExamPortal";

type View =
  | { mode: "list" }
  | { mode: "studio"; examId: string | null }
  | { mode: "control"; examId: string };

type Filter = "all" | "draft" | "published" | "results";

export default function ExamsView({ role }: { role: string }) {
  if (role === "student") return <StudentExamPortal />;
  return <StaffExams role={role} />;
}

function StaffExams({ role }: { role: string }) {
  const toast = useToast();
  const [view, setView] = useState<View>({ mode: "list" });
  const [items, setItems] = useState<ExamListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  // Wall-clock anchor for "scheduled vs live" math; refreshed once a minute so
  // render stays pure (react-hooks/purity) while the list stays truthful.
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setRefreshing(true);
    const data = await appGet<{ items: ExamListItem[] }>("/api/v1/exams");
    setItems(data?.items ?? []);
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    const __t = window.setTimeout(() => void load(true), 0);
    return () => window.clearTimeout(__t);
  }, [load]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const stats = useMemo(() => {
    const live = items.reduce((n, e) => n + e.live, 0);
    const pending = items.reduce((n, e) => n + e.pending_manual, 0);
    const drafts = items.filter((e) => e.status === "draft").length;
    const scheduled = items.filter(
      (e) => e.status === "published" && new Date(e.start_at).getTime() > now,
    ).length;
    return { live, pending, drafts, scheduled };
  }, [items, now]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return items.filter((e) => {
      if (filter === "draft" && e.status !== "draft") return false;
      if (filter === "published" && e.status !== "published") return false;
      if (filter === "results" && !e.results_published_at) return false;
      if (!needle) return true;
      return (
        e.title.toLowerCase().includes(needle) ||
        e.subject.toLowerCase().includes(needle) ||
        e.course.toLowerCase().includes(needle) ||
        e.tenant_name.toLowerCase().includes(needle)
      );
    });
  }, [items, filter, query]);

  if (view.mode === "studio") {
    return (
      <ExamStudio
        examId={view.examId}
        onClose={() => setView({ mode: "list" })}
        onSaved={(id, published) => {
          void load(true);
          setView(published ? { mode: "control", examId: id } : { mode: "list" });
        }}
      />
    );
  }

  if (view.mode === "control") {
    return (
      <ExamControlCenter
        examId={view.examId}
        onBack={() => {
          setView({ mode: "list" });
          void load(true);
        }}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="kicker">Examinations</p>
          <h2 className="mt-1 font-display text-xl font-extrabold tracking-tight text-ink">
            Teacher studio &amp; exam control centre
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            Build a paper, publish it to an eligible class, monitor attempts live
            and release results — all with server-authoritative timing and
            answer-key protection.
          </p>
        </div>
        <div className="flex items-center gap-2">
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
          {role !== "super_admin" && (
            <button
              onClick={() => setView({ mode: "studio", examId: null })}
              className="btn btn-primary"
            >
              <Plus size={14} /> New exam
            </button>
          )}
        </div>
      </div>

      {role === "super_admin" && (
        <div className="flex items-start gap-2 rounded-xl border border-line bg-surface-2/40 px-3.5 py-2.5">
          <ShieldCheck size={14} className="mt-0.5 shrink-0 text-brand" />
          <p className="text-[0.68rem] leading-relaxed text-muted">
            You are viewing papers across every college. Switch to a college
            teacher or admin account to author and publish an exam.
          </p>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <Kpi icon={FileText} label="Papers" value={String(items.length)} hint={`${stats.drafts} draft${stats.drafts === 1 ? "" : "s"}`} />
        <Kpi icon={Activity} label="Live attempts" value={String(stats.live)} hint="Writing right now" tone={stats.live > 0 ? "warning" : "neutral"} />
        <Kpi icon={Flag} label="Awaiting marking" value={String(stats.pending)} hint="Descriptive answers" tone={stats.pending > 0 ? "warning" : "success"} />
        <Kpi icon={CalendarDays} label="Scheduled" value={String(stats.scheduled)} hint="Opening later" />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1 rounded-xl border border-line bg-surface-2/50 p-1">
          {(
            [
              { id: "all" as const, label: "All papers" },
              { id: "draft" as const, label: "Drafts" },
              { id: "published" as const, label: "Published" },
              { id: "results" as const, label: "Results out" },
            ]
          ).map((f) => (
            <button
              key={f.id}
              onClick={() => setFilter(f.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                filter === f.id
                  ? "bg-surface text-ink shadow-sm"
                  : "text-muted hover:text-ink"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-64">
          <Search
            size={14}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
          />
          <input
            className="input !py-1.5 !pl-8"
            placeholder="Search title, subject, course…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search exams"
          />
        </div>
      </div>

      {loading ? (
        <div className="space-y-2.5">
          {[0, 1, 2].map((i) => (
            <div key={i} className="panel h-28 animate-pulse p-4">
              <div className="h-4 w-1/3 rounded bg-surface-2" />
              <div className="mt-2 h-3 w-1/4 rounded bg-surface-2" />
              <div className="mt-5 h-8 w-full rounded-xl bg-surface-2" />
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="panel relative overflow-hidden px-6 py-14 text-center">
          <div aria-hidden className="absolute inset-0 hero-glow opacity-30" />
          <div className="relative">
            <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-xl shadow-indigo-500/25">
              <ClipboardList size={24} />
            </span>
            <h3 className="mt-4 font-display text-lg font-extrabold text-ink">
              {items.length === 0 ? "Create your first examination" : "No papers match"}
            </h3>
            <p className="mx-auto mt-1 max-w-md text-sm leading-relaxed text-muted">
              {items.length === 0
                ? "Use the studio to build questions manually, import JSON or paste rows from Excel. Review every answer key before publishing."
                : "Try a different filter or search term — every paper stays tenant-isolated."}
            </p>
            {items.length === 0 && role !== "super_admin" && (
              <button
                onClick={() => setView({ mode: "studio", examId: null })}
                className="btn btn-primary mt-5"
              >
                <Plus size={14} /> Open teacher studio
              </button>
            )}
          </div>
        </div>
      ) : (
        <ul className="space-y-2.5">
          {filtered.map((exam) => (
            <ExamListCard
              key={exam.id}
              exam={exam}
              now={now}
              showTenant={role === "super_admin"}
              onOpen={() =>
                setView(
                  exam.status === "draft"
                    ? { mode: "studio", examId: exam.id }
                    : { mode: "control", examId: exam.id },
                )
              }
            />
          ))}
        </ul>
      )}

      {items.length > 0 && (
        <p className="flex items-center justify-center gap-1.5 text-[0.62rem] text-muted">
          <ShieldCheck size={11} className="text-success" />
          Tenant-isolated · answer keys server-side · every publish and release is
          audited
        </p>
      )}
    </div>
  );
}

function Kpi({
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

function ExamListCard({
  exam,
  now,
  showTenant,
  onOpen,
}: {
  exam: ExamListItem;
  now: number;
  showTenant: boolean;
  onOpen: () => void;
}) {
  const start = new Date(exam.start_at).getTime();
  const end = new Date(exam.end_at).getTime();
  const phase =
    exam.status === "draft"
      ? "Draft"
      : now < start
        ? "Scheduled"
        : now <= end
          ? "Live window"
          : "Window closed";

  const statusChip =
    exam.status === "draft"
      ? "chip-warning"
      : exam.results_published_at
        ? "chip-success"
        : "chip-brand";

  return (
    <li className="panel p-4 transition hover:border-brand/30">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand">
            <ClipboardList size={17} />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className={`chip !py-0.5 ${statusChip}`}>
                {phase}
              </span>
              <span className="chip !py-0.5 capitalize">{exam.exam_type}</span>
              {exam.show_result_immediately && (
                <span className="chip !py-0.5">Instant result</span>
              )}
              {showTenant && (
                <span className="chip !py-0.5">{exam.tenant_name}</span>
              )}
            </div>
            <h3 className="mt-1.5 truncate font-display text-base font-extrabold text-ink">
              {exam.title}
            </h3>
            <p className="mt-0.5 truncate text-[0.7rem] text-muted">
              {exam.subject} · {exam.course} · {exam.class}
              {exam.section !== "All" ? ` · Sec ${exam.section}` : ""}
              {exam.created_by_name ? ` · ${exam.created_by_name}` : ""}
            </p>
            <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[0.62rem] text-muted">
              <CalendarDays size={10} />
              {fmtDateTime(exam.start_at)} → {fmtDateTime(exam.end_at)}
            </p>
          </div>
        </div>

        <button
          onClick={onOpen}
          className={`btn ${exam.status === "draft" ? "btn-secondary" : "btn-primary"}`}
        >
          {exam.status === "draft" ? (
            <>
              <Sparkles size={14} /> Open studio
            </>
          ) : (
            <>
              <Activity size={14} /> Control centre
            </>
          )}
          <ArrowRight size={14} />
        </button>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-1.5 sm:grid-cols-5">
        <MiniMetric icon={FileText} label="Questions" value={String(exam.questions_count)} />
        <MiniMetric icon={ClipboardCheck} label="Marks" value={fmtMarks(exam.total_marks)} />
        <MiniMetric icon={Timer} label="Duration" value={`${exam.duration_minutes}m`} />
        <MiniMetric
          icon={Users}
          label="Submissions"
          value={String(exam.submissions)}
          tone={exam.submissions > 0 ? "brand" : "neutral"}
        />
        <MiniMetric
          icon={Activity}
          label={exam.live > 0 ? "Writing now" : "Awaiting marking"}
          value={String(exam.live > 0 ? exam.live : exam.pending_manual)}
          tone={exam.live > 0 || exam.pending_manual > 0 ? "warning" : "neutral"}
        />
      </div>

      {exam.results_published_at && (
        <p className="mt-2 flex items-center gap-1.5 text-[0.62rem] font-semibold text-success">
          <ShieldCheck size={11} />
          Results released {fmtDateTime(exam.results_published_at)}
        </p>
      )}
    </li>
  );
}

function MiniMetric({
  icon: Icon,
  label,
  value,
  tone = "neutral",
}: {
  icon: React.ComponentType<{ size?: number | string; className?: string }>;
  label: string;
  value: string;
  tone?: "neutral" | "brand" | "warning";
}) {
  return (
    <div
      className={`rounded-md border px-2.5 py-2 ${
        tone === "warning"
          ? "border-warning/25 bg-warning/5"
          : tone === "brand"
            ? "border-brand/20 bg-brand-soft/40"
            : "border-line bg-surface-2/30"
      }`}
    >
      <p className="flex items-center gap-1 text-[0.64rem] text-muted">
        <Icon size={9} /> {label}
      </p>
      <p className="mt-0.5 font-display text-sm font-semibold leading-none text-ink tabular-nums">
        {value}
      </p>
    </div>
  );
}
