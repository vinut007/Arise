/**
 * Typed client for the authenticated dashboard API (`/api/v1/app/*`).
 * Same-origin requests through the Next.js rewrite, so the HttpOnly session
 * cookie travels automatically.
 */

export type OverviewUser = {
  id: string;
  email: string;
  full_name: string;
  is_super_admin: boolean;
};

export type Stats = {
  colleges_total: number;
  colleges_approved: number;
  colleges_pending: number;
  students: number;
  teachers: number;
  pending_members: number;
  opted_in: number;
};

export type TrendPoint = { month: string; members: number };
export type Slice = { label: string; value: number };

export type PendingMember = {
  id: string;
  full_name: string;
  email: string;
  role: string;
  course: string | null;
  class: string | null;
  section: string | null;
  allow_public_ranking: boolean;
  created_at: string;
};

export type PendingCollege = {
  id: string;
  name: string;
  slug: string;
  city: string | null;
  state: string | null;
  created_at: string;
};

export type ActivityItem = {
  name: string;
  role: string;
  status: string;
  college: string | null;
  at: string;
};

export type ClassRow = { course: string; section: string; students: number };

export type StudentRank = {
  rank: number;
  score: number | null;
  max_score: number | null;
  achievement: string | null;
  batch_year: string;
  course: string;
  class_section: string | null;
};

export type StudentMembership = {
  id: string;
  institutional_id: string | null;
  course: string | null;
  class: string | null;
  section: string | null;
  allow_public_ranking: boolean;
};

export type Overview = {
  role: "super_admin" | "college_admin" | "teacher" | "student" | "member";
  user: OverviewUser;
  tenant: {
    id: string;
    name: string;
    slug: string;
    role?: string;
    institutional_id?: string | null;
  } | null;
  stats: Stats;
  trend: TrendPoint[];
  distribution: Slice[];
  pending_members: PendingMember[];
  pending_colleges: PendingCollege[];
  classes?: ClassRow[];
  membership?: StudentMembership;
  rank?: StudentRank | null;
  activity: ActivityItem[];
};

/* ------------------------------- support desk ----------------------------- */

export type SupportSenderKind = "user" | "bot" | "admin" | "system";
export type SupportStatus =
  | "open"
  | "waiting_support"
  | "waiting_user"
  | "resolved"
  | "closed";

export type SupportConversation = {
  id: string;
  user_id: string;
  tenant_id: string | null;
  tenant_name: string | null;
  requester_name: string;
  requester_email: string;
  requester_role: string;
  subject: string;
  category: string;
  priority: string;
  status: SupportStatus;
  assigned_to: string | null;
  assigned_name: string | null;
  last_message_at: string;
  last_sender_kind: SupportSenderKind;
  last_message_body: string | null;
  user_unread_count: number;
  admin_unread_count: number;
  created_at: string;
  updated_at: string;
};

export type SupportMessage = {
  id: string;
  conversation_id: string;
  sender_id: string | null;
  sender_kind: SupportSenderKind;
  sender_name: string;
  body: string;
  visibility: "user" | "internal";
  created_at: string;
};

export type SupportConversationDetail = {
  conversation: SupportConversation;
  messages: SupportMessage[];
};

export type SupportListResponse = {
  items: SupportConversation[];
  is_support_admin: boolean;
};

/* ------------------------- enrollment / class groups ---------------------- */

export type ClassGroup = {
  id: string;
  tenant_id: string;
  tenant_name: string;
  teacher_id: string;
  teacher_name: string;
  group_code: string;
  course: string;
  class_level: string;
  section: string;
  subject: string | null;
  scope: "subject" | "class";
  max_students: number;
  invite_token: string;
  invite_expires_at: string;
  is_active: boolean;
  pending_count: number;
  approved_count: number;
  created_at: string;
  updated_at: string;
};

export type TeacherRequest = {
  id: string;
  tenant_id: string;
  group_id: string;
  group_code: string;
  course: string;
  class_level: string;
  section: string;
  subject: string | null;
  scope: "subject" | "class";
  user_id: string;
  full_name: string;
  email: string;
  phone: string | null;
  institutional_id: string | null;
  college_reg_number: string | null;
  status: string;
  created_at: string;
};

export type ClassStudent = {
  full_name: string;
  email: string;
  institutional_id: string | null;
  course: string | null;
  class_level: string | null;
  section: string | null;
  subject: string | null;
  created_at: string;
};

