"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Clock,
  Copy,
  FileJson,
  FileText,
  Layers,
  Loader2,
  Pencil,
  Plus,
  Save,
  Send,
  Settings2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Users,
  X,
} from "lucide-react";
import {
  appGet,
  appPost,
  appPut,
  fmtMarks,
  fromLocalInput,
  QUESTION_TYPE_LABEL,
  toLocalInput,
  type Difficulty,
  type Exam,
  type ExamAudience,
  type ExamDetail,
  type ExamPayload,
  type ExamQuestion,
  type QuestionInput,
  type QuestionType,
} from "@/lib/app-api";
import { useToast } from "@/components/dashboard/Toast";
import QuestionEditor, {
  correctAnswerText,
  isManualType,
  questionPreview,
} from "@/components/dashboard/exam/QuestionEditor";

// ---------------------------------------------------------------------------
// form state
// ---------------------------------------------------------------------------

type FormState = {
  title: string;
  subject: string;
  course: string;
  class: string;
  section: string;
  group_id: string;
  academic_year: string;
  exam_type: string;
  instructions: string;
  duration_minutes: string;
  passing_marks: string;
  attempts_allowed: string;
  start_at: string;
  end_at: string;
  negative_marking: boolean;
  shuffle_questions: boolean;
  shuffle_options: boolean;
  show_one_question_at_a_time: boolean;
  allow_previous_navigation: boolean;
  autosave: boolean;
  show_result_immediately: boolean;
  show_correct_answers: boolean;
  late_entry_allowed: boolean;
};

function defaultForm(): FormState {
  const start = new Date();
  start.setDate(start.getDate() + 1);
  start.setHours(10, 0, 0, 0);
  const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);
  return {
    title: "",
    subject: "",
    course: "",
    class: "",
    section: "All",
    group_id: "",
    academic_year: String(new Date().getFullYear()),
    exam_type: "internal",
    instructions:
      "Read every question carefully. Answers autosave as you type. The timer is controlled by the server.",
    duration_minutes: "60",
    passing_marks: "",
    attempts_allowed: "1",
    start_at: toLocalInput(start.toISOString()),
    end_at: toLocalInput(end.toISOString()),
    negative_marking: false,
    shuffle_questions: true,
    shuffle_options: true,
    show_one_question_at_a_time: false,
    allow_previous_navigation: true,
    autosave: true,
    show_result_immediately: false,
    show_correct_answers: false,
    late_entry_allowed: false,
  };
}

function formFromExam(exam: Exam): FormState {
  return {
    title: exam.title,
    subject: exam.subject,
    course: exam.course,
    class: exam.class,
    section: exam.section,
    group_id: exam.group_id ?? "",
    academic_year: exam.academic_year ?? "",
    exam_type: exam.exam_type,
    instructions: exam.instructions ?? "",
    duration_minutes: String(exam.duration_minutes),
    passing_marks: String(exam.passing_marks),
    attempts_allowed: String(exam.attempts_allowed),
    start_at: toLocalInput(exam.start_at),
    end_at: toLocalInput(exam.end_at),
    negative_marking: exam.negative_marking,
    shuffle_questions: exam.shuffle_questions,
    shuffle_options: exam.shuffle_options,
    show_one_question_at_a_time: exam.show_one_question_at_a_time,
    allow_previous_navigation: exam.allow_previous_navigation,
    autosave: exam.autosave,
    show_result_immediately: exam.show_result_immediately,
    show_correct_answers: exam.show_correct_answers,
    late_entry_allowed: exam.late_entry_allowed,
  };
}

function fromExamQuestion(q: ExamQuestion): QuestionInput {
  return {
    section_title: q.section_title,
    qtype: q.qtype,
    prompt: q.prompt,
    marks: q.marks,
    negative_marks: q.negative_marks,
    difficulty: q.difficulty,
    topic: q.topic,
    explanation: q.explanation,
    config: q.config,
  };
}

const STEPS = [
  { n: 1, label: "Details", icon: FileText },
  { n: 2, label: "Questions", icon: ClipboardList },
  { n: 3, label: "Rules", icon: Settings2 },
  { n: 4, label: "Schedule", icon: CalendarDays },
  { n: 5, label: "Publish", icon: ShieldCheck },
];

// ---------------------------------------------------------------------------
// studio
// ---------------------------------------------------------------------------

