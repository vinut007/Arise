import { appGet, appPost } from "@/lib/app-api";

/** Weekly timetable + next-exam countdowns. */

export type Slot = {
  id: string;
  group_id: string | null;
  course: string;
  class_level: string;
  section: string;
  day_of_week: number; // 1 = Mon … 5 = Fri
  start_time: string; // HH:MM:SS
  end_time: string;
  subject: string;
  teacher_name: string | null;
  room: string | null;
  created_by: string | null;
};

export type NextExam = {
  id: string;
  title: string;
  subject: string;
  exam_type: string;
  start_at: string;
  end_at: string;
  duration_minutes: number;
  total_marks: number;
  questions_count: number;
  in_progress_attempt_id: string | null;
};

export type TimetableData = {
  slots: Slot[];
  next_exams: NextExam[];
  can_manage: boolean;
  server_now: string;
};

export type SlotPayload = {
  course: string;
  class_level: string;
  section?: string;
  day_of_week: number;
  start_time: string;
  end_time: string;
  subject: string;
  teacher_name?: string;
  room?: string;
  group_id?: string;
};

export function loadTimetable(): Promise<TimetableData | null> {
  return appGet<TimetableData>("/api/v1/timetable");
}

export function createSlot(payload: SlotPayload) {
  return appPost<{ ok: boolean; id: string }>("/api/v1/timetable", payload);
}

/** DELETE via raw fetch (the shared helper only speaks GET/POST). */
export async function removeSlot(id: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(`/api/v1/timetable/${id}`, {
      method: "DELETE",
      credentials: "include",
      headers: { Accept: "application/json" },
    });
    if (!res.ok) {
      let message = "Could not delete this period.";
      try {
        const body = await res.json();
        if (body?.error) message = body.error;
      } catch {
        /* keep default */
      }
      return { ok: false, error: message };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: "Network error — please try again." };
  }
}

/** PUT via raw fetch (appPost only speaks POST). */
export async function updateSlot(
  id: string,
  payload: SlotPayload,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(`/api/v1/timetable/${id}`, {
      method: "PUT",
      credentials: "include",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      let message = "Could not save this period.";
      try {
        const body = await res.json();
        if (body?.error) message = body.error;
      } catch {
        /* keep default */
      }
      return { ok: false, error: message };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: "Network error — please try again." };
  }
}
