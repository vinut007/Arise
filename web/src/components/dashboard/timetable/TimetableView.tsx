"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CalendarDays,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  User,
  X,
} from "lucide-react";
import { useToast } from "@/components/dashboard/Toast";
import { ConfirmButton } from "@/components/dashboard/MembersView";
import {
  createSlot,
  loadTimetable,
  removeSlot,
  updateSlot,
  type Slot,
  type SlotPayload,
  type TimetableData,
} from "@/lib/features/timetable";

const DAYS = [
  { n: 1, label: "Mon" },
  { n: 2, label: "Tue" },
  { n: 3, label: "Wed" },
  { n: 4, label: "Thu" },
  { n: 5, label: "Fri" },
];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function hhmm(time: string): string {
  const t = time.includes("T") ? (time.split("T")[1] ?? "") : time;
  return t.slice(0, 5);
}

function until(target: string, now: number): string {
  const ms = new Date(target).getTime() - now;
  if (ms <= 0) return "now";
  const total = Math.floor(ms / 1000);
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  if (d > 0) return `${d}d ${h}h left`;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m left`;
  return `${String(m).padStart(2, "0")}m left`;
}

function shortDate(iso: string): string {
  const d = new Date(iso);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

function slotStatus(slot: Slot, now: number): "now" | "later" | "past" {
  const d = new Date(now);
  const jsDay = d.getDay(); // 0 = Sun
  const today = jsDay >= 1 && jsDay <= 5 ? jsDay : -1;
  if (slot.day_of_week !== today) return slot.day_of_week < today ? "past" : "later";
  const mins = d.getHours() * 60 + d.getMinutes();
  const [sh, sm] = slot.start_time.split(":").map(Number);
  const [eh, em] = slot.end_time.split(":").map(Number);
  if (mins >= eh * 60 + em) return "past";
  if (mins >= sh * 60 + sm) return "now";
  return "later";
}

const EMPTY_FORM: SlotPayload = {
  course: "BCA",
  class_level: "II Year",
  section: "A",
  day_of_week: 1,
  start_time: "09:00",
  end_time: "10:00",
  subject: "",
  teacher_name: "",
  room: "",
};

export default function TimetableView() {
  const toast = useToast();
  const [data, setData] = useState<TimetableData | null>(null);
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(() => Date.now());
  const [fetchedAt, setFetchedAt] = useState(() => Date.now());
  const [day, setDay] = useState<number | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Slot | null>(null);
  const [form, setForm] = useState<SlotPayload>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const res = await loadTimetable();
    if (res) {
      setData(res);
      setFetchedAt(Date.now());
      setFailed(false);
    } else {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    const __t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(__t);
  }, [load]);

  useEffect(() => {
    const id = window.setInterval(() => setTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const now = data
    ? new Date(data.server_now).getTime() + Math.max(0, tick - fetchedAt)
    : tick;

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormOpen(true);
  }

  function openEdit(slot: Slot) {
    setEditing(slot);
    setForm({
      course: slot.course,
      class_level: slot.class_level,
      section: slot.section,
      day_of_week: slot.day_of_week,
      start_time: hhmm(slot.start_time),
      end_time: hhmm(slot.end_time),
      subject: slot.subject,
      teacher_name: slot.teacher_name ?? "",
      room: slot.room ?? "",
      group_id: slot.group_id ?? undefined,
    });
    setFormOpen(true);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.subject.trim()) {
      toast.push("error", "Subject is required.");
      return;
    }
    setSaving(true);
    const res = editing ? await updateSlot(editing.id, form) : await createSlot(form);
    setSaving(false);
    if (!res.ok) {
      toast.push("error", res.error ?? "Could not save this period.");
      return;
    }
    toast.push("success", editing ? "Period updated." : "Period added to the timetable.");
    setFormOpen(false);
    void load();
  }

  async function remove(slot: Slot) {
    const res = await removeSlot(slot.id);
    if (!res.ok) {
      toast.push("error", res.error ?? "Could not delete this period.");
      return;
    }
    toast.push("success", "Period removed.");
    void load();
  }

  if (failed) {
    return (
      <div className="panel flex flex-col items-center gap-3 p-14">
        <RefreshCw size={22} className="text-warning" />
        <p className="text-sm font-semibold text-ink">The timetable could not load</p>
        <button onClick={() => void load()} className="btn btn-secondary">
          Try again
        </button>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="space-y-4">
        <div className="grid gap-4 md:grid-cols-3">
          <div className="skeleton h-36 rounded-lg" />
          <div className="skeleton h-36 rounded-lg" />
          <div className="skeleton h-36 rounded-lg" />
        </div>
        <div className="skeleton h-80 rounded-lg" />
      </div>
    );
  }

  const todayN = (() => {
    const j = new Date(now).getDay();
    return j >= 1 && j <= 5 ? j : -1;
  })();
  const activeDay = day ?? (todayN > 0 ? todayN : 1);
  const todaySlots = data.slots.filter((s) => s.day_of_week === todayN);
  const daySlots = data.slots
    .filter((s) => s.day_of_week === activeDay)
    .sort((a, b) => a.start_time.localeCompare(b.start_time));
  const [e0, e1, e2] = data.next_exams;

  return (
    <div className="space-y-6">
      {/* ------------------- countdown trio (Stitch hero) ------------------ */}
      <section aria-label="Exam and deadline countdowns" className="grid items-stretch gap-4 md:grid-cols-3">
        {/* Next exam — navy */}
        <div className="flex h-full flex-col justify-between gap-3 rounded-lg bg-brand p-5 text-white dark:bg-[#24305c] dark:text-[#dce1ff]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium opacity-90">
              Next exam{e0 ? ` · ${e0.questions_count} questions` : ""}
            </span>
            {e0 && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-2 py-0.5 text-[0.68rem] font-semibold text-brand-strong dark:bg-[#121318] dark:text-[#dce1ff]">
                <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden />
                {shortDate(e0.start_at)}
              </span>
            )}
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-[1.05rem] font-semibold leading-snug">
              {e0 ? e0.title : "No exam in the next 14 days"}
            </span>
            <span className="font-mono text-[1.55rem] font-semibold tabular-nums leading-tight">
              {e0 ? until(e0.start_at, now) : "—"}
            </span>
            {e0 && (
              <span className="text-[0.7rem] opacity-80">
                {e0.subject} · {e0.exam_type} · {e0.total_marks} marks ·{" "}
                {e0.duration_minutes} min
              </span>
            )}
          </div>
          <p className="text-[0.7rem] opacity-80">
            {activeDay >= 1 && activeDay <= 5
              ? `${DAY_LABEL(activeDay)} schedule below`
              : "Weekly schedule below"}
          </p>
        </div>

        {/* Second paper / week summary */}
        <div className="flex h-full flex-col justify-between gap-3 rounded-lg border border-line bg-surface p-5">
          <span className="text-xs font-medium text-muted">
            {e1 ? "Next paper" : "This week"}
          </span>
          <div className="flex flex-col gap-1">
            <span className="text-[1.05rem] font-semibold leading-snug text-ink">
              {e1 ? e1.title : `${data.slots.length} periods scheduled`}
            </span>
            <span className="font-mono text-[0.95rem] font-semibold tabular-nums text-warning">
              {e1 ? `${until(e1.start_at, now)} · ${shortDate(e1.start_at)}` : "Mon – Fri"}
            </span>
            <span className="text-[0.72rem] leading-relaxed text-muted">
              {e1
                ? `${e1.subject} · ${e1.questions_count} questions · ${e1.total_marks} marks`
                : `${todaySlots.length} lecture${todaySlots.length === 1 ? "" : "s"} today · your cohort only`}
            </span>
          </div>
          <span className="text-[0.7rem] text-muted">
            {e1 ? e1.exam_type : "Add periods with the button above"}
          </span>
        </div>

        {/* Third paper / cohort */}
        <div className="flex h-full flex-col justify-between gap-3 rounded-lg border border-line bg-surface p-5">
          <span className="text-xs font-medium text-muted">
            {e2 ? "Upcoming" : "Your cohort"}
          </span>
          <div className="flex flex-col gap-1">
            <span className="text-[1.05rem] font-semibold leading-snug text-ink">
              {e2 ? e2.title : cohortLabel(data)}
            </span>
            <span className="font-mono text-[0.95rem] font-semibold tabular-nums text-brand">
              {e2 ? `${until(e2.start_at, now)} · ${shortDate(e2.start_at)}` : "Mon – Fri"}
            </span>
            <span className="text-[0.72rem] leading-relaxed text-muted">
              {e2
                ? `${e2.subject} · ${e2.questions_count} questions · ${e2.total_marks} marks`
                : "Only your class's periods are shown here."}
            </span>
          </div>
          <span className="text-[0.7rem] text-muted">
            {e2 ? e2.exam_type : `${data.slots.length} periods this week`}
          </span>
        </div>
      </section>

      {/* ------------------------ weekly class list ------------------------ */}
      <section
        aria-label="Weekly lecture schedule"
        className="flex flex-col gap-4 rounded-lg border border-line bg-surface p-5 md:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
          <h2 className="font-display text-[1.05rem] font-semibold text-ink">
            Class Schedule
          </h2>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex gap-1 rounded border border-line bg-surface-2 p-1" role="tablist">
              {DAYS.map((d) => {
                const active = d.n === activeDay;
                return (
                  <button
                    key={d.n}
                    role="tab"
                    aria-selected={active}
                    onClick={() => setDay(d.n)}
                    className={`rounded px-2.5 py-1 text-[0.76rem] font-semibold transition ${
                      active
                        ? "border border-line bg-surface text-ink"
                        : "text-muted hover:text-ink"
                    }`}
                  >
                    {d.label}
                  </button>
                );
              })}
            </div>

            <button
              onClick={() => void load()}
              className="grid h-9 w-9 place-items-center rounded border border-line bg-surface-2 text-muted transition hover:text-ink"
              aria-label="Refresh timetable"
            >
              <RefreshCw size={14} />
            </button>

            {data.can_manage && (
              <button onClick={openCreate} className="btn btn-primary min-h-9">
                <Plus size={14} /> Add period
              </button>
            )}
          </div>
        </div>

        {data.slots.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <span className="mx-auto grid h-12 w-12 place-items-center rounded-lg bg-surface-2 text-muted">
              <CalendarDays size={22} />
            </span>
            <p className="mt-3 text-sm font-semibold text-ink">No classes scheduled yet</p>
            <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-muted">
              {data.can_manage
                ? "Add the first period to build this week's timetable."
                : "Your teacher has not published a timetable for this class yet."}
            </p>
          </div>
        ) : daySlots.length === 0 ? (
          <div className="rounded border border-dashed border-line px-4 py-10 text-center">
            <p className="text-sm font-semibold text-ink">No periods on this day</p>
            <p className="mt-0.5 text-xs text-muted">
              Pick another day — periods are Mon to Fri only.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {daySlots.map((s) => {
              const status = slotStatus(s, now);
              return (
                <div
                  key={s.id}
                  className={`flex flex-wrap items-center justify-between gap-3 rounded border px-3 py-2.5 ${
                    status === "now"
                      ? "border-brand bg-surface-2/70"
                      : "border-line bg-surface-2/40"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className={`shrink-0 font-mono text-[0.78rem] font-medium tabular-nums ${
                        status === "now" ? "text-brand" : "text-muted"
                      }`}
                    >
                      {hhmm(s.start_time)} – {hhmm(s.end_time)}
                    </span>
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate text-[0.86rem] font-semibold text-ink">
                        {s.subject}
                      </span>
                      <span className="flex flex-wrap items-center gap-x-2 text-[0.72rem] text-muted">
                        {s.teacher_name && (
                          <span className="inline-flex items-center gap-1">
                            <User size={10} /> {s.teacher_name}
                          </span>
                        )}
                        {s.room && (
                          <span className="inline-flex items-center gap-1">
                            <MapPin size={10} /> {s.room}
                          </span>
                        )}
                        {!s.teacher_name && !s.room && <span>{s.course} · {s.class_level} {s.section}</span>}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {status === "now" ? (
                      <span className="rounded-full bg-success/15 px-2 py-0.5 text-[0.68rem] font-semibold text-success">
                        In Progress
                      </span>
                    ) : status === "past" ? (
                      <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[0.68rem] font-semibold text-muted">
                        Completed
                      </span>
                    ) : (
                      <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[0.68rem] font-semibold text-ink">
                        Upcoming
                      </span>
                    )}
                    {data.can_manage && (
                      <span className="flex items-center gap-0.5">
                        <button
                          onClick={() => openEdit(s)}
                          className="grid h-7 w-7 place-items-center rounded text-muted transition hover:bg-surface hover:text-brand"
                          aria-label={`Edit ${s.subject}`}
                        >
                          <Pencil size={12} />
                        </button>
                        <ConfirmButton
                          onConfirm={() => void remove(s)}
                          className="!grid !h-7 !w-7 !place-items-center !rounded !p-0 !text-muted hover:!text-danger"
                        >
                          <Trash2 size={12} />
                        </ConfirmButton>
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* --------------------------- add/edit ----------------------------- */}
      {formOpen && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={editing ? "Edit period" : "Add period"}
          onClick={(e) => {
            if (e.target === e.currentTarget) setFormOpen(false);
          }}
        >
          <form onSubmit={submit} className="pop-in w-full max-w-lg space-y-4 rounded-lg border border-line bg-surface p-5">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-ink">
                {editing ? "Edit period" : "Add period"}
              </h3>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="text-muted transition hover:text-ink"
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>

            <div>
              <label className="label" htmlFor="tt-subject">
                Subject
              </label>
              <input
                id="tt-subject"
                className="input"
                value={form.subject}
                onChange={(e) => setForm({ ...form, subject: e.target.value })}
                placeholder="Data Structures"
                autoFocus
              />
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="label" htmlFor="tt-course">
                  Course
                </label>
                <input
                  id="tt-course"
                  className="input"
                  value={form.course}
                  onChange={(e) => setForm({ ...form, course: e.target.value })}
                />
              </div>
              <div>
                <label className="label" htmlFor="tt-class">
                  Class
                </label>
                <input
                  id="tt-class"
                  className="input"
                  value={form.class_level}
                  onChange={(e) => setForm({ ...form, class_level: e.target.value })}
                />
              </div>
              <div>
                <label className="label" htmlFor="tt-section">
                  Section
                </label>
                <input
                  id="tt-section"
                  className="input"
                  value={form.section}
                  onChange={(e) => setForm({ ...form, section: e.target.value })}
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="label" htmlFor="tt-day">
                  Day
                </label>
                <select
                  id="tt-day"
                  className="select"
                  value={form.day_of_week}
                  onChange={(e) =>
                    setForm({ ...form, day_of_week: Number(e.target.value) })
                  }
                >
                  {DAYS.map((d) => (
                    <option key={d.n} value={d.n}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="tt-start">
                  Starts
                </label>
                <input
                  id="tt-start"
                  type="time"
                  className="input"
                  value={form.start_time}
                  onChange={(e) => setForm({ ...form, start_time: e.target.value })}
                />
              </div>
              <div>
                <label className="label" htmlFor="tt-end">
                  Ends
                </label>
                <input
                  id="tt-end"
                  type="time"
                  className="input"
                  value={form.end_time}
                  onChange={(e) => setForm({ ...form, end_time: e.target.value })}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor="tt-teacher">
                  Teacher
                </label>
                <input
                  id="tt-teacher"
                  className="input"
                  value={form.teacher_name ?? ""}
                  onChange={(e) => setForm({ ...form, teacher_name: e.target.value })}
                  placeholder="Prof. Kavita Rao"
                />
              </div>
              <div>
                <label className="label" htmlFor="tt-room">
                  Room
                </label>
                <input
                  id="tt-room"
                  className="input"
                  value={form.room ?? ""}
                  onChange={(e) => setForm({ ...form, room: e.target.value })}
                  placeholder="Room 204"
                />
              </div>
            </div>

            <p className="text-[0.68rem] leading-relaxed text-muted">
              The cohort must exist in this college, and a period cannot overlap another
              for the same class — the server enforces both.
            </p>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="btn btn-ghost"
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving && <Loader2 size={14} className="animate-spin" />}
                {editing ? "Save changes" : "Add period"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function DAY_LABEL(n: number): string {
  return DAYS.find((d) => d.n === n)?.label ?? "Today's";
}

function cohortLabel(data: TimetableData): string {
  const first = data.slots[0];
  return first
    ? `${first.course} · ${first.class_level} ${first.section}`
    : "No classes scheduled";
}