export default function ExamStudio({
  examId,
  onClose,
  onSaved,
}: {
  examId: string | null;
  onClose: () => void;
  onSaved: (id: string, published: boolean) => void;
}) {
  const toast = useToast();
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [step, setStep] = useState(1);
  const [form, setForm] = useState<FormState>(defaultForm);
  const [questions, setQuestions] = useState<QuestionInput[]>([]);
  const [editor, setEditor] = useState<{ index: number | null } | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [audience, setAudience] = useState<ExamAudience | null>(null);
  const [audienceError, setAudienceError] = useState(false);
  const [targetMode, setTargetMode] = useState<"cohort" | "group">("cohort");

  useEffect(() => {
    let alive = true;
    (async () => {
      const data = await appGet<ExamAudience>("/api/v1/exams/audience");
      if (!alive) return;
      if (!data) {
        setAudienceError(true);
        setAudience({ cohorts: [], groups: [] });
        return;
      }
      setAudience(data);
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    if (!examId) {
      // Deferred so no setState runs synchronously in the effect body.
      const reset = window.setTimeout(() => {
        if (!alive) return;
        setForm(defaultForm());
        setQuestions([]);
        setLoaded(true);
      }, 0);
      return () => {
        alive = false;
        window.clearTimeout(reset);
      };
    }
    (async () => {
      const data = await appGet<ExamDetail>(`/api/v1/exams/${examId}`);
      if (!alive) return;
      if (!data) {
        setLoadError("This exam could not be loaded. It may belong to another college.");
        setLoaded(true);
        return;
      }
      if (data.exam.status !== "draft") {
        setLoadError(
          "This paper is already published. Open the control centre to monitor attempts and grade answers.",
        );
        setLoaded(true);
        return;
      }
      setForm(formFromExam(data.exam));
      setTargetMode(data.exam.group_id ? "group" : "cohort");
      setQuestions(data.questions.map(fromExamQuestion));
      setLoaded(true);
    })();
    return () => {
      alive = false;
    };
  }, [examId]);

  const totalMarks = useMemo(
    () =>
      questions.reduce((sum, q) => {
        const value = Number(q.marks);
        return sum + (Number.isFinite(value) ? value : 0);
      }, 0),
    [questions],
  );

  const computedPassing = Math.round(totalMarks * 0.4 * 10) / 10;
  const manualCount = questions.filter((q) => isManualType(q.qtype)).length;
  const objectiveCount = questions.length - manualCount;

  function update<K extends keyof FormState>(field: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  const cohorts = audience?.cohorts ?? [];
  const groups = audience?.groups ?? [];

  const courses = useMemo(() => {
    const set = new Set<string>();
    cohorts.forEach((c) => set.add(c.course));
    if (form.course.trim()) set.add(form.course.trim());
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [cohorts, form.course]);

  const classesForCourse = useMemo(() => {
    const course = form.course.trim().toLowerCase();
    const set = new Set<string>();
    cohorts
      .filter((c) => c.course.trim().toLowerCase() === course)
      .forEach((c) => set.add(c.class));
    if (form.class.trim()) set.add(form.class.trim());
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [cohorts, form.course, form.class]);

  const sectionsForClass = useMemo(() => {
    const course = form.course.trim().toLowerCase();
    const klass = form.class.trim().toLowerCase();
    const set = new Set<string>(["All"]);
    cohorts
      .filter(
        (c) =>
          c.course.trim().toLowerCase() === course &&
          c.class.trim().toLowerCase() === klass,
      )
      .forEach((c) => set.add(c.section));
    if (form.section.trim()) set.add(form.section.trim());
    return [...set].sort((a, b) => {
      if (a === "All") return -1;
      if (b === "All") return 1;
      return a.localeCompare(b);
    });
  }, [cohorts, form.course, form.class, form.section]);

  const eligibleTargets = useMemo(() => {
    if (targetMode === "group") {
      return groups.find((g) => g.id === form.group_id)?.approved_count ?? 0;
    }
    const course = form.course.trim().toLowerCase();
    const klass = form.class.trim().toLowerCase();
    const rows = cohorts.filter(
      (c) =>
        c.course.trim().toLowerCase() === course &&
        c.class.trim().toLowerCase() === klass,
    );
    const section = form.section.trim().toLowerCase();
    if (!section || section === "all") {
      return rows.reduce((sum, c) => sum + c.students, 0);
    }
    return rows
      .filter((c) => c.section.trim().toLowerCase() === section)
      .reduce((sum, c) => sum + c.students, 0);
  }, [targetMode, groups, form.group_id, cohorts, form.course, form.class, form.section]);

  function applyTargetMode(mode: "cohort" | "group") {
    setTargetMode(mode);
    if (mode === "group") {
      const group = groups.find((g) => g.id === form.group_id) ?? groups[0];
      if (group) applyGroup(group.id);
    } else {
      update("group_id", "");
    }
  }

  function applyGroup(groupId: string) {
    const group = groups.find((g) => g.id === groupId);
    if (!group) {
      update("group_id", groupId);
      return;
    }
    setForm((prev) => ({
      ...prev,
      group_id: group.id,
      course: group.course,
      class: group.class,
      section: group.section,
    }));
  }

  function validateBasics(): string | null {
    if (!form.title.trim()) return "Give the exam a title.";
    if (!form.subject.trim()) return "Add the subject.";
    if (targetMode === "group") {
      if (!form.group_id) return "Choose the class group that should sit this paper.";
    } else {
      if (!form.course.trim()) return "Choose the course this exam belongs to.";
      if (!form.class.trim()) return "Choose the class / semester.";
    }
    const duration = Number(form.duration_minutes);
    if (!Number.isFinite(duration) || duration < 1 || duration > 600) {
      return "Duration must be between 1 and 600 minutes.";
    }
    if (!form.start_at || !form.end_at) return "Choose the exam window.";
    const start = new Date(form.start_at);
    const end = new Date(form.end_at);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      return "The exam window dates are invalid.";
    }
    if (end <= start) return "The exam must end after it starts.";
    if (end.getTime() <= Date.now()) return "The exam window has already ended.";
    if (questions.length === 0) return "Add at least one question.";
    const passing = form.passing_marks.trim()
      ? Number(form.passing_marks)
      : computedPassing;
    if (!Number.isFinite(passing) || passing < 0) {
      return "Passing marks must be zero or more.";
    }
    if (passing > totalMarks) return "Passing marks cannot exceed the total marks.";
    return null;
  }

  function buildPayload(): ExamPayload {
    const duration = Math.round(Number(form.duration_minutes));
    const attempts = Math.round(Number(form.attempts_allowed));
    return {
      title: form.title.trim(),
      subject: form.subject.trim(),
      course: form.course.trim(),
      class: form.class.trim(),
      section: form.section.trim() || "All",
      group_id: form.group_id || undefined,
      academic_year: form.academic_year.trim() || undefined,
      exam_type: form.exam_type,
      instructions: form.instructions.trim() || undefined,
      duration_minutes: duration,
      passing_marks: form.passing_marks.trim()
        ? Number(form.passing_marks)
        : computedPassing,
      attempts_allowed: Number.isFinite(attempts) ? attempts : 1,
      negative_marking: form.negative_marking,
      shuffle_questions: form.shuffle_questions,
      shuffle_options: form.shuffle_options,
      show_one_question_at_a_time: form.show_one_question_at_a_time,
      allow_previous_navigation: form.allow_previous_navigation,
      autosave: form.autosave,
      show_result_immediately: form.show_result_immediately,
      show_correct_answers: form.show_correct_answers,
      late_entry_allowed: form.late_entry_allowed,
      start_at: fromLocalInput(form.start_at),
      end_at: fromLocalInput(form.end_at),
      questions: questions.map((q) => ({
        ...q,
        negative_marks: q.negative_marks ?? 0,
        topic: q.topic?.trim() || null,
        explanation: q.explanation?.trim() || null,
      })),
    };
  }

  async function save(publish: boolean) {
    setError(null);
    const invalid = validateBasics();
    if (invalid) {
      setError(invalid);
      toast.push("error", invalid);
      return;
    }
    setSaving(true);
    try {
      const payload = buildPayload();
      const res = examId
        ? await appPut<{ id: string }>(`/api/v1/exams/${examId}`, payload)
        : await appPost<{ id: string }>("/api/v1/exams", payload);
      if (!res.ok) {
        const message = res.error ?? "Could not save the exam.";
        setError(message);
        toast.push("error", message);
        return;
      }
      const id = res.data?.id ?? examId;
      if (!id) {
        toast.push("error", "The server did not return an exam id.");
        return;
      }
      if (publish) {
        const pub = await appPost<{ ok: boolean }>(`/api/v1/exams/${id}/publish`);
        if (!pub.ok) {
          const message = pub.error ?? "Saved, but publishing failed.";
          setError(message);
          toast.push("error", message);
          onSaved(id, false);
          return;
        }
        toast.push("success", "Exam published — eligible students can now see it.");
        onSaved(id, true);
      } else {
        toast.push("success", examId ? "Draft updated." : "Draft saved.");
        onSaved(id, false);
      }
    } finally {
      setSaving(false);
      setPublishOpen(false);
    }
  }

  function addQuestion(question: QuestionInput) {
    setQuestions((prev) => [...prev, question]);
    setEditor(null);
    toast.push("info", "Question added to the paper.");
  }

  function replaceQuestion(index: number, question: QuestionInput) {
    setQuestions((prev) => prev.map((q, i) => (i === index ? question : q)));
    setEditor(null);
    toast.push("success", "Question updated.");
  }

  function moveQuestion(index: number, dir: -1 | 1) {
    const target = index + dir;
    if (target < 0 || target >= questions.length) return;
    setQuestions((prev) => {
      const copy = [...prev];
      [copy[index], copy[target]] = [copy[target], copy[index]];
      return copy;
    });
  }

  function duplicateQuestion(index: number) {
    const source = questions[index];
    if (!source) return;
    const copy = JSON.parse(JSON.stringify(source)) as QuestionInput;
    copy.prompt = `${copy.prompt} (copy)`;
    setQuestions((prev) => [
      ...prev.slice(0, index + 1),
      copy,
      ...prev.slice(index + 1),
    ]);
  }

  function deleteQuestion(index: number) {
    setQuestions((prev) => prev.filter((_, i) => i !== index));
  }

  if (!loaded) {
    return (
      <div className="panel p-10">
        <div className="mx-auto flex max-w-sm flex-col items-center gap-3 text-center">
          <Loader2 size={24} className="animate-spin text-brand" />
          <p className="text-sm font-semibold text-ink">Loading the paper…</p>
          <p className="text-xs text-muted">Fetching questions and settings securely.</p>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="panel p-8">
        <div className="mx-auto max-w-md text-center">
          <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-warning/10 text-warning">
            <AlertTriangle size={22} />
          </span>
          <h3 className="mt-4 font-display text-lg font-extrabold text-ink">
            Studio unavailable
          </h3>
          <p className="mt-1 text-sm leading-relaxed text-muted">{loadError}</p>
          <button onClick={onClose} className="btn btn-secondary mt-5">
            <ArrowLeft size={14} /> Back to exams
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <button
            onClick={onClose}
            className="mt-0.5 grid h-9 w-9 place-items-center rounded-xl border border-line bg-surface text-muted transition hover:text-ink"
            aria-label="Back to all exams"
          >
            <ArrowLeft size={16} />
          </button>
          <div>
            <p className="kicker">{examId ? "Edit paper" : "New paper"}</p>
            <h2 className="mt-0.5 font-display text-xl font-extrabold tracking-tight text-ink">
              {form.title.trim() || "Untitled examination"}
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              {questions.length} question{questions.length === 1 ? "" : "s"} ·{" "}
              {fmtMarks(totalMarks)} marks · {form.duration_minutes || "—"} min
              {manualCount > 0 ? ` · ${manualCount} manual` : ""}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="chip chip-warning">
            <Pencil size={10} /> Draft
          </span>
          <button
            onClick={() => void save(false)}
            disabled={saving}
            className="btn btn-secondary"
          >
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
            Save draft
          </button>
        </div>
      </div>

      {/* stepper */}
      <div className="panel overflow-hidden">
        <div className="grid grid-cols-3 divide-x divide-line border-b border-line sm:grid-cols-5">
          {STEPS.map(({ n, label, icon: Icon }) => {
            const active = step === n;
            const done = step > n;
            return (
              <button
                key={n}
                onClick={() => setStep(n)}
                aria-current={active ? "step" : undefined}
                className={`flex items-center gap-2.5 px-3 py-3 text-left transition sm:px-4 ${
                  active ? "bg-brand-soft/60" : "hover:bg-surface-2/50"
                }`}
              >
                <span
                  className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-[0.66rem] font-bold ${
                    active
                      ? "bg-brand text-white"
                      : done
                        ? "bg-success/15 text-success"
                        : "bg-surface-2 text-muted"
                  }`}
                >
                  {done ? <Check size={11} /> : n}
                </span>
                <span className="min-w-0">
                  <span
                    className={`block truncate text-[0.72rem] font-bold leading-tight ${
                      active ? "text-brand" : "text-ink"
                    }`}
                  >
                    {label}
                  </span>
                  <span className="hidden text-[0.6rem] text-muted sm:block">
                    Step {n} of 5
                  </span>
                </span>
                <Icon
                  size={14}
                  className={`ml-auto hidden shrink-0 sm:block ${
                    active ? "text-brand" : "text-muted"
                  }`}
                />
              </button>
            );
          })}
        </div>

        <div className="p-4 sm:p-6">
          {error && (
            <div className="mb-4 flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/5 px-3.5 py-2.5 text-xs font-semibold text-danger">
              <AlertTriangle size={14} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* ------------------------------ step 1 ------------------------------ */}
          {step === 1 && (
            <div className="space-y-5">
              <div>
                <p className="kicker">Step 1</p>
                <h3 className="mt-0.5 font-display text-lg font-extrabold text-ink">
                  Paper details
                </h3>
                <p className="mt-0.5 text-xs text-muted">
                  This is what students see in the portal and what decides eligibility.
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="label" htmlFor="exam-title">
                    Exam title <span className="text-danger">*</span>
                  </label>
                  <input
                    id="exam-title"
                    className="input"
                    value={form.title}
                    onChange={(e) => update("title", e.target.value)}
                    placeholder="e.g. Data Structures · Unit 3 internal"
                    maxLength={255}
                  />
                </div>
                <div>
                  <label className="label" htmlFor="exam-type">
                    Exam type
                  </label>
                  <select
                    id="exam-type"
                    className="select w-full"
                    value={form.exam_type}
                    onChange={(e) => update("exam_type", e.target.value)}
                  >
                    <option value="internal">Internal</option>
                    <option value="midterm">Midterm</option>
                    <option value="semester">Semester</option>
                    <option value="practice">Practice</option>
                    <option value="mock">Mock</option>
                    <option value="final">Final</option>
                  </select>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="label" htmlFor="exam-subject">
                    Subject <span className="text-danger">*</span>
                  </label>
                  <input
                    id="exam-subject"
                    className="input"
                    value={form.subject}
                    onChange={(e) => update("subject", e.target.value)}
                    placeholder="Data Structures"
                    maxLength={150}
                  />
                </div>
                <div>
                  <label className="label" htmlFor="exam-year">
                    Academic year
                  </label>
                  <input
                    id="exam-year"
                    className="input"
                    value={form.academic_year}
                    onChange={(e) => update("academic_year", e.target.value)}
                    placeholder="2026-27"
                    maxLength={20}
                  />
                </div>
              </div>

              <div className="rounded-2xl border border-line bg-surface-2/30 p-3.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-[0.72rem] font-bold text-ink">
                      Who sits this paper?
                    </p>
                    <p className="mt-0.5 text-[0.62rem] leading-relaxed text-muted">
                      Targeting is enforced server-side — a paper can only reach
                      the audience selected here.
                    </p>
                  </div>
                  <div className="inline-flex rounded-lg border border-line bg-surface p-0.5">
                    <button
                      type="button"
                      onClick={() => applyTargetMode("cohort")}
                      className={`rounded-md px-2.5 py-1 text-[0.66rem] font-bold transition ${
                        targetMode === "cohort"
                          ? "bg-brand text-white"
                          : "text-muted hover:text-ink"
                      }`}
                    >
                      Course &amp; section
                    </button>
                    <button
                      type="button"
                      onClick={() => applyTargetMode("group")}
                      className={`rounded-md px-2.5 py-1 text-[0.66rem] font-bold transition ${
                        targetMode === "group"
                          ? "bg-brand text-white"
                          : "text-muted hover:text-ink"
                      }`}
                    >
                      Class group
                    </button>
                  </div>
                </div>

                {targetMode === "group" ? (
                  groups.length === 0 ? (
                    <p className="mt-3 rounded-xl border border-warning/30 bg-warning/10 px-3 py-2.5 text-[0.68rem] font-semibold leading-relaxed text-warning">
                      You have no class groups yet. Create one under Courses &amp;
                      Classes to enrol students, or switch to course targeting.
                    </p>
                  ) : (
                    <div className="mt-3 space-y-2">
                      <label className="label" htmlFor="exam-group">
                        Class group <span className="text-danger">*</span>
                      </label>
                      <select
                        id="exam-group"
                        className="select w-full"
                        value={form.group_id}
                        onChange={(e) => applyGroup(e.target.value)}
                      >
                        <option value="">Choose a group…</option>
                        {groups.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.group_code} · {g.course} {g.class} · Section{" "}
                            {g.section}
                            {g.subject ? ` · ${g.subject}` : ""} —{" "}
                            {g.approved_count} student
                            {g.approved_count === 1 ? "" : "s"}
                          </option>
                        ))}
                      </select>
                      <p className="text-[0.62rem] leading-relaxed text-muted">
                        Only students approved into this group see the paper.
                        Course, class and section are copied from the group, so
                        they can never drift apart.
                      </p>
                    </div>
                  )
                ) : audienceError ? (
                  <div className="mt-3 grid gap-3 sm:grid-cols-3">
                    <div>
                      <label className="label" htmlFor="exam-course">
                        Course <span className="text-danger">*</span>
                      </label>
                      <input
                        id="exam-course"
                        className="input"
                        value={form.course}
                        onChange={(e) => update("course", e.target.value)}
                        placeholder="BCA"
                        maxLength={150}
                      />
                    </div>
                    <div>
                      <label className="label" htmlFor="exam-class">
                        Class / semester <span className="text-danger">*</span>
                      </label>
                      <input
                        id="exam-class"
                        className="input"
                        value={form.class}
                        onChange={(e) => update("class", e.target.value)}
                        placeholder="II Year"
                        maxLength={50}
                      />
                    </div>
                    <div>
                      <label className="label" htmlFor="exam-section">
                        Section
                      </label>
                      <input
                        id="exam-section"
                        className="input"
                        value={form.section}
                        onChange={(e) => update("section", e.target.value)}
                        placeholder="All"
                        maxLength={20}
                      />
                    </div>
                    <p className="text-[0.62rem] text-warning sm:col-span-3">
                      The roster could not be loaded, so choose values that match
                      your college&apos;s student records exactly.
                    </p>
                  </div>
                ) : (
                  <div className="mt-3 grid gap-3 sm:grid-cols-3">
                    <div>
                      <label className="label" htmlFor="exam-course">
                        Course <span className="text-danger">*</span>
                      </label>
                      <select
                        id="exam-course"
                        className="select w-full"
                        value={form.course}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            course: e.target.value,
                            class: "",
                            section: "All",
                          }))
                        }
                      >
                        <option value="">Choose course…</option>
                        {courses.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="label" htmlFor="exam-class">
                        Class / semester <span className="text-danger">*</span>
                      </label>
                      <select
                        id="exam-class"
                        className="select w-full"
                        value={form.class}
                        disabled={!form.course}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            class: e.target.value,
                            section: "All",
                          }))
                        }
                      >
                        <option value="">Choose class…</option>
                        {classesForCourse.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="label" htmlFor="exam-section">
                        Section
                      </label>
                      <select
                        id="exam-section"
                        className="select w-full"
                        value={form.section}
                        disabled={!form.class}
                        onChange={(e) => update("section", e.target.value)}
                      >
                        {sectionsForClass.map((s) => (
                          <option key={s} value={s}>
                            {s === "All" ? "All sections" : `Section ${s}`}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                <div
                  className={`mt-3 flex items-start gap-2 rounded-xl px-3 py-2 text-[0.68rem] font-semibold leading-relaxed ${
                    eligibleTargets > 0
                      ? "bg-success/10 text-success"
                      : "bg-warning/10 text-warning"
                  }`}
                >
                  <Users size={13} className="mt-0.5 shrink-0" />
                  <span>
                    {eligibleTargets > 0
                      ? `This paper will reach ${eligibleTargets} approved student${
                          eligibleTargets === 1 ? "" : "s"
                        }${
                          targetMode === "cohort" && form.course && form.class
                            ? ` in ${form.course} · ${form.class}${
                                form.section && form.section !== "All"
                                  ? ` · Section ${form.section}`
                                  : ""
                              }`
                            : targetMode === "group" && form.group_id
                              ? ` in ${
                                  groups.find((g) => g.id === form.group_id)
                                    ?.group_code ?? "this group"
                                }`
                              : ""
                        }.`
                      : "No approved students match this audience yet — publishing will be blocked until students join."}
                  </span>
                </div>
              </div>

              <div>
                <label className="label" htmlFor="exam-instructions">
                  Instructions for students
                </label>
                <textarea
                  id="exam-instructions"
                  className="input min-h-20 resize-y"
                  value={form.instructions}
                  onChange={(e) => update("instructions", e.target.value)}
                  placeholder="Rules, allowed materials, and what happens on submit…"
                />
              </div>
            </div>
          )}

          {/* ------------------------------ step 2 ------------------------------ */}
          {step === 2 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="kicker">Step 2</p>
                  <h3 className="mt-0.5 font-display text-lg font-extrabold text-ink">
                    Questions
                  </h3>
                  <p className="mt-0.5 text-xs text-muted">
                    Answer keys are stored server-side. Every type is graded
                    automatically except descriptive answers.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => setImportOpen(true)}
                    className="btn btn-secondary"
                  >
                    <Upload size={14} /> Import JSON / Excel
                  </button>
                  <button
                    onClick={() => setEditor({ index: null })}
                    className="btn btn-primary"
                  >
                    <Plus size={14} /> Add question
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface-2/50 px-3 py-2">
                <span className="chip">{questions.length} questions</span>
                <span className="chip chip-brand">
                  {fmtMarks(totalMarks)} total marks
                </span>
                <span className="chip">{objectiveCount} auto-graded</span>
                {manualCount > 0 && (
                  <span className="chip chip-warning">
                    {manualCount} need teacher marking
                  </span>
                )}
              </div>

              {questions.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-line bg-surface-2/30 px-5 py-10 text-center">
                  <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-brand-soft text-brand">
                    <ClipboardList size={22} />
                  </span>
                  <p className="mt-3 font-display text-base font-extrabold text-ink">
                    Build your first question
                  </p>
                  <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-muted">
                    Choose from ten question types, import a paper from JSON, or
                    paste rows straight from Excel.
                  </p>
                  <button
                    onClick={() => setEditor({ index: null })}
                    className="btn btn-primary mt-4"
                  >
                    <Plus size={14} /> Add question
                  </button>
                </div>
              ) : (
                <ul className="space-y-2.5">
                  {questions.map((q, index) => (
                    <QuestionCard
                      key={`${index}-${q.prompt.slice(0, 24)}`}
                      question={q}
                      index={index}
                      total={questions.length}
                      onEdit={() => setEditor({ index })}
                      onDuplicate={() => duplicateQuestion(index)}
                      onDelete={() => deleteQuestion(index)}
                      onMove={(dir) => moveQuestion(index, dir)}
                    />
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* ------------------------------ step 3 ------------------------------ */}
          {step === 3 && (
            <div className="space-y-5">
              <div>
                <p className="kicker">Step 3</p>
                <h3 className="mt-0.5 font-display text-lg font-extrabold text-ink">
                  Exam rules
                </h3>
                <p className="mt-0.5 text-xs text-muted">
                  These switches are enforced by the server when attempts are
                  created and graded.
                </p>
              </div>

              <div className="grid gap-2.5 lg:grid-cols-2">
                <SettingRow
                  title="Negative marking"
                  description="Subtract each question's negative marks for a wrong objective answer. Unanswered questions never lose marks."
                  checked={form.negative_marking}
                  onChange={(v) => update("negative_marking", v)}
                />
                <SettingRow
                  title="Shuffle questions"
                  description="Each student gets a stable randomized question order, saved with the attempt."
                  checked={form.shuffle_questions}
                  onChange={(v) => update("shuffle_questions", v)}
                />
                <SettingRow
                  title="Shuffle options"
                  description="Options and ordering items are shuffled once per attempt. Grading maps by option ID."
                  checked={form.shuffle_options}
                  onChange={(v) => update("shuffle_options", v)}
                />
                <SettingRow
                  title="One question at a time"
                  description="The portal focuses a single question and hides the full paper layout."
                  checked={form.show_one_question_at_a_time}
                  onChange={(v) => update("show_one_question_at_a_time", v)}
                />
                <SettingRow
                  title="Allow previous navigation"
                  description="Students may move back to earlier questions. Turning this off locks forward-only progress."
                  checked={form.allow_previous_navigation}
                  onChange={(v) => update("allow_previous_navigation", v)}
                />
                <SettingRow
                  title="Autosave answers"
                  description="Every edit is persisted with a revision; interrupted exams resume exactly where they stopped."
                  checked={form.autosave}
                  onChange={(v) => update("autosave", v)}
                />
                <SettingRow
                  title="Show result immediately"
                  description="Objective results appear as soon as the attempt is submitted and grading is complete."
                  checked={form.show_result_immediately}
                  onChange={(v) => update("show_result_immediately", v)}
                />
                <SettingRow
                  title="Release correct answers"
                  description="Explanations and answer keys can be shown with released results. Keys never enter the live exam payload."
                  checked={form.show_correct_answers}
                  onChange={(v) => update("show_correct_answers", v)}
                />
                <SettingRow
                  title="Allow late entry"
                  description="By default students cannot start more than 30 minutes after the window opens."
                  checked={form.late_entry_allowed}
                  onChange={(v) => update("late_entry_allowed", v)}
                />
              </div>

              <div className="rounded-xl border border-brand/25 bg-brand-soft/40 p-3.5">
                <div className="flex items-start gap-2.5">
                  <ShieldCheck size={16} className="mt-0.5 shrink-0 text-brand" />
                  <div>
                    <p className="text-xs font-bold text-ink">
                      Server-authoritative by design
                    </p>
                    <p className="mt-0.5 text-[0.68rem] leading-relaxed text-muted">
                      Deadlines, eligibility, autosave revisions and submission
                      validation live in the API. The browser timer is display-only,
                      and the student payload is stripped of keys and rubrics.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ------------------------------ step 4 ------------------------------ */}
          {step === 4 && (
            <div className="space-y-5">
              <div>
                <p className="kicker">Step 4</p>
                <h3 className="mt-0.5 font-display text-lg font-extrabold text-ink">
                  Schedule &amp; scoring
                </h3>
                <p className="mt-0.5 text-xs text-muted">
                  When the paper opens and closes, how long each attempt lasts,
                  and what it takes to pass — all enforced by the server clock.
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="label" htmlFor="exam-start">
                    <CalendarDays size={12} className="mr-1 inline" />
                    Window opens <span className="text-danger">*</span>
                  </label>
                  <input
                    id="exam-start"
                    type="datetime-local"
                    className="input"
                    value={form.start_at}
                    onChange={(e) => update("start_at", e.target.value)}
                  />
                </div>
                <div>
                  <label className="label" htmlFor="exam-end">
                    <Clock size={12} className="mr-1 inline" />
                    Window closes <span className="text-danger">*</span>
                  </label>
                  <input
                    id="exam-end"
                    type="datetime-local"
                    className="input"
                    value={form.end_at}
                    onChange={(e) => update("end_at", e.target.value)}
                  />
                  <p className="mt-1 text-[0.62rem] text-muted">
                    Student attempts end at the earlier of the duration or this time.
                  </p>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <label className="label" htmlFor="exam-duration">
                    Duration · minutes <span className="text-danger">*</span>
                  </label>
                  <input
                    id="exam-duration"
                    className="input"
                    type="number"
                    min={1}
                    max={600}
                    value={form.duration_minutes}
                    onChange={(e) => update("duration_minutes", e.target.value)}
                  />
                </div>
                <div>
                  <label className="label" htmlFor="exam-attempts">
                    Attempts allowed
                  </label>
                  <input
                    id="exam-attempts"
                    className="input"
                    type="number"
                    min={1}
                    max={10}
                    value={form.attempts_allowed}
                    onChange={(e) => update("attempts_allowed", e.target.value)}
                  />
                </div>
                <div>
                  <label className="label" htmlFor="exam-passing">
                    Passing marks
                  </label>
                  <input
                    id="exam-passing"
                    className="input"
                    type="number"
                    min={0}
                    step={0.5}
                    value={form.passing_marks}
                    onChange={(e) => update("passing_marks", e.target.value)}
                    placeholder={String(computedPassing)}
                  />
                  <p className="mt-1 text-[0.62rem] text-muted">
                    Blank = 40% ({fmtMarks(computedPassing)} / {fmtMarks(totalMarks)}).
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-brand/25 bg-brand-soft/40 p-3.5">
                <div className="flex items-start gap-2.5">
                  <Clock size={16} className="mt-0.5 shrink-0 text-brand" />
                  <div>
                    <p className="text-xs font-bold text-ink">Server-owned deadlines</p>
                    <p className="mt-0.5 text-[0.68rem] leading-relaxed text-muted">
                      The countdown starts when a student begins and keeps running
                      even if the tab closes. Unless late entry is allowed in
                      Rules, students cannot start more than 30 minutes after
                      the window opens.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ------------------------------ step 5 ------------------------------ */}
          {step === 5 && (
            <div className="space-y-5">
              <div>
                <p className="kicker">Step 5</p>
                <h3 className="mt-0.5 font-display text-lg font-extrabold text-ink">
                  Review &amp; publish
                </h3>
                <p className="mt-0.5 text-xs text-muted">
                  Publishing makes the paper visible to every eligible student
                  immediately. Only publish when the answer keys are final.
                </p>
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                <div className="rounded-xl border border-line bg-surface-2/40 p-4">
                  <p className="text-[0.65rem] font-bold uppercase tracking-wider text-muted">
                    Paper
                  </p>
                  <p className="mt-1 font-display text-base font-extrabold text-ink">
                    {form.title.trim() || "Untitled examination"}
                  </p>
                  <p className="text-xs text-muted">
                    {form.subject} ·{" "}
                    {targetMode === "group"
                      ? `Group ${
                          groups.find((g) => g.id === form.group_id)?.group_code ??
                          "—"
                        } · ${form.course} ${form.class} · Sec ${form.section}`
                      : `${form.course} · ${form.class}${
                          form.section && form.section !== "All"
                            ? ` · Sec ${form.section}`
                            : " · All sections"
                        }`}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    <span className="chip">{form.exam_type}</span>
                    <span className="chip">{questions.length} questions</span>
                    <span className="chip">{fmtMarks(totalMarks)} marks</span>
                    <span className="chip">Pass {fmtMarks(
                      form.passing_marks.trim()
                        ? Number(form.passing_marks)
                        : computedPassing,
                    )}</span>
                  </div>
                </div>

                <div className="rounded-xl border border-line bg-surface-2/40 p-4">
                  <p className="text-[0.65rem] font-bold uppercase tracking-wider text-muted">
                    Window
                  </p>
                  <p className="mt-1 text-sm font-bold text-ink">
                    {form.start_at
                      ? new Date(form.start_at).toLocaleString("en-IN", {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                          hour: "numeric",
                          minute: "2-digit",
                        })
                      : "—"}
                  </p>
                  <p className="text-[0.68rem] text-muted">to</p>
                  <p className="text-sm font-bold text-ink">
                    {form.end_at
                      ? new Date(form.end_at).toLocaleString("en-IN", {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                          hour: "numeric",
                          minute: "2-digit",
                        })
                      : "—"}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    <span className="chip">{form.duration_minutes} min</span>
                    <span className="chip">
                      {form.attempts_allowed} attempt
                      {form.attempts_allowed === "1" ? "" : "s"}
                    </span>
                    {form.negative_marking && (
                      <span className="chip chip-warning">Negative marking</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-line">
                <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
                  <p className="text-xs font-bold text-ink">Questions</p>
                  <span className="chip">{questions.length}</span>
                </div>
                <ul className="max-h-64 divide-y divide-line overflow-y-auto scrollbar-thin">
                  {questions.length === 0 ? (
                    <li className="px-4 py-6 text-center text-xs text-muted">
                      No questions yet.
                    </li>
                  ) : (
                    questions.map((q, i) => (
                      <li key={i} className="flex items-start gap-2.5 px-4 py-2.5">
                        <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-surface-2 text-[0.6rem] font-bold text-muted">
                          {i + 1}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="line-clamp-1 text-xs font-semibold text-ink">
                            {q.prompt}
                          </span>
                          <span className="mt-0.5 flex flex-wrap items-center gap-1.5">
                            <span className="chip !py-0 !text-[0.58rem]">
                              {QUESTION_TYPE_LABEL[q.qtype]}
                            </span>
                            <span className="text-[0.6rem] text-muted">
                              {fmtMarks(q.marks)} mark
                              {Number(q.marks) === 1 ? "" : "s"}
                            </span>
                          </span>
                        </span>
                      </li>
                    ))
                  )}
                </ul>
              </div>

              <div className="grid gap-2 sm:grid-cols-2">
                <CheckLine
                  ok={Boolean(
                    form.title.trim() &&
                      form.subject.trim() &&
                      (targetMode === "group" ? form.group_id : form.course.trim()),
                  )}
                  label="Paper details & audience complete"
                />
                <CheckLine ok={questions.length > 0} label="At least one question" />
                <CheckLine
                  ok={totalMarks > 0}
                  label={`Total marks ${fmtMarks(totalMarks)}`}
                />
                <CheckLine
                  ok={Boolean(form.start_at && form.end_at)}
                  label="Exam window scheduled"
                />
                <CheckLine
                  ok={eligibleTargets > 0}
                  label={`${eligibleTargets} eligible student${
                    eligibleTargets === 1 ? "" : "s"
                  }`}
                />
              </div>

              {manualCount > 0 && (
                <div className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/5 px-3.5 py-2.5">
                  <AlertTriangle size={14} className="mt-0.5 shrink-0 text-warning" />
                  <p className="text-[0.68rem] leading-relaxed text-muted">
                    <span className="font-bold text-ink">
                      {manualCount} descriptive question
                      {manualCount === 1 ? "" : "s"}
                    </span>{" "}
                    will wait in the control centre for rubric marking. Results
                    cannot be released until every answer is graded.
                  </p>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface-2/40 px-4 py-3">
                <div className="flex items-center gap-2 text-xs text-muted">
                  <Users size={14} className="text-brand" />
                  {targetMode === "group" ? (
                    <span>
                      Eligible: students in group{" "}
                      {groups.find((g) => g.id === form.group_id)?.group_code ?? "—"} ·{" "}
                      {form.course || "—"} {form.class || "—"} · Sec{" "}
                      {form.section || "—"}
                    </span>
                  ) : (
                    <span>
                      Eligible: approved students in {form.course || "—"} ·{" "}
                      {form.class || "—"} ·{" "}
                      {form.section && form.section !== "All"
                        ? `Sec ${form.section}`
                        : "all sections"}
                    </span>
                  )}
                </div>
                <button
                  onClick={() => {
                    const invalid = validateBasics();
                    if (invalid) {
                      setError(invalid);
                      toast.push("error", invalid);
                      return;
                    }
                    setPublishOpen(true);
                  }}
                  className="btn btn-primary"
                >
                  <Send size={14} /> Publish exam
                </button>
              </div>
            </div>
          )}
        </div>

        {/* footer nav */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-surface px-4 py-3 sm:px-6">
          <button
            onClick={() => (step > 1 ? setStep(step - 1) : onClose())}
            className="btn btn-ghost"
          >
            <ArrowLeft size={14} />
            {step > 1 ? "Back" : "Cancel"}
          </button>
          <div className="flex items-center gap-2">
            <button
              onClick={() => void save(false)}
              disabled={saving}
              className="btn btn-secondary"
            >
              {saving ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Save size={14} />
              )}
              Save draft
            </button>
            {step < 5 && (
              <button onClick={() => setStep(step + 1)} className="btn btn-primary">
                Continue <ArrowRight size={14} />
              </button>
            )}
          </div>
        </div>
      </div>

      {editor && (
        <QuestionEditor
          initial={editor.index === null ? null : questions[editor.index] ?? null}
          onClose={() => setEditor(null)}
          onSave={(question) =>
            editor.index === null
              ? addQuestion(question)
              : replaceQuestion(editor.index, question)
          }
        />
      )}

      {importOpen && (
        <ImportQuestions
          onClose={() => setImportOpen(false)}
          onImport={(imported) => {
            setQuestions((prev) => [...prev, ...imported]);
            setImportOpen(false);
            toast.push(
              "success",
              `${imported.length} question${imported.length === 1 ? "" : "s"} imported — review each one before publishing.`,
            );
          }}
        />
      )}

      {publishOpen && (
        <div
          className="fixed inset-0 z-[80] grid place-items-center overflow-y-auto bg-slate-950/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Publish exam"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setPublishOpen(false);
          }}
        >
          <div className="w-full max-w-md overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl">
            <div className="px-5 pt-5">
              <span className="grid h-11 w-11 place-items-center rounded-2xl bg-brand-soft text-brand">
                <Sparkles size={20} />
              </span>
              <h3 className="mt-3 font-display text-lg font-extrabold text-ink">
                Publish this examination?
              </h3>
              <p className="mt-1 text-sm leading-relaxed text-muted">
                It becomes visible to every approved student in{" "}
                <span className="font-semibold text-ink">
                  {form.course} · {form.class} ·{" "}
                  {form.section && form.section !== "All"
                    ? `Section ${form.section}`
                    : "all sections"}
                </span>{" "}
                and cannot be edited until the window closes. Answer keys stay
                private.
              </p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                <span className="chip">{questions.length} questions</span>
                <span className="chip">{fmtMarks(totalMarks)} marks</span>
                <span className="chip">{form.duration_minutes} min</span>
              </div>
            </div>
            <div className="mt-4 flex items-center justify-end gap-2 border-t border-line bg-surface-2/40 px-5 py-3">
              <button
                onClick={() => setPublishOpen(false)}
                className="btn btn-secondary"
                disabled={saving}
              >
                Not yet
              </button>
              <button
                onClick={() => void save(true)}
                disabled={saving}
                className="btn btn-primary"
              >
                {saving ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Send size={14} />
                )}
                Publish now
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// pieces
// ---------------------------------------------------------------------------

function QuestionCard({
  question,
  index,
  total,
  onEdit,
  onDuplicate,
  onDelete,
  onMove,
}: {
  question: QuestionInput;
  index: number;
  total: number;
  onEdit: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onMove: (dir: -1 | 1) => void;
}) {
  return (
    <li className="group rounded-xl border border-line bg-surface p-3 transition hover:border-brand/35">
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-surface-2 text-[0.64rem] font-bold text-muted">
          {index + 1}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="chip chip-brand !py-0 !text-[0.58rem]">
              {QUESTION_TYPE_LABEL[question.qtype]}
            </span>
            <span className="chip !py-0 !text-[0.58rem]">
              {question.section_title || "Questions"}
            </span>
            <span className="chip !py-0 !text-[0.58rem]">
              {fmtMarks(Number(question.marks))} mark
              {Number(question.marks) === 1 ? "" : "s"}
            </span>
            <span
              className={`chip !py-0 !text-[0.58rem] ${
                question.difficulty === "hard"
                  ? "chip-danger"
                  : question.difficulty === "easy"
                    ? "chip-success"
                    : ""
              }`}
            >
              {question.difficulty ?? "medium"}
            </span>
            {Number(question.negative_marks ?? 0) > 0 && (
              <span className="chip chip-warning !py-0 !text-[0.58rem]">
                −{fmtMarks(Number(question.negative_marks))} wrong
              </span>
            )}
          </div>
          <p className="mt-1.5 line-clamp-2 text-sm font-semibold leading-snug text-ink">
            {question.prompt}
          </p>
          <p className="mt-0.5 line-clamp-1 text-[0.68rem] text-muted">
            {questionPreview(question)}
          </p>
          {!isManualType(question.qtype) && (
            <p className="mt-1 line-clamp-1 text-[0.62rem] font-medium text-success">
              Key: {correctAnswerText(question)}
            </p>
          )}
        </div>

        <div className="flex shrink-0 flex-col items-center gap-0.5 opacity-70 transition group-hover:opacity-100 sm:flex-row">
          <button
            onClick={() => onMove(-1)}
            disabled={index === 0}
            className="grid h-7 w-7 place-items-center rounded-lg text-muted transition hover:bg-surface-2 hover:text-ink disabled:opacity-25"
            aria-label="Move question up"
          >
            <ArrowUp size={13} />
          </button>
          <button
            onClick={() => onMove(1)}
            disabled={index === total - 1}
            className="grid h-7 w-7 place-items-center rounded-lg text-muted transition hover:bg-surface-2 hover:text-ink disabled:opacity-25"
            aria-label="Move question down"
          >
            <ArrowDown size={13} />
          </button>
          <button
            onClick={onEdit}
            className="grid h-7 w-7 place-items-center rounded-lg text-muted transition hover:bg-brand-soft hover:text-brand"
            aria-label="Edit question"
          >
            <Pencil size={13} />
          </button>
          <button
            onClick={onDuplicate}
            className="grid h-7 w-7 place-items-center rounded-lg text-muted transition hover:bg-surface-2 hover:text-ink"
            aria-label="Duplicate question"
          >
            <Copy size={13} />
          </button>
          <button
            onClick={onDelete}
            className="grid h-7 w-7 place-items-center rounded-lg text-muted transition hover:bg-danger/10 hover:text-danger"
            aria-label="Delete question"
          >
            <Trash2 size={13} />
          </button>
        </div>
      </div>
    </li>
  );
}

function SettingRow({
  title,
  description,
  checked,
  onChange,
}: {
  title: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex items-start gap-3 rounded-xl border border-line bg-surface px-3.5 py-3 text-left transition hover:border-brand/30"
    >
      <span
        className={`mt-0.5 flex h-5 w-9 shrink-0 items-center rounded-full px-0.5 transition ${
          checked ? "bg-brand" : "bg-surface-2 ring-1 ring-line"
        }`}
      >
        <span
          className={`h-4 w-4 rounded-full bg-white shadow transition ${
            checked ? "translate-x-4" : "translate-x-0"
          }`}
        />
      </span>
      <span className="min-w-0">
        <span className="block text-xs font-bold text-ink">{title}</span>
        <span className="mt-0.5 block text-[0.66rem] leading-relaxed text-muted">
          {description}
        </span>
      </span>
    </button>
  );
}

function CheckLine({ ok, label }: { ok: boolean; label: string }) {
  return (
    <div className="flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2">
      {ok ? (
        <CheckCircle2 size={14} className="shrink-0 text-success" />
      ) : (
        <AlertTriangle size={14} className="shrink-0 text-warning" />
      )}
      <span className="text-xs font-semibold text-ink">{label}</span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// imports
// ---------------------------------------------------------------------------

const ALL_TYPES: QuestionType[] = [
  "mcq",
  "multiple_select",
  "true_false",
  "fill_blank",
  "matching",
  "ordering",
  "numerical",
  "short_answer",
  "long_answer",
  "essay",
];

function normalizeImported(raw: unknown, index: number): QuestionInput {
  if (!raw || typeof raw !== "object") {
    throw new Error(`Row ${index + 1}: expected a question object.`);
  }
  const row = raw as Record<string, unknown>;
  const qtypeRaw = String(row.qtype ?? row.type ?? "mcq").toLowerCase();
  const qtype = ALL_TYPES.includes(qtypeRaw as QuestionType)
    ? (qtypeRaw as QuestionType)
    : "mcq";
  const prompt = String(row.prompt ?? row.question ?? "").trim();
  if (!prompt) throw new Error(`Row ${index + 1}: prompt/question is required.`);
  const marksRaw = Number(row.marks ?? 1);
  if (!Number.isFinite(marksRaw) || marksRaw <= 0) {
    throw new Error(`Row ${index + 1}: marks must be greater than zero.`);
  }
  const difficultyRaw = String(row.difficulty ?? "medium").toLowerCase();
  const difficulty: Difficulty =
    difficultyRaw === "easy" || difficultyRaw === "hard"
      ? difficultyRaw
      : "medium";

  let config: Record<string, unknown> = {};
  if (row.config && typeof row.config === "object") {
    config = { ...(row.config as Record<string, unknown>) };
  } else {
    const keys = [
      "options",
      "correct",
      "correct_answer",
      "accepted",
      "case_sensitive",
      "answer",
      "tolerance",
      "left",
      "right",
      "pairs",
      "items",
      "word_limit",
      "rubric",
    ];
    for (const key of keys) {
      if (row[key] !== undefined) config[key] = row[key];
    }
  }

  return {
    section_title:
      typeof row.section_title === "string"
        ? row.section_title
        : typeof row.section === "string"
          ? row.section
          : undefined,
    qtype,
    prompt,
    marks: marksRaw,
    negative_marks: Number(row.negative_marks ?? 0) || 0,
    difficulty,
    topic: typeof row.topic === "string" ? row.topic : null,
    explanation:
      typeof row.explanation === "string" ? row.explanation : null,
    config,
  };
}

function parseCsvLine(line: string, delim: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        quoted = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === delim) {
      cells.push(cell);
      cell = "";
    } else {
      cell += ch;
    }
  }
  cells.push(cell);
  return cells.map((c) => c.trim());
}

function importCsv(text: string): QuestionInput[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) {
    throw new Error("Paste a header row followed by at least one question.");
  }
  const delim = lines[0].includes("\t") ? "\t" : ",";
  const header = parseCsvLine(lines[0], delim).map((h) => h.toLowerCase());
  const col = (...names: string[]) =>
    names.map((n) => header.indexOf(n)).find((i) => i >= 0) ?? -1;

  const promptCol = col("question", "prompt");
  const typeCol = col("type", "qtype");
  const marksCol = col("marks", "mark");
  const difficultyCol = col("difficulty");
  const topicCol = col("topic");
  const correctCol = col("correct", "answer", "correct answer");
  if (promptCol < 0) {
    throw new Error('The header needs a "Question" or "Prompt" column.');
  }

  const optionCols = header
    .map((h, i) => ({ h, i }))
    .filter(({ h }) => /^option\s*[a-h1-8]$/.test(h))
    .sort((a, b) => a.h.localeCompare(b.h));

  const out: QuestionInput[] = [];
  for (let r = 1; r < lines.length; r += 1) {
    const cells = parseCsvLine(lines[r], delim);
    const prompt = cells[promptCol] ?? "";
    if (!prompt.trim()) continue;
    const typeRaw = typeCol >= 0 ? (cells[typeCol] ?? "").toLowerCase() : "mcq";
    const qtype: QuestionType =
      typeRaw.includes("multi")
        ? "multiple_select"
        : typeRaw.includes("true")
          ? "true_false"
          : "mcq";
    const marks = Number(cells[marksCol] ?? 1) || 1;
    const options = optionCols
      .map(({ i }) => cells[i] ?? "")
      .map((text, i) => ({ id: String.fromCharCode(65 + i), text: text.trim() }))
      .filter((o) => o.text);
    let correct: string[] = [];
    if (qtype === "true_false") {
      correct = /true/i.test(cells[correctCol] ?? "")
        ? ["A"]
        : ["B"];
    } else {
      const raw = (cells[correctCol] ?? "").toUpperCase();
      correct = raw
        .split(/[,;/| ]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => {
          if (/^[A-H]$/.test(s)) return s;
          const byText = options.find(
            (o) => o.text.toLowerCase() === s.toLowerCase(),
          );
          return byText?.id ?? "";
        })
        .filter(Boolean);
    }
    out.push({
      qtype,
      prompt,
      marks,
      difficulty:
        (cells[difficultyCol] ?? "").toLowerCase() === "easy"
          ? "easy"
          : (cells[difficultyCol] ?? "").toLowerCase() === "hard"
            ? "hard"
            : "medium",
      topic: topicCol >= 0 ? cells[topicCol] || null : null,
      config:
        qtype === "true_false"
          ? {
              options: [
                { id: "A", text: "True" },
                { id: "B", text: "False" },
              ],
              correct,
            }
          : { options, correct },
    });
  }
  if (out.length === 0) throw new Error("No question rows were found.");
  return out;
}

function ImportQuestions({
  onClose,
  onImport,
}: {
  onClose: () => void;
  onImport: (questions: QuestionInput[]) => void;
}) {
  const [mode, setMode] = useState<"json" | "csv">("json");
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);

  function run() {
    try {
      if (!text.trim()) throw new Error("Paste some content first.");
      let questions: QuestionInput[];
      if (mode === "json") {
        const parsed = JSON.parse(text) as unknown;
        const arr = Array.isArray(parsed)
          ? parsed
          : parsed && typeof parsed === "object" && Array.isArray((parsed as { questions?: unknown }).questions)
            ? ((parsed as { questions: unknown[] }).questions)
            : null;
        if (!arr) {
          throw new Error("JSON must be an array of questions or { questions: [...] }.");
        }
        questions = arr.map((q, i) => normalizeImported(q, i));
      } else {
        questions = importCsv(text);
      }
      if (questions.length === 0) throw new Error("No questions found.");
      onImport(questions);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not import questions.");
    }
  }

  return (
    <div
      className="fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto bg-slate-950/60 p-3 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Import questions"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="my-2 w-full max-w-2xl overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl sm:my-8">
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <p className="kicker">Bulk import</p>
            <h3 className="mt-0.5 font-display text-lg font-extrabold text-ink">
              Import questions
            </h3>
            <p className="mt-0.5 text-xs text-muted">
              Nothing is imported silently — every question is added as a draft
              for you to review.
            </p>
          </div>
          <button
            onClick={onClose}
            className="grid h-8 w-8 place-items-center rounded-lg border border-line text-muted transition hover:text-ink"
            aria-label="Close import"
          >
            <X size={15} />
          </button>
        </div>

        <div className="space-y-4 px-5 py-4">
          <div className="flex gap-1 rounded-xl border border-line bg-surface-2/50 p-1">
            {[
              { id: "json" as const, label: "JSON", icon: FileJson },
              { id: "csv" as const, label: "Excel / CSV paste", icon: Layers },
            ].map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                onClick={() => {
                  setMode(id);
                  setError(null);
                }}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  mode === id
                    ? "bg-surface text-ink shadow-sm"
                    : "text-muted hover:text-ink"
                }`}
              >
                <Icon size={13} /> {label}
              </button>
            ))}
          </div>

          <div className="rounded-xl border border-line bg-surface-2/40 p-3 text-[0.66rem] leading-relaxed text-muted">
            {mode === "json" ? (
              <>
                Paste an array of questions or <code>{"{ questions: [...] }"}</code>.
                Each item needs <code>qtype</code>, <code>prompt</code>,{" "}
                <code>marks</code> and a <code>config</code> object. Example:{" "}
                <code className="break-all">
                  {`{"qtype":"mcq","prompt":"Capital of India?","marks":2,"config":{"options":[{"id":"A","text":"Delhi"},{"id":"B","text":"Mumbai"}],"correct":["A"]}}`}
                </code>
              </>
            ) : (
              <>
                Copy rows from Excel (first row headers). Required column:{" "}
                <strong>Question</strong> or <strong>Prompt</strong>. Optional:{" "}
                <strong>Type</strong> (MCQ / Multiple / True), <strong>Option A…H</strong>,{" "}
                <strong>Correct</strong> (letters or option text),{" "}
                <strong>Marks</strong>, <strong>Difficulty</strong>, <strong>Topic</strong>.
              </>
            )}
          </div>

          <textarea
            className="input min-h-56 resize-y font-mono text-[0.72rem] leading-relaxed"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setError(null);
            }}
            placeholder={
              mode === "json"
                ? '[\n  {\n    "qtype": "mcq",\n    "prompt": "…",\n    "marks": 1,\n    "config": { "options": [], "correct": [] }\n  }\n]'
                : "Question,Option A,Option B,Option C,Option D,Correct,Marks\nCapital of India?,Delhi,Mumbai,Kolkata,Chennai,A,2"
            }
          />

          {error && (
            <p className="flex items-start gap-2 rounded-lg bg-danger/10 px-3 py-2 text-xs font-semibold text-danger">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" />
              {error}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-line bg-surface-2/40 px-5 py-3">
          <button onClick={onClose} className="btn btn-secondary">
            Cancel
          </button>
          <button onClick={run} className="btn btn-primary">
            <Upload size={14} /> Import
          </button>
        </div>
      </div>
    </div>
  );
}
