import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CalendarDays,
  Globe,
  GraduationCap,
  Mail,
  MapPin,
  Phone,
  ShieldCheck,
  Sparkles,
  Trophy,
  Users,
} from "lucide-react";
import {
  getCollege,
  getCollegeEvents,
  getCollegePosts,
  getCollegeRankings,
  initials,
  formatDate,
  dateParts,
  statusLabel,
  type RankItem,
} from "@/lib/api";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ tab?: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const c = await getCollege(slug);
  // Throwing here (rather than in the page body) makes Next emit a real
  // 404 status code instead of a soft-404 — important for SEO.
  if (!c) notFound();

  const desc =
    c.tagline ??
    c.description?.slice(0, 155) ??
    `Public profile of ${c.name} on EduPro.`;

  return {
    title: `${c.name} — College profile`,
    description: desc,
    alternates: { canonical: `/colleges/${c.slug}` },
    openGraph: {
      title: `${c.name} | EduPro`,
      description: desc,
      type: "article",
      url: `/colleges/${c.slug}`,
    },
  };
}

function Medal({ rank }: { rank: number }) {
  if (rank <= 3) {
    return <span className={`medal medal-${rank} shrink-0`}>{rank}</span>;
  }
  return (
    <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-surface-2 font-display text-lg font-bold text-muted">
      {rank}
    </span>
  );
}

function RankRow({ r }: { r: RankItem }) {
  return (
    <li className="flex items-center gap-4 border-b border-line px-5 py-4 last:border-0 hover:bg-surface-2/50 md:px-6">
      <Medal rank={r.rank} />
      <div className="min-w-0 flex-1">
        <p className="truncate font-display text-base font-bold leading-tight text-ink">
          {r.name}
        </p>
        <p className="truncate font-mono text-[0.66rem] uppercase tracking-[0.1em] text-muted">
          {r.institutional_id ?? "ID PENDING"}
          {r.class_section ? ` · SECTION ${r.class_section}` : ""}
        </p>
        {r.achievement && (
          <p className="mt-0.5 text-xs font-medium text-brand">{r.achievement}</p>
        )}
      </div>
      <div className="hidden text-right sm:block">
        <p className="text-[0.68rem] font-semibold uppercase tracking-[0.08em] text-muted">
          {r.batch_year} · {r.course}
        </p>
        {r.score !== null && (
          <p className="font-display text-lg font-extrabold text-ink">
            {r.score}
            <span className="text-sm font-medium text-muted"> / {r.max_score ?? "—"}</span>
          </p>
        )}
      </div>
    </li>
  );
}

function TabLink({
  slug,
  tab,
  current,
  label,
  icon: Icon,
  count,
}: {
  slug: string;
  tab: string;
  current: string;
  label: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  count?: number;
}) {
  const active = current === tab;
  return (
    <Link
      href={`/colleges/${slug}${tab === "overview" ? "" : `?tab=${tab}`}`}
      className={`relative flex items-center gap-2 pb-3.5 text-sm font-semibold transition-colors ${
        active ? "text-brand" : "text-muted hover:text-ink"
      }`}
    >
      <Icon size={15} />
      {label}
      {count !== undefined && count > 0 && (
        <span
          className={`rounded-full px-1.5 py-0.5 text-[0.62rem] font-bold ${
            active ? "bg-brand/10 text-brand" : "bg-surface-2 text-muted"
          }`}
        >
          {count}
        </span>
      )}
      {active && (
        <span
          className="absolute inset-x-0 -bottom-px h-0.5 rounded-full bg-brand"
          aria-hidden
        />
      )}
    </Link>
  );
}

function Offline({ what }: { what: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-line bg-surface p-10 text-center">
      <p className="font-display text-lg font-bold">{what} unavailable</p>
      <p className="mt-2 text-sm text-muted">
        The API is offline — start the backend with{" "}
        <code className="font-mono text-ink">cargo run</code> and refresh.
      </p>
    </div>
  );
}

