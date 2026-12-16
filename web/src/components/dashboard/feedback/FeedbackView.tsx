"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Flag,
  Loader2,
  Lock,
  MessageSquareQuote,
  RefreshCw,
  Send,
  ShieldCheck,
  Star,
} from "lucide-react";
import { useToast } from "@/components/dashboard/Toast";
import {
  loadAdminFeedback,
  loadFeedbackSummary,
  loadFeedbackTargets,
  loadMyFeedback,
  ratingStars,
  reviewFeedback,
  submitFeedback,
  type AdminFeedbackData,
  type AdminFeedbackRow,
  type FeedbackSummary,
  type FeedbackTarget,
  type FeedbackTargetsData,
  type MyFeedback,
} from "@/lib/features/feedback";

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function statusChip(status: string): string {
  if (status === "flagged") return "chip chip-warning";
  if (status === "reviewed") return "chip chip-success";
  return "chip";
}

export default function FeedbackView({ role: viewerRole }: { role: string }) {
  const toast = useToast();
  const [role, setRole] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const [targetData, setTargetData] = useState<FeedbackTargetsData | null>(null);
  const [mine, setMine] = useState<MyFeedback[]>([]);
  const [selectedTeacher, setSelectedTeacher] = useState<FeedbackTarget | null>(null);
  const [course, setCourse] = useState("");
  const [rating, setRating] = useState(4);
  const [clarity, setClarity] = useState(4);
  const [engagement, setEngagement] = useState(4);
  const [comment, setComment] = useState("");
  const [anonymous, setAnonymous] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [summary, setSummary] = useState<FeedbackSummary | null>(null);
  const [admin, setAdmin] = useState<AdminFeedbackData | null>(null);
  const [filter, setFilter] = useState<"all" | "flagged" | "submitted" | "reviewed">(
    "all",
  );
  const [busyRow, setBusyRow] = useState<string | null>(null);

  const load = useCallback(async () => {
    // Branch on the signed-in role: a college admin also receives a 200 from
    // the teacher scorecard endpoint (empty), which must not mask the review
    // queue.
    if (viewerRole === "college_admin") {
      const adminData = await loadAdminFeedback();
      if (adminData) {
        setRole("college_admin");
        setAdmin(adminData);
        setLoading(false);
      } else {
        setFailed(true);
        setLoading(false);
      }
      return;
    }
    if (viewerRole === "teacher") {
      const teacherSummary = await loadFeedbackSummary();
      if (teacherSummary) {
        setRole("teacher");
        setSummary(teacherSummary);
        setLoading(false);
      } else {
        setFailed(true);
        setLoading(false);
      }
      return;
    }
    const targets = await loadFeedbackTargets();
    if (targets) {
      setRole("student");
      setTargetData(targets);
      const firstPending =
        targets.targets.find((t) => !t.submitted) ?? targets.targets[0] ?? null;
      setSelectedTeacher((prev) => prev ?? firstPending);
      setCourse((prev) => prev || firstPending?.courses[0] || "");
      const rows = await loadMyFeedback();
      setMine(rows?.items ?? []);
      setLoading(false);
      return;
    }
    setFailed(true);
    setLoading(false);
  }, [viewerRole]);

  useEffect(() => {
    const __t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(__t);
  }, [load]);

  const submit = async () => {
    if (!selectedTeacher || submitting) return;
    setSubmitting(true);
    const res = await submitFeedback({
      teacher_id: selectedTeacher.teacher_id,
      course,
      rating,
      clarity,
      engagement,
      comment: comment.trim(),
      anonymous,
    });
    setSubmitting(false);
    if (!res.ok) {
      toast.push("error", res.error ?? "Feedback could not be submitted.");
      return;
    }
    toast.push(
      "success",
      anonymous
        ? "Feedback submitted confidentially to the college admin."
        : "Feedback submitted. Your name will be visible to the admin office.",
    );
    setComment("");
    setRating(4);
    setClarity(4);
    setEngagement(4);
    setSelectedTeacher(null);
    await load();
  };

  const pickTeacher = (target: FeedbackTarget) => {
    setSelectedTeacher(target);
    setCourse(target.courses[0] ?? "General faculty review");
    setRating(target.my_rating ?? 4);
    setClarity(target.my_rating ?? 4);
    setEngagement(target.my_rating ?? 4);
  };

  const review = async (row: AdminFeedbackRow, status: "reviewed" | "flagged") => {
    setBusyRow(row.id);
    const res = await reviewFeedback(row.id, status);
    setBusyRow(null);
    if (!res.ok) {
      toast.push("error", res.error ?? "The review could not be saved.");
      return;
    }
    toast.push(
      "success",
      status === "reviewed" ? "Scorecard marked reviewed." : "Scorecard flagged for follow-up.",
    );
    await load();
  };

  const filteredAdmin = useMemo(() => {
    if (!admin) return [];
    if (filter === "all") return admin.items;
    return admin.items.filter((row) => row.status === filter);
  }, [admin, filter]);

  if (loading) {
    return (
      <div className="grid min-h-[420px] place-items-center rounded-lg border border-line bg-surface">
        <div className="flex items-center gap-2 text-sm text-muted">
          <Loader2 size={16} className="animate-spin" /> Loading feedback…
        </div>
      </div>
    );
  }

  if (failed) {
    return (
      <div className="rounded-lg border border-line bg-surface p-10 text-center">
        <MessageSquareQuote size={22} className="mx-auto text-muted" />
        <p className="mt-3 text-sm font-semibold text-ink">
          Feedback is not available right now
        </p>
        <button
          onClick={() => {
            setLoading(true);
            setFailed(false);
            void load();
          }}
          className="btn btn-secondary mt-4"
        >
          <RefreshCw size={13} /> Retry
        </button>
      </div>
    );
  }

  /* ------------------------------- student ------------------------------- */

  if (role === "student" && targetData) {
    return (
      <div className="flex flex-col gap-5">
        <section className="flex items-start gap-3 rounded-lg border border-line bg-brand-soft/40 p-4 sm:items-center">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-md bg-brand text-white dark:bg-brand-soft dark:text-brand">
            <Lock size={17} />
          </span>
          <div>
            <p className="text-sm font-semibold text-ink">Your identity is protected</p>
            <p className="mt-0.5 text-[0.72rem] leading-relaxed text-muted">
              Ratings go straight to the College Admin Office. Teachers never see
              your name or roll number on individual feedback.
            </p>
          </div>
        </section>

        <div className="grid items-start gap-5 lg:grid-cols-12">
          <section className="rounded-lg border border-line bg-surface p-5 lg:col-span-5">
            <h2 className="font-display text-base font-semibold text-ink">
              Your teachers
            </h2>
            <p className="mt-0.5 text-[0.7rem] text-muted">
              {targetData.period} · {targetData.targets.length} faculty members
            </p>
            <div className="mt-3 flex flex-col gap-2">
              {targetData.targets.length === 0 && (
                <p className="rounded-md border border-line bg-surface-2/30 p-4 text-xs text-muted">
                  No teachers are approved for this college yet.
                </p>
              )}
              {targetData.targets.map((target) => {
                const active = selectedTeacher?.teacher_id === target.teacher_id;
                return (
                  <button
                    key={target.teacher_id}
                    onClick={() => pickTeacher(target)}
                    className={`flex items-center gap-3 rounded-md border p-3 text-left transition ${
                      active
                        ? "border-brand bg-brand-soft/40"
                        : "border-line hover:bg-surface-2/40"
                    }`}
                  >
                    <span
                      className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-[0.64rem] font-semibold ${
                        active ? "bg-brand text-white dark:bg-brand-soft dark:text-brand" : "bg-surface-2 text-ink"
                      }`}
                    >
                      {target.full_name
                        .split(/\s+/)
                        .slice(0, 2)
                        .map((p) => p[0])
                        .join("")}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-semibold text-ink">
                        {target.full_name}
                      </span>
                      <span className="mt-0.5 block truncate text-[0.64rem] text-muted">
                        {[target.designation, target.department]
                          .filter(Boolean)
                          .join(" · ") || "Faculty"}
                      </span>
                    </span>
                    {target.submitted ? (
                      <span className="chip chip-success !py-0.5">
                        <CheckCircle2 size={10} /> Rated
                      </span>
                    ) : (
                      <span className="chip chip-warning !py-0.5">Pending</span>
                    )}
                  </button>
                );
              })}
            </div>

            {mine.length > 0 && (
              <div className="mt-5 border-t border-line pt-4">
                <p className="text-[0.7rem] font-medium text-ink">
                  Your submitted feedback
                </p>
                <ul className="mt-2 flex flex-col gap-2">
                  {mine.slice(0, 4).map((row) => (
                    <li
                      key={row.id}
                      className="rounded-md border border-line bg-surface-2/20 px-3 py-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[0.68rem] font-medium text-ink">
                          {row.teacher_name}
                        </span>
                        <span
                          className={`${statusChip(row.status)} !py-0.5 text-[0.56rem]`}
                        >
                          {row.status}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[0.62rem] text-muted">
                        {row.course} · {ratingStars(row.rating)} ·{" "}
                        {row.anonymous ? "Anonymous" : "Named"} ·{" "}
                        {fmtDate(row.created_at)}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          <section className="rounded-lg border border-line bg-surface p-5 lg:col-span-7">
            {!selectedTeacher ? (
              <div className="grid min-h-[340px] place-items-center text-center">
                <div>
                  <Star size={22} className="mx-auto text-muted" />
                  <p className="mt-3 text-sm font-semibold text-ink">
                    Select a teacher to review
                  </p>
                  <p className="mt-1 text-xs text-muted">
                    Ratings are confidential and shared only with the admin office.
                  </p>
                </div>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
                  <div>
                    <p className="text-[0.64rem] font-medium text-brand">
                      Confidential evaluation
                    </p>
                    <h2 className="mt-0.5 font-display text-base font-semibold text-ink">
                      {selectedTeacher.full_name}
                    </h2>
                    <p className="mt-0.5 text-[0.7rem] text-muted">
                      {[selectedTeacher.designation, selectedTeacher.department]
                        .filter(Boolean)
                        .join(" · ") || "Faculty"}
                    </p>
                  </div>
                  <span
                    className={`chip ${
                      selectedTeacher.submitted ? "chip-success" : "chip-warning"
                    } !py-0.5`}
                  >
                    {selectedTeacher.submitted ? "Rated" : "Pending"}
                  </span>
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <label className="sm:col-span-2">
                    <span className="mb-1 block text-[0.7rem] font-medium text-ink">
                      Course
                    </span>
                    <select
                      value={course}
                      onChange={(e) => setCourse(e.target.value)}
                      className="select"
                    >
                      {selectedTeacher.courses.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </label>

                  <div className="rounded-md border border-line bg-surface-2/20 p-3.5 sm:col-span-2">
                    <span className="block text-[0.7rem] font-medium text-ink">
                      Overall rating
                    </span>
                    <div className="mt-1.5 flex items-center gap-1">
                      {[1, 2, 3, 4, 5].map((value) => (
                        <button
                          key={value}
                          type="button"
                          onClick={() => setRating(value)}
                          aria-label={`${value} star${value > 1 ? "s" : ""}`}
                          className="p-0.5"
                        >
                          <Star
                            size={22}
                            className={
                              value <= rating
                                ? "fill-warning text-warning"
                                : "text-line"
                            }
                          />
                        </button>
                      ))}
                      <span className="ml-2 font-mono text-xs text-muted tabular-nums">
                        {rating}.0 / 5.0
                      </span>
                    </div>
                  </div>

                  <label>
                    <span className="mb-1 block text-[0.7rem] font-medium text-ink">
                      Concept clarity
                    </span>
                    <select
                      value={clarity}
                      onChange={(e) => setClarity(Number(e.target.value))}
                      className="select"
                    >
                      {[5, 4, 3, 2, 1].map((n) => (
                        <option key={n} value={n}>
                          {n} · {["Poor", "Fair", "Good", "Very good", "Excellent"][n - 1]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span className="mb-1 block text-[0.7rem] font-medium text-ink">
                      Engagement
                    </span>
                    <select
                      value={engagement}
                      onChange={(e) => setEngagement(Number(e.target.value))}
                      className="select"
                    >
                      {[5, 4, 3, 2, 1].map((n) => (
                        <option key={n} value={n}>
                          {n} · {["Poor", "Fair", "Good", "Very good", "Excellent"][n - 1]}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="sm:col-span-2">
                    <span className="mb-1 block text-[0.7rem] font-medium text-ink">
                      Comment <span className="text-muted">(optional)</span>
                    </span>
                    <textarea
                      value={comment}
                      onChange={(e) => setComment(e.target.value)}
                      rows={4}
                      maxLength={1200}
                      placeholder="What worked well? What could be improved?"
                      className="input min-h-[100px] resize-y"
                    />
                  </label>

                  <label className="flex items-start gap-2 sm:col-span-2">
                    <input
                      type="checkbox"
                      checked={anonymous}
                      onChange={(e) => setAnonymous(e.target.checked)}
                      className="mt-0.5 accent-[var(--brand)]"
                    />
                    <span className="text-[0.7rem] leading-relaxed text-muted">
                      Keep my feedback anonymous. The admin office will not see my
                      name on this scorecard.
                    </span>
                  </label>
                </div>

                <button
                  onClick={() => void submit()}
                  disabled={submitting || !course}
                  className="btn btn-primary mt-4 w-full sm:w-auto"
                >
                  {submitting ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <Send size={14} />
                  )}
                  Submit confidential feedback
                </button>
              </>
            )}
          </section>
        </div>
      </div>
    );
  }

  /* ------------------------------- teacher ------------------------------- */

  if (role === "teacher" && summary) {
    return (
      <div className="flex flex-col gap-5">
        <section className="flex items-start gap-3 rounded-lg border border-line bg-brand-soft/40 p-4 sm:items-center">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-md bg-brand text-white dark:bg-brand-soft dark:text-brand">
            <ShieldCheck size={17} />
          </span>
          <div>
            <p className="text-sm font-semibold text-ink">
              Anonymized faculty scorecard
            </p>
            <p className="mt-0.5 text-[0.72rem] leading-relaxed text-muted">
              {summary.period} · student identities are removed before scores reach
              you. Flagged comments are moderated by the college admin.
            </p>
          </div>
        </section>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-line bg-surface p-5">
            <p className="text-xs font-medium text-muted">Overall rating</p>
            <p className="mt-1 font-display text-[1.75rem] font-semibold leading-none text-ink tabular-nums">
              {summary.avg_rating.toFixed(1)}
              <span className="text-sm font-normal text-muted"> / 5.0</span>
            </p>
            <p className="mt-1 text-[0.72rem] text-warning">
              {ratingStars(summary.avg_rating)}
            </p>
          </div>
          <div className="rounded-lg border border-line bg-surface p-5">
            <p className="text-xs font-medium text-muted">Responses</p>
            <p className="mt-1 font-display text-[1.75rem] font-semibold leading-none text-ink tabular-nums">
              {summary.total}
            </p>
            <p className="mt-1 text-[0.72rem] text-muted">
              {summary.flagged} flagged for review
            </p>
          </div>
          <div className="rounded-lg border border-line bg-surface p-5">
            <p className="text-xs font-medium text-muted">Concept clarity</p>
            <p className="mt-1 font-display text-[1.75rem] font-semibold leading-none text-ink tabular-nums">
              {summary.avg_clarity.toFixed(1)}
            </p>
            <p className="mt-1 text-[0.72rem] text-muted">Average across courses</p>
          </div>
          <div className="rounded-lg border border-line bg-surface p-5">
            <p className="text-xs font-medium text-muted">Engagement</p>
            <p className="mt-1 font-display text-[1.75rem] font-semibold leading-none text-ink tabular-nums">
              {summary.avg_engagement.toFixed(1)}
            </p>
            <p className="mt-1 text-[0.72rem] text-muted">Average across courses</p>
          </div>
        </div>

        <div className="grid items-start gap-5 lg:grid-cols-12">
          <section className="rounded-lg border border-line bg-surface p-5 lg:col-span-5">
            <h2 className="font-display text-base font-semibold text-ink">
              By course
            </h2>
            <div className="mt-3 flex flex-col gap-2">
              {summary.courses.length === 0 && (
                <p className="text-xs text-muted">
                  No feedback has been submitted yet.
                </p>
              )}
              {summary.courses.map((row) => (
                <div
                  key={row.course}
                  className="flex items-center justify-between gap-2 rounded-md border border-line bg-surface-2/20 px-3 py-2.5"
                >
                  <span className="truncate text-xs font-medium text-ink">
                    {row.course}
                  </span>
                  <span className="shrink-0 font-mono text-[0.66rem] text-muted tabular-nums">
                    {row.avg_rating.toFixed(1)} · {row.total} responses
                  </span>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-lg border border-line bg-surface p-5 lg:col-span-7">
            <h2 className="font-display text-base font-semibold text-ink">
              Recent comments
            </h2>
            <p className="mt-0.5 text-[0.7rem] text-muted">
              Names are never attached to individual comments.
            </p>
            <div className="mt-3 flex flex-col gap-2">
              {summary.recent_comments.length === 0 && (
                <p className="text-xs text-muted">No written feedback yet.</p>
              )}
              {summary.recent_comments.map((row, index) => (
                <div
                  key={`${row.created_at}-${index}`}
                  className="rounded-md border border-line bg-surface-2/20 px-3.5 py-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[0.66rem] font-medium text-warning">
                      {ratingStars(row.rating)}
                    </span>
                    <span className="font-mono text-[0.6rem] text-muted">
                      {fmtDate(row.created_at)}
                    </span>
                  </div>
                  <p className="mt-1 text-[0.74rem] leading-relaxed text-ink">
                    {row.comment}
                  </p>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    );
  }

  /* -------------------------------- admin -------------------------------- */

  if (role === "college_admin" && admin) {
    const filters: { id: typeof filter; label: string }[] = [
      { id: "all", label: "All" },
      { id: "flagged", label: "Flagged" },
      { id: "submitted", label: "Pending" },
      { id: "reviewed", label: "Reviewed" },
    ];
    return (
      <div className="flex flex-col gap-5">
        <section className="flex flex-col justify-between gap-3 rounded-lg border border-line bg-brand-soft/40 p-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3 sm:items-center">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-md bg-brand text-white dark:bg-brand-soft dark:text-brand">
              <ShieldCheck size={17} />
            </span>
            <div>
              <p className="text-sm font-semibold text-ink">
                Protected student-to-admin feedback channel
              </p>
              <p className="mt-0.5 text-[0.72rem] leading-relaxed text-muted">
                Student identities are masked on anonymous scorecards. Teachers
                only receive anonymized scorecards and moderated notes.
              </p>
            </div>
          </div>
          <span className="shrink-0 self-start rounded-full border border-line bg-surface px-3 py-1 font-mono text-[0.62rem] text-muted sm:self-center">
            {admin.period} · FACULTY REVIEW
          </span>
        </section>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-line bg-surface p-5">
            <p className="text-xs font-medium text-muted">Average rating</p>
            <p className="mt-1 font-display text-[1.75rem] font-semibold leading-none text-ink tabular-nums">
              {admin.summary.avg_rating.toFixed(1)}
              <span className="text-sm font-normal text-muted"> / 5.0</span>
            </p>
            <p className="mt-1 text-[0.72rem] text-warning">
              {ratingStars(admin.summary.avg_rating)}
            </p>
          </div>
          <div className="rounded-lg border border-line bg-surface p-5">
            <p className="text-xs font-medium text-muted">Scorecards</p>
            <p className="mt-1 font-display text-[1.75rem] font-semibold leading-none text-ink tabular-nums">
              {admin.summary.total}
            </p>
            <p className="mt-1 text-[0.72rem] text-muted">
              {admin.summary.respondents} students responded
            </p>
          </div>
          <div className="rounded-lg border border-line bg-surface p-5">
            <p className="text-xs font-medium text-muted">Awaiting review</p>
            <p className="mt-1 font-display text-[1.75rem] font-semibold leading-none text-ink tabular-nums">
              {admin.summary.pending}
            </p>
            <p className="mt-1 text-[0.72rem] text-muted">New submissions</p>
          </div>
          <div className="rounded-lg border border-line bg-surface p-5">
            <p className="text-xs font-medium text-muted">Flagged</p>
            <p className="mt-1 font-display text-[1.75rem] font-semibold leading-none text-warning tabular-nums">
              {admin.summary.flagged}
            </p>
            <p className="mt-1 text-[0.72rem] text-muted">Need follow-up</p>
          </div>
        </div>

        <div className="grid items-start gap-5 lg:grid-cols-12">
          <section className="rounded-lg border border-line bg-surface p-5 lg:col-span-4">
            <h2 className="font-display text-base font-semibold text-ink">
              Faculty scorecards
            </h2>
            <div className="mt-3 flex flex-col gap-2">
              {admin.teachers.map((row) => (
                <div
                  key={row.teacher_name}
                  className="flex items-center justify-between gap-2 rounded-md border border-line bg-surface-2/20 px-3 py-2.5"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-xs font-medium text-ink">
                      {row.teacher_name}
                    </span>
                    <span className="mt-0.5 block text-[0.62rem] text-muted">
                      {row.total} scorecards
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block font-mono text-xs font-semibold text-ink tabular-nums">
                      {row.avg_rating.toFixed(1)}
                    </span>
                    {row.flagged > 0 && (
                      <span className="block text-[0.58rem] text-warning">
                        {row.flagged} flagged
                      </span>
                    )}
                  </span>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-lg border border-line bg-surface p-5 lg:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-ink">
                Review queue
              </h2>
              <div className="flex flex-wrap gap-1">
                {filters.map((item) => (
                  <button
                    key={item.id}
                    onClick={() => setFilter(item.id)}
                    className={`rounded-md px-2.5 py-1 text-[0.66rem] font-medium transition ${
                      filter === item.id
                        ? "bg-brand text-white dark:bg-brand-soft dark:text-brand"
                        : "border border-line text-muted hover:bg-surface-2/50"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-3 flex flex-col gap-2">
              {filteredAdmin.length === 0 && (
                <p className="rounded-md border border-line bg-surface-2/20 p-4 text-xs text-muted">
                  Nothing in this queue.
                </p>
              )}
              {filteredAdmin.slice(0, 30).map((row) => (
                <div
                  key={row.id}
                  className={`rounded-md border p-3 ${
                    row.status === "flagged"
                      ? "border-warning/30 bg-warning/5"
                      : "border-line bg-surface-2/20"
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-semibold text-ink">
                          {row.teacher_name}
                        </span>
                        <span className="text-[0.66rem] text-muted">
                          · {row.course}
                        </span>
                        <span className={`${statusChip(row.status)} !py-0.5 text-[0.56rem]`}>
                          {row.status}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[0.62rem] text-muted">
                        {row.student_name} · {ratingStars(row.rating)} · Clarity{" "}
                        {row.clarity} · Engagement {row.engagement} ·{" "}
                        {fmtDate(row.created_at)}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {row.status !== "reviewed" && (
                        <button
                          onClick={() => void review(row, "reviewed")}
                          disabled={busyRow === row.id}
                          className="btn btn-secondary !min-h-0 !px-2 !py-1 text-[0.62rem]"
                        >
                          {busyRow === row.id ? (
                            <Loader2 size={11} className="animate-spin" />
                          ) : (
                            <CheckCircle2 size={11} />
                          )}
                          Reviewed
                        </button>
                      )}
                      {row.status !== "flagged" && (
                        <button
                          onClick={() => void review(row, "flagged")}
                          disabled={busyRow === row.id}
                          className="btn btn-secondary !min-h-0 !px-2 !py-1 text-[0.62rem]"
                        >
                          <Flag size={11} /> Flag
                        </button>
                      )}
                    </div>
                  </div>
                  {row.comment && (
                    <p className="mt-1.5 text-[0.72rem] leading-relaxed text-ink">
                      {row.comment}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    );
  }

  return null;
}
