"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BarChart3,
  BookOpen,
  Brain,
  Building2,
  CalendarDays,
  Camera,
  ClipboardList,
  Command,
  Home,
  Images,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  LifeBuoy,
  Loader2,
  LogOut,
  MapPin,
  MessageCircle,
  MessagesSquare,
  Mic,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Star,
  Timer,
  Trophy,
  Upload,
  Users,
  Vote,
  Folders,
} from "lucide-react";
import { searchColleges, type CollegeCard } from "@/lib/api";

export type DashTab =
  | "overview"
  | "home"
  | "timetable"
  | "review"
  | "feed"
  | "chat"
  | "voting"
  | "feedback"
  | "members"
  | "colleges"
  | "classes"
  | "exams"
  | "questionbank"
  | "analytics"
  | "support"
  | "help"
  | "settings"
  | "assignments"
  | "attendance"
  | "reeval"
  | "vault"
  | "certificates"
  | "timer"
  | "challenges"
  | "placement"
  | "digest"
  | "viva"
  | "camera"
  | "states"
  | "platform";

const NAV_ACTIONS: {
  tab: DashTab;
  label: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  keywords: string;
}[] = [
  { tab: "overview", label: "Overview", icon: LayoutDashboard, keywords: "dashboard home analytics summary" },
  { tab: "home", label: "Student Home", icon: Home, keywords: "student home notifications events prep papers alerts" },
  { tab: "timetable", label: "Timetable", icon: CalendarDays, keywords: "timetable schedule classes lectures countdown exams" },
  { tab: "review", label: "Mistake Book", icon: Brain, keywords: "mistake book flashcards revision spaced repetition mistakes" },
  { tab: "feed", label: "Class Feed", icon: Images, keywords: "class feed events photos memories campus moments" },
  { tab: "chat", label: "Class Chat", icon: MessageCircle, keywords: "chat doubt room messages faculty lounge teachers class discussion" },
  { tab: "voting", label: "Class Elections", icon: Vote, keywords: "voting poll ballot election president secretary vote seat" },
  { tab: "feedback", label: "Faculty Feedback", icon: Star, keywords: "feedback rating teacher review scorecard confidential anonymous"},
  { tab: "assignments", label: "Assignments & Labs", icon: Upload, keywords: "submit lab report project assignment upload file"},
  { tab: "attendance", label: "Attendance", icon: CalendarDays, keywords: "attendance tracker leave request eligibility hall ticket"},
  { tab: "reeval", label: "Re-evaluation", icon: ShieldCheck, keywords: "grace marks flagged answers rubric review appeal"},
  { tab: "vault", label: "Paper Vault", icon: Folders, keywords: "question paper answer key publish vault import csv"},
  { tab: "support", label: "Support Desk", icon: MessagesSquare, keywords: "support help desk tickets chat bot super admin requests"},
  { tab: "members", label: "Students & teachers", icon: Users, keywords: "students teachers roster approvals directory"},
  { tab: "certificates", label: "Certificates & Hall Tickets", icon: Award, keywords: "certificate verify download hall ticket merit scorecard" },
  { tab: "timer", label: "Focus Timer", icon: Timer, keywords: "focus timer pomodoro session break study countdown" },
  { tab: "challenges", label: "Challenges & Leaderboard", icon: Trophy, keywords: "challenge leaderboard streak xp quiz rewards rank" },
  { tab: "placement", label: "Campus Placement", icon: MapPin, keywords: "placement internship resume recruiter interview stipend job" },
  { tab: "digest", label: "Progress Digest", icon: Users, keywords: "parent guardian progress digest attendance report share" },
  { tab: "viva", label: "Oral Viva Queue", icon: Mic, keywords: "oral viva queue live speaking interview marks" },
  { tab: "camera", label: "Group Read Camera", icon: Camera, keywords: "group read front camera proctoring engagement" },
  { tab: "states", label: "System States", icon: AlertTriangle, keywords: "system states error empty offline 403 404 access denied" },
  { tab: "platform", label: "Platform Features", icon: LayoutGrid, keywords: "platform features roles capabilities matrix" },
  { tab: "settings", label: "Settings", icon: Settings, keywords: "profile password security theme preferences" },
  { tab: "help", label: "Help & support", icon: LifeBuoy, keywords: "help support shortcuts guide contact" },
];

