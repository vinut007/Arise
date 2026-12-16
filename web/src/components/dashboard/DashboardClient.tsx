"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  BarChart3,
  Bell,
  BookOpen,
  Brain,
  Building2,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  ExternalLink,
  GraduationCap,
  Home,
  Images,
  Layers,
  LayoutDashboard,
  LifeBuoy,
  Loader2,
  LogOut,
  Menu,
  MessageCircle,
  MessagesSquare,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Star,
  AlertTriangle,
  Award,
  Camera,
  LayoutGrid,
  MapPin,
  Mic,
  Timer,
  Trophy,
  Upload,
  Users,
  Vote,
  Folders,
  X,
} from "lucide-react";
import ThemeToggle from "@/components/ui/ThemeToggle";
import {
  appGet,
  initials,
  roleLabel,
  timeAgo,
  type Overview,
  type SupportListResponse,
} from "@/lib/app-api";
import { ToastProvider } from "@/components/dashboard/Toast";
import CommandPalette, { type DashTab } from "@/components/dashboard/CommandPalette";
import OverviewView from "@/components/dashboard/OverviewView";
import HomeView from "@/components/dashboard/home/HomeView";
import TimetableView from "@/components/dashboard/timetable/TimetableView";
import ReviewView from "@/components/dashboard/review/ReviewView";
import ClassFeedView from "@/components/dashboard/feed/ClassFeedView";
import ChatView from "@/components/dashboard/chat/ChatView";
import VotingView from "@/components/dashboard/voting/VotingView";
import FeedbackView from "@/components/dashboard/feedback/FeedbackView";
import MembersView from "@/components/dashboard/MembersView";
import CollegesView from "@/components/dashboard/CollegesView";
import ClassesView from "@/components/dashboard/ClassesView";
import ExamsView from "@/components/dashboard/ExamsView";
import QuestionBankView from "@/components/dashboard/QuestionBankView";
import AnalyticsView from "@/components/dashboard/AnalyticsView";
import HelpView from "@/components/dashboard/HelpView";
import SupportDesk from "@/components/dashboard/SupportDesk";
import AssignmentsLabHub from "@/components/dashboard/assignments_lab_submission_hub/AssignmentsLabHubView";
import StudentAttendanceEligibility from "@/components/dashboard/student_attendance_tracker_exam_eligibility/StudentAttendanceEligibilityView";
import TeacherAttendanceRollCallLeave from "@/components/dashboard/teacher_attendance_roll_call_leave_approvals/TeacherAttendanceRollCallLeaveApprovalsView";
import TeacherReEvaluationGraceMarks from "@/components/dashboard/teacher_re_evaluation_grace_marks_queue/TeacherReEvaluationGraceMarksQueueView";
import TeacherQuestionAnswerPaperVault from "@/components/dashboard/teacher_question_answer_paper_vault/TeacherQuestionAnswerPaperVaultView";
import ParentGuardianProgressDigest from "@/components/dashboards/parent_guardian_progress_digest/ParentGuardianProgressDigestView";
import StudentCampusPlacement from "@/components/dashboards/student_campus_placement_auto_resume/StudentCampusPlacementAutoResumeView";
import StudentChallengesLeaderboard from "@/components/dashboards/student_challenges_leaderboard/StudentChallengesLeaderboardView";
import StudentFocusStudyTimer from "@/components/dashboards/student_focus_study_timer/StudentFocusStudyTimerView";
import VerifiedCertificates from "@/components/dashboards/verified_certificates_exam_hall_tickets/VerifiedCertificatesExamHallTicketsView";
import StudentGroupReadCamera from "@/components/dashboards/student_group_read_front_camera/StudentGroupReadFrontCameraView";
import LiveOralVivaQueue from "@/components/dashboards/live_oral_viva_1_on_1_queue/LiveOralViva1On1QueueView";
import SystemStatesView from "@/components/dashboards/system_error_empty_states_403_404_offline/SystemErrorEmptyStatesView";
import PlatformFeaturesView from "@/components/dashboards/platform_features_role_capabilities/PlatformFeaturesRoleCapabilitiesView";

type NavItem = {
  tab: DashTab;
  label: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  roles: string[];
  badge?: number;
  /** Sidebar section this item belongs to (Stitch: Learn / Exams / Campus / Me). */
  group: "learn" | "exams" | "campus" | "me";
  /** For the members tab: preset the roster role filter. */
  preset?: string;
};

