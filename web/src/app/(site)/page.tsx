import Link from "next/link";
import { Suspense } from "react";
import {
  ArrowRight,
  BarChart3,
  Bell,
  BookOpenCheck,
  Building2,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  FileSpreadsheet,
  GraduationCap,
  LayoutDashboard,
  Lock,
  Search,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Trophy,
  UserCheck,
  Users,
  Zap,
} from "lucide-react";
import { initials, searchColleges } from "@/lib/api";
import CountUp from "@/components/ui/CountUp";

export const metadata = {
  title: "EduPro — The operating system for modern colleges",
  description:
    "Run server-timed online examinations, evaluate instantly, highlight rank 1-2-3, export full results to Excel, and publish an SEO-ready college profile — in one tenant-isolated platform.",
};

const FEATURES = [
  {
    icon: ClipboardList,
    title: "Examination engine",
    body: "Question banks, server-controlled timers, autosave with reconnect recovery, question and option randomisation — and automatic evaluation the moment a paper is submitted.",
    tone: "from-indigo-500 to-violet-600",
    wide: true,
  },
  {
    icon: Trophy,
    title: "Ranks 1 · 2 · 3",
    body: "College, class and section ranks computed on the server, with podium highlights and per-student weakness analytics.",
    tone: "from-amber-400 to-orange-500",
  },
  {
    icon: BarChart3,
    title: "Live analytics",
    body: "Enrollment trends, score distributions and college comparisons — animated, filterable, always current.",
    tone: "from-cyan-400 to-blue-500",
  },
  {
    icon: FileSpreadsheet,
    title: "One-click Excel",
    body: "Name, roll number, course, class, marks, percentage, rank and pass/fail in a clean XLSX — with an error sheet for invalid rows.",
    tone: "from-emerald-400 to-teal-500",
  },
  {
    icon: ShieldCheck,
    title: "Privacy by design",
    body: "Tenant-scoped rows, Argon2id passwords, hashed server-side sessions and public rankings only for students who opt in.",
    tone: "from-rose-400 to-pink-500",
  },
  {
    icon: CalendarDays,
    title: "Events & communities",
    body: "Publish events, take registrations, issue QR tickets and announce winners — inside the same college workspace.",
    tone: "from-fuchsia-400 to-purple-500",
  },
];

const ROLES = [
  {
    icon: Building2,
    role: "Super admin",
    body: "Platform-wide analytics, college approvals and a complete audit trail.",
    points: ["Approval centre", "All-college comparison", "Audit log"],
  },
  {
    icon: UserCheck,
    role: "College admin",
    body: "Approve enrollments, manage staff and watch college performance in real time.",
    points: ["Enrollment queue", "Staff management", "College analytics"],
  },
  {
    icon: BookOpenCheck,
    role: "Teacher",
    body: "Build exams, grade automatically and export results — without the spreadsheet grind.",
    points: ["Exam builder", "Auto-evaluation", "Class insights"],
  },
  {
    icon: GraduationCap,
    role: "Student",
    body: "A personal academic dashboard: exams, marks, ranks and privacy controls.",
    points: ["Live exams", "Results & rank", "Opt-in rankings"],
  },
];

const STEPS = [
  {
    icon: Building2,
    title: "College registers",
    body: "Institutional details and affiliation verification. The platform approves the tenant — nothing is public before that.",
  },
  {
    icon: ClipboardList,
    title: "Teachers build exams",
    body: "Bulk-import students from Excel, create papers, set marks and publish with a server-controlled timer.",
  },
  {
    icon: Zap,
    title: "Results drop instantly",
    body: "Students submit safely under concurrency. Marks, ranks and export files are ready before the bell.",
  },
];

function Monogram({ name, size = "h-11 w-11" }: { name: string; size?: string }) {
  return (
    <span className={`monogram ${size} shrink-0 text-sm`} aria-hidden>
      {initials(name)}
    </span>
  );
}

