"use client";

import { useCallback, useEffect, useState } from "react";
import { Folders, CheckCircle2 } from "lucide-react";

type Paper = {
  id: string;
  title: string;
  difficulty: string;
  target_class: string;
  qp_file_name: string;
  answer_key_file_name: string;
  status: string;
  published_to: string | null;
  teacher_name: string | null;
  created_at: string;
};

export default function TeacherQuestionAnswerPaperVaultView() {
  const [role, setRole] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [papers, setPapers] = useState<Paper[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Create-form state (React state instead of raw DOM reads).
  const [title, setTitle] = useState("");
  const [targetClass, setTargetClass] = useState("BCA-II-A");
  const [difficulty, setDifficulty] = useState("Hard");

  useEffect(() => {
    let alive = true;
    fetch("/api/v1/auth/me", { credentials: "include" })
      .then((r) => r.json())
      .then((d) => {
        if (alive) setRole(d.role ?? "");
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const loadPapers = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/vault", { credentials: "include" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setPapers(data.items ?? []);
      setLoadError("");
    } catch {
      setLoadError("Could not load the vault. Please retry.");
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => void loadPapers(), 0);
    return () => window.clearTimeout(t);
  }, [loadPapers]);

  const canManage = role === "teacher" || role === "college_admin";

  const addPaper = useCallback(async () => {
    if (busy) return;
    const trimmed = title.trim();
    if (!trimmed) {
      setToast("Give the paper a title first.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/v1/vault", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: trimmed,
          difficulty,
          target_class: targetClass,
          qp_file_name: `${trimmed.replace(/[^\w]+/g, "_")}_QP.pdf`,
          answer_key_file_name: `${trimmed.replace(/[^\w]+/g, "_")}_Answer_Key.pdf`,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error(err?.error ?? `HTTP ${res.status}`);
      }
      setToast(`Saved "${trimmed}" to your vault.`);
      setTitle("");
      await loadPapers();
    } catch (e) {
      setToast(e instanceof Error ? e.message : "Could not save the paper.");
    } finally {
      setBusy(false);
    }
  }, [busy, title, difficulty, targetClass, loadPapers]);

  const publishPaper = useCallback(
    async (id: string) => {
      if (busy) return;
      setBusy(true);
      try {
        const res = await fetch(`/api/v1/vault/${id}/publish`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => null);
          throw new Error(err?.error ?? `HTTP ${res.status}`);
        }
        const data = await res.json();
        setToast(`Paper published to class ${data.published_to ?? targetClass}.`);
        await loadPapers();
      } catch (e) {
        setToast(e instanceof Error ? e.message : "Could not publish the paper.");
      } finally {
        setBusy(false);
      }
    },
    [busy, targetClass, loadPapers],
  );

  const deletePaper = useCallback(
    async (id: string, paperTitle: string) => {
      if (busy) return;
      setBusy(true);
      try {
        const res = await fetch(`/api/v1/vault/${id}`, {
          method: "DELETE",
          credentials: "include",
        });
        if (!res.ok) {
          const err = await res.json().catch(() => null);
          throw new Error(err?.error ?? `HTTP ${res.status}`);
        }
        setToast(`Removed "${paperTitle}" from the vault.`);
        await loadPapers();
      } catch (e) {
        setToast(e instanceof Error ? e.message : "Could not remove the paper.");
      } finally {
        setBusy(false);
      }
    },
    [busy, loadPapers],
  );

  if (loading) return <p className="p-gutter-xl text-center">Loading…</p>;

  return (
    <main className="flex-1 p-gutter-xl max-w-[1280px] w-full mx-auto flex flex-col gap-gutter-xl">
      <div className="flex items-center justify-between gap-4 px-4">
        <h1 className="font-title text-title-lg text-light-on-surface">Paper Vault</h1>
      </div>

      {toast && (
        <div
          role="status"
          className="mx-4 px-4 py-3 rounded border border-light-primary bg-light-secondary-container/40 text-body-sm text-light-on-surface flex items-center justify-between gap-3"
        >
          <span>{toast}</span>
          <button onClick={() => setToast(null)} className="underline text-label-sm" aria-label="Dismiss notification">
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-xl items-start">
        <section
          aria-label="Vault paper list"
          className="lg:col-span-8 bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 flex flex-col gap-4"
        >
          <h2 className="font-title text-title-lg text-light-on-surface">My Papers</h2>
          {loadError && (
            <p role="alert" className="text-body-sm text-light-error">
              {loadError}{" "}
              <button onClick={() => void loadPapers()} className="underline">
                Retry
              </button>
            </p>
          )}
          <div className="space-y-3">
            {!loadError && papers.length === 0 && (
              <p className="text-body-sm text-light-on-surface-variant">
                No papers stored yet — save your first question paper on the right.
              </p>
            )}
            {papers.map((paper) => (
              <div
                key={paper.id}
                className="p-4 rounded border border-light-outline-variant flex flex-col gap-3 hover:bg-light-surface-container-high transition-colors"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-col gap-1">
                    <span
                      className={
                        "px-1 rounded text-label-xs " +
                        (paper.status === "published"
                          ? "bg-light-success-container text-light-on-success-container"
                          : "bg-light-error-container text-light-on-error-container")
                      }
                    >
                      {paper.status === "published" ? "Published" : "Private"}
                    </span>
                    {paper.published_to && (
                      <span className="px-1 rounded bg-light-success-container text-light-on-success-container text-label-xs">
                        → {paper.published_to}
                      </span>
                    )}
                  </div>
                  <div>
                    <span className="font-medium text-light-on-surface">{paper.title}</span>
                    <span className="text-body-sm text-light-on-surface-variant block">
                      Difficulty: {paper.difficulty} • {paper.target_class}
                    </span>
                    <span className="text-body-xs text-light-on-surface-variant block">
                      QP: {paper.qp_file_name} • Key: {paper.answer_key_file_name}
                    </span>
                  </div>
                </div>
                {canManage && (
                  <div className="flex gap-2">
                    {paper.status !== "published" && (
                      <button
                        className="px-3 py-1 rounded bg-light-primary text-light-on-primary text-xs hover:bg-light-primary-container transition-colors disabled:opacity-50"
                        onClick={() => void publishPaper(paper.id)}
                        disabled={busy}
                      >
                        Publish
                      </button>
                    )}
                    <button
                      className="px-3 py-1 rounded border border-light-outline-variant text-light-on-surface text-xs hover:bg-light-surface-container-high transition-colors disabled:opacity-50"
                      onClick={() => void deletePaper(paper.id, paper.title)}
                      disabled={busy}
                    >
                      Delete
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>

        <section
          aria-label="Store & Publish Prep Paper"
          className="lg:col-span-4 bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 flex flex-col gap-4"
        >
          <h2 className="font-title text-title-lg text-light-on-surface">Store & Publish Prep Paper</h2>
          <p className="font-body text-body-sm text-light-on-surface-variant">
            Save hard question papers &amp; model answer keys in your vault or publish to a specific class.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2">
              <label htmlFor="paper-title" className="text-label-sm text-light-on-surface">
                Paper Title
              </label>
              <input
                id="paper-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. OS Kernel &amp; Deadlock Practice Set"
                className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-body text-body-sm text-light-on-surface focus:border-primary"
              />
            </div>
            <div>
              <label htmlFor="paper-class" className="text-label-sm text-light-on-surface">
                Target Class
              </label>
              <select
                id="paper-class"
                value={targetClass}
                onChange={(e) => setTargetClass(e.target.value)}
                className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-body text-body-sm text-light-on-surface focus:border-primary"
              >
                <option value="BCA-II-A">BCA-II-A</option>
                <option value="BCA-II-B">BCA-II-B</option>
                <option value="BCA-II-C">BCA-II-C</option>
              </select>
            </div>
            <div>
              <label htmlFor="paper-difficulty" className="text-label-sm text-light-on-surface">
                Difficulty
              </label>
              <select
                id="paper-difficulty"
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value)}
                className="w-full rounded border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-body text-body-sm text-light-on-surface focus:border-primary"
              >
                <option value="Easy">Easy</option>
                <option value="Medium">Medium</option>
                <option value="Hard">Hard</option>
                <option value="Previous Year">Previous Year</option>
              </select>
            </div>
          </div>
          <button
            className="w-full px-4 py-2 rounded bg-light-primary text-light-on-primary text-label-lg hover:bg-light-primary-container transition-colors disabled:opacity-50"
            onClick={() => void addPaper()}
            disabled={busy || !canManage}
          >
            {busy ? "Saving…" : "Save to Vault"}
          </button>
          {!canManage && (
            <p className="text-body-xs text-light-on-surface-variant text-center">
              Only teachers and college admins can store papers.
            </p>
          )}
          {canManage && (
            <div className="flex items-center justify-center gap-2 text-body-xs text-light-on-surface-variant pt-2 border-t border-light-outline-variant">
              <CheckCircle2 size={14} className="text-success" aria-hidden="true" />
              Papers stay private until you publish them.
            </div>
          )}
          <div className="flex items-center justify-center gap-2 text-body-xs text-light-on-surface-variant">
            <Folders size={14} aria-hidden="true" />
            {papers.length} paper{papers.length === 1 ? "" : "s"} in vault
          </div>
        </section>
      </div>
    </main>
  );
}
