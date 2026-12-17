/**
 * Typed client for the EduPro public API (no-authentication endpoints).
 * All functions are null-safe: if the API is offline the UI renders a
 * graceful "unavailable" state instead of crashing.
 */

// Base URL for the public API.
// - Browser: "" → relative /api/* → the next.config.ts rewrite proxies to
//   the backend, so every request is same-origin (no CORS, cookies stay
//   HttpOnly and never readable from JS).
// - Server (RSC pages, sitemap): fetch() needs an absolute URL → API_ORIGIN
//   (the same variable the rewrite uses), falling back to the local dev API.
// NEXT_PUBLIC_API_URL, when set, overrides both.
const API =
  process.env.NEXT_PUBLIC_API_URL ??
  (typeof window === "undefined"
    ? process.env.API_ORIGIN ?? "http://127.0.0.1:3001"
    : "");

export type Paginated<T> = {
  items: T[];
  page: number;
  per_page: number;
  total: number;
  has_next: boolean;
};

export type CollegeCard = {
  slug: string;
  name: string;
  tagline: string | null;
  city: string | null;
  state: string | null;
  established_year: number | null;
  logo_url: string | null;
};

export type CollegeDetail = {
  slug: string;
  name: string;
  tagline: string | null;
  description: string | null;
  city: string | null;
  state: string | null;
  country: string;
  established_year: number | null;
  website: string | null;
  phone: string | null;
  official_email: string | null;
  address: string | null;
  affiliation_number: string | null;
  logo_url: string | null;
  cover_url: string | null;
  approved_at: string | null;
  stats: { students: number; teachers: number };
};

export type PostItem = {
  id: string;
  type: string;
  title: string | null;
  content: string;
  is_pinned: boolean;
  published_at: string | null;
  author: { name: string; role: string };
  media: { type: string; url: string }[];
};

export type EventItem = {
  id: string;
  title: string;
  description: string | null;
  category: string;
  venue: string | null;
  city: string | null;
  cover_url: string | null;
  starts_at: string;
  ends_at: string | null;
  registration_closes_at: string | null;
  max_participants: number | null;
  registered_count: number;
  seats_left: number | null;
  status: string;
};

export type RankItem = {
  rank: number;
  name: string;
  institutional_id: string | null;
  batch_year: string;
  course: string;
  class_section: string | null;
  achievement: string | null;
  score: number | null;
  max_score: number | null;
};

async function getJson<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(`${API}${path}`, {
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

function qs(params: Record<string, string | number | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "") sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

export function searchColleges(opts: {
  search?: string;
  city?: string;
  page?: number;
  perPage?: number;
}): Promise<Paginated<CollegeCard> | null> {
  return getJson(
    `/api/v1/public/colleges${qs({
      search: opts.search,
      city: opts.city,
      page: opts.page,
      per_page: opts.perPage ?? 12,
    })}`,
  );
}

export function getCollege(slug: string): Promise<CollegeDetail | null> {
  return getJson(`/api/v1/public/colleges/${encodeURIComponent(slug)}`);
}

export function getCollegePosts(
  slug: string,
  page = 1,
): Promise<Paginated<PostItem> | null> {
  return getJson(
    `/api/v1/public/colleges/${encodeURIComponent(slug)}/posts${qs({ page, per_page: 20 })}`,
  );
}

export function getCollegeEvents(
  slug: string,
  page = 1,
): Promise<Paginated<EventItem> | null> {
  return getJson(
    `/api/v1/public/colleges/${encodeURIComponent(slug)}/events${qs({ page, per_page: 20 })}`,
  );
}

export function getCollegeRankings(
  slug: string,
  opts: { batch?: string; course?: string; page?: number } = {},
): Promise<Paginated<RankItem> | null> {
  return getJson(
    `/api/v1/public/colleges/${encodeURIComponent(slug)}/rankings${qs({
      batch: opts.batch,
      course: opts.course,
      page: opts.page,
      per_page: 50,
    })}`,
  );
}

/* ------------------------------------------------------------------ */
/* formatting helpers                                                  */
/* ------------------------------------------------------------------ */

const fmtFull = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "long",
  year: "numeric",
});

export function formatDate(iso: string): string {
  try {
    return fmtFull.format(new Date(iso));
  } catch {
    return iso;
  }
}

export function dateParts(iso: string): { day: string; mon: string } {
  try {
    const d = new Date(iso);
    return {
      day: String(d.getDate()).padStart(2, "0"),
      mon: d.toLocaleString("en-IN", { month: "short" }).toUpperCase(),
    };
  } catch {
    return { day: "--", mon: "---" };
  }
}

export function initials(name: string): string {
  const parts = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "");
  return parts.join("") || "?";
}

export function statusLabel(status: string): string {
  return status.replace(/_/g, " ");
}
