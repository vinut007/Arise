import { appGet, appPost } from "@/lib/app-api";

/** Class event feed with photos. */

export type FeedPost = {
  id: string;
  title: string;
  body: string;
  image_url: string | null;
  course: string | null;
  class_level: string | null;
  section: string | null;
  visibility: "class" | "college";
  event_date: string | null;
  created_at: string;
  author_id: string;
  author_name: string;
  can_delete: boolean;
};

export type FeedData = {
  items: FeedPost[];
  can_post: boolean;
  role: string;
  tenant_name?: string;
  server_now: string;
};

export type FeedPayload = {
  title: string;
  body?: string;
  image_url?: string;
  course?: string;
  class_level?: string;
  section?: string;
  visibility: "class" | "college";
  event_date?: string;
};

export function loadFeed(): Promise<FeedData | null> {
  return appGet<FeedData>("/api/v1/feed");
}

export function createFeedPost(payload: FeedPayload) {
  return appPost<{ ok: boolean; id: string; created_at: string }>(
    "/api/v1/feed",
    payload,
  );
}

export async function deleteFeedPost(id: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(`/api/v1/feed/${id}`, {
      method: "DELETE",
      credentials: "include",
      headers: { Accept: "application/json" },
    });
    if (!res.ok) {
      let message = "Could not delete this post.";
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
    return { ok: false, error: "network error" };
  }
}

export function feedDate(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}
