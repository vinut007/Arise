"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ArrowRight,
  Bell,
  CalendarDays,
  CheckCheck,
  ClipboardList,
  Loader2,
  MapPin,
  RefreshCw,
  Timer,
} from "lucide-react";
import { fmtDateTime, type Overview } from "@/lib/app-api";
import type { DashTab } from "@/components/dashboard/CommandPalette";
import { useToast } from "@/components/dashboard/Toast";
import {
  loadHomeFeed,
  markAllRead,
  markRead,
  type HomeFeed,
} from "@/lib/features/home";
import { loadTimetable, type Slot } from "@/lib/features/timetable";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** Stitch countdown style: "22h 40m left" / "04:12:08" under an hour. */
function countdown(target: string, now: number): string {
  const ms = new Date(target).getTime() - now;
  if (ms <= 0) return "now";
  const total = Math.floor(ms / 1000);
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (d > 0) return `${d}d ${h}h left`;
  if (h > 0) return `${h}h ${pad(m)}m left`;
  return `${pad(m)}:${pad(s)}`;
}

function timeAgo(iso: string, now: number): string {
  const secs = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (secs < 60) return "just now";
  if (secs < 3600) return `${Math.floor(secs / 60)}m ago`;
  if (secs < 86400) return `${Math.floor(secs / 3600)}h ago`;
  const days = Math.floor(secs / 86400);
  return days === 1 ? "yesterday" : `${days}d ago`;
}

function liveWindow(start: string, end: string, now: number): boolean {
  return now >= new Date(start).getTime() && now <= new Date(end).getTime();
}

function hhmm(time: string): string {
  return time.slice(0, 5);
}

/** Today's remaining lectures, in start order (Mon-Fri 1..5). */
function nextClassToday(slots: Slot[], now: number): Slot | undefined {
  const jsDay = new Date(now).getDay();
  const day = jsDay >= 1 && jsDay <= 5 ? jsDay : -1;
  if (day < 0) return undefined;
  const minutes = new Date(now).getHours() * 60 + new Date(now).getMinutes();
  return slots
    .filter((s) => s.day_of_week === day)
    .filter((s) => {
      const [eh, em] = s.end_time.split(":").map(Number);
      return eh * 60 + em >= minutes;
    })
    .sort((a, b) => a.start_time.localeCompare(b.start_time))[0];
}