export default async function CollegeProfile({ params, searchParams }: Props) {
  const { slug } = await params;
  const { tab } = await searchParams;
  const current = ["posts", "events", "rankings"].includes(tab ?? "")
    ? (tab as string)
    : "overview";

  const college = await getCollege(slug);
  if (!college) {
    notFound();
  }

  const [posts, events, rankings] = await Promise.all([
    current === "posts" ? getCollegePosts(slug) : Promise.resolve(null),
    current === "events" ? getCollegeEvents(slug) : Promise.resolve(null),
    current === "rankings" || current === "overview"
      ? getCollegeRankings(slug)
      : Promise.resolve(null),
  ]);

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "EducationalOrganization",
    name: college.name,
    description: college.tagline ?? college.description?.slice(0, 300) ?? undefined,
    url: college.website ?? undefined,
    email: college.official_email ?? undefined,
    telephone: college.phone ?? undefined,
    address: {
      "@type": "PostalAddress",
      streetAddress: college.address ?? undefined,
      addressLocality: college.city ?? undefined,
      addressRegion: college.state ?? undefined,
      addressCountry: college.country,
    },
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      {/* ============================ PROFILE HEADER ======================== */}
      <header className="relative overflow-hidden border-b border-line">
        <div aria-hidden className="absolute inset-0 hero-glow opacity-70" />
        <div aria-hidden className="absolute inset-0 bg-grid opacity-30 [mask-image:linear-gradient(to_bottom,black,transparent_90%)]" />

        <div className="relative mx-auto max-w-6xl px-5 pb-0 pt-8">
          <Link
            href="/colleges"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted transition hover:text-ink"
          >
            <ArrowLeft size={13} /> Directory
          </Link>

          <div className="mt-6 flex flex-col gap-6 md:flex-row md:items-start md:justify-between">
            <div className="flex items-start gap-5">
              <span
                className="monogram h-20 w-20 shrink-0 text-2xl md:h-24 md:w-24 md:text-3xl"
                aria-hidden
              >
                {initials(college.name)}
              </span>
              <div className="min-w-0">
                <h1 className="font-display text-[clamp(1.7rem,4vw,2.9rem)] font-extrabold leading-[1.06] tracking-[-0.025em] text-ink">
                  {college.name}
                </h1>
                {college.tagline && (
                  <p className="mt-2 max-w-xl text-sm font-medium text-muted md:text-base">
                    {college.tagline}
                  </p>
                )}
                <div className="mt-4 flex flex-wrap gap-2">
                  {college.city && (
                    <span className="chip">
                      <MapPin size={11} />
                      {college.city}
                      {college.state ? `, ${college.state}` : ""}
                    </span>
                  )}
                  {college.established_year && (
                    <span className="chip">
                      <Building2 size={11} /> Est. {college.established_year}
                    </span>
                  )}
                  {college.affiliation_number && (
                    <span className="chip font-mono !tracking-normal">
                      {college.affiliation_number}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <dl className="grid shrink-0 grid-cols-2 gap-3">
              <div className="panel px-6 py-4 text-center">
                <dt className="flex items-center justify-center gap-1 text-[0.62rem] font-bold uppercase tracking-[0.1em] text-muted">
                  <Users size={11} /> Students
                </dt>
                <dd className="mt-1 font-display text-3xl font-extrabold text-ink">
                  {college.stats.students}
                </dd>
              </div>
              <div className="panel px-6 py-4 text-center">
                <dt className="flex items-center justify-center gap-1 text-[0.62rem] font-bold uppercase tracking-[0.1em] text-muted">
                  <GraduationCap size={11} /> Teachers
                </dt>
                <dd className="mt-1 font-display text-3xl font-extrabold text-ink">
                  {college.stats.teachers}
                </dd>
              </div>
            </dl>
          </div>

          <nav className="mt-8 flex gap-7 overflow-x-auto border-b border-line" aria-label="College profile sections">
            <TabLink slug={slug} tab="overview" current={current} label="Overview" icon={Building2} />
            <TabLink
              slug={slug}
              tab="posts"
              current={current}
              label="Posts"
              icon={Sparkles}
              count={posts?.total}
            />
            <TabLink
              slug={slug}
              tab="events"
              current={current}
              label="Events"
              icon={CalendarDays}
              count={events?.total}
            />
            <TabLink
              slug={slug}
              tab="rankings"
              current={current}
              label="Rankings"
              icon={Trophy}
              count={rankings?.total}
            />
          </nav>
        </div>
      </header>

      {/* ============================= TAB CONTENT ========================== */}
      <div className="mx-auto max-w-6xl px-5 py-10">
        {current === "overview" && (
          <div className="grid gap-8 lg:grid-cols-[1.7fr_1fr]">
            <section>
              <div className="card p-7 md:p-9">
                <p className="kicker">About the college</p>
                {college.description ? (
                  <div className="mt-4 whitespace-pre-line text-[1rem] leading-[1.75] text-ink/90">
                    {college.description}
                  </div>
                ) : (
                  <p className="mt-4 text-muted">
                    The college has not published a description yet.
                  </p>
                )}
              </div>

              {rankings && rankings.items.length > 0 && (
                <section className="mt-8">
                  <div className="flex items-end justify-between">
                    <div>
                      <p className="kicker">Roll of honour</p>
                      <h2 className="mt-2 font-display text-2xl font-extrabold tracking-tight text-ink">
                        This batch&apos;s top performers
                      </h2>
                    </div>
                    <Link
                      href={`/colleges/${slug}?tab=rankings`}
                      className="inline-flex items-center gap-1 text-xs font-bold text-brand hover:underline"
                    >
                      Full rankings <ArrowRight size={13} />
                    </Link>
                  </div>
                  <ul className="card mt-4 overflow-hidden">
                    {rankings.items.slice(0, 3).map((r) => (
                      <RankRow key={`${r.rank}-${r.institutional_id}`} r={r} />
                    ))}
                  </ul>
                </section>
              )}
            </section>

            <aside className="space-y-6">
              <div className="card p-6">
                <p className="kicker">Contact</p>
                <ul className="mt-4 space-y-3.5 text-sm">
                  {college.address && (
                    <li className="flex gap-3">
                      <MapPin size={15} className="mt-0.5 shrink-0 text-muted" />
                      <span className="text-ink/90">{college.address}</span>
                    </li>
                  )}
                  {college.phone && (
                    <li className="flex gap-3">
                      <Phone size={15} className="mt-0.5 shrink-0 text-muted" />
                      <a href={`tel:${college.phone}`} className="font-mono text-ink/90 hover:text-brand">
                        {college.phone}
                      </a>
                    </li>
                  )}
                  {college.official_email && (
                    <li className="flex gap-3">
                      <Mail size={15} className="mt-0.5 shrink-0 text-muted" />
                      <a
                        href={`mailto:${college.official_email}`}
                        className="break-all font-mono text-ink/90 hover:text-brand"
                      >
                        {college.official_email}
                      </a>
                    </li>
                  )}
                  {college.website && (
                    <li className="flex gap-3">
                      <Globe size={15} className="mt-0.5 shrink-0 text-muted" />
                      <a
                        href={college.website}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="break-all font-semibold text-brand hover:underline"
                      >
                        {college.website.replace(/^https?:\/\//, "")}
                      </a>
                    </li>
                  )}
                </ul>
              </div>

              <div className="rounded-2xl border border-brand/20 bg-brand/5 p-6">
                <div className="flex items-center gap-2">
                  <ShieldCheck size={16} className="text-brand" />
                  <p className="font-display text-sm font-bold text-ink">
                    Privacy by design
                  </p>
                </div>
                <p className="mt-2 text-sm leading-relaxed text-muted">
                  This page shows only what the college published. Student
                  contact details, marksheets and internal records are never
                  exposed publicly — and every student can opt out of rankings.
                </p>
              </div>
            </aside>
          </div>
        )}

        {current === "posts" && (
          <section>
            <p className="kicker">Published posts</p>
            <h2 className="mt-2 font-display text-2xl font-extrabold tracking-tight text-ink">
              News &amp; announcements
            </h2>
            <p className="mt-2 max-w-2xl text-sm text-muted">
              Only posts the college has explicitly marked public appear here.
            </p>

            {!posts ? (
              <div className="mt-6">
                <Offline what="Posts" />
              </div>
            ) : posts.items.length === 0 ? (
              <div className="mt-6 rounded-2xl border border-dashed border-line bg-surface p-12 text-center">
                <Sparkles className="mx-auto text-muted" size={26} />
                <p className="mt-3 font-display text-xl font-bold">No public posts yet</p>
                <p className="mt-1.5 text-sm text-muted">
                  Announcements published by the college will appear here.
                </p>
              </div>
            ) : (
              <ul className="mt-6 space-y-5">
                {posts.items.map((p) => (
                  <li key={p.id} className="card p-6 md:p-8">
                    <div className="flex flex-wrap items-center gap-2">
                      {p.is_pinned && <span className="chip chip-brand">Pinned</span>}
                      <span className="chip">{statusLabel(p.type)}</span>
                      {p.published_at && (
                        <span className="text-xs font-medium text-muted">
                          {formatDate(p.published_at)}
                        </span>
                      )}
                    </div>
                    {p.title && (
                      <h2 className="mt-3 font-display text-xl font-extrabold leading-snug tracking-tight text-ink md:text-2xl">
                        {p.title}
                      </h2>
                    )}
                    <p className="mt-3 whitespace-pre-line text-[0.95rem] leading-relaxed text-ink/80">
                      {p.content}
                    </p>
                    {p.media.length > 0 && (
                      <p className="mt-4 text-xs font-semibold text-brand">
                        {p.media.length} attachment{p.media.length > 1 ? "s" : ""} ·{" "}
                        {p.media.map((m) => m.type).join(", ")}
                      </p>
                    )}
                    <footer className="mt-5 flex items-center gap-3 border-t border-line pt-4">
                      <span className="monogram h-8 w-8 text-[0.65rem]" aria-hidden>
                        {initials(p.author.name)}
                      </span>
                      <span className="text-sm font-bold text-ink">{p.author.name}</span>
                      <span className="chip !py-0.5">{statusLabel(p.author.role)}</span>
                    </footer>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {current === "events" && (
          <section>
            <p className="kicker">Events conducted</p>
            <h2 className="mt-2 font-display text-2xl font-extrabold tracking-tight text-ink">
              Competitions, fests &amp; workshops
            </h2>
            <p className="mt-2 max-w-2xl text-sm text-muted">
              Public events with live registration counts and seat availability.
            </p>

            {!events ? (
              <div className="mt-6">
                <Offline what="Events" />
              </div>
            ) : events.items.length === 0 ? (
              <div className="mt-6 rounded-2xl border border-dashed border-line bg-surface p-12 text-center">
                <CalendarDays className="mx-auto text-muted" size={26} />
                <p className="mt-3 font-display text-xl font-bold">No public events yet</p>
                <p className="mt-1.5 text-sm text-muted">
                  Competitions, workshops and fests will appear here.
                </p>
              </div>
            ) : (
              <ul className="mt-6 grid gap-5 md:grid-cols-2">
                {events.items.map((e) => {
                  const d = dateParts(e.starts_at);
                  const pct =
                    e.max_participants && e.max_participants > 0
                      ? Math.min(
                          100,
                          Math.round((e.registered_count / e.max_participants) * 100),
                        )
                      : null;
                  return (
                    <li key={e.id} className="card card-hover flex gap-5 p-6">
                      <div className="flex h-20 w-20 shrink-0 flex-col items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-500/25">
                        <span className="font-display text-2xl font-extrabold leading-none">
                          {d.day}
                        </span>
                        <span className="mt-1 text-[0.62rem] font-bold uppercase tracking-[0.14em] text-indigo-100">
                          {d.mon}
                        </span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="chip chip-brand">{statusLabel(e.category)}</span>
                          <span
                            className={`chip ${
                              e.status === "cancelled"
                                ? "chip-danger"
                                : e.status === "completed"
                                  ? "chip-success"
                                  : "chip-warning"
                            }`}
                          >
                            {statusLabel(e.status)}
                          </span>
                        </div>
                        <h2 className="mt-2 font-display text-lg font-bold leading-snug tracking-tight text-ink">
                          {e.title}
                        </h2>
                        <p className="mt-1 flex items-center gap-1 text-xs font-medium text-muted">
                          <MapPin size={11} />
                          {[e.venue, e.city].filter(Boolean).join(" · ") ||
                            formatDate(e.starts_at)}
                        </p>
                        {e.description && (
                          <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-muted">
                            {e.description}
                          </p>
                        )}

                        <div className="mt-4">
                          <div className="flex items-baseline justify-between text-[0.68rem] font-semibold uppercase tracking-[0.08em] text-muted">
                            <span>
                              {e.registered_count}
                              {e.max_participants
                                ? ` / ${e.max_participants} registered`
                                : " registered"}
                            </span>
                            {e.seats_left !== null && e.seats_left > 0 && (
                              <span className="text-emerald-500">
                                {e.seats_left} seats left
                              </span>
                            )}
                          </div>
                          {pct !== null && (
                            <div className="meter mt-1.5">
                              <span style={{ width: `${pct}%` }} />
                            </div>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}

        {current === "rankings" && (
          <section>
            <p className="kicker">Published rankings</p>
            <h2 className="mt-2 font-display text-2xl font-extrabold tracking-tight text-ink">
              Top students of {college.name}
            </h2>
            <p className="mt-2 max-w-2xl text-sm text-muted">
              Only students who allow public ranking are shown. Scores come
              from examinations evaluated automatically on the server.
            </p>

            {!rankings ? (
              <div className="mt-6">
                <Offline what="Rankings" />
              </div>
            ) : rankings.items.length === 0 ? (
              <div className="mt-6 rounded-2xl border border-dashed border-line bg-surface p-12 text-center">
                <Trophy className="mx-auto text-muted" size={26} />
                <p className="mt-3 font-display text-xl font-bold">No rankings published yet</p>
                <p className="mt-1.5 text-sm text-muted">
                  When results are published, rank 1, 2 and 3 will be highlighted here.
                </p>
              </div>
            ) : (
              <ul className="card mt-8 overflow-hidden">
                {rankings.items.map((r) => (
                  <RankRow key={`${r.rank}-${r.institutional_id}`} r={r} />
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
    </>
  );
}
