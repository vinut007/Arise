"use client";

import { useEffect, useId, useMemo, useState } from "react";
import {
  AlignLeft,
  ArrowDown,
  ArrowUp,
  Braces,
  Check,
  CheckSquare,
  FileText,
  Hash,
  Link2,
  ListChecks,
  Plus,
  Shuffle,
  ToggleLeft,
  Trash2,
  Type,
  X,
} from "lucide-react";
import {
  fmtMarks,
  QUESTION_TYPE_LABEL,
  type Difficulty,
  type ExamOption,
  type QuestionInput,
  type QuestionType,
} from "@/lib/app-api";

// ---------------------------------------------------------------------------
// type metadata
// ---------------------------------------------------------------------------

type IconProps = { size?: number | string; className?: string };

const TYPES: {
  type: QuestionType;
  icon: React.ComponentType<IconProps>;
  hint: string;
}[] = [
  { type: "mcq", icon: Check, hint: "One right option" },
  { type: "multiple_select", icon: CheckSquare, hint: "Several right options" },
  { type: "true_false", icon: ToggleLeft, hint: "True or false" },
  { type: "fill_blank", icon: Type, hint: "Type the missing word" },
  { type: "numerical", icon: Hash, hint: "Numeric answer" },
  { type: "matching", icon: Link2, hint: "Match two columns" },
  { type: "ordering", icon: Shuffle, hint: "Put in the right order" },
  { type: "short_answer", icon: AlignLeft, hint: "A few sentences" },
  { type: "long_answer", icon: FileText, hint: "Structured answer" },
  { type: "essay", icon: Braces, hint: "Long-form writing" },
];

const AUTO_TYPES: QuestionType[] = [
  "mcq",
  "multiple_select",
  "true_false",
  "fill_blank",
  "matching",
  "ordering",
  "numerical",
];

export const MANUAL_TYPES: QuestionType[] = [
  "short_answer",
  "long_answer",
  "essay",
];

export function isManualType(type: QuestionType): boolean {
  return MANUAL_TYPES.includes(type);
}

// ---------------------------------------------------------------------------
// helpers shared with the studio / result screens
// ---------------------------------------------------------------------------

type OptionRow = { id: string; text: string };
type PairRow = { key: string; left: string; right: string };
type OrderRow = { key: string; text: string };

let seq = 0;
function key(prefix: string): string {
  seq += 1;
  return `${prefix}-${seq}`;
}

function optionLetter(index: number): string {
  return index < 26 ? String.fromCharCode(65 + index) : `O${index + 1}`;
}

function nextOptionId(existing: string[]): string {
  for (let i = 0; i < 26; i += 1) {
    const id = String.fromCharCode(65 + i);
    if (!existing.includes(id)) return id;
  }
  return `O${existing.length + 1}`;
}

function asOptions(value: unknown): ExamOption[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const row = item as Record<string, unknown>;
      if (typeof row.id !== "string" || typeof row.text !== "string") return null;
      return { id: row.id, text: row.text };
    })
    .filter((x): x is ExamOption => x !== null);
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((x): x is string => typeof x === "string");
}

export function correctOptionIds(question: {
  config: Record<string, unknown>;
}): string[] {
  const raw = question.config.correct ?? question.config.correct_answer;
  return asStringArray(raw);
}

export function questionOptions(question: {
  qtype: QuestionType;
  config: Record<string, unknown>;
}): ExamOption[] {
  if (question.qtype === "true_false") {
    return [
      { id: "A", text: "True" },
      { id: "B", text: "False" },
    ];
  }
  return asOptions(question.config.options);
}

