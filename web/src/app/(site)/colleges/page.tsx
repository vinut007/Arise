import Link from "next/link";
import type { Metadata } from "next";
import { Suspense } from "react";
import {
  ArrowRight,
  Building2,
  GraduationCap,
  MapPin,
  Search,
  Sparkles,
} from "lucide-react";
import { searchColleges, initials } from "@/lib/api";

export const metadata: Metadata = {
  title: "College directory — search colleges on EduPro",
  description:
    "Search approved colleges by name and city. Browse public profiles, posts, events and highlighted student rankings — no login required.",
  alternates: { canonical: "/colleges" },
};

type Props = {
  searchParams: Promise<{ q?: string; city?: string; page?: string }>;
};

function buildHref(
  base: { q: string; city: string },
  next: Record<string, string | number | undefined>,
) {
  const merged = { ...base, page: undefined, ...next };
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(merged)) {
    if (v !== undefined && v !== "") params.set(k, String(v));
  }
  const s = params.toString();
  return s ? `/colleges?${s}` : "/colleges";
}

function DirectorySkeleton() {
  return (
    <ul className="grid gap-5 py-10 md:grid-cols-2 lg:grid-cols-3" aria-hidden>
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <li key={i} className="panel p-6">
          <div className="flex items-start gap-3.5">
            <div className="skeleton h-14 w-14 shrink-0 !rounded-xl" />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="skeleton h-4 w-3/4" />
              <div className="skeleton h-3 w-1/2" />
            </div>
          </div>
          <div className="mt-5 space-y-2">
            <div className="skeleton h-3 w-full" />
            <div className="skeleton h-3 w-2/3" />
          </div>
        </li>
      ))}
    </ul>
  );
}