const PAGE_TITLE: Record<DashTab, { title: string; sub: string }> = {
  overview: { title: "Overview", sub: "Everything happening across your workspace" },
  home: { title: "Student Home", sub: "Notifications, events and your next paper" },
  timetable: { title: "Timetable", sub: "Weekly classes and exam countdowns" },
  review: { title: "Mistake Book", sub: "Missed questions turned into flashcards" },
  feed: { title: "Class Feed", sub: "Events, photos and moments from your campus" },
  chat: { title: "Class Chat", sub: "Doubt rooms and class conversations" },
  voting: { title: "Class Elections", sub: "Secret ballots, turnout and results" },
  feedback: { title: "Faculty Feedback", sub: "Confidential scorecards reviewed by the admin office" },
  members: { title: "Members", sub: "Students, teachers and enrollment requests" },
  colleges: { title: "Colleges", sub: "Every institution on the platform" },
  classes: { title: "Courses & Classes", sub: "Course sections and class sizes" },
  exams: { title: "Examinations", sub: "Server-timed papers and automatic evaluation" },
  questionbank: { title: "Question Bank", sub: "Every question across your papers" },
  analytics: { title: "Results & Analytics", sub: "Performance, pass rates and rankings" },
  support: { title: "Support Desk", sub: "Live requests from users across EduPro" },
  settings: { title: "Settings", sub: "Account, security and appearance" },
  help: { title: "Help & Support", sub: "Guides, shortcuts and demo accounts" },
  assignments: { title: "Assignments & Labs", sub: "Submit and grade lab reports and projects" },
  attendance: { title: "Attendance", sub: "Track attendance and submit leave requests" },
  reeval: { title: "Re-evaluation", sub: "Grace marks queue and flagged answers" },
  vault: { title: "Paper Vault", sub: "Store and publish prep papers" },
  certificates: { title: "Verified Certificates", sub: "Certificates, hall tickets and verification codes" },
  timer: { title: "Focus Timer", sub: "Pomodoro sessions for deep study" },
  challenges: { title: "Challenges & Leaderboard", sub: "Streaks, XP and class rankings" },
  placement: { title: "Campus Placement", sub: "Applications, interviews and offers" },
  digest: { title: "Progress Digest", sub: "Guardian-facing progress summaries" },
  viva: { title: "Oral Viva Queue", sub: "Live 1-on-1 speaking assessments" },
  camera: { title: "Group Read Camera", sub: "Camera-assisted group study sessions" },
  states: { title: "System States", sub: "Error, empty and offline states" },
  platform: { title: "Platform Features", sub: "Role capabilities across EduPro" },
};

export default function DashboardClient() {
  return (
    <ToastProvider>
      <DashboardShell />
    </ToastProvider>
  );
}