/** Answer key text for teacher-side review (never sent to students). */
export function correctAnswerText(question: {
  qtype: QuestionType;
  config: Record<string, unknown>;
}): string {
  const c = question.config;
  const textFor = (id: string) =>
    questionOptions(question).find((o) => o.id === id)?.text ?? id;

  switch (question.qtype) {
    case "mcq":
    case "multiple_select":
      return correctOptionIds(question).map(textFor).join(", ") || "—";
    case "true_false":
      return textFor(correctOptionIds(question)[0] ?? "") || "—";
    case "fill_blank": {
      const accepted = asStringArray(c.accepted);
      return accepted.join(" / ") || "—";
    }
    case "numerical": {
      const answer = typeof c.answer === "number" ? c.answer : Number(c.answer);
      const tolerance =
        typeof c.tolerance === "number" ? c.tolerance : Number(c.tolerance ?? 0);
      return Number.isFinite(answer)
        ? `${answer}${tolerance > 0 ? ` ± ${tolerance}` : ""}`
        : "—";
    }
    case "matching": {
      const left = asOptions(c.left);
      const right = asOptions(c.right);
      const pairs = Array.isArray(c.pairs)
        ? (c.pairs as Array<Record<string, unknown>>)
        : [];
      return (
        pairs
          .map((p) => {
            const l = left.find((x) => x.id === p.left)?.text ?? String(p.left);
            const r = right.find((x) => x.id === p.right)?.text ?? String(p.right);
            return `${l} → ${r}`;
          })
          .join("; ") || "—"
      );
    }
    case "ordering": {
      const items = asOptions(c.items);
      const order = asStringArray(c.correct);
      return (
        order
          .map((id) => items.find((x) => x.id === id)?.text ?? id)
          .join(" → ") || "—"
      );
    }
    default:
      return c.rubric ? String(c.rubric).slice(0, 240) : "Manual evaluation";
  }
}

/** Compact preview lines for a question card. */
export function questionPreview(question: QuestionInput): string {
  const c = question.config ?? {};
  switch (question.qtype) {
    case "mcq":
    case "multiple_select":
      return asOptions(c.options)
        .slice(0, 4)
        .map((o) => `${o.id}. ${o.text}`)
        .join("  ·  ");
    case "true_false":
      return "True  ·  False";
    case "fill_blank":
      return asStringArray(c.accepted).slice(0, 3).join(" / ");
    case "numerical":
      return `Answer: ${String(c.answer ?? "—")}`;
    case "matching":
      return `${asOptions(c.left).length} left ↔ ${asOptions(c.right).length} right`;
    case "ordering":
      return asOptions(c.items)
        .slice(0, 4)
        .map((o) => o.text)
        .join(" → ");
    default:
      return c.word_limit ? `${c.word_limit} words` : "Manual evaluation";
  }
}

// ---------------------------------------------------------------------------
// modal form
// ---------------------------------------------------------------------------

