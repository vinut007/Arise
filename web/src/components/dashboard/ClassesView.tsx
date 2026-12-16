"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  Check,
  ChevronDown,
  ClipboardList,
  Copy,
  Loader2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Trophy,
  UserCheck,
  Users,
  XCircle,
} from "lucide-react";
import QRCode from "react-qr-code";
import {
  appGet,
  appPost,
  fmtDateTime,
  fmtMarks,
  timeAgo,
  type ClassGroup,
  type ClassStudent,
  type ExamListItem,
  type GroupRankingsResponse,
  type Overview,
  type TeacherRequest,
} from "@/lib/app-api";
import { useToast } from "@/components/dashboard/Toast";

type CourseGroup = {
  course: string;
  sections: { section: string; students: number }[];
  total: number;
  exams: number;
};

export default function ClassesView({ overview }: { overview: Overview }) {
  const [examCounts, setExamCounts] = useState<Map<string, number>>(new Map());
  const [loadingExams, setLoadingExams] = useState(
    overview.role !== "student" && overview.role !== "member",
  );

  useEffect(() => {
    if (overview.role === "student" || overview.role === "member") return;
    let alive = true;
    (async () => {
      const data = await appGet<{ items: ExamListItem[] }>("/api/v1/exams");
      if (!alive) return;
      const counts = new Map<string, number>();
      for (const e of data?.items ?? []) {
        const key = e.course.trim().toLowerCase();
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      setExamCounts(counts);
      setLoadingExams(false);
    })();
    return () => {
      alive = false;
    };
  }, [overview.role]);

  const groups = useMemo<CourseGroup[]>(() => {
    const map = new Map<string, CourseGroup>();
    for (const row of overview.classes ?? []) {
      const group =
        map.get(row.course) ??
        ({ course: row.course, sections: [], total: 0, exams: 0 } as CourseGroup);
      group.sections.push({ section: row.section, students: row.students });
      group.total += row.students;
      map.set(row.course, group);
    }
    const list = [...map.values()].sort((a, b) => b.total - a.total);
    for (const g of list) {
      g.sections.sort((a, b) => a.section.localeCompare(b.section));
      g.exams = examCounts.get(g.course.trim().toLowerCase()) ?? 0;
    }
    return list;
  }, [overview.classes, examCounts]);

  const totalStudents = groups.reduce((n, g) => n + g.total, 0);
  const classCount = groups.reduce((n, g) => n + g.sections.length, 0);
  const avgSize = classCount > 0 ? Math.round(totalStudents / classCount) : 0;
  const maxSection = Math.max(1, ...groups.flatMap((g) => g.sections.map((s) => s.students)));

  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [studentsByKey, setStudentsByKey] = useState<
    Record<string, ClassStudent[] | "loading" | "error">
  >({});

  async function toggleSection(course: string, section: string) {
    const key = `${course}|${section}`;
    const willOpen = !expanded[key];
    setExpanded((prev) => ({ ...prev, [key]: willOpen }));
    if (!willOpen || studentsByKey[key] !== undefined) return;
    setStudentsByKey((prev) => ({ ...prev, [key]: "loading" }));
    const data = await appGet<{ items: ClassStudent[]; total: number }>(
      `/api/v1/app/class-students?course=${encodeURIComponent(course)}&section=${encodeURIComponent(section)}`,
    );
    setStudentsByKey((prev) => ({ ...prev, [key]: data ? data.items : "error" }));
  }

  return (
    <div className="space-y-4">
      <div>
        <p className="kicker">Workspace</p>
        <h2 className="mt-1 font-display text-xl font-extrabold tracking-tight text-ink">
          Courses &amp; classes
        </h2>
        <p className="mt-1 text-sm text-muted">
          Approved students grouped by course and section — the same groups exam
          eligibility is matched against.
        </p>
      </div>

      {overview.role === "teacher" && <TeacherGroupsPanel />}

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <Stat label="Students" value={String(totalStudents)} hint="Approved enrollments" />
        <Stat label="Classes" value={String(classCount)} hint="Course + section groups" />
        <Stat label="Courses" value={String(groups.length)} hint="Active programmes" />
        <Stat label="Avg class size" value={String(avgSize)} hint="Students per class" />
      </div>

      {groups.length === 0 ? (
        <div className="panel px-6 py-14 text-center">
          <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-brand-soft text-brand">
            <BookOpen size={22} />
          </span>
          <h3 className="mt-3 font-display text-base font-extrabold text-ink">
            No class groups yet
          </h3>
          <p className="mx-auto mt-1 max-w-sm text-sm leading-relaxed text-muted">
            Once students are approved with a course, class and section, their
            groups appear here automatically.
          </p>
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {groups.map((g) => (
            <div key={g.course} className="panel p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand">
                    <BookOpen size={17} />
                  </span>
                  <div>
                    <p className="font-display text-sm font-extrabold text-ink">{g.course}</p>
                    <p className="text-[0.68rem] text-muted">
                      {g.sections.length} section{g.sections.length === 1 ? "" : "s"} ·{" "}
                      {g.total} students
                    </p>
                  </div>
                </div>
                <span className="chip">
                  <ClipboardList size={10} />
                  {loadingExams ? "…" : `${g.exams} exam${g.exams === 1 ? "" : "s"}`}
                </span>
              </div>

              <ul className="mt-4 space-y-2.5">
                {g.sections.map((s) => {
                  const key = `${g.course}|${s.section}`;
                  const open = !!expanded[key];
                  const roster = studentsByKey[key];
                  return (
                    <li key={s.section}>
                      <button
                        type="button"
                        onClick={() => void toggleSection(g.course, s.section)}
                        aria-expanded={open}
                        className="group w-full text-left"
                        title={`View students in ${g.course} Section ${s.section}`}
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
                            <ChevronDown
                              size={13}
                              className={`text-muted transition-transform ${open ? "rotate-180" : ""}`}
                            />
                            Section {s.section}
                          </span>
                          <span className="inline-flex items-center gap-1 text-muted">
                            <Users size={11} /> {s.students} students
                            <span className="font-semibold text-brand opacity-0 transition group-hover:opacity-100">
                              View
                            </span>
                          </span>
                        </div>
                        <div className="meter mt-1.5">
                          <span style={{ width: `${Math.max(4, Math.round((s.students / maxSection) * 100))}%` }} />
                        </div>
                      </button>
                      {open && (
                        <div className="mt-2 rounded-xl border border-line bg-surface-2/40 p-2">
                          {roster === undefined || roster === "loading" ? (
                            <div className="space-y-2 p-1">
                              {[0, 1, 2].map((i) => (
                                <div key={i} className="skeleton h-9 w-full" />
                              ))}
                            </div>
                          ) : roster === "error" ? (
                            <p className="px-2 py-3 text-xs font-semibold text-danger">
                              Could not load students for this section.
                            </p>
                          ) : roster.length === 0 ? (
                            <p className="px-2 py-3 text-xs text-muted">
                              No approved students in this section yet.
                            </p>
                          ) : (
                            <ul className="max-h-64 divide-y divide-line overflow-y-auto scrollbar-thin">
                              {roster.map((st, i) => (
                                <li key={`${st.email}-${i}`} className="flex items-center gap-2.5 px-1.5 py-2">
                                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#243c83] to-[#3b5bdb] text-[0.55rem] font-bold text-white">
                                    {st.full_name
                                      .split(/\s+/)
                                      .slice(0, 2)
                                      .map((p) => p[0]?.toUpperCase() ?? "")
                                      .join("")}
                                  </span>
                                  <div className="min-w-0 flex-1">
                                    <p className="truncate text-[0.76rem] font-bold text-ink">{st.full_name}</p>
                                    <p className="truncate font-mono text-[0.6rem] text-muted">
                                      {st.institutional_id ?? st.email}
                                    </p>
                                  </div>
                                  {st.subject && (
                                    <span className="chip !py-0 !text-[0.56rem]">{st.subject}</span>
                                  )}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>

              <p className="mt-3 border-t border-line pt-2.5 text-[0.62rem] text-muted">
                Click a section to list its students. Exams published for {g.course} reach
                every section listed above unless a section filter is set on the paper.
              </p>
            </div>
          ))}
        </div>
      )}

      {loadingExams && (
        <p className="flex items-center gap-1.5 text-[0.64rem] text-muted">
          <Loader2 size={11} className="animate-spin" /> Counting scheduled exams per course…
        </p>
      )}
      <p className="text-[0.62rem] text-muted">
        Average class size {fmtMarks(avgSize)} · largest section{" "}
        {groups.length > 0 ? `${maxSection} students` : "—"}.
      </p>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="panel p-3.5">
      <p className="text-[0.58rem] font-bold uppercase tracking-wider text-muted">{label}</p>
      <p className="mt-1 font-display text-2xl font-extrabold leading-none text-ink tabular-nums">
        {value}
      </p>
      <p className="mt-1 text-[0.6rem] text-muted">{hint}</p>
    </div>
  );
}

/* ------------------------- teacher classroom groups ------------------------ */

function TeacherGroupsPanel() {
  const toast = useToast();
  const [groups, setGroups] = useState<ClassGroup[]>([]);
  const [requests, setRequests] = useState<TeacherRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [rankingsOpen, setRankingsOpen] = useState<Record<string, boolean>>({});
  const [rankingsByGroup, setRankingsByGroup] = useState<
    Record<string, GroupRankingsResponse | "loading" | "error">
  >({});
  const [form, setForm] = useState({
    course: "",
    class_level: "",
    section: "A",
    subject: "",
    scope: "subject" as "subject" | "class",
    max_students: "60",
    expires_in_days: "30",
  });

  const load = useCallback(async () => {
    const [g, r] = await Promise.all([
      appGet<{ items: ClassGroup[] }>("/api/v1/app/class-groups"),
      appGet<{ items: TeacherRequest[] }>("/api/v1/app/teacher/requests"),
    ]);
    setGroups(g?.items ?? []);
    setRequests(r?.items ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    const __t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(__t);
  }, [load]);

  function update<K extends keyof typeof form>(field: K, value: (typeof form)[K]) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  async function createGroup(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    const res = await appPost<ClassGroup>("/api/v1/app/class-groups", {
      course: form.course.trim(),
      class_level: form.class_level.trim(),
      section: form.section.trim() || "A",
      subject: form.scope === "subject" ? form.subject.trim() : undefined,
      scope: form.scope,
      max_students: Number(form.max_students) || 60,
      expires_in_days: Number(form.expires_in_days) || 30,
    });
    setCreating(false);
    if (!res.ok) {
      toast.push("error", res.error ?? "Could not create the group.");
      return;
    }
    toast.push("success", `Group ${res.data?.group_code ?? ""} created — share its QR or link with students.`);
    setForm({ course: "", class_level: "", section: "A", subject: "", scope: "subject", max_students: "60", expires_in_days: "30" });
    void load();
  }

  async function toggleGroup(group: ClassGroup) {
    setBusy(group.id);
    const res = await appPost<ClassGroup>(`/api/v1/app/class-groups/${group.id}/toggle`, {
      active: !group.is_active,
    });
    setBusy(null);
    if (!res.ok) {
      toast.push("error", res.error ?? "Could not update the invitation.");
      return;
    }
    toast.push("success", group.is_active ? "Invitation paused." : "Invitation resumed.");
    void load();
  }

  async function regenerate(group: ClassGroup) {
    setBusy(group.id);
    const res = await appPost<ClassGroup>(`/api/v1/app/class-groups/${group.id}/regenerate`, {});
    setBusy(null);
    if (!res.ok) {
      toast.push("error", res.error ?? "Could not regenerate the invite.");
      return;
    }
    toast.push("success", "New invite generated — old links and QR codes no longer work.");
    void load();
  }

  async function decide(requestId: string, approve: boolean, name: string) {
    setBusy(requestId);
    const res = await appPost<{ institutional_id?: string | null }>(
      `/api/v1/app/teacher/requests/${requestId}/${approve ? "approve" : "reject"}`,
      approve ? undefined : {},
    );
    setBusy(null);
    if (!res.ok) {
      toast.push("error", res.error ?? "Could not save the decision.");
      return;
    }
    toast.push(
      "success",
      approve
        ? `${name} approved${res.data?.institutional_id ? ` · ID ${res.data.institutional_id}` : ""}`
        : `${name} rejected`,
    );
    void load();
  }

  async function toggleRankings(groupId: string) {
    const willOpen = !rankingsOpen[groupId];
    setRankingsOpen((prev) => ({ ...prev, [groupId]: willOpen }));
    if (!willOpen || rankingsByGroup[groupId] !== undefined) return;
    setRankingsByGroup((prev) => ({ ...prev, [groupId]: "loading" }));
    const data = await appGet<GroupRankingsResponse>(
      `/api/v1/app/group-rankings?group_id=${groupId}`,
    );
    setRankingsByGroup((prev) => ({ ...prev, [groupId]: data ?? "error" }));
  }

  async function copyLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      toast.push("success", "Invitation link copied.");
    } catch {
      toast.push("error", "Copy failed — select the link and copy it manually.");
    }
  }

  const origin = typeof window !== "undefined" ? window.location.origin : "";

  return (
    <div className="space-y-3">
      {/* create group */}
      <div className="panel p-4">
        <p className="kicker">My classroom groups</p>
        <h3 className="mt-1 font-display text-base font-extrabold text-ink">
          Create a group &amp; generate its QR invite
        </h3>
        <p className="mt-0.5 text-xs text-muted">
          Students scan the QR or open the link — course, class and section are
          assigned automatically. Nobody joins without your approval.
        </p>
        <form onSubmit={createGroup} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="label" htmlFor="grp-course">Course <span className="text-danger">*</span></label>
            <input id="grp-course" className="input" required value={form.course} onChange={(e) => update("course", e.target.value)} placeholder="BCA" maxLength={150} />
          </div>
          <div>
            <label className="label" htmlFor="grp-class">Academic year / class <span className="text-danger">*</span></label>
            <input id="grp-class" className="input" required value={form.class_level} onChange={(e) => update("class_level", e.target.value)} placeholder="II Year" maxLength={50} />
          </div>
          <div>
            <label className="label" htmlFor="grp-section">Section</label>
            <input id="grp-section" className="input" value={form.section} onChange={(e) => update("section", e.target.value)} placeholder="A" maxLength={20} />
          </div>
          <div>
            <label className="label" htmlFor="grp-scope">Enrollment scope</label>
            <select id="grp-scope" className="select w-full" value={form.scope} onChange={(e) => update("scope", e.target.value as "subject" | "class")}>
              <option value="subject">One subject only</option>
              <option value="class">Entire class</option>
            </select>
          </div>
          {form.scope === "subject" && (
            <div className="sm:col-span-2">
              <label className="label" htmlFor="grp-subject">Subject <span className="text-danger">*</span></label>
              <input id="grp-subject" className="input" required value={form.subject} onChange={(e) => update("subject", e.target.value)} placeholder="Data Structures" maxLength={150} />
            </div>
          )}
          <div>
            <label className="label" htmlFor="grp-max">Maximum students</label>
            <input id="grp-max" type="number" min={1} max={500} className="input" value={form.max_students} onChange={(e) => update("max_students", e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="grp-expiry">Invite valid for (days)</label>
            <input id="grp-expiry" type="number" min={1} max={365} className="input" value={form.expires_in_days} onChange={(e) => update("expires_in_days", e.target.value)} />
          </div>
          <div className="flex items-end sm:col-span-2 lg:col-span-1">
            <button type="submit" disabled={creating} className="btn btn-primary w-full">
              {creating ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
              Create group &amp; invite
            </button>
          </div>
        </form>
      </div>

      {/* pending requests */}
      <div className="panel overflow-hidden">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <p className="font-display text-sm font-bold text-ink">Student requests</p>
          <span className={`chip ${requests.length ? "chip-warning" : ""}`}>{requests.length} pending</span>
        </div>
        {loading ? (
          <div className="space-y-2 p-4">
            <div className="skeleton h-12 w-full" />
            <div className="skeleton h-12 w-full" />
          </div>
        ) : requests.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-muted">
            No pending requests. Share a group QR or link and student applications appear here.
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {requests.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#243c83] to-[#3b5bdb] text-[0.6rem] font-bold text-white">
                  {r.full_name.split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? "").join("")}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-ink">{r.full_name}</p>
                  <p className="truncate text-[0.66rem] text-muted">
                    {r.email}
                    {r.college_reg_number ? ` · Reg ${r.college_reg_number}` : ""}
                    {` · ${r.group_code} · ${r.course} ${r.class_level} Sec ${r.section}${r.subject ? ` · ${r.subject}` : ""} · ${timeAgo(r.created_at)}`}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => void decide(r.id, true, r.full_name)}
                    disabled={busy === r.id}
                    className="btn btn-primary !px-2.5 !py-1.5 !text-[0.68rem]"
                  >
                    {busy === r.id ? <Loader2 size={11} className="animate-spin" /> : <UserCheck size={11} />}
                    Approve
                  </button>
                  <button
                    onClick={() => void decide(r.id, false, r.full_name)}
                    disabled={busy === r.id}
                    className="btn btn-ghost !px-2 !py-1.5 !text-[0.68rem] hover:!bg-danger/10 hover:!text-danger"
                  >
                    <XCircle size={11} /> Reject
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* groups */}
      {loading ? (
        <div className="panel flex items-center gap-2 px-4 py-8 text-sm text-muted">
          <Loader2 size={16} className="animate-spin text-brand" /> Loading your groups…
        </div>
      ) : groups.length === 0 ? (
        <div className="panel px-6 py-10 text-center">
          <p className="font-display text-sm font-extrabold text-ink">No classroom groups yet</p>
          <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-muted">
            Create your first group above — its QR code enrolls exactly the students you approve.
          </p>
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {groups.map((g) => {
            const url = `${origin}/join/${g.invite_token}`;
            const used = g.approved_count + g.pending_count;
            return (
              <div key={g.id} className="panel p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="chip chip-brand !py-0 font-mono !tracking-normal">{g.group_code}</span>
                      <span className={`chip !py-0 ${g.is_active ? "chip-success" : "chip-warning"}`}>
                        {g.is_active ? "Registration open" : "Paused"}
                      </span>
                      <span className="chip !py-0 capitalize">{g.scope === "subject" ? "Subject group" : "Entire class"}</span>
                    </div>
                    <p className="mt-2 font-display text-sm font-extrabold text-ink">
                      {g.course} · {g.class_level} · Sec {g.section}
                      {g.subject ? ` · ${g.subject}` : ""}
                    </p>
                    <p className="mt-0.5 text-[0.66rem] text-muted">
                      {g.approved_count} approved · {g.pending_count} pending · {Math.max(0, g.max_students - used)} of {g.max_students} seats left · expires {fmtDateTime(g.invite_expires_at)}
                    </p>
                  </div>
                  <div className="shrink-0 rounded-xl border border-line bg-white p-2">
                    <QRCode value={url} size={84} />
                  </div>
                </div>
                <div className="mt-3 flex items-center gap-2 rounded-xl border border-line bg-surface-2/50 px-3 py-2">
                  <span className="min-w-0 flex-1 truncate font-mono text-[0.68rem] text-muted">{url}</span>
                  <button onClick={() => void copyLink(url)} className="btn btn-secondary !px-2.5 !py-1 !text-[0.66rem]">
                    <Copy size={11} /> Copy link
                  </button>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <button
                    onClick={() => void toggleGroup(g)}
                    disabled={busy === g.id}
                    className="btn btn-secondary !px-2.5 !py-1.5 !text-[0.68rem]"
                  >
                    {busy === g.id ? <Loader2 size={11} className="animate-spin" /> : g.is_active ? <Pause size={11} /> : <Play size={11} />}
                    {g.is_active ? "Pause invites" : "Resume invites"}
                  </button>
                  <button
                    onClick={() => void regenerate(g)}
                    disabled={busy === g.id}
                    className="btn btn-ghost !px-2.5 !py-1.5 !text-[0.68rem]"
                  >
                    <RefreshCw size={11} /> Regenerate QR/link
                  </button>
                  <button
                    onClick={() => void toggleRankings(g.id)}
                    aria-expanded={!!rankingsOpen[g.id]}
                    className={`btn !px-2.5 !py-1.5 !text-[0.68rem] ${rankingsOpen[g.id] ? "btn-primary" : "btn-secondary"}`}
                  >
                    <Trophy size={11} /> Rankings
                  </button>
                  <span className="ml-auto inline-flex items-center gap-1 text-[0.62rem] text-muted">
                    <Users size={11} /> {g.approved_count} enrolled
                  </span>
                </div>
                {rankingsOpen[g.id] && (
                  <div className="mt-3 rounded-xl border border-line bg-surface-2/40 p-3">
                    {(() => {
                      const data = rankingsByGroup[g.id];
                      if (data === undefined || data === "loading") {
                        return (
                          <div className="space-y-2">
                            {[0, 1, 2].map((i) => (
                              <div key={i} className="skeleton h-10 w-full" />
                            ))}
                          </div>
                        );
                      }
                      if (data === "error") {
                        return <p className="py-3 text-xs font-semibold text-danger">Could not load rankings.</p>;
                      }
                      if (!data.exam) {
                        return (
                          <p className="py-3 text-center text-xs text-muted">
                            No published exam for this group yet — rankings appear after the next paper is graded.
                          </p>
                        );
                      }
                      return (
                        <>
                          <p className="flex flex-wrap items-center gap-1.5 text-[0.66rem] font-semibold text-muted">
                            <Trophy size={11} className="text-brand" />
                            Last exam:
                            <span className="font-bold text-ink">{data.exam.title}</span>· {data.exam.subject} ·{" "}
                            {fmtDateTime(data.exam.start_at)}
                          </p>
                          {data.rankings.length === 0 ? (
                            <p className="py-3 text-center text-xs text-muted">
                              No graded attempts yet for this exam.
                            </p>
                          ) : (
                            <ul className="mt-2 divide-y divide-line">
                              {data.rankings.map((r) => (
                                <li key={`${r.student_name}-${r.rank}`} className="flex items-center gap-3 py-2">
                                  {r.rank <= 3 ? (
                                    <span className={`medal medal-${r.rank} !h-8 !w-8 shrink-0 text-sm`}>{r.rank}</span>
                                  ) : (
                                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-surface-2 font-display text-xs font-extrabold text-muted">
                                      {r.rank}
                                    </span>
                                  )}
                                  <div className="min-w-0 flex-1">
                                    <p className="truncate text-[0.8rem] font-bold text-ink">{r.student_name}</p>
                                    <p className="truncate font-mono text-[0.6rem] text-muted">
                                      {r.institutional_id ?? "—"}
                                    </p>
                                  </div>
                                  <span className="font-mono text-[0.72rem] font-bold text-ink">
                                    {fmtMarks(r.score)} / {fmtMarks(r.max_marks)}
                                  </span>
                                  <span className="w-12 text-right font-display text-sm font-extrabold text-ink">{r.percentage}%</span>
                                  <span className={`chip !py-0 !text-[0.58rem] ${r.passed ? "chip-success" : "chip-danger"}`}>
                                    {r.passed ? "Passed" : "Below pass"}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </>
                      );
                    })()}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