export default function CommandPalette({
  open,
  onClose,
  onNavigate,
  allowedTabs,
}: {
  open: boolean;
  onClose: () => void;
  onNavigate: (tab: DashTab) => void;
  allowedTabs: DashTab[];
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [colleges, setColleges] = useState<CollegeCard[]>([]);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const canSearchColleges = allowedTabs.includes("colleges");

  const actions = useMemo(
    () =>
      NAV_ACTIONS.filter((a) => allowedTabs.includes(a.tab)).filter((a) =>
        `${a.label} ${a.keywords}`.toLowerCase().includes(query.toLowerCase()),
      ),
    [query, allowedTabs],
  );

  // debounced college search (platform admins only)
  useEffect(() => {
    let inner: number | null = null;
    // Deferred one tick so no setState runs synchronously in the effect body.
    const outer = window.setTimeout(() => {
      if (!open || !canSearchColleges) {
        setColleges([]);
        setLoading(false);
        return;
      }
      const term = query.trim();
      if (term.length < 2) {
        setColleges([]);
        setLoading(false);
        return;
      }
      setLoading(true);
      inner = window.setTimeout(async () => {
        const data = await searchColleges({ search: term, perPage: 5 });
        setColleges(data?.items ?? []);
        setLoading(false);
      }, 220);
    }, 0);
    return () => {
      window.clearTimeout(outer);
      if (inner) window.clearTimeout(inner);
    };
  }, [query, open, canSearchColleges]);

  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => {
      setQuery("");
      setActive(0);
      setColleges([]);
      inputRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(t);
  }, [open]);

  const results = useMemo(
    () => [
      ...actions.map((a) => ({ kind: "nav" as const, action: a })),
      ...colleges.map((c) => ({ kind: "college" as const, college: c })),
    ],
    [actions, colleges],
  );

  useEffect(() => {
    const t = window.setTimeout(() => {
      setActive((i) => Math.min(i, Math.max(0, results.length - 1)));
    }, 0);
    return () => window.clearTimeout(t);
  }, [results.length]);

  if (!open) return null;

  function choose(index: number) {
    const item = results[index];
    if (!item) return;
    if (item.kind === "nav") {
      onNavigate(item.action.tab);
    } else {
      router.push(`/colleges/${item.college.slug}`);
    }
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-start justify-center bg-slate-950/50 px-4 pt-[12vh] backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl shadow-slate-950/40">
        <div className="flex items-center gap-2.5 border-b border-line px-4">
          <Search size={16} className="shrink-0 text-muted" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((i) => Math.min(i + 1, results.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((i) => Math.max(i - 1, 0));
              } else if (e.key === "Enter") {
                e.preventDefault();
                choose(active);
              } else if (e.key === "Escape") {
                onClose();
              }
            }}
            placeholder={
              canSearchColleges
                ? "Search pages, colleges, actions…"
                : "Search pages and actions…"
            }
            className="h-12 flex-1 bg-transparent text-sm text-ink placeholder:text-muted focus:outline-none"
            aria-label="Search"
          />
          <kbd className="rounded border border-line bg-surface-2 px-1.5 py-0.5 text-[0.62rem] font-bold text-muted">
            ESC
          </kbd>
        </div>

        <div className="max-h-[55vh] overflow-y-auto p-2 scrollbar-thin">
          {results.length === 0 && (
            <div className="px-3 py-8 text-center text-sm text-muted">
              {loading ? (
                <span className="inline-flex items-center gap-2">
                  <Loader2 size={14} className="animate-spin" /> Searching…
                </span>
              ) : (
                "No results — try a college name or a page."
              )}
            </div>
          )}

          {actions.length > 0 && (
            <>
              <p className="px-3 pb-1.5 pt-2 text-[0.62rem] font-bold uppercase tracking-[0.14em] text-muted">
                Navigate
              </p>
              {actions.map((a, i) => (
                <button
                  key={a.tab}
                  onClick={() => choose(i)}
                  onMouseEnter={() => setActive(i)}
                  className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition ${
                    active === i ? "bg-brand-soft text-brand" : "text-ink hover:bg-surface-2"
                  }`}
                >
                  <a.icon size={16} className={active === i ? "text-brand" : "text-muted"} />
                  {a.label}
                  <ArrowRight size={13} className="ml-auto text-muted" />
                </button>
              ))}
            </>
          )}

          {colleges.length > 0 && (
            <>
              <p className="px-3 pb-1.5 pt-3 text-[0.62rem] font-bold uppercase tracking-[0.14em] text-muted">
                Colleges
              </p>
              {colleges.map((c, i) => {
                const index = actions.length + i;
                return (
                  <button
                    key={c.slug}
                    onClick={() => choose(index)}
                    onMouseEnter={() => setActive(index)}
                    className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition ${
                      active === index ? "bg-brand-soft" : "hover:bg-surface-2"
                    }`}
                  >
                    <span className="grid h-7 w-7 place-items-center rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 text-[0.6rem] font-bold text-white">
                      {c.name
                        .split(/\s+/)
                        .slice(0, 2)
                        .map((p) => p[0])
                        .join("")}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate font-semibold text-ink">{c.name}</span>
                      <span className="block truncate text-xs text-muted">
                        {[c.city, c.state].filter(Boolean).join(" · ") || "College profile"}
                      </span>
                    </span>
                    <ArrowRight size={13} className="ml-auto text-muted" />
                  </button>
                );
              })}
            </>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-line bg-surface-2 px-4 py-2 text-[0.62rem] font-medium text-muted">
          <span className="inline-flex items-center gap-1.5">
            <Command size={11} /> K to open · ↑↓ navigate · ↵ select
          </span>
          <span className="inline-flex items-center gap-1.5">
            <BarChart3 size={11} /> Powered by EduPro
          </span>
        </div>
      </div>
    </div>
  );
}
