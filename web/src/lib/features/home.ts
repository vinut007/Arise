import { appGet, appPost } from "@/lib/app-api";

/** Student Home feed: notifications, events and prep papers. */

export type HomeNotification = {
  id: string;
  kind: string;
  title: string;
  body: string;
  link_tab: string | null;
  read_at: string | null;
  created_at: string;
};

export type HomeEvent = {
  id: string;
  title: string;
  category: string;
  venue: string | null;
  starts_at: string;
  ends_at: string | null;
};

export type PrepPaper = {
  id: string;
  title: string;
  subject: string;
  exam_type: string;
  start_at: string;
  end_at: string;
  duration_minutes: number;
  total_marks: number;
  passing_marks: number;
  questions_count: number;
  in_progress_attempt_id: string | null;
};

export type HomeFeed = {
  notifications: HomeNotification[];
  unread_count: number;
  events: HomeEvent[];
  prep_papers: PrepPaper[];
  server_now: string;
};

export function loadHomeFeed(): Promise<HomeFeed | null> {
  return appGet<HomeFeed>("/api/v1/home/feed");
}

export function markAllRead() {
  return appPost<{ updated: number }>("/api/v1/home/notifications/read-all");
}

export function markRead(id: string) {
  return appPost<{ ok: boolean }>(`/api/v1/home/notifications/${id}/read`);
}
