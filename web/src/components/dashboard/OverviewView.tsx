"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ArrowRight,
  BarChart3,
  BookOpenCheck,
  Building2,
  CalendarDays,
  Check,
  ClipboardList,
  Clock3,
  GraduationCap,
  Inbox,
  Loader2,
  ShieldCheck,
  TrendingUp,
  Trophy,
  UserCheck,
  Users,
} from "lucide-react";
import type {
  ExamListItem,
  Overview,
  PendingCollege,
  PendingMember,
  StudentExam,
} from "@/lib/app-api";
import { appGet, appPost, fmtDateTime, initials, roleLabel, timeAgo } from "@/lib/app-api";
import { DistributionChart, TrendChart } from "@/components/dashboard/charts";
import { useToast } from "@/components/dashboard/Toast";
import CountUp from "@/components/ui/CountUp";

function StatCard({
  label,
  value,
  hint,
  tone = "ink",
}: {
  icon: React.ComponentType<{ size?: number }>;
  label: string;
  value: string | number;
  hint: string;
  tone?: "ink" | "brand" | "success" | "warning";
}) {
  const toneClass =
    tone === "brand"
      ? "text-brand"
      : tone === "success"
        ? "text-success"
        : tone === "warning"
          ? "text-warning"
          : "text-ink";
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-line bg-surface p-5">
      <p className="text-xs font-medium text-muted">{label}</p>
      <p
        className={`font-display text-[1.75rem] font-semibold leading-none tabular-nums ${toneClass}`}
      >
        {typeof value === "number" ? <CountUp value={value} /> : value}
      </p>
      <p className="text-[0.72rem] leading-relaxed text-muted">{hint}</p>
    </div>
  );
}

function SectionHeader({
  kicker,
  title,
  action,
}: {
  kicker: string;
  title: string;
  action?: { label: string; onClick: () => void };
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <p className="text-[0.68rem] font-medium text-muted">{kicker}</p>
        <h2 className="mt-0.5 font-display text-[1.05rem] font-semibold text-ink">
          {title}
        </h2>
      </div>
      {action && (
        <button onClick={action.onClick} className="btn btn-secondary min-h-9">
          {action.label} <ArrowRight size={12} />
        </button>
      )}
    </div>
  );
}

function ActivityFeed({ overview }: { overview: Overview }) {
  return (
    <div className="panel flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
          </span>
          <h2 className="font-display text-sm font-bold text-ink">Live activity</h2>
        </div>
        <span className="text-[0.62rem] font-semibold uppercase tracking-[0.1em] text-muted">
          latest
        </span>
      </div>
      <ul className="flex-1 divide-y divide-line">
        {overview.activity.length === 0 ? (
          <li className="px-4 py-10 text-center text-sm text-muted">
            Activity will appear as members join.
          </li>
        ) : (
          overview.activity.map((a, i) => (
            <li key={i} className="flex items-start gap-2.5 px-4 py-3">
              <span className="monogram h-7 w-7 shrink-0 text-[0.56rem]" aria-hidden>
                {initials(a.name)}
              </span>
              <div className="min-w-0">
                <p className="truncate text-[0.78rem] leading-snug text-ink">
                  <span className="font-bold">{a.name}</span>{" "}
                  <span className="text-muted">
                    {a.status === "pending"
                      ? "requested to join"
                      : a.status === "approved"
                        ? `joined as ${roleLabel(a.role).toLowerCase()}`
                        : `was ${a.status}`}
                  </span>
                </p>
                <p className="mt-0.5 text-[0.64rem] text-muted">
                  {timeAgo(a.at)}
                  {a.college && overview.role === "super_admin" ? ` · ${a.college}` : ""}
                </p>
              </div>
            </li>
          ))
        )}
      </ul>
    </div>
  );
}

