import { appGet, appPost } from "@/lib/app-api";

/** Secret-ballot class elections and staff polls. */

export type PollOption = {
  id: string;
  name: string;
  seat_label: string | null;
  manifesto: string;
  votes: number | null;
};

export type Poll = {
  id: string;
  title: string;
  description: string;
  course: string;
  class_level: string;
  section: string;
  status: "open" | "closed";
  closes_at: string | null;
  created_at: string;
  created_by_name: string | null;
  options: PollOption[];
  total_votes: number;
  ballots_cast: number;
  eligible: number;
  has_voted: boolean;
  receipt_code: string | null;
  voted_at: string | null;
  results_visible: boolean;
  can_close: boolean;
};

export type PollsData = {
  polls: Poll[];
  role: string;
  can_manage: boolean;
  server_now: string;
};

export type PollOptionPayload = {
  name: string;
  seat_label?: string;
  manifesto?: string;
};

export type PollPayload = {
  title: string;
  description?: string;
  course: string;
  class_level: string;
  section: string;
  closes_at?: string;
  options: PollOptionPayload[];
};

export function loadPolls(): Promise<PollsData | null> {
  return appGet<PollsData>("/api/v1/polls");
}

export function createPoll(payload: PollPayload) {
  return appPost<{ ok: boolean; id: string }>("/api/v1/polls", payload);
}

export function castVote(pollId: string, optionId: string) {
  return appPost<{ ok: boolean; receipt_code: string }>(
    `/api/v1/polls/${pollId}/vote`,
    { option_id: optionId },
  );
}

export function closePoll(pollId: string) {
  return appPost<{ ok: boolean; poll: Poll }>(`/api/v1/polls/${pollId}/close`);
}

/** "2 days left", "Closed", "Closes in 4h". */
export function pollCountdown(poll: Pick<Poll, "status" | "closes_at">): string {
  if (poll.status === "closed") return "Closed";
  if (!poll.closes_at) return "Open";
  const diff = new Date(poll.closes_at).getTime() - Date.now();
  if (Number.isNaN(diff)) return "Open";
  if (diff <= 0) return "Closing";
  const hours = Math.floor(diff / 3_600_000);
  if (hours < 1) return `Closes in ${Math.max(1, Math.floor(diff / 60_000))}m`;
  if (hours < 48) return `Closes in ${hours}h`;
  return `Closes in ${Math.floor(hours / 24)} days`;
}

export function percent(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return Math.round((part / whole) * 100);
}
