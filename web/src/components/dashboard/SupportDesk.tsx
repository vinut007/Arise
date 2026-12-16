"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Bot,
  CheckCircle2,
  Clock3,
  EyeOff,
  Loader2,
  MessagesSquare,
  Plus,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import {
  appGet,
  appPost,
  initials,
  timeAgo,
  type SupportConversation,
  type SupportConversationDetail,
  type SupportListResponse,
  type SupportMessage,
  type SupportStatus,
} from "@/lib/app-api";
import { useToast } from "@/components/dashboard/Toast";

const STATUS_META: Record<SupportStatus, { label: string; className: string }> = {
  open: { label: "Open", className: "chip-brand" },
  waiting_support: { label: "Waiting for support", className: "chip-warning" },
  waiting_user: { label: "Waiting for user", className: "chip-brand" },
  resolved: { label: "Resolved", className: "chip-success" },
  closed: { label: "Closed", className: "" },
};

const QUICK_PROMPTS: { label: string; subject: string; message: string }[] = [
  {
    label: "I can’t sign in",
    subject: "Sign-in help",
    message: "Hi, I can’t sign in to my account. Please help me get back in.",
  },
  {
    label: "Exam problem",
    subject: "Exam help",
    message: "Hi, I have a problem during my exam (timer, autosave or submit). Please help.",
  },
  {
    label: "Results question",
    subject: "Results question",
    message: "Hi, I have a question about my exam result. Please help.",
  },
  {
    label: "Talk to Super Admin",
    subject: "Support request",
    message: "Hi, I need help from a human — the Platform Super Admin, please.",
  },
];

function priorityChip(priority: string) {
  if (priority === "urgent") return "chip-danger";
  if (priority === "high") return "chip-warning";
  return "";
}

