"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CalendarDays,
  ImagePlus,
  Loader2,
  RefreshCw,
  Send,
  Trash2,
  Users,
} from "lucide-react";
import { useToast } from "@/components/dashboard/Toast";
import {
  createFeedPost,
  deleteFeedPost,
  feedDate,
  loadFeed,
  type FeedData,
  type FeedPost,
} from "@/lib/features/feed";

const PRESETS = [
  { url: "/feed/tech-fest.svg", label: "Fest" },
  { url: "/feed/db-lab.svg", label: "Lab" },
  { url: "/feed/internship.svg", label: "Career" },
];

function visibilityLabel(post: FeedPost): string {
  if (post.visibility === "college") return "Whole college";
  return [post.course, post.class_level, post.section].filter(Boolean).join(" ");
}

export default function ClassFeedView() {
  const toast = useToast();
  const [data, setData] = useState<FeedData | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [customUrl, setCustomUrl] = useState("");
  const [visibility, setVisibility] = useState<"class" | "college">("class");
  const [course, setCourse] = useState("BCA");
  const [classLevel, setClassLevel] = useState("II Year");
  const [section, setSection] = useState("A");
  const [eventDate, setEventDate] = useState("");
  const [posting, setPosting] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await loadFeed();
    if (!res) {
      setFailed(true);
      setLoading(false);
      return;
    }
    setFailed(false);
    setData(res);
    setLoading(false);
  }, []);

  useEffect(() => {
    const __t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(__t);
  }, [load]);

  const publish = async () => {
    if (posting) return;
    if (!title.trim()) {
      toast.push("error", "Give the post a title.");
      return;
    }
    setPosting(true);
    const res = await createFeedPost({
      title: title.trim(),
      body: body.trim(),
      image_url: (customUrl.trim() || imageUrl) || undefined,
      visibility,
      course: visibility === "class" ? course.trim() : undefined,
      class_level: visibility === "class" ? classLevel.trim() : undefined,
      section: visibility === "class" ? section.trim() : undefined,
      event_date: eventDate || undefined,
    });
    setPosting(false);
    if (!res.ok) {
      toast.push("error", res.error ?? "The post could not be published.");
      return;
    }
    toast.push(
      "success",
      visibility === "class"
        ? `Published to ${course} ${classLevel} ${section}.`
        : "Published to the whole college.",
    );
    setTitle("");
    setBody("");
    setImageUrl("");
    setCustomUrl("");
    setEventDate("");
    await load();
  };

  const remove = async (post: FeedPost) => {
    if (removing) return;
    setRemoving(post.id);
    const res = await deleteFeedPost(post.id);
    setRemoving(null);
    if (!res.ok) {
      toast.push("error", res.error ?? "The post could not be removed.");
      return;
    }
    toast.push("success", "Post removed from the class feed.");
    await load();
  };

  if (loading) {
    return (
      <div className="grid min-h-[420px] place-items-center rounded-lg border border-line bg-surface">
        <div className="flex items-center gap-2 text-sm text-muted">
          <Loader2 size={16} className="animate-spin" /> Loading the class feed…
        </div>
      </div>
    );
  }

  if (failed || !data) {
    return (
      <div className="rounded-lg border border-line bg-surface p-10 text-center">
        <ImagePlus size={22} className="mx-auto text-muted" />
        <p className="mt-3 text-sm font-semibold text-ink">
          The feed is not available right now
        </p>
        <button
          onClick={() => {
            setLoading(true);
            setFailed(false);
            void load();
          }}
          className="btn btn-secondary mt-4"
        >
          <RefreshCw size={13} /> Retry
        </button>
      </div>
    );
  }

  const canPost = data.can_post;
  const items = data.items;

  return (
    <div className="flex flex-col gap-5">
      {canPost && (
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-lg border border-line bg-surface p-5">
            <p className="text-xs font-medium text-muted">Class posts</p>
            <p className="mt-1 font-display text-[1.75rem] font-semibold leading-none text-ink tabular-nums">
              {items.filter((p) => p.visibility === "class").length}
            </p>
            <p className="mt-1 text-[0.72rem] text-muted">
              Addressed to a single cohort
            </p>
          </div>
          <div className="rounded-lg border border-line bg-surface p-5">
            <p className="text-xs font-medium text-muted">Campus-wide posts</p>
            <p className="mt-1 font-display text-[1.75rem] font-semibold leading-none text-ink tabular-nums">
              {items.filter((p) => p.visibility === "college").length}
            </p>
            <p className="mt-1 text-[0.72rem] text-muted">{data.tenant_name}</p>
          </div>
          <div className="rounded-lg border border-line bg-surface p-5">
            <p className="text-xs font-medium text-muted">This month</p>
            <p className="mt-1 font-display text-[1.75rem] font-semibold leading-none text-ink tabular-nums">
              {
                items.filter((p) => {
                  const d = new Date(p.created_at);
                  const now = new Date();
                  return (
                    d.getMonth() === now.getMonth() &&
                    d.getFullYear() === now.getFullYear()
                  );
                }).length
              }
            </p>
            <p className="mt-1 text-[0.72rem] text-muted">Published by faculty</p>
          </div>
        </div>
      )}

      <div className={`grid items-start gap-5 ${canPost ? "lg:grid-cols-12" : ""}`}>
        {canPost && (
          <section className="rounded-lg border border-line bg-surface p-5 lg:col-span-7">
            <div className="flex items-start justify-between gap-3 border-b border-line pb-3">
              <div>
                <h2 className="font-display text-base font-semibold text-ink">
                  Share an event or class moment
                </h2>
                <p className="mt-0.5 text-[0.72rem] text-muted">
                  Photos are visible to the selected class. Students can view and
                  download, not post.
                </p>
              </div>
              <span className="chip chip-brand !py-0.5">Faculty</span>
            </div>

            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="sm:col-span-2">
                <span className="mb-1 block text-[0.7rem] font-medium text-ink">
                  Title
                </span>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Tech Fest 2026 - day one highlights"
                  className="input"
                />
              </label>
              <label className="sm:col-span-2">
                <span className="mb-1 block text-[0.7rem] font-medium text-ink">
                  Caption
                </span>
                <textarea
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  rows={3}
                  maxLength={4000}
                  placeholder="What happened, who should know, and what comes next."
                  className="input min-h-[84px] resize-y"
                />
              </label>

              <div className="sm:col-span-2">
                <span className="mb-1 block text-[0.7rem] font-medium text-ink">
                  Cover image
                </span>
                <div className="flex flex-wrap gap-2">
                  {PRESETS.map((preset) => (
                    <button
                      key={preset.url}
                      type="button"
                      onClick={() =>
                        setImageUrl((current) =>
                          current === preset.url ? "" : preset.url,
                        )
                      }
                      className={`h-14 w-20 overflow-hidden rounded-md border transition ${
                        imageUrl === preset.url
                          ? "border-brand ring-2 ring-brand/30"
                          : "border-line hover:border-brand/40"
                      }`}
                      aria-label={`Use ${preset.label} cover`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={preset.url}
                        alt={preset.label}
                        className="h-full w-full object-cover"
                      />
                    </button>
                  ))}
                  <label className="flex h-14 min-w-[12rem] flex-1 items-center gap-2 rounded-md border border-dashed border-line px-3">
                    <ImagePlus size={14} className="shrink-0 text-muted" />
                    <input
                      value={customUrl}
                      onChange={(e) => setCustomUrl(e.target.value)}
                      placeholder="…or paste an image URL"
                      className="w-full bg-transparent text-[0.7rem] text-ink outline-none placeholder:text-muted"
                    />
                  </label>
                </div>
              </div>

              <label>
                <span className="mb-1 block text-[0.7rem] font-medium text-ink">
                  Audience
                </span>
                <select
                  value={visibility}
                  onChange={(e) =>
                    setVisibility(e.target.value as "class" | "college")
                  }
                  className="select"
                >
                  <option value="class">One class</option>
                  <option value="college">Whole college</option>
                </select>
              </label>
              <label>
                <span className="mb-1 block text-[0.7rem] font-medium text-ink">
                  Event date <span className="text-muted">(optional)</span>
                </span>
                <input
                  type="date"
                  value={eventDate}
                  onChange={(e) => setEventDate(e.target.value)}
                  className="input"
                />
              </label>

              {visibility === "class" && (
                <>
                  <label>
                    <span className="mb-1 block text-[0.7rem] font-medium text-ink">
                      Course
                    </span>
                    <input
                      value={course}
                      onChange={(e) => setCourse(e.target.value)}
                      className="input"
                    />
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <label>
                      <span className="mb-1 block text-[0.7rem] font-medium text-ink">
                        Class
                      </span>
                      <input
                        value={classLevel}
                        onChange={(e) => setClassLevel(e.target.value)}
                        className="input"
                      />
                    </label>
                    <label>
                      <span className="mb-1 block text-[0.7rem] font-medium text-ink">
                        Section
                      </span>
                      <input
                        value={section}
                        onChange={(e) => setSection(e.target.value)}
                        className="input"
                      />
                    </label>
                  </div>
                </>
              )}
            </div>

            <button
              onClick={() => void publish()}
              disabled={posting}
              className="btn btn-primary mt-4"
            >
              {posting ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Send size={14} />
              )}
              Publish post
            </button>
          </section>
        )}

        <section
          className={
            canPost
              ? "flex flex-col gap-4 lg:col-span-5"
              : "grid gap-4 sm:grid-cols-2 xl:grid-cols-3"
          }
        >
          {items.length === 0 && (
            <div className="col-span-full rounded-lg border border-line bg-surface p-10 text-center">
              <ImagePlus size={22} className="mx-auto text-muted" />
              <p className="mt-3 text-sm font-semibold text-ink">
                No posts in this feed yet
              </p>
              <p className="mt-1 text-xs text-muted">
                Event photos and class updates will appear here.
              </p>
            </div>
          )}
          {items.map((post) => (
            <article
              key={post.id}
              className="overflow-hidden rounded-lg border border-line bg-surface"
            >
              {post.image_url && (
                <div
                  className={`w-full overflow-hidden bg-surface-2 ${
                    canPost ? "h-36" : "aspect-[3/2]"
                  }`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={post.image_url}
                    alt={post.title}
                    className="h-full w-full object-cover"
                    loading="lazy"
                  />
                </div>
              )}
              <div className="p-4">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="chip chip-brand !py-0.5">
                    <Users size={10} /> {visibilityLabel(post)}
                  </span>
                  {post.event_date && (
                    <span className="chip !py-0.5">
                      <CalendarDays size={10} /> {feedDate(post.event_date)}
                    </span>
                  )}
                </div>
                <h3 className="mt-2 font-display text-sm font-semibold leading-snug text-ink">
                  {post.title}
                </h3>
                {post.body && (
                  <p className="mt-1 text-[0.74rem] leading-relaxed text-muted">
                    {post.body}
                  </p>
                )}
                <div className="mt-3 flex items-center justify-between gap-2 border-t border-line pt-2.5">
                  <p className="text-[0.62rem] text-muted">
                    {post.author_name} · {feedDate(post.created_at)}
                  </p>
                  {post.can_delete && (
                    <button
                      onClick={() => void remove(post)}
                      disabled={removing === post.id}
                      className="btn btn-secondary !min-h-0 !px-2 !py-1 text-[0.6rem]"
                      aria-label={`Delete ${post.title}`}
                    >
                      {removing === post.id ? (
                        <Loader2 size={10} className="animate-spin" />
                      ) : (
                        <Trash2 size={10} />
                      )}
                      Delete
                    </button>
                  )}
                </div>
              </div>
            </article>
          ))}
        </section>
      </div>
    </div>
  );
}
