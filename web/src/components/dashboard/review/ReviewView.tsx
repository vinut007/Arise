"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
} from "lucide-react";
import {
  answerToText,
  QUESTION_TYPE_LABEL,
  type QuestionType,
} from "@/lib/app-api";
import { useToast } from "@/components/dashboard/Toast";
import { correctAnswerText } from "@/components/dashboard/exam/QuestionEditor";
import {
  addCard,
  gradeCard,
  loadCards,
  loadMistakes,
  masterCard,
  type CardDeck,
  type Flashcard,
  type Mistake,
  type MistakeList,
} from "@/lib/features/review";

function answerText(qtype: string, answer: unknown, config: unknown): string {
  const cfg = (config ?? {}) as Record<string, unknown>;
  return answerToText(qtype as QuestionType, answer, {
    options: (cfg.options as never) ?? undefined,
    items: (cfg.items as never) ?? undefined,
    config: cfg as never,
  });
}

function keyText(m: Mistake): string {
  if (!m.config) return "";
  try {
    return correctAnswerText({
      qtype: m.qtype as QuestionType,
      config: m.config as Record<string, unknown>,
    });
  } catch {
    return "";
  }
}

function timeAgo(iso: string | null): string {
  if (!iso) return "";
  const secs = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (secs < 3600) return `${Math.max(1, Math.floor(secs / 60))}m ago`;
  if (secs < 86400) return `${Math.floor(secs / 3600)}h ago`;
  const days = Math.floor(secs / 86400);
  return `${days}d ago`;
}

