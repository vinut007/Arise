import { appGet, appPost } from "@/lib/app-api";

/** Class doubt rooms + faculty lounge. */

export type ChatRoom = {
  id: string;
  kind: "class" | "faculty";
  name: string;
  course: string | null;
  class_level: string | null;
  section: string | null;
  subject: string | null;
  last_body: string | null;
  last_at: string | null;
  last_sender: string | null;
  unread: number;
};

export type ChatRoomsData = {
  rooms: ChatRoom[];
  role: string;
  tenant_name: string;
  server_now: string;
};

export type ChatMessage = {
  id: string;
  body: string;
  created_at: string;
  sender_id: string;
  sender_name: string;
  mine: boolean;
};

export type ChatMessagesData = {
  room: {
    id: string;
    kind: "class" | "faculty";
    name: string;
    course: string | null;
    class_level: string | null;
    section: string | null;
    subject: string | null;
  };
  messages: ChatMessage[];
  server_now: string;
};

export function loadChatRooms(): Promise<ChatRoomsData | null> {
  return appGet<ChatRoomsData>("/api/v1/chat/rooms");
}

export function loadChatMessages(roomId: string): Promise<ChatMessagesData | null> {
  return appGet<ChatMessagesData>(`/api/v1/chat/rooms/${roomId}/messages`);
}

export function sendChatMessage(roomId: string, body: string) {
  return appPost<{ ok: boolean; message: ChatMessage }>(
    `/api/v1/chat/rooms/${roomId}/messages`,
    { body },
  );
}

export function markChatRead(roomId: string) {
  return appPost<{ ok: boolean }>(`/api/v1/chat/rooms/${roomId}/read`);
}

/** WhatsApp-style timestamp: 10:42 AM, Yesterday, or 12 Dec. */
export function chatStamp(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  if (sameDay) {
    return date.toLocaleTimeString("en-IN", {
      hour: "numeric",
      minute: "2-digit",
    });
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return date.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

export function chatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("en-IN", {
    hour: "numeric",
    minute: "2-digit",
  });
}

export function roomInitials(name: string): string {
  const cleaned = name.replace(/doubt room/i, "").replace(/faculty lounge/i, "").trim();
  const parts = cleaned.split(/[\s-]+/).filter(Boolean).slice(0, 2);
  return parts.map((p) => p[0]?.toUpperCase() ?? "").join("") || "EP";
}
