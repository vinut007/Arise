"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, MessageSquare, RefreshCw, Search, Send } from "lucide-react";
import { useToast } from "@/components/dashboard/Toast";
import {
  chatStamp,
  chatTime,
  loadChatMessages,
  loadChatRooms,
  markChatRead,
  roomInitials,
  sendChatMessage,
  type ChatMessage,
  type ChatRoom,
} from "@/lib/features/chat";

function badge(room: ChatRoom): string {
  if (room.kind === "faculty") return "FL";
  if (room.subject) {
    return room.subject
      .split(/\s+/)
      .map((word) => word[0])
      .join("")
      .slice(0, 2)
      .toUpperCase();
  }
  return roomInitials(room.name);
}

function scopeLine(room: ChatRoom): string {
  if (room.kind === "faculty") return "Faculty only";
  const cohort = [room.course, room.class_level, room.section]
    .filter(Boolean)
    .join(" ");
  return [cohort, room.subject].filter(Boolean).join(" · ") || "Class channel";
}

export default function ChatView() {
  const toast = useToast();
  const [rooms, setRooms] = useState<ChatRoom[]>([]);
  const [role, setRole] = useState("");
  const [tenantName, setTenantName] = useState("");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [threadLoading, setThreadLoading] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [search, setSearch] = useState("");
  const [failed, setFailed] = useState(false);

  const threadRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<string | null>(null);

  const loadRooms = useCallback(
    async (selectFirst: boolean) => {
      const res = await loadChatRooms();
      if (!res) {
        setFailed(true);
        setLoading(false);
        return;
      }
      setFailed(false);
      setRooms(res.rooms);
      setRole(res.role);
      setTenantName(res.tenant_name);
      setLoading(false);
      if (selectFirst && !activeRef.current && res.rooms.length > 0) {
        const first = res.rooms[0];
        activeRef.current = first.id;
        setActiveId(first.id);
      }
    },
    [],
  );

  useEffect(() => {
    const __t = window.setTimeout(() => void loadRooms(true), 0);
    return () => window.clearTimeout(__t);
  }, [loadRooms]);

  useEffect(() => {
    const id = window.setInterval(() => {
      void loadRooms(false);
    }, 15000);
    return () => window.clearInterval(id);
  }, [loadRooms]);

  const loadThread = useCallback(async (roomId: string, quiet = false) => {
    if (!quiet) setThreadLoading(true);
    const res = await loadChatMessages(roomId);
    if (res) {
      if (activeRef.current === roomId) setMessages(res.messages);
      void markChatRead(roomId);
      setRooms((prev) =>
        prev.map((room) => (room.id === roomId ? { ...room, unread: 0 } : room)),
      );
    }
    if (!quiet) setThreadLoading(false);
  }, []);

  useEffect(() => {
    if (!activeId) return;
    // Reset + initial fetch on the next tick so no setState runs synchronously
    // in the effect body; polling continues independently.
    const boot = window.setTimeout(() => {
      setMessages([]);
      void loadThread(activeId);
    }, 0);
    const id = window.setInterval(() => {
      void loadThread(activeId, true);
    }, 7000);
    return () => {
      window.clearTimeout(boot);
      window.clearInterval(id);
    };
  }, [activeId, loadThread]);

  useEffect(() => {
    const el = threadRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, threadLoading]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rooms;
    return rooms.filter(
      (room) =>
        room.name.toLowerCase().includes(q) ||
        (room.subject ?? "").toLowerCase().includes(q) ||
        (room.last_sender ?? "").toLowerCase().includes(q) ||
        (room.last_body ?? "").toLowerCase().includes(q),
    );
  }, [rooms, search]);

  const activeRoom = rooms.find((room) => room.id === activeId) ?? null;

  const selectRoom = (room: ChatRoom) => {
    if (room.id === activeId) return;
    activeRef.current = room.id;
    setActiveId(room.id);
  };

  const send = async () => {
    if (!activeRoom || sending) return;
    const body = draft.trim();
    if (!body) return;
    setSending(true);
    const res = await sendChatMessage(activeRoom.id, body);
    setSending(false);
    if (!res.ok || !res.data) {
      toast.push("error", res.error ?? "Message could not be sent.");
      return;
    }
    setDraft("");
    setMessages((prev) => [...prev, res.data!.message]);
    setRooms((prev) =>
      prev.map((room) =>
        room.id === activeRoom.id
          ? {
              ...room,
              last_body: body,
              last_at: res.data!.message.created_at,
              last_sender: res.data!.message.sender_name,
              unread: 0,
            }
          : room,
      ),
    );
    requestAnimationFrame(() => {
      const el = threadRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
  };

  if (loading) {
    return (
      <div className="grid min-h-[560px] place-items-center rounded-lg border border-line bg-surface">
        <div className="flex items-center gap-2 text-sm text-muted">
          <Loader2 size={16} className="animate-spin" /> Loading rooms…
        </div>
      </div>
    );
  }

  if (failed) {
    return (
      <div className="rounded-lg border border-line bg-surface p-10 text-center">
        <MessageSquare size={22} className="mx-auto text-muted" />
        <p className="mt-3 text-sm font-semibold text-ink">
          Chat is not available right now
        </p>
        <p className="mt-1 text-xs text-muted">
          Check your connection and try again.
        </p>
        <button
          onClick={() => {
            setLoading(true);
            setFailed(false);
            void loadRooms(true);
          }}
          className="btn btn-secondary mt-4"
        >
          <RefreshCw size={13} /> Retry
        </button>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-lg border border-line bg-surface">
      <div className="grid min-h-[620px] grid-cols-1 lg:h-[calc(100vh-190px)] lg:grid-cols-12">
        {/* Rooms */}
        <section
          aria-label="Chat rooms"
          className="flex min-h-0 flex-col border-b border-line lg:col-span-4 lg:border-b-0 lg:border-r"
        >
          <div className="flex flex-col gap-3 border-b border-line p-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-ink">
                {role === "student" ? "Rooms & teachers" : "Chats"}
              </h2>
              <span className="text-[0.7rem] font-medium text-brand">
                {role === "student" ? "Class doubt rooms" : tenantName}
              </span>
            </div>
            <div className="relative">
              <Search
                size={14}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
              />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search class, subject or teacher…"
                aria-label="Search chats"
                className="input h-9 pl-9 text-xs"
              />
            </div>
          </div>

          <div className="scrollbar-thin min-h-0 flex-1 divide-y divide-line overflow-y-auto">
            {filtered.length === 0 ? (
              <div className="p-8 text-center text-xs text-muted">
                No room matches “{search}”.
              </div>
            ) : (
              filtered.map((room) => {
                const active = room.id === activeId;
                return (
                  <button
                    key={room.id}
                    onClick={() => selectRoom(room)}
                    className={`flex w-full items-center gap-3 p-4 text-left transition ${
                      active ? "bg-brand-soft/60" : "hover:bg-surface-2/60"
                    }`}
                  >
                    <span
                      className={`grid h-10 w-10 shrink-0 place-items-center rounded-full text-[0.72rem] font-semibold ${
                        room.kind === "faculty"
                          ? "bg-surface-2 text-ink"
                          : active
                            ? "bg-brand text-white dark:bg-brand-soft dark:text-brand"
                            : "bg-brand-soft text-brand"
                      }`}
                    >
                      {badge(room)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate text-[0.8rem] font-semibold text-ink">
                          {room.name}
                        </span>
                        <span className="shrink-0 font-mono text-[0.62rem] text-muted">
                          {chatStamp(room.last_at)}
                        </span>
                      </span>
                      <span className="mt-0.5 flex items-center justify-between gap-2">
                        <span className="truncate text-[0.72rem] text-muted">
                          {room.last_body
                            ? `${room.last_sender ?? "Someone"}: ${room.last_body}`
                            : "No messages yet — say hello."}
                        </span>
                        {room.unread > 0 && (
                          <span className="grid min-w-[1.15rem] shrink-0 place-items-center rounded-full bg-brand px-1 py-0.5 text-[0.6rem] font-semibold text-white tabular-nums dark:text-[#0e2a72]">
                            {room.unread}
                          </span>
                        )}
                      </span>
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Thread */}
        <section
          aria-label="Active chat messages"
          className="flex min-h-0 flex-col lg:col-span-8"
        >
          {!activeRoom ? (
            <div className="grid flex-1 place-items-center p-10 text-center">
              <div>
                <MessageSquare size={24} className="mx-auto text-muted" />
                <p className="mt-3 text-sm font-semibold text-ink">
                  Pick a room to start
                </p>
                <p className="mt-1 text-xs text-muted">
                  Ask a doubt, share a resource, or coordinate with your class.
                </p>
              </div>
            </div>
          ) : (
            <>
              <header className="flex items-center gap-3 border-b border-line px-4 py-3">
                <span
                  className={`grid h-10 w-10 shrink-0 place-items-center rounded-full text-[0.72rem] font-semibold ${
                    activeRoom.kind === "faculty"
                      ? "bg-surface-2 text-ink"
                      : "bg-brand text-white dark:bg-brand-soft dark:text-brand"
                  }`}
                >
                  {badge(activeRoom)}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-ink">
                    {activeRoom.name}
                  </p>
                  <p className="flex items-center gap-1.5 text-[0.7rem] text-muted">
                    <span className="h-1.5 w-1.5 rounded-full bg-success" />
                    {scopeLine(activeRoom)}
                  </p>
                </div>
                <button
                  onClick={() => void loadThread(activeRoom.id)}
                  className="btn btn-secondary ml-auto !min-h-0 !px-2.5 !py-1.5 text-[0.7rem]"
                  aria-label="Refresh messages"
                >
                  <RefreshCw size={12} /> Refresh
                </button>
              </header>

              <div
                ref={threadRef}
                className="scrollbar-thin min-h-0 flex-1 space-y-3 overflow-y-auto bg-surface-2/30 p-4"
              >
                {threadLoading && messages.length === 0 ? (
                  <div className="flex justify-center py-6 text-xs text-muted">
                    <Loader2 size={14} className="mr-2 animate-spin" />
                    Loading messages…
                  </div>
                ) : messages.length === 0 ? (
                  <div className="py-10 text-center text-xs text-muted">
                    No messages yet. Start the conversation below.
                  </div>
                ) : (
                  messages.map((message, index) => {
                    const previous = messages[index - 1];
                    const grouped =
                      previous &&
                      previous.sender_id === message.sender_id &&
                      new Date(message.created_at).getTime() -
                        new Date(previous.created_at).getTime() <
                        5 * 60 * 1000;
                    return (
                      <div
                        key={message.id}
                        className={`flex flex-col ${
                          message.mine ? "items-end" : "items-start"
                        }`}
                      >
                        {!message.mine && !grouped && (
                          <span className="mb-1 pl-1 text-[0.64rem] font-medium text-muted">
                            {message.sender_name}
                          </span>
                        )}
                        <div
                          className={`max-w-[82%] whitespace-pre-wrap break-words rounded-lg px-3.5 py-2 text-[0.8rem] leading-relaxed ${
                            message.mine
                              ? "bg-brand text-white dark:bg-brand-soft dark:text-brand"
                              : "border border-line bg-surface text-ink"
                          }`}
                        >
                          {message.body}
                        </div>
                        <span className="mt-1 px-1 font-mono text-[0.58rem] text-muted tabular-nums">
                          {chatTime(message.created_at)}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="border-t border-line p-3">
                <div className="flex items-end gap-2">
                  <textarea
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        void send();
                      }
                    }}
                    rows={1}
                    maxLength={2000}
                    placeholder={`Message ${activeRoom.name}…`}
                    aria-label="Message"
                    className="input max-h-32 min-h-[2.5rem] flex-1 resize-y py-2 text-sm"
                  />
                  <button
                    onClick={() => void send()}
                    disabled={sending || !draft.trim()}
                    className="btn btn-primary h-10"
                    aria-label="Send message"
                  >
                    {sending ? (
                      <Loader2 size={15} className="animate-spin" />
                    ) : (
                      <Send size={15} />
                    )}
                    Send
                  </button>
                </div>
                <p className="mt-1.5 text-[0.6rem] text-muted">
                  Enter sends · Shift + Enter adds a line · messages are visible
                  to everyone in this room.
                </p>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
