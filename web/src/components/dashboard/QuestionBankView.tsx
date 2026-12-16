"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Download,
  Layers,
  Loader2,
  Search,
} from "lucide-react";
import {
  appGet,
  fmtMarks,
  QUESTION_TYPE_LABEL,
  type Difficulty,
  type ExamDetail,
  type ExamListItem,
  type ExamQuestion,
  type QuestionType,
} from "@/lib/app-api";
import { useToast } from "@/components/dashboard/Toast";

type BankQuestion = ExamQuestion & {
  exam_title: string;
  subject: string;
  tenant_name: string;
};

const ALL_TYPES = Object.keys(QUESTION_TYPE_LABEL) as QuestionType[];

export default function QuestionBankView() {
  const toast = useToast();
  const [exams, setExams] = useState<ExamListItem[]>([]);
  const [bank, setBank] = useState<BankQuestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [difficultyFilter, setDifficultyFilter] = useState<string>("all");
  const [examFilter, setExamFilter] = useState<string>("all");

  useEffect(() => {
    let alive = true;
    (async () => {
      const list = await appGet<{ items: ExamListItem[] }>("/api/v1/exams");
      const items = list?.items ?? [];
      if (!alive) return;
      setExams(items);
      const settled = await Promise.allSettled(
        items.map((e) => appGet<ExamDetail>(`/api/v1/exams/${e.id}`)),
      );
      if (!alive) return;
      const flat: BankQuestion[] = [];
      settled.forEach((res, i) => {
        if (res.status !== "fulfilled" || !res.value) return;
        const exam = items[i];
        for (const q of res.value.questions) {
          flat.push({
            ...q,
            exam_title: exam.title,
            subject: exam.subject,
            tenant_name: exam.tenant_name,
          });
        }
      });
      setBank(flat);
      setLoading(false);
    })();
    return () => {
      alive = false;
    };
  }, []);

  const typeCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const q of bank) map.set(q.qtype, (map.get(q.qtype) ?? 0) + 1);
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [bank]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return bank.filter((q) => {
      if (typeFilter !== "all" && q.qtype !== typeFilter) return false;
      if (difficultyFilter !== "all" && q.difficulty !== difficultyFilter) return false;
      if (examFilter !== "all" && q.exam_title !== examFilter) return false;
      if (!needle) return true;
      return (
        q.prompt.toLowerCase().includes(needle) ||
        (q.topic ?? "").toLowerCase().includes(needle) ||
        q.exam_title.toLowerCase().includes(needle) ||
        q.subject.toLowerCase().includes(needle)
      );
    });
  }, [bank, query, typeFilter, difficultyFilter, examFilter]);

  function exportJson() {
    const payload = {
      questions: filtered.map((q) => ({
        section_title: q.section_title,
        qtype: q.qtype,
        prompt: q.prompt,
        marks: q.marks,
        negative_marks: q.negative_marks,
        difficulty: q.difficulty,
        topic: q.topic,
        explanation: q.explanation,
        config: q.config,
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "edupro-question-bank.json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast.push("success", `Exported ${filtered.length} questions as JSON.`);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="kicker">Examinations</p>
          <h2 className="mt-1 font-display text-xl font-extrabold tracking-tight text-ink">
            Question bank
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            Every question across your papers in one searchable library. Answer
            keys stay on the server — exports include the master format teachers
            use for imports.
          </p>
        </div>
        <button
          onClick={exportJson}
          disabled={filtered.length === 0}
          className="btn btn-secondary"
        >
          <Download size={14} /> Export JSON ({filtered.length})
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <span className="chip chip-brand">{bank.length} questions</span>
        <span className="chip">{exams.length} papers</span>
        {typeCounts.slice(0, 5).map(([type, n]) => (
          <span key={type} className="chip">
            {QUESTION_TYPE_LABEL[type as QuestionType] ?? type}: {n}
          </span>
        ))}
      </div>

      <div className="panel flex flex-col gap-2 p-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search
            size={14}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
          />
          <input
            className="input !py-1.5 !pl-8"
            placeholder="Search prompt, topic, subject…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search question bank"
          />
        </div>
        <select
          className="select sm:w-44"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          aria-label="Filter by question type"
        >
          <option value="all">All types</option>
          {ALL_TYPES.map((t) => (
            <option key={t} value={t}>
              {QUESTION_TYPE_LABEL[t]}
            </option>
          ))}
        </select>
        <select
          className="select sm:w-40"
          value={difficultyFilter}
          onChange={(e) => setDifficultyFilter(e.target.value)}
          aria-label="Filter by difficulty"
        >
          <option value="all">All levels</option>
          <option value="easy">Easy</option>
          <option value="medium">Medium</option>
          <option value="hard">Hard</option>
        </select>
        <select
          className="select sm:w-52"
          value={examFilter}
          onChange={(e) => setExamFilter(e.target.value)}
          aria-label="Filter by exam"
        >
          <option value="all">All papers</option>
          {exams.map((e) => (
            <option key={e.id} value={e.title}>
              {e.title}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <div className="space-y-2.5">
          {[0, 1, 2].map((i) => (
            <div key={i} className="panel h-24 animate-pulse p-4">
              <div className="h-3 w-20 rounded bg-surface-2" />
              <div className="mt-2 h-4 w-2/3 rounded bg-surface-2" />
              <div className="mt-3 h-3 w-1/3 rounded bg-surface-2" />
            </div>
          ))}
        </div>
      ) : bank.length === 0 ? (
        <div className="panel px-6 py-14 text-center">
          <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-brand-soft text-brand">
            <Layers size={22} />
          </span>
          <h3 className="mt-3 font-display text-base font-extrabold text-ink">
            No questions yet
          </h3>
          <p className="mx-auto mt-1 max-w-sm text-sm leading-relaxed text-muted">
            Questions you add in the Exam Studio appear here automatically,
            organised by paper, type and difficulty.
          </p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="panel flex items-center gap-2.5 px-4 py-6 text-sm text-muted">
          <AlertTriangle size={16} className="shrink-0 text-warning" />
          No questions match the current filters. Try clearing the search.
        </div>
      ) : (
        <ul className="space-y-2.5">
          {filtered.slice(0, 200).map((q) => (
            <li key={q.id} className="panel p-3.5 transition hover:border-brand/30">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="chip chip-brand !py-0 !text-[0.58rem]">
                  {QUESTION_TYPE_LABEL[q.qtype] ?? q.qtype}
                </span>
                <span className="chip !py-0 !text-[0.58rem]">
                  {fmtMarks(q.marks)} mark{q.marks === 1 ? "" : "s"}
                </span>
                <span
                  className={`chip !py-0 !text-[0.58rem] capitalize ${
                    q.difficulty === "hard"
                      ? "chip-danger"
                      : q.difficulty === "easy"
                        ? "chip-success"
                        : ""
                  }`}
                >
                  {(q.difficulty as Difficulty) ?? "medium"}
                </span>
                {q.topic && <span className="chip !py-0 !text-[0.58rem]">{q.topic}</span>}
                <span className="ml-auto hidden text-[0.6rem] text-muted md:inline">
                  {q.section_title}
                </span>
              </div>
              <p className="mt-2 line-clamp-2 text-sm font-semibold leading-snug text-ink">
                {q.prompt}
              </p>
              <p className="mt-1 truncate text-[0.64rem] text-muted">
                {q.exam_title} · {q.subject}
                {q.tenant_name ? ` · ${q.tenant_name}` : ""}
              </p>
            </li>
          ))}
        </ul>
      )}

      {filtered.length > 200 && (
        <p className="flex items-center justify-center gap-1.5 text-[0.64rem] text-muted">
          <Loader2 size={11} /> Showing first 200 — export JSON for the full set.
        </p>
      )}
    </div>
  );
}