export default function SupportDesk({
  role,
  variant,
}: {
  role: string;
  variant: "user" | "admin";
}) {
  const toast = useToast();
  const isAdminView = variant === "admin";
  const [conversations, setConversations] = useState<SupportConversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<SupportConversationDetail | null>(null);
  const [newMode, setNewMode] = useState(false);
  const [subject, setSubject] = useState("");
  const [draft, setDraft] = useState("");
  const [internalNote, setInternalNote] = useState(false);
  const [sending, setSending] = useState(false);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const pickedFirstRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQuery(query.trim()), 350);
    return () => window.clearTimeout(t);
  }, [query]);

  const loadList = useCallback(async () => {
    const params = new URLSearchParams();
    if (isAdminView && statusFilter !== "all") params.set("status", statusFilter);
    if (debouncedQuery) params.set("q", debouncedQuery);
    const suffix = params.toString() ? `?${params.toString()}` : "";
    const data = await appGet<SupportListResponse>(`/api/v1/support/conversations${suffix}`);
    const items = data?.items ?? [];
    setConversations(items);
    setLoading(false);
    if (!pickedFirstRef.current) {
      pickedFirstRef.current = true;
      if (items.length > 0) setSelectedId(items[0].id);
      else setNewMode(true);
    }
    return items;
  }, [isAdminView, statusFilter, debouncedQuery]);

  const markRead = useCallback(async (id: string) => {
    await appPost(`/api/v1/support/conversations/${id}/read`);
  }, []);

  const loadDetail = useCallback(
    async (id: string) => {
      const data = await appGet<SupportConversationDetail>(
        `/api/v1/support/conversations/${id}`,
      );
      if (data) {
        setDetail(data);
        void markRead(id).then(() => {
          void loadList();
        });
      }
    },
    [loadList, markRead],
  );

  useEffect(() => {
    const __t = window.setTimeout(() => void loadList(), 0);
    return () => window.clearTimeout(__t);
  }, [loadList]);

  useEffect(() => {
    if (!selectedId) return;
    const t = window.setTimeout(() => void loadDetail(selectedId), 0);
    return () => window.clearTimeout(t);
  }, [selectedId, loadDetail]);

  // Live polling: new requests land in the Super Admin inbox within seconds,
  // and replies appear in the requester's thread without a refresh.
  useEffect(() => {
    const timer = window.setInterval(() => {
      void loadList();
      if (selectedId) void loadDetail(selectedId);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [loadList, loadDetail, selectedId]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [detail?.messages.length, selectedId]);

  const selectedSummary =
    conversations.find((c) => c.id === selectedId) ?? detail?.conversation ?? null;

  async function createConversation() {
    const message = draft.trim();
    if (!message) return;
    setSending(true);
    const res = await appPost<SupportConversationDetail>("/api/v1/support/conversations", {
      subject: subject.trim() || undefined,
      message,
    });
    setSending(false);
    if (!res.ok || !res.data) {
      toast.push("error", res.error ?? "Could not send your message.");
      return;
    }
    pickedFirstRef.current = true;
    setDetail(res.data);
    setSelectedId(res.data.conversation.id);
    setNewMode(false);
    setDraft("");
    setSubject("");
    void loadList();
    void markRead(res.data.conversation.id);
    toast.push(
      "success",
      "Sent — the EduPro Assistant replied instantly and the Super Admin received your request live.",
    );
  }

  async function sendMessage() {
    const body = draft.trim();
    if (!body || !selectedId) return;
    if (newMode) {
      await createConversation();
      return;
    }
    setSending(true);
    const res = await appPost<SupportConversationDetail>(
      `/api/v1/support/conversations/${selectedId}/messages`,
      { body, internal: isAdminView ? internalNote : false },
    );
    setSending(false);
    if (!res.ok || !res.data) {
      toast.push("error", res.error ?? "Could not send your message.");
      return;
    }
    setDetail(res.data);
    setDraft("");
    setInternalNote(false);
    void loadList();
    if (!isAdminView) void markRead(selectedId);
  }

  async function setStatus(status: SupportStatus) {
    if (!selectedId) return;
    const res = await appPost<SupportConversationDetail>(
      `/api/v1/support/conversations/${selectedId}/status`,
      { status },
    );
    if (!res.ok || !res.data) {
      toast.push("error", res.error ?? "Could not update the ticket.");
      return;
    }
    setDetail(res.data);
    void loadList();
    toast.push("success", `Ticket marked ${STATUS_META[status].label.toLowerCase()}.`);
  }

  const waitingSupport = conversations.filter((c) => c.status === "waiting_support").length;
  const waitingUser = conversations.filter((c) => c.status === "waiting_user").length;
  const resolved = conversations.filter((c) => c.status === "resolved").length;

  return (
    <div className="space-y-3">
      {/* header */}
      <div className="panel flex flex-wrap items-center gap-3 p-4">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-[#243c83] text-white shadow-lg shadow-[#243c83]/25">
          <Bot size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 font-display text-sm font-extrabold text-ink">
            EduPro Assistant
            <span className="inline-flex items-center gap-1 text-[0.62rem] font-bold text-success">
              <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden /> Online · replies instantly
            </span>
          </p>
          <p className="mt-0.5 text-xs leading-relaxed text-muted">
            {isAdminView
              ? "Live support inbox — every user request below reached you in real time. Reply here and the user sees it immediately."
              : "Chat here first — the assistant answers common questions right away, and the Platform Super Admin receives every request live in their Support Desk."}
          </p>
        </div>
        {!isAdminView && (
          <button
            onClick={() => {
              setNewMode(true);
              setSelectedId(null);
              setDetail(null);
              setDraft("");
              setSubject("");
            }}
            className="btn btn-primary !py-2"
          >
            <Plus size={14} /> New request
          </button>
        )}
      </div>

      {/* admin stats */}
      {isAdminView && (
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          <MiniStat label="Waiting for support" value={String(waitingSupport)} />
          <MiniStat label="Waiting for user" value={String(waitingUser)} />
          <MiniStat label="Resolved" value={String(resolved)} />
          <MiniStat label="Total requests" value={String(conversations.length)} />
        </div>
      )}

      {/* admin filters */}
      {isAdminView && (
        <div className="panel flex flex-col gap-2 p-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input
              className="input !py-1.5 !pl-8"
              placeholder="Search name, email, subject or message…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search support requests"
            />
          </div>
          <select
            className="select sm:w-52"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by status"
          >
            <option value="all">All statuses</option>
            <option value="waiting_support">Waiting for support</option>
            <option value="waiting_user">Waiting for user</option>
            <option value="open">Open</option>
            <option value="resolved">Resolved</option>
            <option value="closed">Closed</option>
          </select>
          <span className="chip shrink-0">
            <Clock3 size={10} /> Live · refreshes every 5s
          </span>
        </div>
      )}

      <div className="grid gap-3 lg:grid-cols-[19rem_minmax(0,1fr)]">
        {/* conversation list */}
        <div className="panel overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-3.5 py-2.5">
            <p className="text-xs font-bold text-ink">
              {isAdminView ? "Live requests" : "My conversations"}
            </p>
            <span className="chip">{conversations.length}</span>
          </div>
          {loading ? (
            <div className="space-y-2 p-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className="skeleton h-16 w-full" />
              ))}
            </div>
          ) : conversations.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <MessagesSquare size={22} className="mx-auto text-muted" />
              <p className="mt-2 text-sm font-bold text-ink">
                {isAdminView ? "No live requests" : "No conversations yet"}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-muted">
                {isAdminView
                  ? "New user messages will appear here instantly."
                  : "Start a new request and the assistant will reply right away."}
              </p>
            </div>
          ) : (
            <ul className="max-h-[32rem] divide-y divide-line overflow-y-auto scrollbar-thin">
              {conversations.map((c) => {
                const unread = isAdminView ? c.admin_unread_count : c.user_unread_count;
                const active = c.id === selectedId;
                return (
                  <li key={c.id}>
                    <button
                      onClick={() => {
                        setNewMode(false);
                        setSelectedId(c.id);
                      }}
                      aria-current={active ? "true" : undefined}
                      className={`w-full px-3.5 py-3 text-left transition ${
                        active ? "bg-brand-soft/60" : "hover:bg-surface-2/50"
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#243c83] to-[#3b5bdb] text-[0.58rem] font-bold text-white">
                          {initials(c.requester_name)}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <p className="min-w-0 flex-1 truncate text-[0.78rem] font-bold text-ink">
                              {isAdminView ? c.requester_name : c.subject}
                            </p>
                            {unread > 0 && (
                              <span className="grid h-4 min-w-4 shrink-0 place-items-center rounded-full bg-rose-500 px-1 text-[0.56rem] font-bold text-white">
                                {unread}
                              </span>
                            )}
                          </div>
                          <p className="truncate text-[0.64rem] text-muted">
                            {isAdminView
                              ? `${c.subject} · ${c.requester_role.replace(/_/g, " ")}${c.tenant_name ? ` · ${c.tenant_name}` : ""}`
                              : `${STATUS_META[c.status].label} · ${timeAgo(c.last_message_at)}`}
                          </p>
                          {c.last_message_body && (
                            <p className="mt-0.5 line-clamp-1 text-[0.66rem] text-muted">
                              {c.last_sender_kind === "bot"
                                ? "Assistant: "
                                : c.last_sender_kind === "admin"
                                  ? "Super Admin: "
                                  : c.last_sender_kind === "system"
                                    ? ""
                                    : "You: "}
                              {c.last_message_body}
                            </p>
                          )}
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            <span className={`chip !py-0 !text-[0.56rem] ${STATUS_META[c.status].className}`}>
                              {STATUS_META[c.status].label}
                            </span>
                            {isAdminView && (
                              <span className={`chip !py-0 !text-[0.56rem] capitalize ${priorityChip(c.priority)}`}>
                                {c.priority}
                              </span>
                            )}
                            <span className="text-[0.58rem] text-muted">{timeAgo(c.last_message_at)}</span>
                          </div>
                        </div>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* thread / composer */}
        <div className="panel flex min-h-[28rem] flex-col overflow-hidden">
          {selectedSummary && !newMode ? (
            <>
              <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-display text-sm font-extrabold text-ink">
                    {selectedSummary.subject}
                  </p>
                  <p className="truncate text-[0.64rem] text-muted">
                    {isAdminView
                      ? `${selectedSummary.requester_name} · ${selectedSummary.requester_email} · ${selectedSummary.requester_role.replace(/_/g, " ")}${selectedSummary.tenant_name ? ` · ${selectedSummary.tenant_name}` : ""}`
                      : `Ticket #${selectedSummary.id.slice(0, 8).toUpperCase()} · ${selectedSummary.category} · started ${timeAgo(selectedSummary.created_at)}`}
                  </p>
                </div>
                <span className={`chip ${STATUS_META[selectedSummary.status].className}`}>
                  {STATUS_META[selectedSummary.status].label}
                </span>
                {isAdminView && (
                  <span className={`chip capitalize ${priorityChip(selectedSummary.priority)}`}>
                    {selectedSummary.priority} priority
                  </span>
                )}
              </div>

              <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-4 scrollbar-thin">
                {(detail?.messages ?? []).map((m) => (
                  <MessageBubble key={m.id} message={m} isAdminView={isAdminView} role={role} />
                ))}
                {(detail?.messages.length ?? 0) === 0 && (
                  <p className="py-10 text-center text-sm text-muted">Loading conversation…</p>
                )}
              </div>

              {/* admin status actions */}
              {isAdminView && (
                <div className="flex flex-wrap items-center gap-2 border-t border-line bg-surface-2/40 px-4 py-2.5">
                  <span className="inline-flex items-center gap-1 text-[0.64rem] font-semibold text-muted">
                    <ShieldCheck size={11} className="text-success" />
                    {selectedSummary.assigned_name
                      ? `Handled by ${selectedSummary.assigned_name}`
                      : "You are the Super Admin on this ticket"}
                  </span>
                  <span className="ml-auto flex flex-wrap items-center gap-1.5">
                    {selectedSummary.status !== "resolved" && (
                      <button onClick={() => void setStatus("resolved")} className="btn btn-primary !px-2.5 !py-1 !text-[0.66rem]">
                        <CheckCircle2 size={11} /> Resolve
                      </button>
                    )}
                    {(selectedSummary.status === "resolved" || selectedSummary.status === "closed") && (
                      <button onClick={() => void setStatus("open")} className="btn btn-secondary !px-2.5 !py-1 !text-[0.66rem]">
                        <RotateCcw size={11} /> Reopen
                      </button>
                    )}
                    {selectedSummary.status !== "closed" && (
                      <button onClick={() => void setStatus("closed")} className="btn btn-ghost !px-2.5 !py-1 !text-[0.66rem]">
                        <XCircle size={11} /> Close
                      </button>
                    )}
                  </span>
                </div>
              )}

              {/* composer */}
              <div className="border-t border-line px-4 py-3">
                {!isAdminView &&
                  (selectedSummary.status === "resolved" || selectedSummary.status === "closed") && (
                    <p className="mb-2 rounded-lg border border-success/25 bg-success/5 px-3 py-1.5 text-[0.66rem] font-semibold text-muted">
                      This ticket is {STATUS_META[selectedSummary.status].label.toLowerCase()} — sending a follow-up reopens it automatically.
                    </p>
                  )}
                {isAdminView && (
                  <div className="mb-2 flex gap-1 rounded-xl border border-line bg-surface-2/50 p-1 sm:w-80">
                    <button
                      onClick={() => setInternalNote(false)}
                      aria-pressed={!internalNote}
                      className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-bold transition ${!internalNote ? "bg-surface text-ink shadow-sm" : "text-muted hover:text-ink"}`}
                    >
                      Reply to user
                    </button>
                    <button
                      onClick={() => setInternalNote(true)}
                      aria-pressed={internalNote}
                      className={`inline-flex flex-1 items-center justify-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold transition ${internalNote ? "bg-warning/15 text-warning shadow-sm" : "text-muted hover:text-ink"}`}
                    >
                      <EyeOff size={11} /> Internal note
                    </button>
                  </div>
                )}
                <div className="flex items-end gap-2">
                  <textarea
                    className="input min-h-11 flex-1 resize-y"
                    rows={2}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        void sendMessage();
                      }
                    }}
                    placeholder={
                      isAdminView
                        ? internalNote
                          ? "Note only you (Super Admin) can see…"
                          : "Reply to the user — they receive it live…"
                        : "Type your message… (Enter to send)"
                    }
                    aria-label={isAdminView ? "Support reply" : "Your message"}
                  />
                  <button
                    onClick={() => void sendMessage()}
                    disabled={sending || !draft.trim()}
                    className={`btn shrink-0 ${internalNote && isAdminView ? "btn-secondary" : "btn-primary"}`}
                  >
                    {sending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                    <span className="hidden sm:inline">{internalNote && isAdminView ? "Add note" : "Send"}</span>
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="flex flex-1 flex-col justify-center px-4 py-6">
              <p className="kicker">New conversation</p>
              <h3 className="mt-1 font-display text-lg font-extrabold text-ink">
                How can we help?
              </h3>
              <p className="mt-1 max-w-lg text-sm leading-relaxed text-muted">
                The EduPro Assistant replies instantly, and your request still goes
                live to the Platform Super Admin — so nothing is ever lost in a bot.
              </p>
              <div className="mt-4 flex flex-wrap gap-1.5">
                {QUICK_PROMPTS.map((q) => (
                  <button
                    key={q.label}
                    onClick={() => {
                      setSubject(q.subject);
                      setDraft(q.message);
                    }}
                    className="chip transition hover:border-brand/40 hover:text-brand"
                  >
                    {q.label}
                  </button>
                ))}
              </div>
              <div className="mt-4 space-y-2.5">
                <input
                  className="input"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Subject (optional) — e.g. Can’t sign in"
                  maxLength={160}
                  aria-label="Subject"
                />
                <textarea
                  className="input min-h-28 resize-y"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                      e.preventDefault();
                      void createConversation();
                    }
                  }}
                  placeholder="Describe the problem: where it happened, who is affected, exam title or time if relevant…"
                  aria-label="Describe your problem"
                />
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[0.62rem] text-muted">Never share passwords or OTPs here.</p>
                  <button
                    onClick={() => void createConversation()}
                    disabled={sending || !draft.trim()}
                    className="btn btn-primary"
                  >
                    {sending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                    Send request
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="panel px-3.5 py-3">
      <p className="text-[0.58rem] font-bold uppercase tracking-wider text-muted">{label}</p>
      <p className="mt-0.5 font-display text-xl font-extrabold leading-none text-ink tabular-nums">{value}</p>
    </div>
  );
}

function MessageBubble({
  message,
  isAdminView,
  role,
}: {
  message: SupportMessage;
  isAdminView: boolean;
  role: string;
}) {
  if (message.sender_kind === "system") {
    return (
      <div className="flex justify-center">
        <p className="max-w-md rounded-full border border-line bg-surface-2/70 px-3.5 py-1.5 text-center text-[0.64rem] font-medium leading-relaxed text-muted">
          {message.body}
        </p>
      </div>
    );
  }

  const mine = isAdminView
    ? message.sender_kind === "admin"
    : message.sender_kind === "user";
  const internal = message.visibility === "internal";
  const isBot = message.sender_kind === "bot";

  return (
    <div className={`flex items-start gap-2.5 ${mine ? "flex-row-reverse" : ""}`}>
      <span
        className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-[0.58rem] font-bold text-white ${
          isBot
            ? "bg-[#243c83]"
            : message.sender_kind === "admin"
              ? "bg-gradient-to-br from-[#243c83] to-[#3b5bdb]"
              : "bg-gradient-to-br from-slate-500 to-slate-600"
        }`}
        aria-hidden
      >
        {isBot ? <Bot size={15} /> : initials(message.sender_name)}
      </span>
      <div className={`max-w-[82%] sm:max-w-[72%] ${mine ? "text-right" : ""}`}>
        <p className="text-[0.62rem] font-bold text-muted">
          {message.sender_name}
          {isBot && <span className="ml-1.5 rounded-full bg-brand-soft px-1.5 py-px text-[0.54rem] font-bold text-brand">BOT ACCOUNT</span>}
          {message.sender_kind === "admin" && role !== undefined && (
            <span className="ml-1.5 rounded-full bg-success/10 px-1.5 py-px text-[0.54rem] font-bold text-success">SUPER ADMIN</span>
          )}
          {internal && (
            <span className="ml-1.5 rounded-full bg-warning/15 px-1.5 py-0.5 text-[0.54rem] font-bold text-warning">
              INTERNAL NOTE
            </span>
          )}
          <span className="ml-1.5 font-medium">{timeAgo(message.created_at)}</span>
        </p>
        <div
          className={`mt-1 whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2.5 text-left text-sm leading-relaxed ${
            internal
              ? "border border-dashed border-warning/50 bg-warning/5 text-ink"
              : mine
                ? "bg-[#243c83] text-white shadow-md shadow-[#243c83]/20"
                : isBot
                  ? "border border-brand/20 bg-brand-soft/50 text-ink"
                  : "border border-line bg-surface-2/60 text-ink"
          }`}
        >
          {message.body}
        </div>
      </div>
    </div>
  );
}
