import { appGet, appPost } from "@/lib/app-api";

/** Mistake book + Leitner flashcards. */

export type Mistake = {
  question_id: string;
  exam_title: string;
  subject: string;
  topic: string | null;
  difficulty: string | null;
  qtype: string;
  prompt: string;
  marks: number;
  awarded_marks: number | null;
  your_answer: unknown;
  correct_answer: unknown;
  explanation: unknown;
  config: unknown;
  attempted_at: string | null;
  mastered: boolean;
};

export type MistakeList = {
  items: Mistake[];
  subjects: string[];
  topics: string[];
  total: number;
};

export type Flashcard = {
  question_id: string;
  box_number: number;
  next_due_at: string;
  last_reviewed_at: string | null;
  qtype: string;
  prompt: string;
  marks: number;
  topic: string | null;
  difficulty: string | null;
  exam_title: string;
  subject: string;
  your_answer: unknown;
  correct_answer: unknown;
  config: unknown;
  awarded_marks: number | null;
};

export type CardDeck = {
  cards: Flashcard[];
  due_count: number;
  total_count: number;
  learned_count: number;
  server_now: string;
};

export function loadMistakes(subject?: string, topic?: string): Promise<MistakeList | null> {
  const params = new URLSearchParams();
  if (subject) params.set("subject", subject);
  if (topic) params.set("topic", topic);
  const qs = params.toString();
  return appGet<MistakeList>(`/api/v1/review/mistakes${qs ? `?${qs}` : ""}`);
}

export function loadCards(due: boolean): Promise<CardDeck | null> {
  return appGet<CardDeck>(`/api/v1/review/flashcards?due=${due}`);
}

export function addCard(questionId: string) {
  return appPost<{ ok: boolean }>(`/api/v1/review/flashcards/${questionId}/add`);
}

export function gradeCard(questionId: string, quality: number) {
  return appPost<{ box: number; due_count: number; next_due_days: number }>(
    `/api/v1/review/flashcards/${questionId}/grade`,
    { quality },
  );
}

export function masterCard(questionId: string) {
  return appPost<{ ok: boolean; mastered: boolean }>(
    `/api/v1/review/flashcards/${questionId}/master`,
  );
}

export function unmasterCard(questionId: string) {
  return appPost<{ ok: boolean; mastered: boolean }>(
    `/api/v1/review/flashcards/${questionId}/unmaster`,
  );
}