export default function HomeView({
  overview,
  onNavigate,
}: {
  overview: Overview;
  onNavigate?: (tab: DashTab) => void;
}) {
  const toast = useToast();
  const [feed, setFeed] = useState<HomeFeed | null>(null);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(() => Date.now());
  const [fetchedAt, setFetchedAt] = useState(() => Date.now());

  const load = useCallback(async () => {
    const [data, timetable] = await Promise.all([loadHomeFeed(), loadTimetable()]);
    if (data) {
      setFeed(data);
      setFetchedAt(Date.now());
      setFailed(false);
    } else {
      setFailed(true);
    }
    if (timetable) setSlots(timetable.slots);
  }, []);

  useEffect(() => {
    const __t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(__t);
  }, [load]);

  useEffect(() => {
    const id = window.setInterval(() => setTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const now = feed
    ? new Date(feed.server_now).getTime() + Math.max(0, tick - fetchedAt)
    : tick;

  async function readAll() {
    setBusy(true);
    const res = await markAllRead();
    setBusy(false);
    if (!res.ok) {
      toast.push("error", res.error ?? "Could not mark notifications read.");
      return;
    }
    toast.push("success", "All notifications marked as read.");
    void load();
  }

  async function readOne(id: string, tab: string | null) {
    await markRead(id);
    setFeed((prev) =>
      prev
        ? {
            ...prev,
            unread_count: Math.max(0, prev.unread_count - 1),
            notifications: prev.notifications.map((n) =>
              n.id === id ? { ...n, read_at: new Date().toISOString() } : n,
            ),
          }
        : prev,
    );
    if (tab && onNavigate) onNavigate(tab as DashTab);
  }

  if (failed) {
    return (
      <div className="panel flex flex-col items-center gap-3 p-14">
        <RefreshCw size={22} className="text-warning" />
        <p className="text-sm font-semibold text-ink">Your home feed could not load</p>
        <p className="max-w-xs text-center text-xs text-muted">
          Check your connection — nothing is lost, we will retry.
        </p>
        <button onClick={() => void load()} className="btn btn-secondary">
          Try again
        </button>
      </div>
    );
  }

  if (!feed) {
    return (
      <div className="space-y-4">
        <div className="grid gap-4 md:grid-cols-3">
          <div className="skeleton h-44 rounded-xl" />
          <div className="skeleton h-44 rounded-xl" />
          <div className="skeleton h-44 rounded-xl" />
        </div>
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="skeleton h-64 rounded-xl lg:col-span-7" />
          <div className="skeleton h-64 rounded-xl lg:col-span-5" />
        </div>
      </div>
    );
  }

  const nextPaper = feed.prep_papers.find(
    (p) => !p.in_progress_attempt_id && new Date(p.start_at).getTime() > now - 60_000,
  );
  const livePaper = feed.prep_papers.find((p) => liveWindow(p.start_at, p.end_at, now));
  const hero = livePaper ?? nextPaper ?? feed.prep_papers[0];
  const nextSlot = nextClassToday(slots, now);
  const recent = feed.notifications.slice(0, 4);
  const nextEvent = feed.events[0];
  const today = new Date(now);
  const dateLine = `${DAYS[today.getDay()]} ${today.getDate()} ${MONTHS[today.getMonth()]}`;

  return (
    <div className="space-y-6">
      {/* -------------------- hero: what do I do next --------------------- */}
      <section aria-label="What to do next" className="grid gap-4 md:grid-cols-3">
        {/* Next exam — navy hero card */}
        <div className="flex h-full flex-col justify-between gap-3 rounded-xl bg-brand p-4 text-white dark:bg-[#24305c] dark:text-[#dce1ff]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium opacity-90">
              {livePaper ? "Live now" : "Next exam"}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-2 py-0.5 text-[0.68rem] font-semibold text-brand-strong dark:bg-[#121318] dark:text-[#dce1ff]">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  livePaper ? "bg-success" : "bg-warning"
                }`}
                aria-hidden
              />
              {livePaper ? "In progress" : dateLine}
            </span>
          </div>
          <div>
            <p className="text-[1.05rem] font-semibold leading-snug">
              {hero ? hero.title : "No paper scheduled"}
            </p>
            <p className="mt-1 font-mono text-[1.6rem] font-semibold tabular-nums leading-tight">
              {hero
                ? livePaper
                  ? countdown(hero.end_at, now)
                  : countdown(hero.start_at, now)
                : "—"}
            </p>
            {hero && (
              <p className="mt-0.5 text-[0.7rem] opacity-80">
                {hero.subject} · {hero.exam_type} · {hero.questions_count} questions ·{" "}
                {hero.duration_minutes} min
              </p>
            )}
          </div>
          <button
            onClick={() => onNavigate?.("exams")}
            className="inline-flex min-h-[2.5rem] items-center justify-center rounded-lg bg-white px-3 py-2 text-xs font-semibold text-brand-strong transition hover:bg-[#f4f3fa] dark:bg-[#121318] dark:text-[#dce1ff]"
          >
            Enter exam portal
          </button>
        </div>

        {/* Alerts summary */}
        <div className="flex h-full flex-col justify-between gap-3 rounded-xl border border-line bg-surface p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted">Unread alerts</span>
            <span
              className={`rounded-full px-2 py-0.5 text-[0.68rem] font-semibold ${
                feed.unread_count > 0
                  ? "bg-warning/15 text-warning"
                  : "bg-success/12 text-success"
              }`}
            >
              {feed.unread_count > 0 ? `${feed.unread_count} pending` : "All read"}
            </span>
          </div>
          <div>
            <p className="text-[0.95rem] font-semibold leading-snug text-ink">
              {feed.notifications[0]?.title ?? "Nothing new right now"}
            </p>
            <p className="mt-0.5 line-clamp-2 text-[0.8rem] leading-relaxed text-muted">
              {feed.notifications[0]?.body ??
                "Approvals, published papers and released results land here."}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => void readAll()}
              disabled={busy || feed.unread_count === 0}
              className="inline-flex min-h-[2.5rem] flex-1 items-center justify-center gap-1.5 rounded-lg border border-line px-3 py-2 text-xs font-semibold text-ink transition hover:bg-surface-2 disabled:opacity-40"
            >
              <CheckCheck size={13} /> Mark all read
            </button>
            <button
              onClick={() => {
                const first = feed.notifications.find((n) => !n.read_at);
                if (first) void readOne(first.id, first.link_tab);
              }}
              disabled={feed.unread_count === 0}
              className="inline-flex min-h-[2.5rem] flex-1 items-center justify-center gap-1.5 rounded-lg bg-brand-strong px-3 py-2 text-xs font-semibold text-white transition hover:bg-brand disabled:opacity-40 dark:bg-brand dark:text-[#0e2a72]"
            >
              Open alert
            </button>
          </div>
        </div>

        {/* Today's next class */}
        <div className="flex h-full flex-col justify-between gap-3 rounded-xl border border-line bg-surface p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted">Today&apos;s next class</span>
            <span className="font-mono text-[0.72rem] font-medium tabular-nums text-brand">
              {nextSlot ? hhmm(nextSlot.start_time) : dateLine}
            </span>
          </div>
          <div>
            <p className="text-[0.95rem] font-semibold leading-snug text-ink">
              {nextSlot ? nextSlot.subject : "No classes left today"}
            </p>
            <p className="mt-0.5 text-[0.8rem] leading-relaxed text-muted">
              {nextSlot
                ? `${nextSlot.teacher_name ?? "Faculty"} · ${nextSlot.room ?? "Room TBA"} · till ${hhmm(
                    nextSlot.end_time,
                  )}`
                : "Your timetable is clear for the rest of the day."}
            </p>
          </div>
          <button
            onClick={() => onNavigate?.("timetable")}
            className="inline-flex min-h-[2.5rem] items-center justify-center rounded-lg border border-line px-3 py-2 text-xs font-semibold text-ink transition hover:bg-surface-2"
          >
            View full timetable
          </button>
        </div>
      </section>

      {/* -------------------- alerts (7) + event (5) ---------------------- */}
      <div className="grid items-start gap-6 lg:grid-cols-12">
        <section
          id="notifications"
          aria-label="Student notifications"
          className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4 lg:col-span-7"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[1.05rem] font-semibold text-ink">Recent alerts</h2>
            <button
              onClick={() => void readAll()}
              disabled={busy || feed.unread_count === 0}
              className="text-xs font-semibold text-brand hover:underline disabled:opacity-40"
            >
              Mark all read
            </button>
          </div>

          {recent.length === 0 ? (
            <div className="rounded-lg border border-dashed border-line px-4 py-8 text-center text-xs text-muted">
              Nothing yet — approvals, new papers and results land here.
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {recent.map((n) => {
                const unread = !n.read_at;
                return (
                  <article
                    key={n.id}
                    className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3 py-2.5 ${
                      unread
                        ? "border-brand/30 bg-brand/[0.04]"
                        : "border-line bg-surface-2/40"
                    }`}
                  >
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="flex items-center gap-1.5 text-[0.8rem] font-semibold text-ink">
                        {unread && (
                          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-brand" />
                        )}
                        {n.title}
                      </span>
                      <span className="line-clamp-1 text-[0.72rem] text-muted">
                        {n.body}
                      </span>
                      <span className="text-[0.6rem] text-muted">
                        {timeAgo(n.created_at, now)}
                      </span>
                    </div>
                    <button
                      onClick={() => void readOne(n.id, n.link_tab)}
                      className={`shrink-0 rounded-lg px-3 py-1.5 text-[0.7rem] font-semibold transition ${
                        unread
                          ? "bg-brand-strong text-white hover:bg-brand dark:bg-brand dark:text-[#0e2a72]"
                          : "border border-line text-brand hover:bg-surface-2"
                      }`}
                    >
                      Open
                    </button>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <section
          id="events"
          aria-label="Campus events"
          className="overflow-hidden rounded-xl border border-line bg-surface lg:col-span-5"
        >
          <div className="flex items-center justify-between gap-2 border-b border-line bg-surface-2/50 px-4 py-2.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted">
              <CalendarDays size={13} /> Campus events
            </span>
            <span className="font-mono text-[0.68rem] tabular-nums text-muted">
              {feed.events.length} upcoming
            </span>
          </div>

          {nextEvent ? (
            <div className="flex flex-col gap-3 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-full bg-success/12 px-2 py-0.5 text-[0.68rem] font-semibold capitalize text-success">
                  {nextEvent.category.replace("_", " ")}
                </span>
                <span className="font-mono text-[0.66rem] tabular-nums text-muted">
                  {fmtDateTime(nextEvent.starts_at)}
                </span>
              </div>
              <h3 className="text-[0.95rem] font-semibold leading-snug text-ink">
                {nextEvent.title}
              </h3>
              {nextEvent.venue && (
                <p className="flex items-center gap-1.5 text-[0.72rem] text-muted">
                  <MapPin size={11} /> {nextEvent.venue}
                </p>
              )}
              <ul className="divide-y divide-line rounded-lg border border-line">
                {feed.events.slice(1, 4).map((e) => (
                  <li key={e.id} className="flex items-center gap-2.5 px-3 py-2">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-surface-2 text-[0.62rem] font-bold text-ink">
                      {new Date(e.starts_at).getDate()}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[0.74rem] font-semibold text-ink">
                        {e.title}
                      </p>
                      <p className="truncate text-[0.62rem] text-muted">
                        {fmtDateTime(e.starts_at)}
                      </p>
                    </div>
                  </li>
                ))}
                {feed.events.length <= 1 && (
                  <li className="px-3 py-2 text-[0.66rem] text-muted">
                    More events appear here as your college publishes them.
                  </li>
                )}
              </ul>
            </div>
          ) : (
            <div className="px-4 py-10 text-center">
              <span className="mx-auto grid h-11 w-11 place-items-center rounded-xl bg-surface-2 text-muted">
                <CalendarDays size={20} />
              </span>
              <p className="mt-2 text-[0.85rem] font-semibold text-ink">
                No upcoming events
              </p>
              <p className="mt-0.5 text-[0.72rem] text-muted">
                College fests, workshops and symposiums will show up here.
              </p>
            </div>
          )}
        </section>
      </div>

      {/* prep papers list (compact, Stitch worklist style) */}
      {feed.prep_papers.length > 0 && (
        <section className="rounded-xl border border-line bg-surface p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-1.5 text-[1.05rem] font-semibold text-ink">
              <ClipboardList size={15} className="text-brand" /> Prep papers
            </h2>
            <button
              onClick={() => onNavigate?.("exams")}
              className="inline-flex items-center gap-1 text-xs font-semibold text-brand hover:underline"
            >
              Exam portal <ArrowRight size={12} />
            </button>
          </div>
          <ul className="divide-y divide-line rounded-lg border border-line">
            {feed.prep_papers.map((p) => {
              const live = liveWindow(p.start_at, p.end_at, now);
              return (
                <li key={p.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[0.66rem] font-semibold ${
                      live ? "bg-success/15 text-success" : "bg-surface-2 text-muted"
                    }`}
                  >
                    <Timer size={10} />
                    {live ? "Live now" : `in ${countdown(p.start_at, now)}`}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[0.8rem] font-semibold text-ink">
                      {p.title}
                    </p>
                    <p className="truncate text-[0.66rem] text-muted">
                      {p.subject} · {p.exam_type} · {p.questions_count} questions ·{" "}
                      {p.duration_minutes} min
                    </p>
                  </div>
                  {p.in_progress_attempt_id && (
                    <span className="rounded-full bg-brand/12 px-2 py-0.5 text-[0.62rem] font-semibold text-brand">
                      In progress
                    </span>
                  )}
                  <button
                    onClick={() => onNavigate?.("exams")}
                    className="rounded-lg border border-line px-2.5 py-1 text-[0.66rem] font-semibold text-brand transition hover:bg-surface-2"
                  >
                    View
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {!feed && <Loader2 size={14} className="animate-spin text-brand" />}
    </div>
  );
}