export type GroupRankingRow = {
  rank: number;
  student_name: string;
  institutional_id: string | null;
  score: number;
  max_marks: number;
  percentage: number;
  passed: boolean;
  submitted_at: string | null;
};

export type GroupRankingsResponse = {
  exam: {
    id: string;
    title: string;
    subject: string;
    total_marks: number;
    passing_marks: number;
    start_at: string;
  } | null;
  group: {
    id: string;
    group_code: string;
    course: string;
    class_level: string;
    section: string;
    subject: string | null;
    scope: string;
  } | null;
  rankings: GroupRankingRow[];
  total: number;
};

export type MemberRow = {
  id: string;
  user_id: string;
  full_name: string;
  email: string;
  role: string;
  status: string;
  institutional_id: string | null;
  course: string | null;
  class: string | null;
  section: string | null;
  allow_public_ranking: boolean;
  employee_id: string | null;
  department: string | null;
  designation: string | null;
  qualification: string | null;
  group_id: string | null;
  created_at: string;
};

export type MembersResponse = {
  items: MemberRow[];
  total: number;
  page: number;
  page_size: number;
  pages: number;
};

export type CollegeRow = {
  id: string;
  name: string;
  slug: string;
  city: string | null;
  state: string | null;
  status: string;
  public_visible: boolean;
  students: number;
  teachers: number;
  created_at: string;
};

async function readError(res: Response): Promise<string> {
  try {
    const data = await res.json();
    if (typeof data?.error === "string") return data.error;
    return res.statusText;
  } catch {
    return res.statusText;
  }
}

