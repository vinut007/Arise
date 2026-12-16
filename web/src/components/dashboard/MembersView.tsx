"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Download,
  Loader2,
  Search,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import {
  appGet,
  appPost,
  initials,
  roleLabel,
  timeAgo,
  type MemberRow,
  type MembersResponse,
} from "@/lib/app-api";
import { useToast } from "@/components/dashboard/Toast";

type SortKey = "name" | "role" | "joined";
type ColumnKey = "role" | "class" | "status" | "institutional_id" | "joined";

const OPTIONAL_COLUMNS: { key: ColumnKey; label: string }[] = [
  { key: "role", label: "Role" },
  { key: "class", label: "Class" },
  { key: "status", label: "Status" },
  { key: "institutional_id", label: "Institutional ID" },
  { key: "joined", label: "Joined" },
];

const STATUS_TONE: Record<string, string> = {
  approved: "chip-success",
  pending: "chip-warning",
  rejected: "chip-danger",
  suspended: "chip-danger",
};

export default function MembersView({
  onChanged,
  initialRole = "all",
}: {
  onChanged: () => void;
  /** Preset the role filter — e.g. "student" or "teacher" from the sidebar. */
  initialRole?: string;
}) {
  const { push } = useToast();
  const [data, setData] = useState<MembersResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [role, setRole] = useState(initialRole);
  const [status, setStatus] = useState("all");
  const [page, setPage] = useState(1);
  const [sortKey, setSortKey] = useState<SortKey>("joined");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [visibleCols, setVisibleCols] = useState<Record<ColumnKey, boolean>>({
    role: true,
    class: true,
    status: true,
    institutional_id: true,
    joined: true,
  });
  const [colsOpen, setColsOpen] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedQ(q.trim());
      setPage(1);
    }, 320);
    return () => window.clearTimeout(t);
  }, [q]);

  const load = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams();
    params.set("page", String(page));
    params.set("page_size", "10");
    if (status !== "all") params.set("status", status);
    if (role !== "all") params.set("role", role);
    if (debouncedQ) params.set("q", debouncedQ);
    const res = await appGet<MembersResponse>(`/api/v1/app/members?${params.toString()}`);
    setData(res);
    setSelected(new Set());
    setLoading(false);
  }, [page, role, status, debouncedQ]);

  useEffect(() => {
    const __t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(__t);
  }, [load]);

  const rows = useMemo(() => {
    const items = [...(data?.items ?? [])];
    items.sort((a, b) => {
      let cmp = 0;
      if (sortKey === "name") cmp = a.full_name.localeCompare(b.full_name);
      else if (sortKey === "role") cmp = a.role.localeCompare(b.role);
      else cmp = a.created_at.localeCompare(b.created_at);
      return sortDir === "asc" ? cmp : -cmp;
    });
    return items;
  }, [data, sortKey, sortDir]);

  const pendingIds = useMemo(
    () => rows.filter((r) => r.status === "pending").map((r) => r.id),
    [rows],
  );

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
  }

  function toggleSelected(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function approveOne(id: string, name: string) {
    setBusy(id);
    const res = await appPost<{ institutional_id: string }>(
      `/api/v1/app/members/${id}/approve`,
    );
    setBusy(null);
    if (res.ok) {
      push(
        "success",
        `${name} approved${res.data?.institutional_id ? ` · ID ${res.data.institutional_id}` : ""}`,
      );
      await load();
      onChanged();
    } else {
      push("error", res.error ?? "Could not approve this member.");
    }
  }

  async function approveSelected() {
    const ids = [...selected].filter((id) => pendingIds.includes(id));
    if (ids.length === 0) return;
    setBusy("bulk");
    let ok = 0;
    for (const id of ids) {
      const res = await appPost(`/api/v1/app/members/${id}/approve`);
      if (res.ok) ok += 1;
    }
    setBusy(null);
    push(
      ok === ids.length ? "success" : "error",
      ok === ids.length
        ? `${ok} enrollment${ok === 1 ? "" : "s"} approved`
        : `${ok} of ${ids.length} approved — try again for the rest`,
    );
    await load();
    onChanged();
  }

  async function exportCsv() {
    if (!rows.length || exporting) return;
    setExporting(true);

    // Export the full filtered result set, not just the visible page.
    const collected: MemberRow[] = [];
    try {
      for (let p = 1; p <= 20; p++) {
        const params = new URLSearchParams();
        params.set("page", String(p));
        params.set("page_size", "50");
        if (status !== "all") params.set("status", status);
        if (role !== "all") params.set("role", role);
        if (debouncedQ) params.set("q", debouncedQ);
        const res = await appGet<MembersResponse>(
          `/api/v1/app/members?${params.toString()}`,
        );
        if (!res) break;
        collected.push(...res.items);
        if (p >= res.pages || res.items.length === 0) break;
      }
    } catch {
      /* fall back to the rows already on screen */
    }

    const exportRows = (collected.length ? collected : rows).slice().sort((a, b) => {
      let cmp = 0;
      if (sortKey === "name") cmp = a.full_name.localeCompare(b.full_name);
      else if (sortKey === "role") cmp = a.role.localeCompare(b.role);
      else cmp = a.created_at.localeCompare(b.created_at);
      return sortDir === "asc" ? cmp : -cmp;
    });

    const header = [
      "Name",
      "Email",
      "Role",
      "Course",
      "Class",
      "Section",
      "Status",
      "Institutional ID",
      "Joined",
    ];
    const escape = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const csv = [
      header,
      ...exportRows.map((r) => [
        r.full_name,
        r.email,
        roleLabel(r.role),
        r.course ?? "",
        r.class ?? "",
        r.section ?? "",
        r.status,
        r.institutional_id ?? "",
        new Date(r.created_at).toISOString(),
      ]),
    ]
      .map((line) => line.map(escape).join(","))
      .join("\r\n");

    const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `edupro-members-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setExporting(false);
    push(
      "success",
      `CSV exported — ${exportRows.length} member${exportRows.length === 1 ? "" : "s"}.`,
    );
  }

  const hasPendingSelected = [...selected].some((id) => pendingIds.includes(id));
  const visibleCount = OPTIONAL_COLUMNS.filter((c) => visibleCols[c.key]).length;
  const colSpan = 3 + visibleCount;

  return (
    <section className="panel overflow-hidden">
      {/* toolbar */}
      <div className="flex flex-col gap-3 border-b border-line p-4 md:flex-row md:flex-wrap md:items-center">
        <div className="relative flex-1">
          <Search
            size={15}
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted"
          />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search name, email or institutional ID…"
            aria-label="Search members"
            className="input !py-2 !pl-9"
          />
        </div>
        <select
          value={role}
          onChange={(e) => {
            setRole(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by role"
          className="select"
        >
          <option value="all">All roles</option>
          <option value="student">Students</option>
          <option value="teacher">Teachers</option>
          <option value="college_admin">Admins</option>
        </select>
        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by status"
          className="select"
        >
          <option value="all">Any status</option>
          <option value="approved">Approved</option>
          <option value="pending">Pending</option>
          <option value="rejected">Rejected</option>
        </select>
        <button
          type="button"
          onClick={() => void exportCsv()}
          disabled={exporting || loading}
          className="btn btn-secondary"
        >
          {exporting ? (
            <Loader2 size={14} className="animate-spin" />
          ) : (
            <Download size={14} />
          )}
          {exporting ? "Exporting…" : "Export CSV"}
        </button>
        <div className="relative">
          <button
            type="button"
            onClick={() => setColsOpen((v) => !v)}
            className="btn btn-secondary"
            aria-expanded={colsOpen}
            aria-haspopup="true"
          >
            <Columns3 size={14} /> Columns
          </button>
          {colsOpen && (
            <>
              <button
                type="button"
                tabIndex={-1}
                aria-hidden
                onClick={() => setColsOpen(false)}
                className="fixed inset-0 z-10 cursor-default"
              />
              <div className="pop-in absolute right-0 top-11 z-20 w-52 rounded-xl border border-line bg-surface p-2 shadow-xl shadow-slate-950/15">
                <p className="px-2 py-1.5 text-[0.6rem] font-bold uppercase tracking-[0.12em] text-muted">
                  Visible columns
                </p>
                {OPTIONAL_COLUMNS.map((c) => (
                  <label
                    key={c.key}
                    className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-xs font-medium text-ink transition hover:bg-surface-2"
                  >
                    <input
                      type="checkbox"
                      className="h-3.5 w-3.5 accent-[var(--brand)]"
                      checked={visibleCols[c.key]}
                      onChange={(e) =>
                        setVisibleCols((prev) => ({
                          ...prev,
                          [c.key]: e.target.checked,
                        }))
                      }
                    />
                    {c.label}
                  </label>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      {/* bulk bar */}
      {selected.size > 0 && (
        <div className="pop-in flex flex-wrap items-center gap-3 border-b border-line bg-brand-soft/60 px-4 py-2.5">
          <span className="text-xs font-bold text-brand">
            {selected.size} selected
          </span>
          <button
            onClick={() => void approveSelected()}
            disabled={!hasPendingSelected || busy !== null}
            className="btn btn-primary !px-3 !py-1.5 !text-xs"
          >
            {busy === "bulk" ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <UserCheck size={13} />
            )}
            Approve selected
          </button>
          <button
            onClick={() => setSelected(new Set())}
            className="btn btn-ghost !px-2 !py-1.5 !text-xs"
          >
            Clear
          </button>
        </div>
      )}

      {/* table */}
      <div className="overflow-x-auto scrollbar-thin">
        <table className="w-full min-w-[820px] text-left text-sm">
          <thead>
            <tr className="border-b border-line bg-surface-2/60 text-[0.64rem] font-bold uppercase tracking-[0.1em] text-muted">
              <th className="w-10 px-4 py-3">
                <input
                  type="checkbox"
                  aria-label="Select all pending"
                  className="h-3.5 w-3.5 accent-[var(--brand)]"
                  checked={pendingIds.length > 0 && pendingIds.every((id) => selected.has(id))}
                  onChange={(e) => {
                    setSelected(
                      e.target.checked ? new Set(pendingIds) : new Set(),
                    );
                  }}
                />
              </th>
              <th className="px-4 py-3">
                <button
                  onClick={() => toggleSort("name")}
                  className="inline-flex items-center gap-1 hover:text-ink"
                >
                  Member
                  {sortKey === "name" &&
                    (sortDir === "asc" ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
                </button>
              </th>
              {visibleCols.role && (
                <th className="px-4 py-3">
                  <button
                    onClick={() => toggleSort("role")}
                    className="inline-flex items-center gap-1 hover:text-ink"
                  >
                    Role
                    {sortKey === "role" &&
                      (sortDir === "asc" ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
                  </button>
                </th>
              )}
              {visibleCols.class && <th className="px-4 py-3">Class</th>}
              {visibleCols.status && <th className="px-4 py-3">Status</th>}
              {visibleCols.institutional_id && (
                <th className="px-4 py-3">Institutional ID</th>
              )}
              {visibleCols.joined && (
                <th className="px-4 py-3">
                  <button
                    onClick={() => toggleSort("joined")}
                    className="inline-flex items-center gap-1 hover:text-ink"
                  >
                    Joined
                    {sortKey === "joined" &&
                      (sortDir === "asc" ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
                  </button>
                </th>
              )}
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {loading ? (
              Array.from({ length: 6 }).map((_, i) => (
                <tr key={i}>
                  <td colSpan={colSpan} className="px-4 py-3">
                    <div className="skeleton h-8 w-full" />
                  </td>
                </tr>
              ))
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={colSpan}>
                  <div className="py-14 text-center">
                    <Users className="mx-auto text-muted" size={26} />
                    <p className="mt-3 font-display text-base font-bold text-ink">
                      No members match these filters
                    </p>
                    <p className="mt-1 text-sm text-muted">
                      Try clearing the search or switching the status filter.
                    </p>
                  </div>
                </td>
              </tr>
            ) : (
              rows.map((r: MemberRow) => (
                <tr key={r.id} className="transition hover:bg-surface-2/50">
                  <td className="px-4 py-3">
                    {r.status === "pending" ? (
                      <input
                        type="checkbox"
                        aria-label={`Select ${r.full_name}`}
                        className="h-3.5 w-3.5 accent-[var(--brand)]"
                        checked={selected.has(r.id)}
                        onChange={() => toggleSelected(r.id)}
                      />
                    ) : null}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2.5">
                      <span className="monogram h-8 w-8 shrink-0 text-[0.6rem]" aria-hidden>
                        {initials(r.full_name)}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-[0.82rem] font-bold text-ink">
                          {r.full_name}
                        </p>
                        <p className="truncate text-[0.68rem] text-muted">{r.email}</p>
                        {(r.employee_id || r.department || r.designation) && (
                          <p className="truncate text-[0.68rem] text-muted">
                            {[r.employee_id, r.department, r.designation].filter(Boolean).join(" · ")}
                          </p>
                        )}
                      </div>
                    </div>
                  </td>
                  {visibleCols.role && (
                    <td className="px-4 py-3">
                      <span className="chip">{roleLabel(r.role)}</span>
                    </td>
                  )}
                  {visibleCols.class && (
                    <td className="px-4 py-3 text-[0.78rem] text-muted">
                      {[r.course, r.class, r.section && `Sec ${r.section}`]
                        .filter(Boolean)
                        .join(" · ") || "—"}
                    </td>
                  )}
                  {visibleCols.status && (
                    <td className="px-4 py-3">
                      <span className={`chip ${STATUS_TONE[r.status] ?? ""}`}>
                        {r.status}
                      </span>
                    </td>
                  )}
                  {visibleCols.institutional_id && (
                    <td className="px-4 py-3 font-mono text-[0.68rem] text-muted">
                      {r.institutional_id ?? "—"}
                    </td>
                  )}
                  {visibleCols.joined && (
                    <td className="px-4 py-3 text-[0.74rem] text-muted">
                      {timeAgo(r.created_at)}
                    </td>
                  )}
                  <td className="px-4 py-3 text-right">
                    {r.status === "pending" ? (
                      <button
                        onClick={() => void approveOne(r.id, r.full_name)}
                        disabled={busy !== null}
                        className="btn btn-primary !px-2.5 !py-1.5 !text-[0.7rem]"
                      >
                        {busy === r.id ? (
                          <Loader2 size={12} className="animate-spin" />
                        ) : (
                          <Check size={12} />
                        )}
                        Approve
                      </button>
                    ) : (
                      <span className="text-[0.7rem] font-medium text-muted">
                        {r.status === "approved"
                          ? r.role === "student"
                            ? "Enrolled"
                            : "Active"
                          : "—"}
                      </span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* footer / pagination */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3">
        <p className="text-xs text-muted">
          {data ? (
            <>
              Showing{" "}
              <span className="font-bold text-ink">
                {data.total === 0 ? 0 : (data.page - 1) * data.page_size + 1}–
                {Math.min(data.page * data.page_size, data.total)}
              </span>{" "}
              of <span className="font-bold text-ink">{data.total}</span> members
            </>
          ) : (
            "—"
          )}
        </p>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={!data || data.page <= 1 || loading}
            className="btn btn-secondary !px-2.5 !py-1.5"
            aria-label="Previous page"
          >
            <ChevronLeft size={14} />
          </button>
          <span className="text-xs font-bold text-ink">
            {data?.page ?? 1} / {Math.max(1, data?.pages ?? 1)}
          </span>
          <button
            onClick={() => setPage((p) => p + 1)}
            disabled={!data || data.page >= data.pages || loading}
            className="btn btn-secondary !px-2.5 !py-1.5"
            aria-label="Next page"
          >
            <ChevronRight size={14} />
          </button>
        </div>
      </div>
    </section>
  );
}

/** Small confirm helper for destructive actions inside the dashboard. */
export function ConfirmButton({
  onConfirm,
  children,
  className = "",
}: {
  onConfirm: () => void;
  children: React.ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  return open ? (
    <span className="inline-flex items-center gap-1">
      <button onClick={() => { onConfirm(); setOpen(false); }} className={`btn btn-danger !px-2.5 !py-1.5 !text-[0.7rem] ${className}`}>
        <Check size={12} /> Confirm
      </button>
      <button onClick={() => setOpen(false)} className="btn btn-ghost !px-2 !py-1.5" aria-label="Cancel">
        <X size={13} />
      </button>
    </span>
  ) : (
    <button onClick={() => setOpen(true)} className={`btn btn-ghost !px-2.5 !py-1.5 !text-[0.7rem] ${className}`}>
      {children}
    </button>
  );
}