function PendingMembersCard({
  rows,
  refresh,
  onSeeAll,
}: {
  rows: PendingMember[];
  refresh: () => Promise<void>;
  onSeeAll: () => void;
}) {
  const { push } = useToast();
  const [busy, setBusy] = useState<string | null>(null);

  async function approve(id: string, name: string) {
    setBusy(id);
    const res = await appPost<{ institutional_id: string }>(
      `/api/v1/app/members/${id}/approve`,
    );
    setBusy(null);
    if (res.ok) {
      push("success", `${name} approved · ID ${res.data?.institutional_id ?? "assigned"}`);
      await refresh();
    } else {
      push("error", res.error ?? "Could not approve this member.");
    }
  }

  return (
    <div className="panel overflow-hidden">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <SectionHeader
          kicker="Approval queue"
          title="Pending enrollments"
          action={rows.length > 0 ? { label: "Open members", onClick: onSeeAll } : undefined}
        />
      </div>
      {rows.length === 0 ? (
        <div className="px-4 py-12 text-center">
          <span className="mx-auto grid h-11 w-11 place-items-center rounded-full bg-emerald-500/10">
            <Check className="text-emerald-500" size={20} />
          </span>
          <p className="mt-3 font-display text-sm font-bold text-ink">All caught up</p>
          <p className="mt-1 text-xs text-muted">
            New enrollment requests will appear here for one-click approval.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-line">
          {rows.slice(0, 5).map((m) => (
            <li key={m.id} className="flex items-center gap-3 px-4 py-3">
              <span className="monogram h-8 w-8 shrink-0 text-[0.6rem]" aria-hidden>
                {initials(m.full_name)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[0.8rem] font-bold text-ink">{m.full_name}</p>
                <p className="truncate text-[0.66rem] text-muted">
                  {roleLabel(m.role)}
                  {m.course ? ` · ${m.course}` : ""}
                  {m.section ? ` · Sec ${m.section}` : ""} · {timeAgo(m.created_at)}
                </p>
              </div>
              <button
                onClick={() => void approve(m.id, m.full_name)}
                disabled={busy !== null}
                className="btn btn-primary shrink-0 !px-2.5 !py-1.5 !text-[0.68rem]"
              >
                {busy === m.id ? (
                  <Loader2 size={11} className="animate-spin" />
                ) : (
                  <Check size={11} />
                )}
                Approve
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PendingCollegesCard({
  rows,
  refresh,
  onSeeAll,
}: {
  rows: PendingCollege[];
  refresh: () => Promise<void>;
  onSeeAll: () => void;
}) {
  const { push } = useToast();
  const [busy, setBusy] = useState<string | null>(null);

  async function approve(id: string, name: string) {
    setBusy(id);
    const res = await appPost(`/api/v1/app/colleges/${id}/approve`);
    setBusy(null);
    if (res.ok) {
      push("success", `${name} approved and published.`);
      await refresh();
    } else {
      push("error", res.error ?? "Could not approve this college.");
    }
  }

  return (
    <div className="panel overflow-hidden">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <SectionHeader
          kicker="Approval centre"
          title="Colleges awaiting verification"
          action={rows.length > 0 ? { label: "Open colleges", onClick: onSeeAll } : undefined}
        />
      </div>
      {rows.length === 0 ? (
        <div className="px-4 py-12 text-center">
          <span className="mx-auto grid h-11 w-11 place-items-center rounded-full bg-emerald-500/10">
            <Check className="text-emerald-500" size={20} />
          </span>
          <p className="mt-3 font-display text-sm font-bold text-ink">No pending colleges</p>
          <p className="mt-1 text-xs text-muted">
            New institution registrations will appear here.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-line">
          {rows.slice(0, 5).map((c) => (
            <li key={c.id} className="flex items-center gap-3 px-4 py-3">
              <span className="monogram h-8 w-8 shrink-0 text-[0.6rem]" aria-hidden>
                {initials(c.name)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[0.8rem] font-bold text-ink">{c.name}</p>
                <p className="truncate text-[0.66rem] text-muted">
                  {[c.city, c.state].filter(Boolean).join(", ") || "Location pending"} ·{" "}
                  {timeAgo(c.created_at)}
                </p>
              </div>
              <button
                onClick={() => void approve(c.id, c.name)}
                disabled={busy !== null}
                className="btn btn-primary shrink-0 !px-2.5 !py-1.5 !text-[0.68rem]"
              >
                {busy === c.id ? (
                  <Loader2 size={11} className="animate-spin" />
                ) : (
                  <Check size={11} />
                )}
                Approve
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ------------------------- admin / super admin ------------------------- */

function AdminOverview({
  overview,
  refresh,
  onNavigate,
}: {
  overview: Overview;
  refresh: () => Promise<void>;
  onNavigate: (tab: "members" | "colleges") => void;
}) {
  const isSuper = overview.role === "super_admin";
  const s = overview.stats;
  const optInPct =
    s.students > 0 ? Math.round((s.opted_in / s.students) * 100) : 0;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {isSuper ? (
          <>
            <StatCard icon={Building2} label="Colleges" value={s.colleges_total} hint={`${s.colleges_approved} approved · ${s.colleges_pending} pending`} />
            <StatCard icon={Users} label="Students" value={s.students} hint="Across every approved college" tone="brand" />
            <StatCard icon={GraduationCap} label="Teachers" value={s.teachers} hint="Active teaching accounts" />
            <StatCard icon={ShieldCheck} label="Pending approvals" value={s.colleges_pending} hint="Colleges awaiting verification" tone="warning" />
          </>
        ) : (
          <>
            <StatCard icon={Users} label="Students" value={s.students} hint="Approved enrollments" />
            <StatCard icon={GraduationCap} label="Teachers" value={s.teachers} hint="Active teaching accounts" tone="brand" />
            <StatCard icon={Clock3} label="Pending requests" value={s.pending_members} hint="Awaiting your approval" tone="warning" />
            <StatCard icon={Trophy} label="Rankings opt-in" value={`${optInPct}%`} hint={`${s.opted_in} of ${s.students} students public`} tone="success" />
          </>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="panel p-5 lg:col-span-2">
          <div className="flex items-center justify-between">
            <div>
              <p className="kicker">Growth</p>
              <h2 className="mt-1 font-display text-lg font-extrabold tracking-tight text-ink">
                Member enrollment trend
              </h2>
            </div>
            <span className="chip chip-brand">
              <TrendingUp size={11} /> last 12 months
            </span>
          </div>
          <div className="mt-4">
            <TrendChart data={overview.trend} />
          </div>
        </div>

        <div className="panel p-5">
          <div>
            <p className="kicker">Mix</p>
            <h2 className="mt-1 font-display text-lg font-extrabold tracking-tight text-ink">
              Students by course
            </h2>
          </div>
          <div className="mt-3">
            <DistributionChart data={overview.distribution} />
          </div>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          {isSuper ? (
            <PendingCollegesCard
              rows={overview.pending_colleges}
              refresh={refresh}
              onSeeAll={() => onNavigate("colleges")}
            />
          ) : (
            <PendingMembersCard
              rows={overview.pending_members}
              refresh={refresh}
              onSeeAll={() => onNavigate("members")}
            />
          )}
        </div>
        <ActivityFeed overview={overview} />
      </div>
    </div>
  );
}

/* -------------------------------- teacher ------------------------------- */

function TeacherOverview({ overview }: { overview: Overview }) {
  const s = overview.stats;
  const classes = overview.classes ?? [];
  const totalStudents = classes.reduce((sum, c) => sum + c.students, 0);
  const avgSize = classes.length ? Math.round(totalStudents / classes.length) : 0;
  const [liveExams, setLiveExams] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const data = await appGet<{ items: ExamListItem[] }>("/api/v1/exams");
      if (!alive) return;
      const items = data?.items ?? [];
      setLiveExams(items.filter((e) => e.live > 0).length);
    })();
    return () => {
      alive = false;
    };
  }, []);
  void s;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={Users} label="Students" value={totalStudents} hint="Across all course groups" />
        <StatCard icon={BookOpenCheck} label="Classes" value={classes.length} hint="Course + section groups" tone="brand" />
        <StatCard icon={ClipboardList} label="Exams live" value={liveExams ?? "—"} hint={liveExams === null ? "Counting live papers…" : "Papers with students writing now"} tone="warning" />
        <StatCard icon={BarChart3} label="Avg class size" value={avgSize} hint="Students per class" />
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-3">
        <div className="panel overflow-hidden lg:col-span-2">
          <div className="border-b border-line px-4 py-3">
            <SectionHeader kicker="My classes" title="Course & section groups" />
          </div>
          {classes.length === 0 ? (
            <div className="px-4 py-12 text-center text-sm text-muted">
              No approved students in your classes yet.
            </div>
          ) : (
            <ul className="divide-y divide-line">
              {classes.map((c) => (
                <li key={`${c.course}-${c.section}`} className="flex items-center gap-3 px-4 py-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand">
                    <BookOpenCheck size={15} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[0.82rem] font-bold text-ink">{c.course}</p>
                    <p className="text-[0.66rem] text-muted">Section {c.section}</p>
                  </div>
                  <span className="chip">{c.students} students</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <UpcomingExamsPanel role="teacher" />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="panel p-5 lg:col-span-2">
          <SectionHeader kicker="College growth" title="Enrollment trend" />
          <div className="mt-4">
            <TrendChart data={overview.trend} />
          </div>
        </div>
        <ActivityFeed overview={overview} />
      </div>
    </div>
  );
}

/* -------------------------------- student ------------------------------- */

function StudentOverview({
  overview,
  onNavigate,
}: {
  overview: Overview;
  onNavigate: (tab: "settings") => void;
}) {
  const m = overview.membership;
  const rank = overview.rank;
  const s = overview.stats;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 lg:grid-cols-3">
        {/* identity */}
        <div className="panel relative overflow-hidden p-6 lg:col-span-2">
          <div aria-hidden className="absolute inset-0 hero-glow opacity-40" />
          <div className="relative flex flex-wrap items-start gap-5">
            <span className="monogram h-16 w-16 shrink-0 text-xl">
              {initials(overview.user.full_name)}
            </span>
            <div className="min-w-0 flex-1">
              <p className="kicker">Student workspace</p>
              <h2 className="mt-1 font-display text-2xl font-extrabold tracking-tight text-ink">
                {overview.user.full_name}
              </h2>
              <p className="mt-0.5 text-sm text-muted">{overview.user.email}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {m?.institutional_id && (
                  <span className="chip font-mono !tracking-normal">
                    {m.institutional_id}
                  </span>
                )}
                {m?.course && <span className="chip">{m.course}</span>}
                {m?.class && <span className="chip">{m.class}</span>}
                {m?.section && <span className="chip">Section {m.section}</span>}
                <span
                  className={`chip ${m?.allow_public_ranking ? "chip-success" : "chip-warning"}`}
                >
                  <ShieldCheck size={10} />
                  {m?.allow_public_ranking ? "Public rankings on" : "Rankings private"}
                </span>
              </div>
            </div>
          </div>
          <div className="relative mt-6 grid gap-3 border-t border-line pt-5 sm:grid-cols-3">
            <div>
              <p className="text-[0.62rem] font-bold uppercase tracking-[0.1em] text-muted">
                College
              </p>
              <p className="mt-0.5 truncate text-sm font-bold text-ink">
                {overview.tenant?.name}
              </p>
            </div>
            <div>
              <p className="text-[0.62rem] font-bold uppercase tracking-[0.1em] text-muted">
                Classmates
              </p>
              <p className="mt-0.5 text-sm font-bold text-ink">{s.students} students</p>
            </div>
            <div>
              <p className="text-[0.62rem] font-bold uppercase tracking-[0.1em] text-muted">
                Teachers
              </p>
              <p className="mt-0.5 text-sm font-bold text-ink">{s.teachers}</p>
            </div>
          </div>
        </div>

        {/* rank */}
        <div className="panel flex flex-col items-center justify-center p-6 text-center">
          {rank ? (
            <>
              <span className={`medal medal-${rank.rank <= 3 ? rank.rank : "1"} scale-125`}>
                {rank.rank}
              </span>
              <p className="mt-4 font-display text-base font-bold text-ink">
                {rank.achievement ?? "Published rank"}
              </p>
              <p className="mt-1 text-xs text-muted">
                {rank.batch_year} · {rank.course}
                {rank.class_section ? ` · Sec ${rank.class_section}` : ""}
              </p>
              {rank.score !== null && (
                <p className="mt-3 font-display text-3xl font-extrabold text-ink">
                  {rank.score}
                  <span className="text-base font-medium text-muted">
                    {" "}/ {rank.max_score ?? "—"}
                  </span>
                </p>
              )}
            </>
          ) : (
            <>
              <span className="grid h-12 w-12 place-items-center rounded-full bg-surface-2">
                <Trophy className="text-muted" size={22} />
              </span>
              <p className="mt-4 font-display text-base font-bold text-ink">
                No published rank yet
              </p>
              <p className="mt-1 max-w-48 text-xs leading-relaxed text-muted">
                Your rank appears here as soon as the college publishes results.
              </p>
            </>
          )}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <UpcomingExamsPanel role="student" className="lg:col-span-2" />

        <div className="panel p-6">
          <SectionHeader kicker="Privacy" title="Your visibility" />
          <ul className="mt-4 space-y-3 text-sm">
            <li className="flex items-start gap-2.5">
              <ShieldCheck
                size={15}
                className={m?.allow_public_ranking ? "mt-0.5 text-emerald-500" : "mt-0.5 text-amber-500"}
              />
              <span className="text-muted">
                {m?.allow_public_ranking
                  ? "Your name, institutional ID and score may appear on the public rankings page."
                  : "You are hidden from every public rankings page."}
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <GraduationCap size={15} className="mt-0.5 text-brand" />
              <span className="text-muted">
                Contact details, marksheets and internal records are never public.
              </span>
            </li>
          </ul>
          <button
            onClick={() => onNavigate("settings")}
            className="btn btn-secondary mt-4 w-full !py-2 !text-xs"
          >
            Manage preferences <ArrowRight size={12} />
          </button>
        </div>
      </div>
    </div>
  );
}

/* --------------------------- upcoming exams ------------------------------ */

type UpcomingExam = {
  id: string;
  title: string;
  subject: string;
  start: string;
  live: boolean;
};

function UpcomingExamsPanel({
  role,
  className = "",
}: {
  role: string;
  className?: string;
}) {
  const [items, setItems] = useState<UpcomingExam[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    (async () => {
      const now = Date.now();
      const within = (start: string, end: string) =>
        new Date(end).getTime() >= now &&
        new Date(start).getTime() >= now - 7 * 24 * 3600 * 1000;
      if (role === "student") {
        const data = await appGet<{ items: StudentExam[] }>(
          "/api/v1/exams/student/exams",
        );
        if (!alive) return;
        setItems(
          (data?.items ?? [])
            .filter((e) => within(e.start_at, e.end_at))
            .sort((a, b) => +new Date(a.start_at) - +new Date(b.start_at))
            .slice(0, 4)
            .map((e) => ({
              id: e.id,
              title: e.title,
              subject: e.subject,
              start: e.start_at,
              live:
                e.status === "published" &&
                Date.now() >= +new Date(e.start_at) &&
                Date.now() <= +new Date(e.end_at),
            })),
        );
      } else {
        const data = await appGet<{ items: ExamListItem[] }>("/api/v1/exams");
        if (!alive) return;
        setItems(
          (data?.items ?? [])
            .filter((e) => e.status === "published" && within(e.start_at, e.end_at))
            .sort((a, b) => +new Date(a.start_at) - +new Date(b.start_at))
            .slice(0, 4)
            .map((e) => ({
              id: e.id,
              title: e.title,
              subject: e.subject,
              start: e.start_at,
              live: Date.now() >= +new Date(e.start_at) && Date.now() <= +new Date(e.end_at),
            })),
        );
      }
      setLoading(false);
    })();
    return () => {
      alive = false;
    };
  }, [role]);

  return (
    <div className={`panel overflow-hidden ${className}`}>
      <div className="border-b border-line px-4 py-3">
        <SectionHeader kicker="Examinations" title="Upcoming & live exams" />
      </div>
      {loading ? (
        <div className="space-y-2.5 p-4">
          {[0, 1].map((i) => (
            <div key={i} className="skeleton h-14 w-full" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="px-4 py-10 text-center">
          <span className="mx-auto grid h-11 w-11 place-items-center rounded-xl bg-brand-soft text-brand">
            <Clock3 size={20} />
          </span>
          <p className="mt-3 font-display text-sm font-bold text-ink">
            No exams scheduled yet
          </p>
          <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-muted">
            {role === "student"
              ? "When a teacher publishes a paper it appears here with a live countdown, autosave and question navigation."
              : "Published papers with upcoming or live windows appear here as soon as they are scheduled."}
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-line">
          {items.map((e) => {
            const start = new Date(e.start);
            return (
              <li key={e.id} className="flex items-center gap-3 px-4 py-3">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand-soft text-center text-brand">
                  <span>
                    <span className="block font-display text-sm font-extrabold leading-none">
                      {start.getDate()}
                    </span>
                    <span className="block text-[0.55rem] font-bold uppercase tracking-wider">
                      {start.toLocaleString("en-IN", { month: "short" })}
                    </span>
                  </span>
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[0.82rem] font-bold text-ink">{e.title}</p>
                  <p className="truncate text-[0.66rem] text-muted">
                    {e.subject} · {fmtDateTime(e.start)}
                  </p>
                </div>
                {e.live ? (
                  <span className="chip chip-success shrink-0">
                    <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden /> Live now
                  </span>
                ) : (
                  <span className="chip shrink-0">Upcoming</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/* ---------------------------------- root -------------------------------- */

export default function OverviewView({
  overview,
  refresh,
  onNavigate,
}: {
  overview: Overview;
  refresh: () => Promise<void>;
  onNavigate: (tab: "members" | "colleges" | "exams" | "settings") => void;
}) {
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const HONORIFIC = /^(dr|prof|mr|mrs|ms)\.?$/i;
  const nameParts = overview.user.full_name.split(/\s+/).filter(Boolean);
  const greetingName = overview.user.is_super_admin
    ? "Super Admin"
    : (nameParts.find((part) => !HONORIFIC.test(part)) ?? nameParts[0] ?? "there");
  const dateLabel = new Date().toLocaleDateString("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="kicker">
            {overview.role === "super_admin"
              ? "Platform overview"
              : overview.role === "college_admin"
                ? "College overview"
                : overview.role === "teacher"
                  ? "Teaching overview"
                  : "Student overview"}
          </p>
          <h1 className="mt-1.5 font-display text-2xl font-extrabold tracking-tight text-ink md:text-3xl">
            {greeting}, {greetingName}
          </h1>
          <p className="mt-1 text-sm text-muted">
            {dateLabel}
            {overview.tenant && overview.role !== "student"
              ? ` · ${overview.tenant.name}`
              : ""}
          </p>
        </div>
        {overview.role === "teacher" && (
          <div className="flex items-center gap-2">
            <button
              onClick={() => onNavigate("exams")}
              className="btn btn-secondary"
            >
              <CalendarDays size={14} /> Exams
            </button>
          </div>
        )}
        {(overview.role === "super_admin" || overview.role === "college_admin") && (
          <div className="flex items-center gap-2">
            <button
              onClick={() =>
                onNavigate(
                  overview.role === "super_admin" ? "colleges" : "members",
                )
              }
              className="btn btn-primary"
            >
              <Inbox size={14} /> Review queue
            </button>
          </div>
        )}
      </div>

      {overview.role === "super_admin" || overview.role === "college_admin" ? (
        <AdminOverview
          overview={overview}
          refresh={refresh}
          onNavigate={(tab) => onNavigate(tab)}
        />
      ) : overview.role === "teacher" ? (
        <TeacherOverview overview={overview} />
      ) : overview.role === "student" ? (
        <StudentOverview overview={overview} onNavigate={onNavigate} />
      ) : (
        <div className="panel p-10 text-center">
          <UserCheck className="mx-auto text-muted" size={26} />
          <p className="mt-3 font-display text-lg font-bold">No college membership yet</p>
          <p className="mt-1 text-sm text-muted">
            Ask your college to approve your enrollment request.
          </p>
        </div>
      )}
    </div>
  );
}