export default function ReviewView() {
  const toast = useToast();
  const [mistakes, setMistakes] = useState<MistakeList | null>(null);
  const [deck, setDeck] = useState<CardDeck | null>(null);
  const [failed, setFailed] = useState(false);
  const [subject, setSubject] = useState("");
  const [topic, setTopic] = useState("");
  const [query, setQuery] = useState("");
  const [dueOnly, setDueOnly] = useState(false);
  const [cardIndex, setCardIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [grading, setGrading] = useState(false);
  const [focusing, setFocusing] = useState(false);

  const loadMistakeData = useCallback(async () => {
    const data = await loadMistakes(subject || undefined, topic || undefined);
    if (data) {
      setMistakes(data);
      setFailed(false);
    } else {
      setFailed(true);
    }
  }, [subject, topic]);

  const loadDeckData = useCallback(async () => {
    const data = await loadCards(dueOnly);
    if (data) {
      setDeck(data);
      setFailed(false);
      setCardIndex(0);
      setFlipped(false);
    } else {
      setFailed(true);
    }
  }, [dueOnly]);

  useEffect(() => {
    const __t = window.setTimeout(() => void loadMistakeData(), 0);
    return () => window.clearTimeout(__t);
  }, [loadMistakeData]);

  useEffect(() => {
    const __t = window.setTimeout(() => void loadDeckData(), 0);
    return () => window.clearTimeout(__t);
  }, [loadDeckData]);

  // Keyboard: space flips, 1–4 grades the open card.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      if (e.key === " ") {
        e.preventDefault();
        setFlipped((v) => !v);
      }
      if (flipped && ["1", "2", "3", "4"].includes(e.key)) {
        e.preventDefault();
        const qualities: Record<string, number> = { "1": 1, "2": 2, "3": 3, "4": 5 };
        void grade(qualities[e.key]);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flipped, cardIndex, deck]);

  async function resolve(m: Mistake) {
    const res = await masterCard(m.question_id);
    if (!res.ok) {
      toast.push("error", res.error ?? "Could not update this card.");
      return;
    }
    toast.push("success", "Marked as mastered.");
    setMistakes((prev) =>
      prev
        ? {
            ...prev,
            items: prev.items.filter((i) => i.question_id !== m.question_id),
            total: prev.total - 1,
          }
        : prev,
    );
    setDeck((prev) =>
      prev
        ? {
            ...prev,
            cards: prev.cards.filter((c) => c.question_id !== m.question_id),
            total_count: Math.max(0, prev.total_count - 1),
          }
        : prev,
    );
  }

  async function masterCurrent() {
    const card = deck?.cards[cardIndex];
    if (!card) return;
    await resolve({
      question_id: card.question_id,
      prompt: card.prompt,
      qtype: card.qtype,
      subject: card.subject,
      topic: card.topic ?? null,
      difficulty: null,
      config: card.config,
      your_answer: card.your_answer,
      attempted_at: null,
      exam_title: card.exam_title,
      marks: 0,
      awarded_marks: null,
      explanation: null,
      mastered: false,
    } as unknown as Mistake);
  }

  async function revise(m: Mistake) {
    const res = await addCard(m.question_id);
    if (!res.ok) {
      toast.push("error", res.error ?? "Could not add this card.");
      return;
    }
    await loadDeckData();
    toast.push("success", "Added to your flashcard deck.");
  }

  async function selectMistake(m: Mistake) {
    const idx = deck?.cards.findIndex((c) => c.question_id === m.question_id) ?? -1;
    if (idx >= 0) {
      setCardIndex(idx);
      setFlipped(false);
      return;
    }
    await revise(m);
  }

  async function grade(quality: number) {
    const card = deck?.cards[cardIndex];
    if (!card || grading) return;
    setGrading(true);
    const res = await gradeCard(card.question_id, quality);
    setGrading(false);
    if (!res.ok) {
      toast.push("error", res.error ?? "Could not save this grade.");
      return;
    }
    setFlipped(false);
    setDeck((prev) => {
      if (!prev) return prev;
      const remaining = prev.cards.filter((_, i) => i !== cardIndex);
      return {
        ...prev,
        cards: remaining,
        due_count: Math.max(0, prev.due_count - 1),
        learned_count: prev.learned_count + (quality >= 4 ? 1 : 0),
      };
    });
    setCardIndex((i) => Math.min(i, Math.max(0, (deck?.cards.length ?? 1) - 2)));
  }

  async function focusWeakest() {
    if (!mistakes || !mistakes.items.length) return;
    setFocusing(true);
    const weakest =
      mistakes.items.find((m) => (m.topic ?? "General") === stats.weakest) ??
      mistakes.items[0];
    const idx = deck?.cards.findIndex((c) => c.question_id === weakest.question_id) ?? -1;
    if (idx >= 0) {
      setCardIndex(idx);
      setFlipped(false);
    } else {
      const res = await addCard(weakest.question_id);
      if (!res.ok) {
        toast.push("error", res.error ?? "Could not start this session.");
        setFocusing(false);
        return;
      }
      await loadDeckData();
      toast.push("success", `Focused on ${stats.weakest}.`);
    }
    setFocusing(false);
  }

  const stats = useMemo(() => {
    const items = mistakes?.items ?? [];
    const byTopic = new Map<string, number>();
    for (const i of items) {
      const t = i.topic ?? "General";
      byTopic.set(t, (byTopic.get(t) ?? 0) + 1);
    }
    let weakest = "—";
    let worst = 0;
    for (const [t, n] of byTopic) {
      if (n > worst) {
        worst = n;
        weakest = t;
      }
    }
    const exams = new Set(items.map((i) => i.exam_title).filter(Boolean));
    return { total: items.length, examCount: exams.size, weakest, weakestCount: worst };
  }, [mistakes]);

  const card: Flashcard | undefined = deck?.cards[cardIndex];

  const filtered = useMemo(() => {
    const list = mistakes?.items ?? [];
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (m) =>
        m.prompt.toLowerCase().includes(q) ||
        (m.topic ?? "").toLowerCase().includes(q) ||
        m.subject.toLowerCase().includes(q),
    );
  }, [mistakes, query]);

  if (failed && !mistakes && !deck) {
    return (
      <div className="panel flex flex-col items-center gap-3 p-14">
        <RefreshCw size={22} className="text-warning" />
        <p className="text-sm font-semibold text-ink">Your revision data could not load</p>
        <button
          onClick={() => {
            void loadMistakeData();
            void loadDeckData();
          }}
          className="btn btn-secondary"
        >
          Try again
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* ------------------------- summary metrics ------------------------ */}
      <section aria-label="Mistake summary" className="grid items-stretch gap-4 md:grid-cols-4">
        <div className="flex h-full flex-col justify-between gap-1 rounded-lg border border-line bg-surface p-5">
          <span className="text-xs font-medium text-muted">Needs revision</span>
          <span className="font-display text-[2rem] font-semibold tabular-nums leading-none text-ink">
            {mistakes ? stats.total : "—"}
          </span>
          <span className="text-[0.72rem] text-muted">
            From {mistakes ? stats.examCount : "—"} released paper
            {stats.examCount === 1 ? "" : "s"}
          </span>
        </div>

        <div className="flex h-full flex-col justify-between gap-1 rounded-lg border border-line bg-surface p-5">
          <span className="text-xs font-medium text-muted">Mastered</span>
          <span className="font-display text-[2rem] font-semibold tabular-nums leading-none text-success">
            {deck ? deck.learned_count : "—"}
          </span>
          <span className="text-[0.72rem] text-muted">Answered right on retry</span>
        </div>

        <div className="flex h-full flex-col justify-between gap-1 rounded-lg border border-line bg-surface p-5">
          <span className="text-xs font-medium text-muted">Weakest topic</span>
          <span className="truncate text-[1.05rem] font-semibold text-ink">{stats.weakest}</span>
          <span className="text-[0.72rem] font-medium text-warning">
            {stats.weakestCount > 0
              ? `${stats.weakestCount} missed question${stats.weakestCount === 1 ? "" : "s"}`
              : "Nothing missed yet"}
          </span>
        </div>

        <div className="flex h-full flex-col justify-between gap-3 rounded-lg bg-brand p-5 text-white dark:bg-[#24305c] dark:text-[#dce1ff]">
          <div className="flex flex-col gap-1">
            <span className="text-xs font-medium opacity-90">Finals warm-up</span>
            <span className="text-[1.05rem] font-semibold leading-snug">
              Re-test my weak topics
            </span>
          </div>
          <button
            onClick={() => void focusWeakest()}
            disabled={focusing || stats.total === 0}
            className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded bg-white px-3 py-2 text-[0.8rem] font-semibold text-brand-strong transition hover:bg-[#f4f3fa] disabled:opacity-50 dark:bg-[#121318] dark:text-[#dce1ff]"
          >
            {focusing && <Loader2 size={13} className="animate-spin" />}
            Practise {stats.weakest === "—" ? "weak topics" : stats.weakest}
          </button>
        </div>
      </section>

      {/* ---------------------- flashcard + mistake list ------------------- */}
      <div className="grid items-start gap-6 lg:grid-cols-12">
        {/* left: interactive revision card */}
        <section
          aria-label="Interactive revision flashcard"
          className="flex flex-col gap-4 rounded-lg border border-line bg-surface p-5 lg:col-span-7 md:p-6"
        >
          {!deck ? (
            <div className="space-y-3">
              <div className="skeleton h-6 w-2/3" />
              <div className="skeleton h-28 w-full" />
              <div className="skeleton h-20 w-full" />
            </div>
          ) : !card ? (
            <div className="py-14 text-center">
              <span className="mx-auto grid h-12 w-12 place-items-center rounded-lg bg-surface-2 text-muted">
                <Sparkles size={22} />
              </span>
              <p className="mt-3 text-sm font-semibold text-ink">
                {dueOnly ? "No cards due — great job!" : "Your deck is empty"}
              </p>
              <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-muted">
                {dueOnly
                  ? "Come back later, or turn off “Due only” to rehearse ahead of schedule."
                  : "Pick a mistake from the list to add it as a flashcard."}
              </p>
              {dueOnly && (
                <button
                  onClick={() => setDueOnly(false)}
                  className="btn btn-secondary mt-3"
                >
                  Show all cards
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[0.7rem] font-semibold text-brand">
                    {card.subject}
                  </span>
                  <span className="truncate font-mono text-[0.7rem] text-muted">
                    {card.exam_title}
                  </span>
                </div>
                <span className="font-mono text-[0.7rem] tabular-nums text-muted">
                  Card {cardIndex + 1} / {deck.cards.length}
                </span>
              </div>

              <div className="flex flex-col gap-3">
                <h2 className="text-[1.05rem] font-semibold leading-relaxed text-ink">
                  {card.prompt}
                </h2>

                <div className="flex flex-wrap items-center justify-between gap-2 rounded bg-danger/10 px-3 py-2 text-danger">
                  <span className="text-[0.72rem] font-semibold">Your answer</span>
                  <span className="text-[0.78rem]">
                    {answerText(card.qtype, card.your_answer, card.config) || "—"}
                  </span>
                </div>
              </div>

              {flipped ? (
                <div className="flex flex-col gap-3 rounded-lg border border-line bg-surface-2/60 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[0.8rem] font-semibold text-success">
                      <span className="text-muted">Correct answer: </span>
                      {card.config
                        ? correctAnswerText({
                            qtype: card.qtype as QuestionType,
                            config: card.config as Record<string, unknown>,
                          })
                        : card.correct_answer != null
                          ? String(card.correct_answer)
                          : "Not released"}
                    </span>
                    <span className="rounded-full bg-success/15 px-2 py-0.5 text-[0.68rem] font-semibold text-success">
                      {QUESTION_TYPE_LABEL[card.qtype as QuestionType] ?? card.qtype}
                    </span>
                  </div>
                  <p className="text-[0.8rem] leading-relaxed text-ink">
                    {card.topic
                      ? `Topic: ${card.topic}. Review the reasoning behind your original answer before grading yourself.`
                      : "Review the reasoning behind your original answer before grading yourself."}
                  </p>
                </div>
              ) : (
                <button
                  onClick={() => setFlipped(true)}
                  className="flex flex-col items-start gap-1 rounded-lg border border-dashed border-line bg-surface-2/30 p-4 text-left transition hover:border-brand/40"
                >
                  <span className="text-[0.8rem] font-semibold text-ink">
                    Answer hidden
                  </span>
                  <span className="text-[0.72rem] text-muted">
                    Press <kbd className="rounded border border-line bg-surface px-1 font-mono text-[0.62rem]">Space</kbd> or click Show Answer to check yourself.
                  </span>
                </button>
              )}

              {/* spaced-repetition grading */}
              <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
                <span className="text-[0.7rem] font-medium text-muted">Rate recall</span>
                {(
                  [
                    ["Again", 1, "1", "text-danger"],
                    ["Hard", 2, "2", "text-warning"],
                    ["Good", 3, "3", "text-brand"],
                    ["Easy", 5, "4", "text-success"],
                  ] as const
                ).map(([label, quality, key, tone]) => (
                  <button
                    key={label}
                    onClick={() => void grade(quality)}
                    disabled={!flipped || grading}
                    className={`inline-flex min-h-8 items-center gap-1 rounded border border-line bg-surface px-2.5 text-[0.72rem] font-semibold transition hover:bg-surface-2 disabled:opacity-40 ${tone}`}
                  >
                    {grading ? <Loader2 size={11} className="animate-spin" /> : null}
                    {label}
                    <kbd className="font-mono text-[0.58rem] opacity-50">{key}</kbd>
                  </button>
                ))}
                <label className="ml-auto flex cursor-pointer items-center gap-1.5 text-[0.7rem] font-medium text-muted">
                  <input
                    type="checkbox"
                    checked={dueOnly}
                    onChange={(e) => setDueOnly(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-line accent-[#243C83]"
                  />
                  Due only
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => {
                      setFlipped(false);
                      setCardIndex((i) => Math.max(0, i - 1));
                    }}
                    disabled={cardIndex === 0}
                    className="btn btn-secondary min-h-9 !px-2.5 !text-[0.72rem]"
                  >
                    <ArrowLeft size={12} /> Previous
                  </button>
                  <button
                    onClick={() => setFlipped((v) => !v)}
                    className="btn btn-secondary min-h-9 !px-2.5 !text-[0.72rem]"
                  >
                    {flipped ? <EyeOff size={12} /> : <Eye size={12} />}
                    {flipped ? "Hide Answer" : "Show Answer"}
                  </button>
                  <button
                    onClick={() => {
                      setFlipped(false);
                      setCardIndex((i) => Math.min(deck.cards.length - 1, i + 1));
                    }}
                    disabled={cardIndex >= deck.cards.length - 1}
                    className="btn btn-secondary min-h-9 !px-2.5 !text-[0.72rem]"
                  >
                    Next Card <ArrowRight size={12} />
                  </button>
                </div>

                <button onClick={() => void masterCurrent()} className="btn btn-primary min-h-9">
                  Mark as Mastered
                </button>
              </div>
            </>
          )}
        </section>

        {/* right: collected mistakes */}
        <section
          aria-label="Collected mistakes list"
          className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-5 lg:col-span-5"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[1.05rem] font-semibold text-ink">Collected Mistakes</h2>
            <select
              className="select !w-auto !py-1 !text-[0.7rem]"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              aria-label="Filter mistakes by subject"
            >
              <option value="">All subjects</option>
              {(mistakes?.subjects ?? []).map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div className="relative flex items-center">
            <Search
              size={14}
              className="pointer-events-none absolute left-3 text-muted"
              aria-hidden
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search missed questions…"
              aria-label="Search missed questions"
              className="input !py-2 !pl-9"
            />
          </div>

          <div className="flex items-center gap-2">
            <select
              className="select !w-auto !py-1 !text-[0.68rem]"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              aria-label="Filter mistakes by topic"
            >
              <option value="">All topics</option>
              {(mistakes?.topics ?? []).map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <span className="text-[0.68rem] text-muted">
              {mistakes ? `${filtered.length} of ${mistakes.total}` : "Loading…"}
            </span>
          </div>

          {!mistakes ? (
            <div className="space-y-2">
              <div className="skeleton h-16 w-full rounded" />
              <div className="skeleton h-16 w-full rounded" />
              <div className="skeleton h-16 w-full rounded" />
            </div>
          ) : filtered.length === 0 ? (
            <div className="px-2 py-10 text-center">
              <span className="mx-auto grid h-11 w-11 place-items-center rounded-lg bg-surface-2 text-muted">
                <CheckCircle2 size={20} />
              </span>
              <p className="mt-2 text-sm font-semibold text-ink">
                {subject || topic || query ? "Nothing matches these filters" : "No mistakes yet"}
              </p>
              <p className="mt-0.5 text-[0.72rem] leading-relaxed text-muted">
                {subject || topic || query
                  ? "Try clearing the filters."
                  : "Once results are released, missed questions land here."}
              </p>
            </div>
          ) : (
            <div className="flex max-h-[30rem] flex-col gap-2 overflow-y-auto pr-1 scrollbar-thin">
              {filtered.map((m) => {
                const active = card?.question_id === m.question_id;
                return (
                  <button
                    key={m.question_id}
                    onClick={() => void selectMistake(m)}
                    className={`flex flex-col gap-1 rounded border p-3 text-left transition ${
                      active
                        ? "border-brand bg-brand/[0.06]"
                        : "border-line bg-surface-2/40 hover:bg-surface-2"
                    }`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span
                        className={`truncate text-[0.7rem] font-semibold ${
                          active ? "text-brand" : "text-muted"
                        }`}
                      >
                        {m.subject} · {m.exam_title}
                      </span>
                      <span className="shrink-0 font-mono text-[0.62rem] text-muted">
                        {timeAgo(m.attempted_at)}
                      </span>
                    </span>
                    <span className="line-clamp-2 text-[0.78rem] leading-snug text-ink">
                      {m.prompt}
                    </span>
                    {m.topic && (
                      <span className="text-[0.64rem] text-muted">{m.topic}</span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