async function CollegesContent({ searchParams }: Props) {
  const sp = await searchParams;
  const q = sp.q?.trim() ?? "";
  const city = sp.city?.trim() ?? "";
  const page = Math.max(1, Number(sp.page) || 1);

  const data = await searchColleges({ search: q, city, page, perPage: 12 });
  const href = (next: Record<string, string | number | undefined>) =>
    buildHref({ q, city }, next);

  if (!data) {
    return (
      <div className="my-12 rounded-2xl border border-dashed border-line bg-surface p-14 text-center">
        <Building2 className="mx-auto text-muted" size={30} />
        <p className="mt-3 font-display text-2xl font-bold">Directory unavailable</p>
        <p className="mt-2 text-sm text-muted">
          The API is not running. Start it with <code className="font-mono text-ink">cargo run</code>{" "}
          inside <code className="font-mono text-ink">backend/</code>, then refresh.
        </p>
      </div>
    );
  }

  if (data.items.length === 0) {
    return (
      <div className="my-12 rounded-2xl border border-dashed border-line bg-surface p-14 text-center">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-surface-2">
          <Search className="text-muted" size={24} />
        </span>
        <p className="mt-4 font-display text-2xl font-bold">No colleges match</p>
        <p className="mt-2 text-sm text-muted">
          Try a shorter search term, or clear the city filter.
        </p>
        <Link href="/colleges" className="btn btn-secondary mt-6">
          Clear search
        </Link>
      </div>
    );
  }

  return (
    <>
      <ul className="grid gap-5 py-10 md:grid-cols-2 lg:grid-cols-3">
        {data.items.map((c) => (
          <li key={c.slug}>
            <Link
              href={`/colleges/${c.slug}`}
              className="card card-hover group flex h-full flex-col p-6"
            >
              <div className="flex items-start gap-3.5">
                <span className="monogram h-14 w-14 shrink-0 text-xl" aria-hidden>
                  {initials(c.name)}
                </span>
                <div className="min-w-0">
                  <h2 className="font-display text-lg font-bold leading-snug tracking-tight text-ink">
                    {c.name}
                  </h2>
                  <p className="mt-1 flex items-center gap-1 text-xs font-medium text-muted">
                    <MapPin size={11} />
                    {[c.city, c.state].filter(Boolean).join(" · ") || "Location pending"}
                  </p>
                </div>
              </div>

              {c.tagline && (
                <p className="mt-4 line-clamp-2 text-sm leading-relaxed text-muted">
                  {c.tagline}
                </p>
              )}

              <div className="mt-auto flex items-center justify-between border-t border-line pt-4">
                <span className="text-xs font-semibold text-muted">
                  {c.established_year ? `Est. ${c.established_year}` : "Public profile"}
                </span>
                <span className="inline-flex items-center gap-1 text-xs font-bold text-brand">
                  View profile{" "}
                  <ArrowRight
                    size={13}
                    className="transition group-hover:translate-x-0.5"
                  />
                </span>
              </div>
            </Link>
          </li>
        ))}
      </ul>

      {(data.page > 1 || data.has_next) && (
        <nav className="flex items-center justify-between border-t border-line py-8">
          {data.page > 1 ? (
            <Link href={href({ page: data.page - 1 })} className="btn btn-secondary">
              ← Previous
            </Link>
          ) : (
            <span />
          )}
          <span className="text-xs font-bold uppercase tracking-[0.14em] text-muted">
            Page {data.page}
          </span>
          {data.has_next ? (
            <Link href={href({ page: data.page + 1 })} className="btn btn-secondary">
              Next →
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}
    </>
  );
}

export default function CollegesPage({ searchParams }: Props) {
  return (
    <div className="mx-auto max-w-6xl px-5">
      <header className="relative overflow-hidden pb-10 pt-14">
        <div
          aria-hidden
          className="absolute inset-0 bg-grid opacity-30 [mask-image:linear-gradient(to_bottom,black,transparent_85%)]"
        />
        <div className="relative">
          <p className="inline-flex items-center gap-2 rounded-full border border-brand/25 bg-brand/10 px-3.5 py-1.5 text-[0.68rem] font-bold text-brand">
            <Sparkles size={12} /> Public directory · no login required
          </p>
          <h1 className="mt-5 max-w-3xl font-display text-[clamp(2.1rem,5vw,3.6rem)] font-extrabold leading-[1.05] tracking-[-0.03em] text-ink">
            Find a college.{" "}
            <span className="gradient-text">See what it chooses to show.</span>
          </h1>
          <p className="mt-4 max-w-xl text-sm leading-relaxed text-muted sm:text-base">
            Every profile below belongs to an approved college. Posts, events
            and top-ranked students appear only when the college marks them
            public.
          </p>

          <form
            method="GET"
            action="/colleges"
            className="mt-8 flex flex-col gap-3 rounded-2xl border border-line bg-surface p-2 shadow-sm md:flex-row"
            role="search"
          >
            <div className="relative flex-1">
              <Search
                size={17}
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted"
              />
              <input
                type="search"
                name="q"
                defaultValue=""
                placeholder="Search by college name — e.g. sunrise"
                aria-label="Search colleges"
                className="w-full rounded-xl border-0 bg-transparent py-2.5 pl-10 pr-3 text-sm text-ink placeholder:text-muted focus:outline-none"
              />
            </div>
            <div className="relative md:w-52 md:border-l md:border-line">
              <MapPin
                size={15}
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted"
              />
              <input
                type="text"
                name="city"
                placeholder="City"
                aria-label="Filter by city"
                className="w-full rounded-xl border-0 bg-transparent py-2.5 pl-9 pr-3 text-sm text-ink placeholder:text-muted focus:outline-none"
              />
            </div>
            <button type="submit" className="btn btn-primary md:!rounded-xl">
              Search
            </button>
          </form>

          <Suspense fallback={null}>
            <ResultCount searchParams={searchParams} />
          </Suspense>
        </div>
      </header>

      <Suspense fallback={<DirectorySkeleton />}>
        <CollegesContent searchParams={searchParams} />
      </Suspense>

      <div className="mt-4 flex items-center justify-center gap-2 pb-4 text-xs text-muted">
        <GraduationCap size={14} />
        Colleges are approved and verified by the EduPro platform before publishing.
      </div>
    </div>
  );
}

async function ResultCount({ searchParams }: Props) {
  const sp = await searchParams;
  const q = sp.q?.trim() ?? "";
  const city = sp.city?.trim() ?? "";
  const page = Math.max(1, Number(sp.page) || 1);
  const data = await searchColleges({ search: q, city, page, perPage: 12 });

  return (
    <p className="mt-4 text-xs font-semibold uppercase tracking-[0.12em] text-muted">
      {data
        ? `${data.total} ${data.total === 1 ? "college" : "colleges"} found`
        : "API offline — start the backend to search"}
      {q ? ` · “${q}”` : ""}
      {city ? ` · ${city}` : ""}
    </p>
  );
}
