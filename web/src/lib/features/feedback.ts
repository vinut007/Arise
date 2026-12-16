import { appGet, appPost } from "@/lib/app-api";

/** Confidential faculty feedback: student -> admin -> teacher. */

export type FeedbackTarget = {
  teacher_id: string;
  full_name: string;
  department: string | null;
  designation: string | null;
  courses: string[];
  submitted: boolean;
  my_rating: number | null;
  my_status: string | null;
};

export type FeedbackTargetsData = {
  targets: FeedbackTarget[];
  period: string;
  role: string;
};

export type MyFeedback = {
  id: string;
  teacher_name: string;
  course: string;
  rating: number;
  clarity: number;
  engagement: number;
  comment: string;
  anonymous: boolean;
  status: string;
  created_at: string;
};

export type FeedbackSummary = {
  total: number;
  avg_rating: number;
  avg_clarity: number;
  avg_engagement: number;
  flagged: number;
  courses: { course: string; total: number; avg_rating: number }[];
  recent_comments: { rating: number; comment: string; created_at: string }[];
  period: string;
};

export type AdminFeedbackRow = {
  id: string;
  teacher_name: string;
  student_name: string;
  course: string;
  period: string;
  rating: number;
  clarity: number;
  engagement: number;
  comment: string;
  anonymous: boolean;
  status: string;
  created_at: string;
};

export type AdminFeedbackData = {
  items: AdminFeedbackRow[];
  teachers: {
    teacher_name: string;
    total: number;
    avg_rating: number;
    flagged: number;
  }[];
  summary: {
    total: number;
    avg_rating: number;
    respondents: number;
    flagged: number;
    pending: number;
  };
  period: string;
};

export type FeedbackPayload = {
  teacher_id: string;
  course?: string;
  rating: number;
  clarity?: number;
  engagement?: number;
  comment?: string;
  anonymous?: boolean;
};

export function loadFeedbackTargets(): Promise<FeedbackTargetsData | null> {
  return appGet<FeedbackTargetsData>("/api/v1/feedback/targets");
}

export function submitFeedback(payload: FeedbackPayload) {
  return appPost<{ ok: boolean; id: string }>("/api/v1/feedback", payload);
}

export function loadMyFeedback(): Promise<{ items: MyFeedback[] } | null> {
  return appGet<{ items: MyFeedback[] }>("/api/v1/feedback/mine");
}

export function loadFeedbackSummary(): Promise<FeedbackSummary | null> {
  return appGet<FeedbackSummary>("/api/v1/feedback/summary");
}

export function loadAdminFeedback(): Promise<AdminFeedbackData | null> {
  return appGet<AdminFeedbackData>("/api/v1/feedback/review");
}

export function reviewFeedback(id: string, status: "reviewed" | "flagged" | "submitted") {
  return appPost<{ ok: boolean; status: string }>(
    `/api/v1/feedback/${id}/review`,
    { status },
  );
}

export function ratingStars(rating: number): string {
  const full = Math.round(rating);
  return "★★★★★".slice(0, full) + "☆☆☆☆☆".slice(0, 5 - full);
}
