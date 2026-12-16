"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Vote,
  X,
} from "lucide-react";
import { toLocalInput } from "@/lib/app-api";
import { useToast } from "@/components/dashboard/Toast";
import {
  castVote,
  closePoll,
  createPoll,
  loadPolls,
  percent,
  pollCountdown,
  type Poll,
  type PollOption,
  type PollsData,
} from "@/lib/features/voting";

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

function candidateLine(option: PollOption): string {
  return option.seat_label ? `Seat ${option.seat_label}` : "Candidate";
}

function fmtClose(iso: string | null): string {
  if (!iso) return "No deadline";
  return new Date(iso).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

type OptionDraft = { name: string; seat_label: string; manifesto: string };

const emptyOption = (): OptionDraft => ({ name: "", seat_label: "", manifesto: "" });

export default function VotingView() {
  const toast = useToast();
  const [data, setData] = useState<PollsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [voting, setVoting] = useState<string | null>(null);
  const [closing, setClosing] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [course, setCourse] = useState("BCA");
  const [classLevel, setClassLevel] = useState("II Year");
  const [section, setSection] = useState("A");
  const [closesAt, setClosesAt] = useState(() =>
    toLocalInput(new Date(Date.now() + 3 * 86400000).toISOString()),
  );
  const [options, setOptions] = useState<OptionDraft[]>([emptyOption(), emptyOption()]);

  const load = useCallback(async () => {
    const res = await loadPolls();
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

  const polls = data?.polls ?? [];
  const canManage = data?.can_manage ?? false;
  const openPolls = useMemo(() => polls.filter((p) => p.status === "open"), [polls]);
  const closedPolls = useMemo(() => polls.filter((p) => p.status === "closed"), [polls]);
  const myVotedPoll = useMemo(
    () => polls.find((p) => p.has_voted) ?? null,
    [polls],
  );
  const totalBallots = polls.reduce((sum, p) => sum + p.ballots_cast, 0);
  const totalEligible = polls.reduce((sum, p) => sum + p.eligible, 0);

  const vote = async (poll: Poll) => {
    const optionId = selected[poll.id];
    if (!optionId) {
      toast.push("error", "Select a candidate before sealing your ballot.");
      return;
    }
    setVoting(poll.id);
    const res = await castVote(poll.id, optionId);
    setVoting(null);
    if (!res.ok) {
      toast.push("error", res.error ?? "Your ballot could not be sealed.");
      return;
    }
    toast.push(
      "success",
      `Secret ballot sealed. Receipt ${res.data?.receipt_code ?? ""}.`,
    );
    setSelected((prev) => {
      const next = { ...prev };
      delete next[poll.id];
      return next;
    });
    await load();
  };

  const close = async (poll: Poll) => {
    setClosing(poll.id);
    const res = await closePoll(poll.id);
    setClosing(null);
    if (!res.ok) {
      toast.push("error", res.error ?? "The poll could not be closed.");
      return;
    }
    toast.push("success", `${poll.title} is closed. Results are now visible.`);
    await load();
  };

  const submitPoll = async () => {
    if (creating) return;
    if (!title.trim()) {
      toast.push("error", "Give the poll a title.");
      return;
    }
    const clean = options.filter((o) => o.name.trim());
    if (clean.length < 2) {
      toast.push("error", "Add at least two candidates.");
      return;
    }
    setCreating(true);
    const res = await createPoll({
      title: title.trim(),
      description: description.trim(),
      course: course.trim(),
      class_level: classLevel.trim(),
      section: section.trim(),
      closes_at: closesAt ? new Date(closesAt).toISOString() : undefined,
      options: clean.map((o) => ({
        name: o.name.trim(),
        seat_label: o.seat_label.trim() || undefined,
        manifesto: o.manifesto.trim(),
      })),
    });
    setCreating(false);
    if (!res.ok) {
      toast.push("error", res.error ?? "The poll could not be created.");
      return;
    }
    toast.push("success", "Poll published. Students can now cast their ballot.");
    setShowCreate(false);
    setTitle("");
    setDescription("");
    setOptions([emptyOption(), emptyOption()]);
    await load();
  };

  if (loading) {
    return (
      <div className="grid min-h-[420px] place-items-center rounded-lg border border-line bg-surface">
        <div className="flex items-center gap-2 text-sm text-muted">
          <Loader2 size={16} className="animate-spin" /> Loading polls…
        </div>
      </div>
    );
  }

  if (failed || !data) {
    return (
      <div className="rounded-lg border border-line bg-surface p-10 text-center">
        <Vote size={22} className="mx-auto text-muted" />
        <p className="mt-3 text-sm font-semibold text-ink">
          Polls are not available right now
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

  /* ------------------------------- student ------------------------------- */

  if (!canManage) {
    return (
      <div className="flex flex-col gap-5">
        <section className="flex flex-col justify-between gap-4 rounded-lg border border-line bg-surface p-5 md:flex-row md:items-center">
          <div className="flex items-center gap-3">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-lg bg-warning/10 text-warning">
              <Lock size={20} />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-base font-semibold text-ink">
                  Your vote seat
                </h2>
                <span
                  className={`chip ${
                    myVotedPoll ? "chip-success" : "chip-warning"
                  } !py-0.5`}
                >
                  {myVotedPoll ? "Ballot sealed" : "Pending ballot"}
                </span>
              </div>
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted">
                Your choice is encrypted. Teachers and classmates only see that
                you voted, never who you chose.
              </p>
            </div>
          </div>
          {myVotedPoll?.receipt_code && (
            <div className="shrink-0 rounded-md border border-line bg-surface-2/50 px-4 py-2.5">
              <p className="text-[0.6rem] font-medium text-muted">
                Anonymous receipt
              </p>
              <p className="font-mono text-xs font-semibold text-brand tabular-nums">
                #{myVotedPoll.receipt_code}
              </p>
            </div>
          )}
        </section>

        <div className="grid items-start gap-5 lg:grid-cols-12">
          <div className="flex flex-col gap-5 lg:col-span-7">
            {openPolls.length === 0 && (
              <section className="rounded-lg border border-line bg-surface p-8 text-center">
                <Vote size={22} className="mx-auto text-muted" />
                <p className="mt-3 text-sm font-semibold text-ink">
                  No open polls
                </p>
                <p className="mt-1 text-xs text-muted">
                  When a teacher opens a poll, it appears here.
                </p>
              </section>
            )}
            {openPolls.map((poll) => (
              <section
                key={poll.id}
                className="rounded-lg border border-line bg-surface p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-[0.66rem] font-medium text-brand">
                      Official class poll · {pollCountdown(poll)}
                    </p>
                    <h2 className="mt-1 font-display text-lg font-semibold text-ink">
                      {poll.title}
                    </h2>
                    <p className="mt-1 max-w-xl text-xs leading-relaxed text-muted">
                      {poll.description ||
                        "Select one candidate. Once cast, your ballot is sealed and cannot be viewed by anyone."}
                    </p>
                  </div>
                  <div className="text-right text-[0.66rem] text-muted">
                    <p className="font-mono tabular-nums">
                      {poll.ballots_cast}/{poll.eligible} voted
                    </p>
                    <p className="mt-0.5">{fmtClose(poll.closes_at)}</p>
                  </div>
                </div>

                {poll.has_voted ? (
                  <div className="mt-4 flex items-start gap-2.5 rounded-md border border-success/30 bg-success/5 px-4 py-3">
                    <ShieldCheck size={16} className="mt-0.5 shrink-0 text-success" />
                    <div>
                      <p className="text-xs font-semibold text-ink">
                        Your ballot is sealed
                      </p>
                      <p className="mt-0.5 text-[0.7rem] leading-relaxed text-muted">
                        Receipt #{poll.receipt_code}. Results appear here when the
                        poll closes.
                      </p>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="mt-4 flex flex-col gap-2">
                      {poll.options.map((option) => (
                        <label
                          key={option.id}
                          className={`flex cursor-pointer items-start gap-3 rounded-md border p-3.5 transition ${
                            selected[poll.id] === option.id
                              ? "border-brand bg-brand-soft/40"
                              : "border-line bg-surface-2/20 hover:bg-surface-2/50"
                          }`}
                        >
                          <input
                            type="radio"
                            name={`poll-${poll.id}`}
                            checked={selected[poll.id] === option.id}
                            onChange={() =>
                              setSelected((prev) => ({
                                ...prev,
                                [poll.id]: option.id,
                              }))
                            }
                            className="mt-1 accent-[var(--brand)]"
                          />
                          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-soft text-[0.68rem] font-semibold text-brand">
                            {initials(option.name)}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center justify-between gap-2">
                              <span className="truncate text-sm font-semibold text-ink">
                                {option.name}
                              </span>
                              <span className="shrink-0 font-mono text-[0.64rem] text-muted">
                                {candidateLine(option)}
                              </span>
                            </span>
                            {option.manifesto && (
                              <span className="mt-0.5 block text-[0.72rem] leading-relaxed text-muted">
                                {option.manifesto}
                              </span>
                            )}
                          </span>
                        </label>
                      ))}
                    </div>
                    <button
                      onClick={() => void vote(poll)}
                      disabled={voting === poll.id || !selected[poll.id]}
                      className="btn btn-primary mt-4 w-full"
                    >
                      {voting === poll.id ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <Lock size={14} />
                      )}
                      Seal my secret ballot
                    </button>
                    <p className="mt-2 text-center text-[0.6rem] text-muted">
                      One vote per student · your name is never stored with your
                      choice.
                    </p>
                  </>
                )}
              </section>
            ))}
          </div>

          <div className="flex flex-col gap-5 lg:col-span-5">
            {closedPolls.map((poll) => (
              <section
                key={poll.id}
                className="rounded-lg border border-line bg-surface p-5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[0.66rem] font-medium text-muted">
                      Closed election · results
                    </p>
                    <h3 className="mt-1 font-display text-base font-semibold text-ink">
                      {poll.title}
                    </h3>
                  </div>
                  <span className="chip chip-success !py-0.5">Closed</span>
                </div>
                <p className="mt-1 text-[0.7rem] text-muted">
                  {poll.ballots_cast} of {poll.eligible} students voted
                </p>
                <div className="mt-4 flex flex-col gap-3">
                  {poll.options.map((option) => {
                    const pct = percent(option.votes ?? 0, poll.total_votes);
                    return (
                      <div key={option.id}>
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="flex items-center gap-2 font-medium text-ink">
                            {option.name}
                            {poll.has_voted && option.id === selected[poll.id] && (
                              <CheckCircle2 size={12} className="text-success" />
                            )}
                          </span>
                          <span className="font-mono text-[0.66rem] text-muted tabular-nums">
                            {option.votes ?? 0} · {pct}%
                          </span>
                        </div>
                        <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface-2">
                          <div
                            className="h-full rounded-full bg-brand"
                            style={{ width: `${Math.max(2, pct)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}

            {closedPolls.length === 0 && (
              <section className="rounded-lg border border-line bg-surface p-5">
                <p className="text-xs font-semibold text-ink">How voting works</p>
                <ul className="mt-3 space-y-2 text-[0.72rem] leading-relaxed text-muted">
                  <li>1. Staff open the poll for your class.</li>
                  <li>2. You choose one candidate and seal the ballot.</li>
                  <li>3. Only turnout is public while the poll is open.</li>
                  <li>4. Tallies unlock for everyone after the close.</li>
                </ul>
              </section>
            )}
          </div>
        </div>
      </div>
    );
  }

  /* -------------------------------- staff -------------------------------- */

  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-lg border border-line bg-surface p-5">
          <p className="text-xs font-medium text-muted">Open polls</p>
          <p className="mt-1 font-display text-[1.75rem] font-semibold leading-none text-ink tabular-nums">
            {openPolls.length}
          </p>
          <p className="mt-1 text-[0.72rem] text-muted">
            {closedPolls.length} closed earlier
          </p>
        </div>
        <div className="rounded-lg border border-line bg-surface p-5">
          <p className="text-xs font-medium text-muted">Ballots cast</p>
          <p className="mt-1 font-display text-[1.75rem] font-semibold leading-none text-ink tabular-nums">
            {totalBallots}
          </p>
          <p className="mt-1 text-[0.72rem] text-muted">
            of {totalEligible} eligible seats
          </p>
        </div>
        <div className="rounded-lg border border-line bg-surface p-5">
          <p className="text-xs font-medium text-muted">Turnout</p>
          <p className="mt-1 font-display text-[1.75rem] font-semibold leading-none text-ink tabular-nums">
            {percent(totalBallots, totalEligible)}%
          </p>
          <p className="mt-1 text-[0.72rem] text-muted">Across every poll</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-semibold text-ink">
            Class polls & elections
          </h2>
          <p className="mt-0.5 text-xs text-muted">
            Ballots stay sealed until you close the poll; tallies are anonymous.
          </p>
        </div>
        <button
          onClick={() => setShowCreate((v) => !v)}
          className="btn btn-primary"
        >
          {showCreate ? <X size={14} /> : <Plus size={14} />}
          {showCreate ? "Cancel" : "New poll"}
        </button>
      </div>

      {showCreate && (
        <section className="rounded-lg border border-line bg-surface p-5">
          <h3 className="font-display text-sm font-semibold text-ink">
            New poll
          </h3>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="sm:col-span-2">
              <span className="mb-1 block text-[0.7rem] font-medium text-ink">
                Title
              </span>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Class President Election"
                className="input"
              />
            </label>
            <label className="sm:col-span-2">
              <span className="mb-1 block text-[0.7rem] font-medium text-ink">
                Description
              </span>
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="What students are voting for"
                className="input"
              />
            </label>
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
            <label>
              <span className="mb-1 block text-[0.7rem] font-medium text-ink">
                Closes at
              </span>
              <input
                type="datetime-local"
                value={closesAt}
                onChange={(e) => setClosesAt(e.target.value)}
                className="input"
              />
            </label>
          </div>

          <div className="mt-4 flex flex-col gap-2">
            <p className="text-[0.7rem] font-medium text-ink">Candidates</p>
            {options.map((option, index) => (
              <div key={index} className="grid gap-2 sm:grid-cols-[1fr_7rem_1.5fr_auto]">
                <input
                  value={option.name}
                  onChange={(e) =>
                    setOptions((prev) =>
                      prev.map((o, i) =>
                        i === index ? { ...o, name: e.target.value } : o,
                      ),
                    )
                  }
                  placeholder={`Candidate ${index + 1} name`}
                  className="input"
                />
                <input
                  value={option.seat_label}
                  onChange={(e) =>
                    setOptions((prev) =>
                      prev.map((o, i) =>
                        i === index ? { ...o, seat_label: e.target.value } : o,
                      ),
                    )
                  }
                  placeholder="Seat S-08"
                  className="input"
                />
                <input
                  value={option.manifesto}
                  onChange={(e) =>
                    setOptions((prev) =>
                      prev.map((o, i) =>
                        i === index ? { ...o, manifesto: e.target.value } : o,
                      ),
                    )
                  }
                  placeholder="One-line manifesto"
                  className="input"
                />
                <button
                  onClick={() =>
                    setOptions((prev) =>
                      prev.length <= 2 ? prev : prev.filter((_, i) => i !== index),
                    )
                  }
                  disabled={options.length <= 2}
                  className="btn btn-secondary !px-2.5"
                  aria-label="Remove candidate"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
            <button
              onClick={() => setOptions((prev) => [...prev, emptyOption()])}
              disabled={options.length >= 10}
              className="btn btn-secondary self-start"
            >
              <Plus size={13} /> Add candidate
            </button>
          </div>

          <button
            onClick={() => void submitPoll()}
            disabled={creating}
            className="btn btn-primary mt-4"
          >
            {creating ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <Vote size={14} />
            )}
            Publish poll
          </button>
        </section>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-2">
        {polls.length === 0 && (
          <div className="rounded-lg border border-line bg-surface p-10 text-center lg:col-span-2">
            <Vote size={22} className="mx-auto text-muted" />
            <p className="mt-3 text-sm font-semibold text-ink">No polls yet</p>
            <p className="mt-1 text-xs text-muted">
              Create the first class election above.
            </p>
          </div>
        )}
        {polls.map((poll) => (
          <section
            key={poll.id}
            className="rounded-lg border border-line bg-surface p-5"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`chip !py-0.5 ${
                      poll.status === "open" ? "chip-success" : "chip"
                    }`}
                  >
                    {poll.status === "open" ? "Open" : "Closed"}
                  </span>
                  <span className="chip !py-0.5">
                    {poll.course} {poll.class_level} {poll.section}
                  </span>
                </div>
                <h3 className="mt-1.5 font-display text-sm font-semibold text-ink">
                  {poll.title}
                </h3>
                <p className="mt-0.5 text-[0.68rem] text-muted">
                  {pollCountdown(poll)} · {poll.ballots_cast}/{poll.eligible} voted
                  {poll.created_by_name ? ` · ${poll.created_by_name}` : ""}
                </p>
              </div>
              {poll.can_close && (
                <button
                  onClick={() => void close(poll)}
                  disabled={closing === poll.id}
                  className="btn btn-secondary shrink-0 !px-2.5 !py-1.5 text-[0.7rem]"
                >
                  {closing === poll.id ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : (
                    <Lock size={12} />
                  )}
                  Close
                </button>
              )}
            </div>

            <div className="mt-3 flex flex-col gap-2">
              {poll.options.map((option) => {
                const pct = percent(option.votes ?? 0, poll.total_votes);
                return (
                  <div
                    key={option.id}
                    className="rounded-md border border-line bg-surface-2/30 px-3 py-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-2 text-xs font-medium text-ink">
                        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand-soft text-[0.58rem] font-semibold text-brand">
                          {initials(option.name)}
                        </span>
                        <span className="truncate">{option.name}</span>
                        {option.seat_label && (
                          <span className="shrink-0 font-mono text-[0.6rem] text-muted">
                            {option.seat_label}
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 font-mono text-[0.62rem] text-muted tabular-nums">
                        {poll.results_visible
                          ? `${option.votes ?? 0} · ${pct}%`
                          : "Sealed"}
                      </span>
                    </div>
                    {poll.results_visible && (
                      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2">
                        <div
                          className="h-full rounded-full bg-brand"
                          style={{ width: `${Math.max(2, pct)}%` }}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            {!poll.results_visible && (
              <p className="mt-2 flex items-center gap-1.5 text-[0.62rem] text-muted">
                <ShieldCheck size={11} /> Tallies unlock when the poll closes.
              </p>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
