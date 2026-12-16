"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Building2,
  Check,
  ExternalLink,
  Loader2,
  MapPin,
  ShieldCheck,
  Users,
} from "lucide-react";
import { appGet, appPost, initials, timeAgo, type CollegeRow } from "@/lib/app-api";
import { useToast } from "@/components/dashboard/Toast";

export default function CollegesView({ onChanged }: { onChanged: () => void }) {
  const { push } = useToast();
  const [rows, setRows] = useState<CollegeRow[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const data = await appGet<{ items: CollegeRow[] }>("/api/v1/app/colleges");
    setRows(data?.items ?? null);
    setLoading(false);
  }, []);

  useEffect(() => {
    const __t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(__t);
  }, [load]);

  async function approve(id: string, name: string) {
    setBusy(id);
    const res = await appPost<{ college_code?: string }>(`/api/v1/app/colleges/${id}/approve`);
    setBusy(null);
    if (res.ok) {
      push(
        "success",
        `${name} approved${res.data?.college_code ? ` · ${res.data.college_code}` : ""} — College Admin activated.`,
      );
      await load();
      onChanged();
    } else {
      push("error", res.error ?? "Could not approve this college.");
    }
  }

  async function requestInfo(id: string, name: string) {
    setBusy(id);
    const res = await appPost(`/api/v1/app/colleges/${id}/request-info`, {
      note: "Please share your affiliation certificate and principal authorization letter so we can complete verification.",
    });
    setBusy(null);
    if (res.ok) {
      push("success", `More information requested from ${name}.`);
      await load();
    } else {
      push("error", res.error ?? "Could not request more information.");
    }
  }

  return (
    <section className="panel overflow-hidden">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <div className="flex items-center gap-2">
          <Building2 size={16} className="text-brand" />
          <h2 className="font-display text-sm font-bold text-ink">
            Colleges on the platform
          </h2>
        </div>
        <span className="chip chip-brand">
          {rows?.length ?? 0} tenants
        </span>
      </div>

      <div className="overflow-x-auto scrollbar-thin">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead>
            <tr className="border-b border-line bg-surface-2/60 text-[0.64rem] font-bold uppercase tracking-[0.1em] text-muted">
              <th className="px-4 py-3">College</th>
              <th className="px-4 py-3">Location</th>
              <th className="px-4 py-3">Students</th>
              <th className="px-4 py-3">Teachers</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Requested</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {loading ? (
              Array.from({ length: 3 }).map((_, i) => (
                <tr key={i}>
                  <td colSpan={7} className="px-4 py-3">
                    <div className="skeleton h-9 w-full" />
                  </td>
                </tr>
              ))
            ) : !rows || rows.length === 0 ? (
              <tr>
                <td colSpan={7}>
                  <div className="py-14 text-center">
                    <Building2 className="mx-auto text-muted" size={26} />
                    <p className="mt-3 font-display text-base font-bold">No colleges yet</p>
                    <p className="mt-1 text-sm text-muted">
                      Registrations will appear here for approval.
                    </p>
                  </div>
                </td>
              </tr>
            ) : (
              rows.map((c) => (
                <tr key={c.id} className="transition hover:bg-surface-2/50">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2.5">
                      <span className="monogram h-9 w-9 shrink-0 text-[0.62rem]" aria-hidden>
                        {initials(c.name)}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-[0.82rem] font-bold text-ink">{c.name}</p>
                        <p className="truncate font-mono text-[0.64rem] text-muted">
                          /{c.slug}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center gap-1 text-[0.76rem] text-muted">
                      <MapPin size={11} />
                      {[c.city, c.state].filter(Boolean).join(", ") || "—"}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center gap-1 text-[0.78rem] font-semibold text-ink">
                      <Users size={12} className="text-muted" /> {c.students}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-[0.78rem] font-semibold text-ink">
                    {c.teachers}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`chip ${
                        c.status === "approved"
                          ? "chip-success"
                          : c.status === "pending" || c.status === "needs_information"
                            ? "chip-warning"
                            : "chip-danger"
                      }`}
                    >
                      {c.status === "approved" && <ShieldCheck size={10} />}
                      {c.status.replace(/_/g, " ")}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-[0.74rem] text-muted">
                    {timeAgo(c.created_at)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {c.status === "pending" || c.status === "needs_information" ? (
                      <span className="inline-flex items-center gap-1.5">
                        <button
                          onClick={() => void approve(c.id, c.name)}
                          disabled={busy !== null}
                          className="btn btn-primary !px-2.5 !py-1.5 !text-[0.7rem]"
                        >
                          {busy === c.id ? (
                            <Loader2 size={12} className="animate-spin" />
                          ) : (
                            <Check size={12} />
                          )}
                          Approve
                        </button>
                        {c.status === "pending" && (
                          <button
                            onClick={() => void requestInfo(c.id, c.name)}
                            disabled={busy !== null}
                            className="btn btn-secondary !px-2.5 !py-1.5 !text-[0.7rem]"
                          >
                            Request info
                          </button>
                        )}
                      </span>
                    ) : (
                      <a
                        href={`/colleges/${c.slug}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[0.7rem] font-semibold text-brand hover:underline"
                      >
                        Profile <ExternalLink size={11} />
                      </a>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