function DashboardShell() {
  const router = useRouter();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "denied">("loading");
  const [tab, setTab] = useState<DashTab>("overview");
  const [membersPreset, setMembersPreset] = useState<string>("all");
  const [supportWaiting, setSupportWaiting] = useState(0);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [notificationsRead, setNotificationsRead] = useState(false);

  const load = useCallback(async () => {
    const data = await appGet<Overview>("/api/v1/app/overview");
    if (!data) {
      setState("denied");
      return;
    }
    setOverview(data);
    setState("ready");
  }, []);

  useEffect(() => {
    const __t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(__t);
  }, [load]);

  // light polling keeps the activity feed and approval badges fresh
  useEffect(() => {
    if (state !== "ready") return;
    const timer = window.setInterval(() => void load(), 45000);
    return () => window.clearInterval(timer);
  }, [state, load]);

  // Super Admin support badge: fresh "waiting for support" tickets.
  useEffect(() => {
    if (state !== "ready" || overview?.role !== "super_admin") return;
    let alive = true;
    const poll = async () => {
      const data = await appGet<SupportListResponse>(
        "/api/v1/support/conversations?status=waiting_support",
      );
      if (alive) {
        setSupportWaiting(
          (data?.items ?? []).filter((c) => c.admin_unread_count > 0).length,
        );
      }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 15000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [state, overview?.role]);

  // Ctrl/Cmd + K opens the command palette
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
      if (e.key === "Escape") {
        setPaletteOpen(false);
        setNotifOpen(false);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const notifications = useMemo(() => {
    if (!overview) return [] as { id: string; title: string; body: string; tab: DashTab }[];
    const list: { id: string; title: string; body: string; tab: DashTab }[] = [];
    if (overview.role === "super_admin") {
      for (const c of overview.pending_colleges) {
        list.push({
          id: c.id,
          title: `${c.name} is awaiting approval`,
          body: `Institution registration · ${timeAgo(c.created_at)}`,
          tab: "colleges",
        });
      }
    } else if (overview.role === "college_admin") {
      for (const m of overview.pending_members) {
        list.push({
          id: m.id,
          title: `${m.full_name} requested to join`,
          body: `${roleLabel(m.role)}${m.course ? ` · ${m.course}` : ""} · ${timeAgo(m.created_at)}`,
          tab: "members",
        });
      }
    }
    return list;
  }, [overview]);

  const nav: NavItem[] = useMemo(() => {
    if (!overview) return [];
    const role = overview.role;
    const items: NavItem[] = [
      { tab: "overview", label: "Overview", icon: LayoutDashboard, group: "learn", roles: ["super_admin", "college_admin", "teacher", "student", "member"] },
      { tab: "home", label: "Student Home", icon: Home, group: "learn", roles: ["student"] },
      { tab: "timetable", label: "Timetable", icon: CalendarDays, group: "learn", roles: ["college_admin", "teacher", "student"] },
      { tab: "review", label: "Mistake Book", icon: Brain, group: "learn", roles: ["student"] },
      {
        tab: "members",
        label: "Students",
        icon: GraduationCap,
        group: "campus",
        preset: "student",
        roles: ["college_admin"],
        badge: overview.stats.pending_members || undefined,
      },
      {
        tab: "members",
        label: "Teachers",
        icon: Users,
        group: "campus",
        preset: "teacher",
        roles: ["college_admin"],
      },
      {
        tab: "classes",
        label: "Courses & Classes",
        icon: BookOpen,
        group: "campus",
        roles: ["college_admin", "teacher"],
      },
      {
        tab: "feed",
        label: "Class Feed",
        icon: Images,
        group: "campus",
        roles: ["college_admin", "teacher", "student"],
      },
      {
        tab: "chat",
        label: "Class Chat",
        icon: MessageCircle,
        group: "campus",
        roles: ["college_admin", "teacher", "student"],
      },
      {
        tab: "voting",
        label: "Class Elections",
        icon: Vote,
        group: "campus",
        roles: ["teacher", "student"],
      },
      {
        tab: "feedback",
        label: "Faculty Feedback",
        icon: Star,
        group: "campus",
        roles: ["college_admin", "teacher", "student"],
      },
      {
        tab: "assignments",
        label: "Assignments & Labs",
        icon: Upload,
        group: "campus",
        roles: ["college_admin", "teacher", "student"],
      },
      {
        tab: "attendance",
        label: "Attendance",
        icon: CalendarDays,
        group: "campus",
        roles: ["college_admin", "teacher", "student"],
      },
      {
        tab: "reeval",
        label: "Re-evaluation",
        icon: ShieldCheck,
        group: "exams",
        roles: ["teacher"],
      },
      {
        tab: "vault",
        label: "Paper Vault",
        icon: Folders,
        group: "exams",
        roles: ["teacher"],
      },
      {
        tab: "certificates",
        label: "Certificates",
        icon: Award,
        group: "me",
        roles: ["student", "teacher", "college_admin"],
      },
      {
        tab: "timer",
        label: "Focus Timer",
        icon: Timer,
        group: "me",
        roles: ["student"],
      },
      {
        tab: "challenges",
        label: "Challenges",
        icon: Trophy,
        group: "me",
        roles: ["student"],
      },
      {
        tab: "placement",
        label: "Campus Placement",
        icon: MapPin,
        group: "campus",
        roles: ["student"],
      },
      {
        tab: "digest",
        label: "Progress Digest",
        icon: Users,
        group: "me",
        roles: ["member", "college_admin", "teacher"],
      },
      {
        tab: "viva",
        label: "Oral Viva Queue",
        icon: Mic,
        group: "exams",
        roles: ["teacher", "student"],
      },
      {
        tab: "camera",
        label: "Group Read Camera",
        icon: Camera,
        group: "learn",
        roles: ["student"],
      },
      {
        tab: "states",
        label: "System States",
        icon: AlertTriangle,
        group: "me",
        roles: ["super_admin", "college_admin", "teacher", "student", "member"],
      },
      {
        tab: "platform",
        label: "Platform Features",
        icon: LayoutGrid,
        group: "campus",
        roles: ["super_admin"],
      },
      {
        tab: "colleges",
        label: "Colleges",
        icon: Building2,
        group: "campus",
        roles: ["super_admin"],
        badge: overview.stats.colleges_pending || undefined,
      },
      {
        tab: "exams",
        label: "Examinations",
        icon: ClipboardList,
        group: "exams",
        // Exam authoring, monitoring and results are teaching tools.
        roles: ["teacher", "student"],
      },
      {
        tab: "questionbank",
        label: "Question Bank",
        icon: Layers,
        group: "exams",
        roles: ["teacher"],
      },
      {
        tab: "analytics",
        label: "Results & Analytics",
        icon: BarChart3,
        group: "exams",
        roles: ["teacher", "student"],
      },
      {
        tab: "support",
        label: "Support Desk",
        icon: MessagesSquare,
        group: "campus",
        roles: ["super_admin"],
        badge: supportWaiting || undefined,
      },
      { tab: "settings", label: "Settings", icon: Settings, group: "me", roles: ["super_admin", "college_admin", "teacher", "student", "member"] },
      { tab: "help", label: "Help & Support", icon: LifeBuoy, group: "me", roles: ["super_admin", "college_admin", "teacher", "student", "member"] },
    ];
    return items.filter((i) => i.roles.includes(role));
  }, [overview, supportWaiting]);

  // If a role loses access to the current tab (e.g. switching accounts or a
  // policy change), fall back to the overview instead of rendering it.
  useEffect(() => {
    if (!overview) return;
    const t = window.setTimeout(() => {
      if (!nav.some((item) => item.tab === tab)) setTab("overview");
    }, 0);
    return () => window.clearTimeout(t);
  }, [nav, overview, tab]);

  async function signOut() {
    try {
      await fetch("/api/v1/auth/logout", { method: "POST", credentials: "include" });
    } catch {
      /* cookie is cleared server-side regardless */
    }
    router.push("/login");
    router.refresh();
  }

  function go(next: DashTab, preset?: string) {
    setTab(next);
    if (next === "members") setMembersPreset(preset ?? "all");
    setMobileNav(false);
    setNotifOpen(false);
  }

  /* ------------------------------ loading ------------------------------ */
  if (state === "loading") {
    return (
      <div className="min-h-screen bg-bg p-5 md:p-10">
        <div className="mx-auto max-w-6xl">
          <div className="skeleton h-8 w-52" />
          <div className="mt-2 skeleton h-4 w-80" />
          <div className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="skeleton h-28" />
            ))}
          </div>
          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <div className="skeleton h-72 lg:col-span-2" />
            <div className="skeleton h-72" />
          </div>
        </div>
      </div>
    );
  }

  /* ------------------------------- denied ------------------------------- */
  if (state === "denied" || !overview) {
    return (
      <div className="relative grid min-h-screen place-items-center overflow-hidden px-5">
        <div aria-hidden className="absolute inset-0 hero-glow" />
        <div className="relative max-w-md text-center">
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-brand-soft text-brand">
            <ShieldCheck size={26} />
          </span>
          <h1 className="mt-5 font-display text-2xl font-extrabold text-ink">
            Sign in required
          </h1>
          <p className="mt-2 text-sm text-muted">
            The dashboard is only visible to signed-in members of a college.
          </p>
          <div className="mt-6 flex justify-center gap-2">
            <Link href="/login" className="btn btn-primary">
              Sign in <ArrowRight size={15} />
            </Link>
            <Link href="/" className="btn btn-secondary">
              Home
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const role = overview.role;
  const page = PAGE_TITLE[tab];

  const sidebar = (
    <div className="flex h-full flex-col">
      {/* logo */}
      <div className="flex h-16 shrink-0 items-center justify-between gap-2 border-b border-line px-4">
        <Link href="/" className="flex min-w-0 items-center gap-3" aria-label="EduPro home">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#243c83] text-[#dce1ff] shadow-none dark:bg-[#24305c]">
            <GraduationCap size={18} />
          </span>
          <span className="min-w-0">
            <span className="block font-display text-[0.95rem] font-semibold leading-tight tracking-tight text-ink">
              Edu<span className="text-brand">Pro</span>
            </span>
            <span className="block truncate text-[0.68rem] font-medium leading-tight text-muted">
              {role === "super_admin"
                ? "Platform workspace"
                : (overview.tenant?.name ?? "EduPro")}
            </span>
          </span>
        </Link>
        <button
          className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink lg:hidden"
          onClick={() => setMobileNav(false)}
          aria-label="Close navigation"
        >
          <X size={16} />
        </button>
      </div>

      {/* nav */}
      <nav className="mt-1 flex-1 space-y-0 overflow-y-auto px-2.5 scrollbar-thin" aria-label="Dashboard">
        {(
          [
            ["learn", "Learn"],
            ["exams", "Exams"],
            ["campus", "Campus"],
            ["me", "Me"],
          ] as const
        ).map(([group, label]) => {
          const items = nav.filter((i) => i.group === group);
          if (items.length === 0) return null;
          return (
            <div key={group}>
              <p className="px-2.5 pb-1 pt-4 text-[0.68rem] font-semibold text-muted">
                {label}
              </p>
              {items.map((item) => {
                const active =
                  tab === item.tab &&
                  (item.tab !== "members" ||
                    (item.preset ?? "all") === membersPreset);
                return (
                  <button
                    key={`${item.tab}-${item.preset ?? "root"}`}
                    onClick={() => go(item.tab, item.preset)}
                    aria-current={active ? "page" : undefined}
                    className={`flex min-h-[2.25rem] w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[0.82rem] font-semibold transition ${
                      active
                        ? "bg-brand-soft text-brand"
                        : "text-muted hover:bg-surface-2 hover:text-ink"
                    }`}
                  >
                    <item.icon size={16} className={active ? "text-brand" : "text-muted"} />
                    <span className="flex-1 text-left">{item.label}</span>
                    {item.badge ? (
                      <span className="rounded-full bg-warning/15 px-1.5 py-0.5 text-[0.6rem] font-bold text-warning">
                        {item.badge}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          );
        })}

        <p className="px-2.5 pb-1 pt-4 text-[0.68rem] font-semibold text-muted">
          Platform
        </p>
        <Link
          href="/colleges"
          className="flex min-h-[2.25rem] items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[0.82rem] font-semibold text-muted transition hover:bg-surface-2 hover:text-ink"
        >
          <ExternalLink size={16} className="text-muted" />
          Public directory
        </Link>
        <Link
          href="/"
          className="flex min-h-[2.25rem] items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[0.82rem] font-semibold text-muted transition hover:bg-surface-2 hover:text-ink"
        >
          <Building2 size={16} className="text-muted" />
          Marketing site
        </Link>
      </nav>

      {/* user */}
      <div className="space-y-2 border-t border-line p-2.5">
        <div className="rounded-lg bg-surface-2/60 p-2.5">
          <p className="flex items-center gap-1.5 text-[0.66rem] font-semibold text-brand">
            <Sparkles size={10} /> Demo data
          </p>
          <p className="mt-1 text-[0.64rem] leading-relaxed text-muted">
            {overview.role === "super_admin"
              ? `${overview.stats.students.toLocaleString("en-IN")} students · ${overview.stats.teachers} teachers · ${overview.stats.colleges_pending} colleges pending`
              : `${overview.stats.students.toLocaleString("en-IN")} students · ${overview.stats.teachers} teachers · ${overview.stats.pending_members} pending`}
          </p>
        </div>
        <div className="flex items-center gap-2.5 rounded-lg border border-line p-2">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#243c83] text-[0.62rem] font-bold text-[#dce1ff] dark:bg-[#24305c]">
            {initials(overview.user.full_name)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[0.78rem] font-semibold text-ink">
              {overview.user.full_name}
            </p>
            <p className="truncate text-[0.64rem] text-muted">
              {overview.membership?.course
                ? `${overview.membership.course}${
                    overview.membership.class ? `-${overview.membership.class}` : ""
                  }${overview.membership.section ? `-${overview.membership.section}` : ""} · `
                : ""}
              {overview.user.is_super_admin ? "Super admin" : roleLabel(role)}
            </p>
          </div>
          <button
            onClick={() => void signOut()}
            className="grid h-7 w-7 place-items-center rounded-lg text-muted transition hover:bg-rose-500/10 hover:text-rose-500"
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut size={14} />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-bg">
      {/* ------------------------------- sidebar ------------------------------ */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[250px] border-r border-line bg-surface lg:block">
        {sidebar}
      </aside>

      {/* mobile drawer */}
      {mobileNav && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="absolute inset-0 bg-slate-950/50 backdrop-blur-sm"
            onClick={() => setMobileNav(false)}
          />
          <aside className="pop-in absolute inset-y-0 left-0 w-[280px] border-r border-line bg-surface">
            {sidebar}
          </aside>
        </div>
      )}

      {/* -------------------------------- topbar ------------------------------ */}
      <div className="lg:pl-[250px]">
        <header className="sticky top-0 z-30 h-16 border-b border-line bg-surface">
          <div className="flex h-16 items-center gap-2 px-4 md:px-6">
            <button
              className="grid h-10 w-10 place-items-center rounded border border-line bg-surface-2 text-ink lg:hidden"
              onClick={() => setMobileNav(true)}
              aria-label="Open navigation"
            >
              <Menu size={17} />
            </button>

            <div className="flex min-w-0 flex-1 items-center gap-2 md:gap-3">
              <h1 className="truncate font-display text-[1.05rem] font-semibold text-ink">
                {page.title}
              </h1>
              <span className="hidden text-[1.05rem] font-light text-line sm:inline" aria-hidden>
                /
              </span>
              <p className="hidden min-w-0 truncate text-[0.8rem] text-muted sm:block">
                {page.sub}
              </p>
            </div>

            {/* command search trigger */}
            <button
              onClick={() => setPaletteOpen(true)}
              className="hidden items-center gap-2 rounded border border-line bg-surface-2 px-3 py-2 text-[0.78rem] font-medium text-muted transition hover:text-ink sm:flex"
              aria-label="Open command palette"
            >
              <Search size={14} />
              <span className="hidden md:inline">Search</span>
              <kbd className="ml-1 rounded border border-line bg-surface px-1.5 py-0.5 text-[0.6rem] font-semibold">
                Ctrl K
              </kbd>
            </button>

            {/* mobile search */}
            <button
              onClick={() => setPaletteOpen(true)}
              className="grid h-10 w-10 place-items-center rounded border border-line bg-surface-2 text-muted transition hover:text-ink sm:hidden"
              aria-label="Search"
            >
              <Search size={16} />
            </button>

            <ThemeToggle />

            {/* notifications */}
            <div className="relative">
              <button
                onClick={() => setNotifOpen((v) => !v)}
                className="relative flex h-10 min-w-10 items-center gap-1.5 rounded border border-line bg-surface-2 px-2 text-muted transition hover:text-ink sm:px-3"
                aria-label="Notifications"
                aria-expanded={notifOpen}
              >
                <Bell size={16} className="text-brand" />
                <span className="hidden text-[0.78rem] font-semibold text-ink sm:inline">
                  {!notificationsRead && notifications.length > 0
                    ? `${notifications.length} Alert${notifications.length === 1 ? "" : "s"}`
                    : "Alerts"}
                </span>
                {!notificationsRead && notifications.length > 0 && (
                  <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-warning px-1 text-[0.56rem] font-bold text-white sm:hidden">
                    {notifications.length}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="pop-in absolute right-0 top-12 w-[min(92vw,22rem)] overflow-hidden rounded-lg border border-line bg-surface shadow-xl">
                  <div className="flex items-center justify-between border-b border-line px-4 py-3">
                    <p className="font-display text-sm font-semibold text-ink">Notifications</p>
                    {notifications.length > 0 && !notificationsRead && (
                      <button
                        onClick={() => setNotificationsRead(true)}
                        className="text-[0.7rem] font-semibold text-brand hover:underline"
                      >
                        Mark all read
                      </button>
                    )}
                  </div>
                  <ul className="max-h-80 divide-y divide-line overflow-y-auto scrollbar-thin">
                    {notifications.length === 0 ? (
                      <li className="px-4 py-10 text-center">
                        <CheckCircle2
                          size={22}
                          className="mx-auto text-emerald-500"
                        />
                        <p className="mt-2 text-sm font-bold text-ink">
                          You&apos;re all caught up
                        </p>
                        <p className="mt-0.5 text-xs text-muted">
                          New approvals will appear here.
                        </p>
                      </li>
                    ) : (
                      notifications.map((n) => (
                        <li key={n.id}>
                          <button
                            onClick={() => {
                              go(n.tab);
                              setNotificationsRead(true);
                            }}
                            className="flex w-full items-start gap-2.5 px-4 py-3 text-left transition hover:bg-surface-2/60"
                          >
                            <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-brand" />
                            <span className="min-w-0">
                              <span className="block text-[0.78rem] font-bold leading-snug text-ink">
                                {n.title}
                              </span>
                              <span className="mt-0.5 block text-[0.66rem] text-muted">
                                {n.body}
                              </span>
                            </span>
                          </button>
                        </li>
                      ))
                    )}
                  </ul>
                  <div className="border-t border-line bg-surface-2/50 px-4 py-2 text-center">
                    <span className="text-[0.62rem] font-medium text-muted">
                      Live · refreshes every 45 seconds
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* avatar */}
            <span className="hidden h-10 w-10 place-items-center rounded-full border border-line bg-brand-soft text-[0.68rem] font-semibold text-brand sm:grid">
              {initials(overview.user.full_name)}
            </span>
          </div>
        </header>

        {/* ------------------------------- content ----------------------------- */}
        <main className="mx-auto w-full max-w-[1280px] px-4 py-6 md:px-6 lg:px-8">
          <div key={tab} className="tab-enter">
          {tab === "overview" && (
            <OverviewView
              overview={overview}
              refresh={load}
              onNavigate={(next) => go(next)}
            />
          )}
          {tab === "home" && (
            <HomeView overview={overview} onNavigate={(next) => go(next)} />
          )}
          {tab === "timetable" && <TimetableView />}
          {tab === "review" && <ReviewView />}
          {tab === "feed" && <ClassFeedView />}
          {tab === "chat" && <ChatView />}
          {tab === "voting" && <VotingView />}
          {tab === "feedback" && <FeedbackView role={role} />}
{tab === "assignments" && <AssignmentsLabHub />}
{tab === "attendance" &&
  (role === "teacher" || role === "college_admin" ? (
    <TeacherAttendanceRollCallLeave />
  ) : (
    <StudentAttendanceEligibility />
  ))}
{tab === "reeval" && <TeacherReEvaluationGraceMarks />}
{tab === "vault" && <TeacherQuestionAnswerPaperVault />}
{tab === "certificates" && <VerifiedCertificates />}
{tab === "timer" && <StudentFocusStudyTimer />}
{tab === "challenges" && <StudentChallengesLeaderboard />}
{tab === "placement" && <StudentCampusPlacement />}
{tab === "digest" && <ParentGuardianProgressDigest />}
{tab === "viva" && <LiveOralVivaQueue />}
{tab === "camera" && <StudentGroupReadCamera />}
{tab === "states" && <SystemStatesView />}
{tab === "platform" && <PlatformFeaturesView />}
          {tab === "members" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="kicker">Roster</p>
                  <h2 className="mt-1 font-display text-xl font-extrabold tracking-tight text-ink">
                    {membersPreset === "student"
                      ? "Student directory"
                      : membersPreset === "teacher"
                        ? "Teacher directory"
                        : "Students, teachers & requests"}
                  </h2>
                  <p className="mt-1 text-sm text-muted">
                    Filter, approve and export — every action is written to the audit log.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="chip chip-success">
                    <ShieldCheck size={10} /> Tenant isolated
                  </span>
                </div>
              </div>
              <MembersView
                key={membersPreset}
                initialRole={membersPreset}
                onChanged={() => void load()}
              />
            </div>
          )}
          {tab === "colleges" && (
            <div className="space-y-4">
              <div>
                <p className="kicker">Platform admin</p>
                <h2 className="mt-1 font-display text-xl font-extrabold tracking-tight text-ink">
                  College approval centre
                </h2>
                <p className="mt-1 text-sm text-muted">
                  Approve verified institutions — approved colleges go live in the
                  public directory immediately.
                </p>
              </div>
              <CollegesView onChanged={() => void load()} />
            </div>
          )}
          {tab === "exams" && <ExamsView role={role} />}
          {tab === "classes" && <ClassesView overview={overview} />}
          {tab === "questionbank" && <QuestionBankView />}
          {tab === "analytics" && (
            <AnalyticsView role={role} onNavigate={(next) => go(next)} />
          )}
          {tab === "help" && <HelpView role={role} />}
          {tab === "support" && <SupportDesk role={role} variant="admin" />}
          {tab === "settings" && <SettingsView overview={overview} onSignOut={signOut} />}
          </div>
        </main>
      </div>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onNavigate={go}
        allowedTabs={Array.from(new Set(nav.map((item) => item.tab)))}
      />
    </div>
  );
}

/* --------------------------- settings view ------------------------------ */

function SettingsView({
  overview,
  onSignOut,
}: {
  overview: Overview;
  onSignOut: () => Promise<void>;
}) {
  return (
    <div className="space-y-4">
      <div>
        <p className="kicker">Settings</p>
        <h2 className="mt-1 font-display text-xl font-extrabold tracking-tight text-ink">
          Account &amp; security
        </h2>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="panel p-6">
          <p className="kicker">Account</p>
          <div className="mt-4 flex items-center gap-4">
            <span className="monogram h-14 w-14 text-lg">
              {initials(overview.user.full_name)}
            </span>
            <div className="min-w-0">
              <p className="truncate font-display text-lg font-extrabold text-ink">
                {overview.user.full_name}
              </p>
              <p className="truncate text-sm text-muted">{overview.user.email}</p>
            </div>
          </div>
          <dl className="mt-5 space-y-2.5 border-t border-line pt-4 text-sm">
            <div className="flex items-center justify-between">
              <dt className="text-muted">Role</dt>
              <dd className="font-semibold text-ink">
                {overview.user.is_super_admin ? "Super admin" : roleLabel(overview.role)}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-muted">College</dt>
              <dd className="truncate font-semibold text-ink">
                {overview.tenant?.name ?? "EduPro Platform"}
              </dd>
            </div>
            {overview.tenant?.institutional_id && (
              <div className="flex items-center justify-between">
                <dt className="text-muted">Institutional ID</dt>
                <dd className="font-mono text-xs font-semibold text-ink">
                  {overview.tenant.institutional_id}
                </dd>
              </div>
            )}
          </dl>
        </div>

        <div className="panel p-6">
          <p className="kicker">Session security</p>
          <ul className="mt-4 space-y-3 text-sm">
            {[
              ["Argon2id password hashing", "Passwords are never stored or logged in plaintext."],
              ["HttpOnly session cookie", "JavaScript can never read your session token."],
              ["12-hour expiry, revocable", "Logging out deletes the session server-side."],
              ["Audit logged", "Sensitive actions record actor, action and timestamp."],
            ].map(([title, body]) => (
              <li key={title} className="flex items-start gap-2.5">
                <ShieldCheck size={15} className="mt-0.5 shrink-0 text-emerald-500" />
                <span>
                  <span className="block text-[0.82rem] font-bold text-ink">{title}</span>
                  <span className="block text-xs text-muted">{body}</span>
                </span>
              </li>
            ))}
          </ul>
          <button onClick={() => void onSignOut()} className="btn btn-secondary mt-5 w-full">
            <LogOut size={14} /> Sign out of this device
          </button>
        </div>

        <div className="panel p-6">
          <p className="kicker">Appearance</p>
          <div className="mt-4 flex items-center justify-between rounded-xl border border-line bg-surface-2/50 p-3.5">
            <div>
              <p className="text-sm font-bold text-ink">Theme</p>
              <p className="text-xs text-muted">
                Saved to this browser · no flash on reload
              </p>
            </div>
            <ThemeToggle />
          </div>
          <div className="mt-3 flex items-center justify-between rounded-xl border border-line bg-surface-2/50 p-3.5">
            <div>
              <p className="text-sm font-bold text-ink">Command palette</p>
              <p className="text-xs text-muted">Press Ctrl + K anywhere in the app</p>
            </div>
            <kbd className="rounded-lg border border-line bg-surface px-2 py-1 text-[0.66rem] font-bold text-muted">
              Ctrl K
            </kbd>
          </div>
        </div>

        <div className="panel p-6">
          <p className="kicker">Data protection</p>
          <p className="mt-3 text-sm leading-relaxed text-muted">
            EduPro is built around tenant isolation: every college-owned row
            carries a tenant identifier, and authorization is checked in the
            API — the frontend is never trusted. Student contact details and
            marksheets are never exposed publicly, and rankings include only
            students who opt in.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <span className="chip chip-success">
              <ShieldCheck size={10} /> DPDP-aware
            </span>
            <span className="chip">Tenant isolated</span>
            <span className="chip">Audit logged</span>
            <span className="chip">Argon2id</span>
          </div>
        </div>
      </div>
    </div>
  );
}