/** Decorative product preview — pure markup, no images. */
function HeroPreview() {
  const bars = [38, 52, 44, 66, 58, 74, 62, 82, 71, 88, 79, 94];
  return (
    <div className="relative mx-auto mt-16 max-w-5xl">
      <div
        aria-hidden
        className="absolute -inset-x-10 -top-10 bottom-0 rounded-[2.5rem] bg-gradient-to-r from-indigo-500/20 via-violet-500/15 to-fuchsia-500/20 blur-2xl"
      />
      <div className="relative overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl shadow-indigo-950/20">
        {/* window chrome */}
        <div className="flex items-center gap-2 border-b border-line bg-surface-2 px-4 py-2.5">
          <span className="h-2.5 w-2.5 rounded-full bg-rose-400/80" />
          <span className="h-2.5 w-2.5 rounded-full bg-amber-400/80" />
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/80" />
          <div className="mx-auto hidden items-center gap-1.5 rounded-md border border-line bg-surface px-3 py-1 text-[0.65rem] font-medium text-muted sm:flex">
            <Lock size={10} />
            app.edupro.io/dashboard
          </div>
        </div>

        <div className="grid md:grid-cols-[200px_1fr]">
          {/* sidebar */}
          <aside className="hidden border-r border-line p-4 md:block">
            <div className="flex items-center gap-2 px-1">
              <span className="grid h-6 w-6 place-items-center rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 text-white">
                <GraduationCap size={13} />
              </span>
              <span className="font-display text-xs font-extrabold text-ink">
                Edu<span className="text-brand">Pro</span>
              </span>
            </div>
            <div className="mt-5 space-y-0.5">
              {[
                { icon: LayoutDashboard, label: "Overview", active: true },
                { icon: Users, label: "Members" },
                { icon: ClipboardList, label: "Exams" },
                { icon: CalendarDays, label: "Events" },
                { icon: BarChart3, label: "Analytics" },
              ].map((item) => (
                <div
                  key={item.label}
                  className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[0.7rem] font-semibold ${
                    item.active
                      ? "bg-brand-soft text-brand"
                      : "text-muted"
                  }`}
                >
                  <item.icon size={13} />
                  {item.label}
                </div>
              ))}
            </div>
            <div className="mt-6 rounded-xl border border-line bg-surface-2 p-3">
              <p className="text-[0.6rem] font-bold uppercase tracking-wider text-muted">
                Semester progress
              </p>
              <div className="mt-2 meter">
                <span style={{ width: "68%" }} />
              </div>
              <p className="mt-1.5 text-[0.62rem] text-muted">Exam week · 12 days left</p>
            </div>
          </aside>

          {/* main */}
          <div className="p-4 sm:p-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[0.6rem] font-semibold uppercase tracking-[0.14em] text-brand">
                  Overview
                </p>
                <p className="font-display text-base font-extrabold tracking-tight text-ink sm:text-lg">
                  Good morning, Dr. Rao
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="grid h-7 w-7 place-items-center rounded-lg border border-line text-muted">
                  <Search size={12} />
                </span>
                <span className="relative grid h-7 w-7 place-items-center rounded-lg border border-line text-muted">
                  <Bell size={12} />
                  <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-rose-500" />
                </span>
                <span className="grid h-7 w-7 place-items-center rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 text-[0.58rem] font-bold text-white">
                  AR
                </span>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {[
                { label: "Students", value: "2,480", delta: "+12.4%", up: true },
                { label: "Exams live", value: "18", delta: "+3 today", up: true },
                { label: "Avg. score", value: "84.2%", delta: "+2.1%", up: true },
                { label: "Pending", value: "12", delta: "approvals", up: false },
              ].map((kpi) => (
                <div key={kpi.label} className="rounded-xl border border-line bg-surface p-2.5">
                  <p className="text-[0.58rem] font-semibold uppercase tracking-wider text-muted">
                    {kpi.label}
                  </p>
                  <p className="mt-0.5 font-display text-sm font-extrabold text-ink sm:text-base">
                    {kpi.value}
                  </p>
                  <p
                    className={`mt-0.5 text-[0.58rem] font-semibold ${
                      kpi.up ? "text-emerald-500" : "text-amber-500"
                    }`}
                  >
                    {kpi.delta}
                  </p>
                </div>
              ))}
            </div>

            <div className="mt-3 rounded-xl border border-line bg-surface p-3">
              <div className="flex items-center justify-between">
                <p className="text-[0.62rem] font-bold text-ink">Enrollment trend</p>
                <span className="chip-brand rounded-full border px-1.5 py-0.5 text-[0.52rem] font-semibold">
                  Last 12 months
                </span>
              </div>
              <div className="mt-3 flex h-20 items-end gap-1.5">
                {bars.map((h, i) => (
                  <div key={i} className="flex-1 rounded-t-sm bg-gradient-to-t from-indigo-500/80 to-violet-400/80" style={{ height: `${h}%` }} />
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function FeaturedSkeleton() {
  return (
    <ul className="mt-10 grid gap-5 md:grid-cols-3" aria-hidden>
      {[0, 1, 2].map((i) => (
        <li key={i} className="panel p-6">
          <div className="flex items-center gap-3">
            <div className="skeleton h-11 w-11" />
            <div className="flex-1 space-y-2">
              <div className="skeleton h-3.5 w-3/4" />
              <div className="skeleton h-3 w-1/2" />
            </div>
          </div>
          <div className="mt-5 space-y-2">
            <div className="skeleton h-3 w-full" />
            <div className="skeleton h-3 w-2/3" />
          </div>
        </li>
      ))}
    </ul>
  );
}

async function FeaturedGrid() {
  const featured = await searchColleges({ perPage: 3 });

  if (!featured || featured.items.length === 0) {
    return (
      <div className="mt-10 rounded-2xl border border-dashed border-line bg-surface p-10 text-center">
        <GraduationCap className="mx-auto text-muted" size={28} />
        <p className="mt-3 font-display text-lg font-bold">The directory is warming up</p>
        <p className="mt-1.5 text-sm text-muted">
          Approved colleges appear here as soon as the platform approves them.
        </p>
        <Link href="/colleges" className="btn btn-secondary mt-5">
          Open directory
        </Link>
      </div>
    );
  }

  return (
    <ul
      className={`mt-10 grid gap-5 ${
        featured.items.length >= 3 ? "md:grid-cols-3" : "md:grid-cols-2"
      }`}
    >
      {featured.items.map((c) => (
        <li key={c.slug}>
          <Link
            href={`/colleges/${c.slug}`}
            className="card card-hover flex h-full flex-col gap-4 p-6"
          >
            <div className="flex items-center gap-3">
              <Monogram name={c.name} />
              <div className="min-w-0">
                <p className="line-clamp-2 font-display text-[0.95rem] font-bold leading-snug text-ink">
                  {c.name}
                </p>
                <p className="truncate text-xs font-medium text-muted">
                  {[c.city, c.state].filter(Boolean).join(" · ") || "India"}
                </p>
              </div>
            </div>
            {c.tagline && (
              <p className="line-clamp-2 text-sm leading-relaxed text-muted">{c.tagline}</p>
            )}
            <div className="mt-auto flex items-center justify-between border-t border-line pt-4">
              <span className="text-xs font-semibold text-muted">
                {c.established_year ? `Est. ${c.established_year}` : "Public profile"}
              </span>
              <span className="inline-flex items-center gap-1 text-xs font-bold text-brand">
                View profile <ArrowRight size={13} />
              </span>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function HomePage() {
  return (
    <>
      {/* ================================ HERO ================================ */}
      <section className="relative overflow-hidden border-b border-line">
        <div aria-hidden className="absolute inset-0 hero-glow" />
        <div aria-hidden className="absolute inset-0 bg-grid opacity-40 [mask-image:linear-gradient(to_bottom,black,transparent_75%)]" />

        <div className="relative mx-auto max-w-6xl px-5 pb-20 pt-16 text-center md:pt-24">
          <p className="fade-up inline-flex items-center gap-2 rounded-full border border-brand/25 bg-brand/10 px-4 py-1.5 text-xs font-semibold text-brand">
            <Sparkles size={13} />
            Built for the 2026 admissions cycle
          </p>

          <h1
            className="fade-up mx-auto mt-6 max-w-4xl font-display text-[clamp(2.4rem,6vw,4.6rem)] font-extrabold leading-[1.04] tracking-[-0.035em] text-ink"
            style={{ animationDelay: "0.06s" }}
          >
            The operating system for
            <br className="hidden sm:block" /> <span className="gradient-text">modern colleges</span>
          </h1>

          <p
            className="fade-up mx-auto mt-6 max-w-2xl text-base leading-relaxed text-muted sm:text-lg"
            style={{ animationDelay: "0.12s" }}
          >
            Run server-timed examinations, evaluate instantly, celebrate your
            rank 1 · 2 · 3, export perfect Excel files — and publish a college
            profile the whole world can discover.
          </p>

          <div
            className="fade-up mt-9 flex flex-wrap items-center justify-center gap-3"
            style={{ animationDelay: "0.18s" }}
          >
            <Link href="/register-college" className="btn btn-primary !px-6 !py-3">
              Start free <ArrowRight size={16} />
            </Link>
            <Link href="/colleges" className="btn btn-secondary !px-6 !py-3">
              Explore colleges
            </Link>
          </div>

          <p
            className="fade-up mt-5 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs font-medium text-muted"
            style={{ animationDelay: "0.24s" }}
          >
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 size={13} className="text-emerald-500" /> No credit card
            </span>
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 size={13} className="text-emerald-500" /> Tenant-isolated by default
            </span>
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 size={13} className="text-emerald-500" /> DPDP-aware
            </span>
          </p>

          <div className="fade-up" style={{ animationDelay: "0.3s" }}>
            <HeroPreview />
          </div>

          {/* animated stats */}
          <dl className="mx-auto mt-16 grid max-w-4xl grid-cols-2 gap-4 md:grid-cols-4">
            {[
              { value: 5000, suffix: "+", label: "concurrent examinees" },
              { value: 100, suffix: "%", label: "auto-graded MCQs" },
              { value: 1, suffix: " click", label: "XLSX export" },
              { value: 0, suffix: "", label: "cross-college leaks" },
            ].map((s) => (
              <div key={s.label} className="panel px-4 py-5">
                <dt className="font-display text-2xl font-extrabold tracking-tight text-ink md:text-3xl">
                  <CountUp value={s.value} suffix={s.suffix} />
                </dt>
                <dd className="mt-1 text-[0.7rem] font-semibold uppercase tracking-[0.1em] text-muted">
                  {s.label}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* ============================== FEATURES ============================== */}
      <section id="platform" className="mx-auto max-w-6xl scroll-mt-24 px-5 py-20 md:py-28">
        <div className="max-w-2xl">
          <p className="kicker">The platform</p>
          <h2 className="mt-3 font-display text-3xl font-extrabold leading-tight tracking-tight text-ink md:text-[2.75rem]">
            Four systems that used to cost four subscriptions
          </h2>
          <p className="mt-4 text-base leading-relaxed text-muted">
            Examinations, analytics, events and public discovery — unified in a
            single workspace with one login and one source of truth.
          </p>
        </div>

        <div className="mt-12 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f, i) => (
            <article
              key={f.title}
              className={`card card-hover p-6 ${f.wide ? "lg:col-span-2" : ""}`}
              style={{ animationDelay: `${i * 0.05}s` }}
            >
              <div className="flex items-start gap-4">
                <span
                  className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br ${f.tone} text-white shadow-lg`}
                >
                  <f.icon size={20} />
                </span>
                <div>
                  <h3 className="font-display text-lg font-bold tracking-tight text-ink">
                    {f.title}
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted">{f.body}</p>
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* ============================== ROLES ================================ */}
      <section id="roles" className="scroll-mt-24 border-y border-line bg-surface-2/60">
        <div className="mx-auto max-w-6xl px-5 py-20 md:py-28">
          <div className="max-w-2xl">
            <p className="kicker">Built for every role</p>
            <h2 className="mt-3 font-display text-3xl font-extrabold tracking-tight text-ink md:text-[2.75rem]">
              One platform. Four tailored experiences.
            </h2>
            <p className="mt-4 text-base leading-relaxed text-muted">
              Nobody stares at a generic menu. Each person lands on a dashboard
              designed for the decisions they actually make.
            </p>
          </div>

          <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {ROLES.map((r) => (
              <article key={r.role} className="card card-hover flex flex-col p-6">
                <span className="grid h-11 w-11 place-items-center rounded-xl bg-brand-soft text-brand">
                  <r.icon size={20} />
                </span>
                <h3 className="mt-4 font-display text-lg font-bold text-ink">{r.role}</h3>
                <p className="mt-1.5 flex-1 text-sm leading-relaxed text-muted">{r.body}</p>
                <ul className="mt-4 space-y-1.5 border-t border-line pt-4">
                  {r.points.map((p) => (
                    <li key={p} className="flex items-center gap-2 text-xs font-medium text-muted">
                      <CheckCircle2 size={12} className="text-emerald-500" /> {p}
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* ============================ HOW IT WORKS =========================== */}
      <section id="how" className="mx-auto max-w-6xl scroll-mt-24 px-5 py-20 md:py-28">
        <div className="max-w-2xl">
          <p className="kicker">How it works</p>
          <h2 className="mt-3 font-display text-3xl font-extrabold tracking-tight text-ink md:text-[2.75rem]">
            Three steps. Zero training manual.
          </h2>
        </div>

        <ol className="mt-12 grid gap-6 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.title} className="relative">
              <div className="card h-full p-6">
                <div className="flex items-center justify-between">
                  <span className="grid h-11 w-11 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-500/25">
                    <s.icon size={20} />
                  </span>
                  <span className="font-display text-3xl font-extrabold text-line">
                    0{i + 1}
                  </span>
                </div>
                <h3 className="mt-5 font-display text-lg font-bold text-ink">{s.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">{s.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      {/* =========================== DIRECTORY PREVIEW ======================= */}
      <section className="border-t border-line bg-surface-2/60">
        <div className="mx-auto max-w-6xl px-5 py-20 md:py-28">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="kicker">Public directory</p>
              <h2 className="mt-3 font-display text-3xl font-extrabold tracking-tight text-ink md:text-4xl">
                Colleges on EduPro
              </h2>
              <p className="mt-3 max-w-lg text-sm leading-relaxed text-muted">
                SEO-ready profiles with posts, events and opt-in rankings.
                Anyone can look — no login required.
              </p>
            </div>
            <Link href="/colleges" className="btn btn-secondary">
              View all <ArrowRight size={15} />
            </Link>
          </div>

          <Suspense fallback={<FeaturedSkeleton />}>
            <FeaturedGrid />
          </Suspense>
        </div>
      </section>

      {/* ================================= CTA =============================== */}
      <section className="mx-auto max-w-6xl px-5 py-20 md:py-28">
        <div className="relative overflow-hidden rounded-3xl bg-[#0b1120] px-8 py-14 text-center md:px-16 md:py-20">
          <div
            aria-hidden
            className="absolute inset-0 opacity-60"
            style={{
              backgroundImage:
                "radial-gradient(40rem 20rem at 50% 0%, rgba(99,102,241,0.35), transparent 70%), radial-gradient(30rem 18rem at 90% 100%, rgba(217,70,239,0.22), transparent 70%)",
            }}
          />
          <div className="relative">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-indigo-300">
              For principals & deans
            </p>
            <h2 className="mx-auto mt-4 max-w-2xl font-display text-3xl font-extrabold leading-tight tracking-tight text-white md:text-5xl">
              Put your college on the map — and stop grading papers by hand.
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-base text-slate-400">
              Approve your first cohort in minutes. Your analytics, exams and
              public profile are ready the same day.
            </p>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <Link href="/register-college" className="btn btn-primary !px-6 !py-3">
                Register your college <ArrowRight size={16} />
              </Link>
              <Link
                href="/colleges"
                className="btn !bg-white/10 !text-white ring-1 ring-white/20 hover:!bg-white/15"
              >
                See the directory
              </Link>
            </div>
            <p className="mt-6 inline-flex items-center gap-2 text-xs text-slate-500">
              <TrendingUp size={13} />
              Onboarding colleges for the 2026 academic year
            </p>
          </div>
        </div>
      </section>
    </>
  );
}