export async function appGet<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(path, {
      credentials: "include",
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function appPost<T>(
  path: string,
  body?: unknown,
): Promise<{ ok: boolean; status: number; data: T | null; error?: string }> {
  try {
    const res = await fetch(path, {
      method: "POST",
      credentials: "include",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) {
      return { ok: false, status: res.status, data: null, error: await readError(res) };
    }
    const data = res.status === 204 ? null : ((await res.json()) as T);
    return { ok: true, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: null, error: "network error" };
  }
}

export async function appPut<T>(
  path: string,
  body: unknown,
): Promise<{ ok: boolean; status: number; data: T | null; error?: string }> {
  try {
    const res = await fetch(path, {
      method: "PUT",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      return { ok: false, status: res.status, data: null, error: await readError(res) };
    }
    const data = res.status === 204 ? null : ((await res.json()) as T);
    return { ok: true, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: null, error: "network error" };
  }
}

/* ---------------- formatting helpers ---------------- */

export function monthLabel(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  if (!y || !m) return ym;
  return new Date(y, m - 1, 1).toLocaleString("en-IN", { month: "short" });
}

export function timeAgo(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return iso;
  const diff = Math.max(0, Date.now() - then);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

export function initials(name: string): string {
  const parts = name.split(/\s+/).filter(Boolean).slice(0, 2);
  return parts.map((p) => p[0]?.toUpperCase() ?? "").join("") || "?";
}

export const ROLE_LABEL: Record<string, string> = {
  super_admin: "Super admin",
  college_admin: "College admin",
  teacher: "Teacher",
  student: "Student",
  member: "Member",
};

export function roleLabel(role: string): string {
  return ROLE_LABEL[role] ?? role.replace(/_/g, " ");
}

/* ------------------------------------------------------------------------- */
/* Exams                                                                      */
/* ------------------------------------------------------------------------- */

export type ExamStatus = "draft" | "published" | "closed";
export type Difficulty = "easy" | "medium" | "hard";
export type QuestionType =
  | "mcq"
  | "multiple_select"
  | "true_false"
  | "fill_blank"
  | "matching"
  | "ordering"
  | "numerical"
  | "short_answer"
  | "long_answer"
  | "essay";

export type ExamOption = { id: string; text: string };
export type QuestionConfig = Record<string, unknown>;

export type QuestionInput = {
  section_title?: string;
  qtype: QuestionType;
  prompt: string;
  marks: number;
  negative_marks?: number;
  difficulty?: Difficulty;
  topic?: string | null;
  explanation?: string | null;
  config: QuestionConfig;
};

export type ExamQuestion = QuestionInput & {
  id: string;
  position: number;
  section_title: string;
  marks: number;
  negative_marks: number;
  difficulty: Difficulty;
};

export type Exam = {
  id: string;
  title: string;
  subject: string;
  course: string;
  class: string;
  section: string;
  group_id: string | null;
  academic_year: string | null;
  exam_type: string;
  instructions: string | null;
  duration_minutes: number;
  total_marks: number;
  passing_marks: number;
  attempts_allowed: number;
  negative_marking: boolean;
  shuffle_questions: boolean;
  shuffle_options: boolean;
  show_one_question_at_a_time: boolean;
  allow_previous_navigation: boolean;
  autosave: boolean;
  show_result_immediately: boolean;
  show_correct_answers: boolean;
  late_entry_allowed: boolean;
  start_at: string;
  end_at: string;
  status: ExamStatus;
  published_at: string | null;
  results_published_at: string | null;
  created_at: string;
};

export type ExamPayload = {
  title: string;
  subject: string;
  course: string;
  class: string;
  section?: string;
  group_id?: string;
  academic_year?: string;
  exam_type?: string;
  instructions?: string;
  duration_minutes: number;
  passing_marks?: number;
  attempts_allowed?: number;
  negative_marking?: boolean;
  shuffle_questions?: boolean;
  shuffle_options?: boolean;
  show_one_question_at_a_time?: boolean;
  allow_previous_navigation?: boolean;
  autosave?: boolean;
  show_result_immediately?: boolean;
  show_correct_answers?: boolean;
  late_entry_allowed?: boolean;
  start_at: string;
  end_at: string;
  questions: QuestionInput[];
};

export type ExamListItem = {
  id: string;
  title: string;
  subject: string;
  course: string;
  class: string;
  section: string;
  group_id?: string | null;
  group_code?: string | null;
  exam_type: string;
  status: ExamStatus;
  duration_minutes: number;
  total_marks: number;
  passing_marks: number;
  start_at: string;
  end_at: string;
  published_at: string | null;
  results_published_at: string | null;
  created_at: string;
  show_result_immediately: boolean;
  tenant_name: string;
  created_by_name: string | null;
  questions_count: number;
  submissions: number;
  live: number;
  pending_manual: number;
};

export type ExamDetail = {
  exam: Exam;
  tenant_name: string;
  questions: ExamQuestion[];
  stats: {
    attempts: number;
    live: number;
    submitted: number;
    average_score: number | null;
    eligible_students?: number;
  };
};

export type AudienceCohort = {
  course: string;
  class: string;
  section: string;
  students: number;
};

export type AudienceGroup = {
  id: string;
  group_code: string;
  course: string;
  class: string;
  section: string;
  subject: string | null;
  scope: string;
  is_active: boolean;
  approved_count: number;
};

export type ExamAudience = {
  cohorts: AudienceCohort[];
  groups: AudienceGroup[];
};

export type SubmissionRow = {
  id: string;
  status: "in_progress" | "submitted" | "expired" | "evaluated";
  started_at: string;
  submitted_at: string | null;
  deadline_at: string;
  score: number | null;
  max_marks: number;
  manual_pending: number;
  auto_submitted: boolean;
  student_name: string;
  email: string;
  institutional_id: string | null;
  questions_count: number;
  answered_count: number;
  last_saved_at: string | null;
};

export type SubmissionsResponse = {
  exam: Exam;
  attempts: SubmissionRow[];
  eligible_total: number;
  started_total: number;
  not_started: number;
};

/* ---- live monitor ---- */

export type MonitorStatus =
  | "not_started"
  | "in_progress"
  | "submitted"
  | "evaluated"
  | "expired";

export type MonitorStudent = {
  student_id: string;
  student_name: string;
  email: string;
  institutional_id: string | null;
  status: MonitorStatus;
  attempt_id: string | null;
  started_at: string | null;
  submitted_at: string | null;
  deadline_at: string | null;
  score: number | null;
  auto_submitted: boolean;
  answered_count: number;
  questions_count: number;
  progress_pct: number;
  last_saved_at: string | null;
  seconds_since_activity: number | null;
  seconds_left: number | null;
  flags: string[];
};

export type MonitorQuestion = {
  question_id: string;
  position: number;
  qtype: string;
  marks: number;
  answered: number;
  writing: number;
};

export type MonitorEvent = {
  at: string;
  student_name: string;
  type: "started" | "submitted";
};

export type ExamMonitor = {
  exam: Exam;
  server_now: string;
  phase: "scheduled" | "open" | "closed";
  can_manage: boolean;
  summary: {
    eligible: number;
    started: number;
    writing: number;
    submitted: number;
    not_started: number;
    participation_pct: number;
    avg_progress: number;
    avg_seconds_left: number;
    late: number;
    stalled: number;
    missing: number;
  };
  students: MonitorStudent[];
  questions: MonitorQuestion[];
  events: MonitorEvent[];
};

export type GradedAnswer = {
  question_id: string;
  answer: unknown;
  flagged: boolean;
  awarded_marks: number | null;
  feedback: string | null;
};

export type AttemptGradeDetail = {
  exam: Exam;
  attempt: Omit<SubmissionRow, "student_name" | "email" | "institutional_id"> & {
    student_name: string;
    email: string;
    institutional_id: string | null;
  };
  questions: ExamQuestion[];
  answers: GradedAnswer[];
};

/* ---- student portal ---- */

export type StudentAttemptSummary = {
  id: string;
  status: "in_progress" | "submitted" | "expired" | "evaluated";
  deadline_at: string | null;
  submitted_at: string | null;
  score: number | null;
  max_marks: number | null;
  result_visible: boolean;
  manual_pending: number;
};

export type StudentExam = {
  id: string;
  title: string;
  subject: string;
  exam_type: string;
  status: ExamStatus;
  duration_minutes: number;
  total_marks: number;
  passing_marks: number;
  start_at: string;
  end_at: string;
  instructions: string | null;
  attempts_allowed: number;
  attempts_used: number;
  questions_count: number;
  attempt: StudentAttemptSummary | null;
  result_visible: boolean;
  available: boolean;
};

export type StartAttemptResponse = {
  attempt_id: string;
  resumed: boolean;
  deadline_at: string;
  server_now: string;
};

export type AttemptQuestion = {
  id: string;
  number: number;
  section_title: string;
  qtype: QuestionType;
  prompt: string;
  marks: number;
  difficulty: Difficulty;
  topic: string | null;
  options?: ExamOption[];
  items?: ExamOption[];
  config?: {
    left?: ExamOption[];
    right?: ExamOption[];
  };
  word_limit?: number;
};

export type AttemptPayload = {
  exam: Exam;
  attempt: {
    id: string;
    status: "in_progress" | "submitted" | "expired" | "evaluated";
    started_at: string;
    deadline_at: string;
    submitted_at: string | null;
    auto_submitted: boolean;
    max_marks: number;
    manual_pending: number;
    score: number | null;
    result_visible: boolean;
    graded_at: string | null;
  };
  questions: AttemptQuestion[];
  answers: Record<string, unknown>;
  flags: string[];
  server_now: string;
  remaining_seconds: number;
};

export type SaveAnswerResponse = {
  saved: boolean;
  saved_at?: string;
  server_now: string;
  remaining_seconds?: number;
  status?: string;
};

export type AttemptSummary = {
  id: string;
  status: "submitted" | "evaluated" | "expired";
  submitted_at: string | null;
  auto_submitted: boolean;
  score: number | null;
  max_marks: number;
  manual_pending: number;
  result_visible: boolean;
  passing_marks: number;
  results_published_at: string | null;
};

export const QUESTION_TYPE_LABEL: Record<QuestionType, string> = {
  mcq: "Single choice",
  multiple_select: "Multiple select",
  true_false: "True / false",
  fill_blank: "Fill in the blank",
  matching: "Matching",
  ordering: "Ordering",
  numerical: "Numerical",
  short_answer: "Short answer",
  long_answer: "Long answer",
  essay: "Essay",
};

export function fmtMarks(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

export function fmtDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function toLocalInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours(),
  )}:${pad(d.getMinutes())}`;
}

export function fromLocalInput(value: string): string {
  return new Date(value).toISOString();
}

export function answerToText(
  qtype: QuestionType,
  answer: unknown,
  question?: Pick<AttemptQuestion, "options" | "items" | "config">,
): string {
  if (answer === null || answer === undefined || answer === "") return "—";
  const textFor = (id: string) =>
    question?.options?.find((o) => o.id === id)?.text ??
    question?.items?.find((o) => o.id === id)?.text ??
    question?.config?.left?.find((o) => o.id === id)?.text ??
    question?.config?.right?.find((o) => o.id === id)?.text ??
    id;
  if (qtype === "multiple_select" && Array.isArray(answer)) {
    return answer.map((v) => textFor(String(v))).join(", ") || "—";
  }
  if (qtype === "ordering" && Array.isArray(answer)) {
    return answer.map((v) => textFor(String(v))).join(" → ") || "—";
  }
  if (qtype === "matching" && typeof answer === "object") {
    return Object.entries(answer as Record<string, string>)
      .map(([left, right]) => `${textFor(left)} → ${textFor(right)}`)
      .join("; ");
  }
  return String(answer);
}
