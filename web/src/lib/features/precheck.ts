import { appGet } from "@/lib/app-api";

/** Pre-start check for the Student Exam Portal. */

export type PrecheckData = {
  exam: {
    id: string;
    title: string;
    subject: string;
    exam_type: string;
    instructions: string | null;
    duration_minutes: number;
    total_marks: number;
    passing_marks: number;
    attempts_allowed: number;
    negative_marking: boolean;
    shuffle_questions: boolean;
    autosave: boolean;
    show_result_immediately: boolean;
    late_entry_allowed: boolean;
    course: string;
    class_level: string;
    section: string;
    start_at: string;
    end_at: string;
  };
  server_now: string;
  phase: "scheduled" | "open" | "closed";
  eligible: boolean;
  attempts_used: number;
  attempts_left: number;
  has_in_progress: boolean;
  in_progress_attempt_id: string | null;
  questions_count: number;
  questions_by_type: Record<string, number>;
  blocked_reason: string | null;
  can_start: boolean;
};

export function loadPrecheck(examId: string): Promise<PrecheckData | null> {
  return appGet<PrecheckData>(`/api/v1/precheck/exams/${examId}`);
}