export default function QuestionEditor({
  initial,
  onSave,
  onClose,
}: {
  initial?: QuestionInput | null;
  onSave: (question: QuestionInput) => void;
  onClose: () => void;
}) {
  const uid = useId();
  const [qtype, setQtype] = useState<QuestionType>(initial?.qtype ?? "mcq");
  const [sectionTitle, setSectionTitle] = useState(initial?.section_title ?? "");
  const [prompt, setPrompt] = useState(initial?.prompt ?? "");
  const [marks, setMarks] = useState(String(initial?.marks ?? 1));
  const [negative, setNegative] = useState(
    String(initial?.negative_marks ?? 0),
  );
  const [difficulty, setDifficulty] = useState<Difficulty>(
    initial?.difficulty ?? "medium",
  );
  const [topic, setTopic] = useState(initial?.topic ?? "");
  const [explanation, setExplanation] = useState(initial?.explanation ?? "");

  const initialOptions = initial ? questionOptions(initial) : [];
  const [options, setOptions] = useState<OptionRow[]>(() => {
    if (initial && (initial.qtype === "mcq" || initial.qtype === "multiple_select")) {
      return initialOptions.length > 0
        ? initialOptions
        : [
            { id: "A", text: "" },
            { id: "B", text: "" },
            { id: "C", text: "" },
            { id: "D", text: "" },
          ];
    }
    return [
      { id: "A", text: "" },
      { id: "B", text: "" },
      { id: "C", text: "" },
      { id: "D", text: "" },
    ];
  });
  const [correct, setCorrect] = useState<string[]>(() =>
    initial &&
    (initial.qtype === "mcq" ||
      initial.qtype === "multiple_select" ||
      initial.qtype === "true_false")
      ? correctOptionIds(initial)
      : [],
  );

  const [accepted, setAccepted] = useState(() => {
    if (initial?.qtype === "fill_blank") {
      return asStringArray(initial.config.accepted).join("\n");
    }
    return "";
  });
  const [caseSensitive, setCaseSensitive] = useState(() =>
    Boolean(initial?.config.case_sensitive),
  );
  const [numAnswer, setNumAnswer] = useState(() =>
    initial?.qtype === "numerical" ? String(initial.config.answer ?? "") : "",
  );
  const [tolerance, setTolerance] = useState(() =>
    initial?.qtype === "numerical"
      ? String(initial.config.tolerance ?? 0)
      : "0",
  );

  const [pairs, setPairs] = useState<PairRow[]>(() => {
    if (initial?.qtype === "matching") {
      const left = asOptions(initial.config.left);
      const right = asOptions(initial.config.right);
      const rawPairs = Array.isArray(initial.config.pairs)
        ? (initial.config.pairs as Array<Record<string, unknown>>)
        : [];
      const rows = rawPairs.map((p) => ({
        key: key("pair"),
        left: left.find((x) => x.id === p.left)?.text ?? "",
        right: right.find((x) => x.id === p.right)?.text ?? "",
      }));
      if (rows.length > 0) return rows;
    }
    return [
      { key: key("pair"), left: "", right: "" },
      { key: key("pair"), left: "", right: "" },
    ];
  });

  const [orderItems, setOrderItems] = useState<OrderRow[]>(() => {
    if (initial?.qtype === "ordering") {
      const items = asOptions(initial.config.items);
      const order = asStringArray(initial.config.correct);
      const sorted = order.length
        ? order
            .map((id) => items.find((x) => x.id === id))
            .filter((x): x is ExamOption => Boolean(x))
        : items;
      if (sorted.length) {
        return sorted.map((i) => ({ key: key("order"), text: i.text }));
      }
    }
    return [
      { key: key("order"), text: "" },
      { key: key("order"), text: "" },
      { key: key("order"), text: "" },
    ];
  });

  const [wordLimit, setWordLimit] = useState(() =>
    initial?.config.word_limit ? String(initial.config.word_limit) : "",
  );
  const [rubric, setRubric] = useState(() =>
    initial?.config.rubric ? String(initial.config.rubric) : "",
  );

  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const isChoice = qtype === "mcq" || qtype === "multiple_select";
  const tfAnswer = correct[0] ?? "";

  function switchType(next: QuestionType) {
    if (next === qtype) return;
    setQtype(next);
    setError(null);
    if (next === "mcq" || next === "multiple_select") {
      if (options.length < 2) {
        setOptions([
          { id: "A", text: "" },
          { id: "B", text: "" },
          { id: "C", text: "" },
          { id: "D", text: "" },
        ]);
      }
      if (correct.length > 1) setCorrect(correct.slice(0, 1));
    }
    if (next === "true_false") {
      setCorrect((prev) => (prev[0] === "A" || prev[0] === "B" ? [prev[0]] : ["A"]));
    }
    if (next === "matching" && pairs.length < 2) {
      setPairs([
        { key: key("pair"), left: "", right: "" },
        { key: key("pair"), left: "", right: "" },
      ]);
    }
    if (next === "ordering" && orderItems.length < 2) {
      setOrderItems([
        { key: key("order"), text: "" },
        { key: key("order"), text: "" },
        { key: key("order"), text: "" },
      ]);
    }
  }

  function toggleCorrect(id: string) {
    if (qtype === "mcq" || qtype === "true_false") {
      setCorrect([id]);
      return;
    }
    setCorrect((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  function addOption() {
    setOptions((prev) => [
      ...prev,
      { id: nextOptionId(prev.map((o) => o.id)), text: "" },
    ]);
  }

  function removeOption(id: string) {
    setOptions((prev) => (prev.length <= 2 ? prev : prev.filter((o) => o.id !== id)));
    setCorrect((prev) => prev.filter((x) => x !== id));
  }

  function moveRow<T>(rows: T[], index: number, dir: -1 | 1): T[] {
    const target = index + dir;
    if (target < 0 || target >= rows.length) return rows;
    const copy = [...rows];
    [copy[index], copy[target]] = [copy[target], copy[index]];
    return copy;
  }

  function build(): { question?: QuestionInput; error?: string } {
    const marksValue = Number(marks);
    if (!prompt.trim()) return { error: "Write the question prompt." };
    if (!Number.isFinite(marksValue) || marksValue <= 0) {
      return { error: "Marks must be greater than zero." };
    }
    if (marksValue > 1000) return { error: "Marks cannot exceed 1000." };
    const negativeValue = Number(negative || 0);
    if (!Number.isFinite(negativeValue) || negativeValue < 0) {
      return { error: "Negative marks must be zero or more." };
    }
    if (negativeValue > marksValue) {
      return { error: "Negative marks cannot exceed the question marks." };
    }

    let config: Record<string, unknown> = {};

    if (qtype === "mcq" || qtype === "multiple_select") {
      const cleaned = options
        .map((o) => ({ id: o.id, text: o.text.trim() }))
        .filter((o) => o.text.length > 0);
      if (cleaned.length < 2) {
        return { error: "Add at least two options with text." };
      }
      const ids = cleaned.map((o) => o.id);
      const right = correct.filter((id) => ids.includes(id));
      if (qtype === "mcq" && right.length !== 1) {
        return { error: "Pick exactly one correct option." };
      }
      if (qtype === "multiple_select" && right.length < 1) {
        return { error: "Pick at least one correct option." };
      }
      config = { options: cleaned, correct: right };
    } else if (qtype === "true_false") {
      if (tfAnswer !== "A" && tfAnswer !== "B") {
        return { error: "Choose whether the answer is true or false." };
      }
      config = {
        options: [
          { id: "A", text: "True" },
          { id: "B", text: "False" },
        ],
        correct: [tfAnswer],
      };
    } else if (qtype === "fill_blank") {
      const answers = accepted
        .split("\n")
        .map((a) => a.trim())
        .filter(Boolean);
      if (answers.length === 0) {
        return { error: "Add at least one accepted answer." };
      }
      config = { accepted: answers, case_sensitive: caseSensitive };
    } else if (qtype === "numerical") {
      const value = Number(numAnswer);
      if (!Number.isFinite(value)) return { error: "Enter a numeric answer." };
      const tol = Number(tolerance || 0);
      if (!Number.isFinite(tol) || tol < 0) {
        return { error: "Tolerance must be zero or more." };
      }
      config = { answer: value, tolerance: tol };
    } else if (qtype === "matching") {
      const rows = pairs
        .map((p) => ({ left: p.left.trim(), right: p.right.trim() }))
        .filter((p) => p.left && p.right);
      if (rows.length < 2) {
        return { error: "Add at least two complete matching pairs." };
      }
      const left = rows.map((p, i) => ({ id: `L${i + 1}`, text: p.left }));
      const right = rows.map((p, i) => ({ id: `R${i + 1}`, text: p.right }));
      const map = rows.map((_, i) => ({
        left: `L${i + 1}`,
        right: `R${i + 1}`,
      }));
      config = { left, right, pairs: map };
    } else if (qtype === "ordering") {
      const items = orderItems
        .map((i) => i.text.trim())
        .filter(Boolean);
      if (items.length < 2) {
        return { error: "Add at least two items to order." };
      }
      config = {
        items: items.map((text, i) => ({ id: `I${i + 1}`, text })),
        correct: items.map((_, i) => `I${i + 1}`),
      };
    } else {
      const limit = Number(wordLimit || 0);
      if (wordLimit && (!Number.isFinite(limit) || limit <= 0)) {
        return { error: "Word limit must be a positive number." };
      }
      config = {
        ...(wordLimit ? { word_limit: Math.round(limit) } : {}),
        ...(rubric.trim() ? { rubric: rubric.trim() } : {}),
      };
    }

    return {
      question: {
        section_title: sectionTitle.trim() || undefined,
        qtype,
        prompt: prompt.trim(),
        marks: marksValue,
        negative_marks: negativeValue,
        difficulty,
        topic: topic.trim() || null,
        explanation: explanation.trim() || null,
        config,
      },
    };
  }

  function attemptSave() {
    const result = build();
    if (!result.question) {
      setError(result.error ?? "Check the question details.");
      return;
    }
    onSave(result.question);
  }

  const totalMarks = useMemo(() => {
    const value = Number(marks);
    return Number.isFinite(value) ? value : 0;
  }, [marks]);

  return (
    <div
      className="fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto bg-slate-950/60 p-3 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={initial ? "Edit question" : "Add question"}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative my-2 w-full max-w-3xl overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl shadow-slate-950/40 sm:my-6">
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
          <div>
            <p className="kicker">Question builder</p>
            <h3 className="mt-0.5 font-display text-lg font-extrabold tracking-tight text-ink">
              {initial ? "Edit question" : "Add a question"}
            </h3>
            <p className="mt-0.5 text-xs text-muted">
              The answer key stays on the server and never reaches students.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-8 w-8 place-items-center rounded-lg border border-line bg-surface text-muted transition hover:text-ink"
            aria-label="Close question editor"
          >
            <X size={15} />
          </button>
        </div>

        <div className="max-h-[76vh] space-y-5 overflow-y-auto px-5 py-5 scrollbar-thin sm:px-6">
          {/* type picker */}
          <div>
            <label className="label">Question type</label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
              {TYPES.map(({ type: t, icon: Icon, hint }) => {
                const selected = qtype === t;
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => switchType(t)}
                    aria-pressed={selected}
                    className={`group flex flex-col items-start gap-1 rounded-xl border px-2.5 py-2 text-left transition ${
                      selected
                        ? "border-brand bg-brand-soft shadow-sm"
                        : "border-line bg-surface hover:border-brand/40 hover:bg-surface-2/60"
                    }`}
                  >
                    <span
                      className={`grid h-6 w-6 place-items-center rounded-lg ${
                        selected
                          ? "bg-brand text-white"
                          : "bg-surface-2 text-muted group-hover:text-brand"
                      }`}
                    >
                      <Icon size={12} />
                    </span>
                    <span
                      className={`text-[0.7rem] font-bold leading-tight ${
                        selected ? "text-brand" : "text-ink"
                      }`}
                    >
                      {QUESTION_TYPE_LABEL[t]}
                    </span>
                    <span className="text-[0.58rem] leading-tight text-muted">
                      {hint}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* prompt */}
          <div>
            <label className="label" htmlFor={`${uid}-prompt`}>
              Question prompt <span className="text-danger">*</span>
            </label>
            <textarea
              id={`${uid}-prompt`}
              className="input min-h-24 resize-y"
              placeholder="Write the question exactly as students should see it…"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              maxLength={20000}
            />
            <div className="mt-1 flex items-center justify-between text-[0.65rem] text-muted">
              <span>Plain text · line breaks are preserved</span>
              <span>{prompt.length}/20,000</span>
            </div>
          </div>

          {/* generic fields */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="label" htmlFor={`${uid}-section`}>
                Section
              </label>
              <input
                id={`${uid}-section`}
                className="input"
                placeholder={isManualType(qtype) ? "Descriptive" : "Objective"}
                value={sectionTitle}
                onChange={(e) => setSectionTitle(e.target.value)}
                maxLength={150}
              />
            </div>
            <div>
              <label className="label" htmlFor={`${uid}-marks`}>
                Marks <span className="text-danger">*</span>
              </label>
              <input
                id={`${uid}-marks`}
                className="input"
                type="number"
                min={0.5}
                max={1000}
                step={0.5}
                value={marks}
                onChange={(e) => setMarks(e.target.value)}
              />
            </div>
            <div>
              <label className="label" htmlFor={`${uid}-negative`}>
                Negative marks
              </label>
              <input
                id={`${uid}-negative`}
                className="input"
                type="number"
                min={0}
                max={1000}
                step={0.25}
                value={negative}
                onChange={(e) => setNegative(e.target.value)}
              />
            </div>
            <div>
              <label className="label" htmlFor={`${uid}-difficulty`}>
                Difficulty
              </label>
              <select
                id={`${uid}-difficulty`}
                className="select w-full"
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as Difficulty)}
              >
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Hard</option>
              </select>
            </div>
          </div>

          <div>
            <label className="label" htmlFor={`${uid}-topic`}>
              Topic / outcome
            </label>
            <input
              id={`${uid}-topic`}
              className="input"
              placeholder="e.g. Thermodynamics · unit outcome 3"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              maxLength={150}
            />
          </div>

          {/* type-specific editor */}
          <div className="rounded-xl border border-line bg-surface-2/40 p-3.5 sm:p-4">
            {(qtype === "mcq" ||
              qtype === "multiple_select" ||
              qtype === "true_false") && (
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label className="label mb-0">
                    {qtype === "true_false"
                      ? "Correct answer"
                      : qtype === "mcq"
                        ? "Options · pick the correct one"
                        : "Options · pick every correct one"}
                  </label>
                  {qtype !== "true_false" && (
                    <button
                      type="button"
                      onClick={addOption}
                      className="btn btn-ghost !px-2 !py-1 !text-[0.68rem]"
                      disabled={options.length >= 20}
                    >
                      <Plus size={12} /> Add option
                    </button>
                  )}
                </div>

                {qtype === "true_false" ? (
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    {[
                      { id: "A", text: "True" },
                      { id: "B", text: "False" },
                    ].map((o) => (
                      <button
                        key={o.id}
                        type="button"
                        onClick={() => setCorrect([o.id])}
                        aria-pressed={tfAnswer === o.id}
                        className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left text-sm font-semibold transition ${
                          tfAnswer === o.id
                            ? "border-brand bg-brand-soft text-brand"
                            : "border-line bg-surface text-ink hover:border-brand/40"
                        }`}
                      >
                        <span
                          className={`grid h-4 w-4 place-items-center rounded-full border ${
                            tfAnswer === o.id
                              ? "border-brand bg-brand text-white"
                              : "border-line bg-surface"
                          }`}
                        >
                          {tfAnswer === o.id && <Check size={10} />}
                        </span>
                        {o.text}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="mt-2.5 space-y-2">
                    {options.map((o) => (
                      <div key={o.id} className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => toggleCorrect(o.id)}
                          aria-pressed={correct.includes(o.id)}
                          aria-label={`Mark option ${o.id} correct`}
                          className={`grid h-5 w-5 shrink-0 place-items-center border transition ${
                            qtype === "mcq" ? "rounded-full" : "rounded-md"
                          } ${
                            correct.includes(o.id)
                              ? "border-brand bg-brand text-white"
                              : "border-line bg-surface text-transparent hover:border-brand/50"
                          }`}
                        >
                          <Check size={11} />
                        </button>
                        <span className="w-5 shrink-0 text-[0.68rem] font-bold text-muted">
                          {o.id}
                        </span>
                        <input
                          className="input !py-1.5"
                          value={o.text}
                          placeholder={`Option ${optionLetter(options.indexOf(o))}`}
                          onChange={(e) =>
                            setOptions((prev) =>
                              prev.map((x) =>
                                x.id === o.id ? { ...x, text: e.target.value } : x,
                              ),
                            )
                          }
                        />
                        <button
                          type="button"
                          onClick={() => removeOption(o.id)}
                          disabled={options.length <= 2}
                          className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-danger/10 hover:text-danger disabled:opacity-30"
                          aria-label={`Remove option ${o.id}`}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {qtype === "fill_blank" && (
              <div className="space-y-3">
                <div>
                  <label className="label" htmlFor={`${uid}-accepted`}>
                    Accepted answers · one per line
                  </label>
                  <textarea
                    id={`${uid}-accepted`}
                    className="input min-h-20 resize-y font-mono text-xs"
                    placeholder={"Photosynthesis\nphoto synthesis"}
                    value={accepted}
                    onChange={(e) => setAccepted(e.target.value)}
                  />
                  <p className="mt-1 text-[0.65rem] text-muted">
                    Any listed spelling is accepted. Matching ignores case unless
                    the option below is on.
                  </p>
                </div>
                <label className="flex items-center gap-2 text-xs font-semibold text-ink">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-[var(--brand)]"
                    checked={caseSensitive}
                    onChange={(e) => setCaseSensitive(e.target.checked)}
                  />
                  Case-sensitive matching
                </label>
              </div>
            )}

            {qtype === "numerical" && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="label" htmlFor={`${uid}-num`}>
                    Correct number
                  </label>
                  <input
                    id={`${uid}-num`}
                    className="input"
                    type="number"
                    step="any"
                    value={numAnswer}
                    onChange={(e) => setNumAnswer(e.target.value)}
                    placeholder="9.81"
                  />
                </div>
                <div>
                  <label className="label" htmlFor={`${uid}-tol`}>
                    Accepted tolerance (±)
                  </label>
                  <input
                    id={`${uid}-tol`}
                    className="input"
                    type="number"
                    min={0}
                    step="any"
                    value={tolerance}
                    onChange={(e) => setTolerance(e.target.value)}
                  />
                </div>
              </div>
            )}

            {qtype === "matching" && (
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label className="label mb-0">
                    Matching pairs · left → right
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setPairs((prev) => [
                        ...prev,
                        { key: key("pair"), left: "", right: "" },
                      ])
                    }
                    className="btn btn-ghost !px-2 !py-1 !text-[0.68rem]"
                  >
                    <Plus size={12} /> Add pair
                  </button>
                </div>
                <div className="mt-2.5 space-y-2">
                  {pairs.map((p, index) => (
                    <div key={p.key} className="flex items-center gap-2">
                      <span className="w-5 shrink-0 text-[0.68rem] font-bold text-muted">
                        {index + 1}
                      </span>
                      <input
                        className="input !py-1.5"
                        value={p.left}
                        placeholder="Left item"
                        onChange={(e) =>
                          setPairs((prev) =>
                            prev.map((x) =>
                              x.key === p.key ? { ...x, left: e.target.value } : x,
                            ),
                          )
                        }
                      />
                      <Link2 size={13} className="shrink-0 text-muted" />
                      <input
                        className="input !py-1.5"
                        value={p.right}
                        placeholder="Right match"
                        onChange={(e) =>
                          setPairs((prev) =>
                            prev.map((x) =>
                              x.key === p.key ? { ...x, right: e.target.value } : x,
                            ),
                          )
                        }
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setPairs((prev) =>
                            prev.length <= 2
                              ? prev
                              : prev.filter((x) => x.key !== p.key),
                          )
                        }
                        disabled={pairs.length <= 2}
                        className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-danger/10 hover:text-danger disabled:opacity-30"
                        aria-label="Remove pair"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>
                <p className="mt-1.5 text-[0.65rem] text-muted">
                  Students see the left and right columns shuffled and must match
                  each pair. Partial credit is not applied to matching.
                </p>
              </div>
            )}

            {qtype === "ordering" && (
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label className="label mb-0">
                    Items in the correct order
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setOrderItems((prev) => [
                        ...prev,
                        { key: key("order"), text: "" },
                      ])
                    }
                    className="btn btn-ghost !px-2 !py-1 !text-[0.68rem]"
                  >
                    <Plus size={12} /> Add item
                  </button>
                </div>
                <div className="mt-2.5 space-y-2">
                  {orderItems.map((item, index) => (
                    <div key={item.key} className="flex items-center gap-2">
                      <span className="w-5 shrink-0 text-[0.68rem] font-bold text-muted">
                        {index + 1}
                      </span>
                      <input
                        className="input !py-1.5"
                        value={item.text}
                        placeholder={`Step ${index + 1}`}
                        onChange={(e) =>
                          setOrderItems((prev) =>
                            prev.map((x) =>
                              x.key === item.key
                                ? { ...x, text: e.target.value }
                                : x,
                            ),
                          )
                        }
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setOrderItems((prev) => moveRow(prev, index, -1))
                        }
                        disabled={index === 0}
                        className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-surface hover:text-ink disabled:opacity-30"
                        aria-label="Move item up"
                      >
                        <ArrowUp size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setOrderItems((prev) => moveRow(prev, index, 1))
                        }
                        disabled={index === orderItems.length - 1}
                        className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-surface hover:text-ink disabled:opacity-30"
                        aria-label="Move item down"
                      >
                        <ArrowDown size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setOrderItems((prev) =>
                            prev.length <= 2
                              ? prev
                              : prev.filter((x) => x.key !== item.key),
                          )
                        }
                        disabled={orderItems.length <= 2}
                        className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-danger/10 hover:text-danger disabled:opacity-30"
                        aria-label="Remove item"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>
                <p className="mt-1.5 text-[0.65rem] text-muted">
                  Students receive the items shuffled and sequence them with
                  accessible move controls.
                </p>
              </div>
            )}

            {isManualType(qtype) && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="label" htmlFor={`${uid}-word-limit`}>
                    Suggested word limit
                  </label>
                  <input
                    id={`${uid}-word-limit`}
                    className="input"
                    type="number"
                    min={1}
                    max={5000}
                    value={wordLimit}
                    placeholder="e.g. 150"
                    onChange={(e) => setWordLimit(e.target.value)}
                  />
                </div>
                <div className="sm:row-span-2">
                  <label className="label" htmlFor={`${uid}-rubric`}>
                    Marking rubric · private
                  </label>
                  <textarea
                    id={`${uid}-rubric`}
                    className="input min-h-24 resize-y"
                    placeholder="Award 2 marks for the definition, 2 for the example…"
                    value={rubric}
                    onChange={(e) => setRubric(e.target.value)}
                  />
                  <p className="mt-1 text-[0.65rem] text-muted">
                    Only teachers and evaluators see this rubric.
                  </p>
                </div>
              </div>
            )}
          </div>

          <div>
            <label className="label" htmlFor={`${uid}-explanation`}>
              Explanation shown after results{" "}
              <span className="font-normal text-muted">· optional</span>
            </label>
            <textarea
              id={`${uid}-explanation`}
              className="input min-h-16 resize-y"
              placeholder="Why the answer is correct — released with the result if enabled."
              value={explanation}
              onChange={(e) => setExplanation(e.target.value)}
            />
          </div>
        </div>

        <div className="border-t border-line bg-surface px-5 py-3.5 sm:px-6">
          {error && (
            <p className="mb-2 rounded-lg bg-danger/10 px-3 py-2 text-xs font-semibold text-danger">
              {error}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="chip">
              {QUESTION_TYPE_LABEL[qtype]} · {fmtMarks(totalMarks)} mark
              {totalMarks === 1 ? "" : "s"}
            </span>
            <div className="flex items-center gap-2">
              <button type="button" onClick={onClose} className="btn btn-secondary">
                Cancel
              </button>
              <button type="button" onClick={attemptSave} className="btn btn-primary">
                <Check size={14} />
                {initial ? "Save question" : "Add question"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
