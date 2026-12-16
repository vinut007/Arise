"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock3,
  GraduationCap,
  Loader2,
  ShieldCheck,
  Users,
} from "lucide-react";
import { appGet, appPost, fmtDateTime } from "@/lib/app-api";

type JoinInfo = {
  available: boolean;
  reason: string;
  group: {
    id: string;
    group_code: string;
    course: string;
    class_level: string;
    section: string;
    subject: string | null;
    scope: "subject" | "class";
    college_name: string;
    teacher_name: string;
    max_students: number;
    seats_left: number;
    expires_at: string;
  };
};

export default function JoinPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [info, setInfo] = useState<JoinInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [form, setForm] = useState({
    full_name: "",
    email: "",
    phone: "",
    password: "",
    college_reg_number: "",
  });

  useEffect(() => {
    let alive = true;
    (async () => {
      const data = await appGet<JoinInfo>(`/api/v1/public/join/${token}`);
      if (!alive) return;
      setInfo(data);
      setLoading(false);
    })();
    return () => {
      alive = false;
    };
  }, [token]);

  function update(field: keyof typeof form, value: string) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await appPost<{ request_id: string; group_code: string }>(
      `/api/v1/public/join/${token}`,
      {
        full_name: form.full_name.trim(),
        email: form.email.trim(),
        phone: form.phone.trim() || undefined,
        password: form.password,
        college_reg_number: form.college_reg_number.trim() || undefined,
      },
    );
    setBusy(false);
    if (!res.ok || !res.data) {
      setError(res.error ?? "Could not submit your registration request.");
      return;
    }
    setDone(res.data.request_id);
  }

  const group = info?.group;

  return (
    <div className="relative mx-auto w-full max-w-xl px-5 py-14 lg:py-20">
      <div aria-hidden className="absolute inset-0 hero-glow opacity-50" />
      <div className="relative">
        <p className="inline-flex items-center gap-2 rounded-full border border-brand/25 bg-brand/10 px-3.5 py-1.5 text-[0.68rem] font-bold text-brand">
          <GraduationCap size={12} /> Student invitation
        </p>
        <h1 className="mt-5 font-display text-3xl font-extrabold tracking-tight text-ink">
          Join your classroom
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          Your teacher invited you — your course, class and section are assigned
          automatically. Enrollment activates after teacher approval.
        </p>

        {loading ? (
          <div className="card mt-8 space-y-3 p-6">
            <div className="skeleton h-5 w-2/3" />
            <div className="skeleton h-4 w-1/2" />
            <div className="skeleton h-10 w-full" />
            <div className="skeleton h-10 w-full" />
          </div>
        ) : !info || !group ? (
          <div className="card mt-8 p-6 text-center">
            <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-danger/10 text-danger">
              <AlertTriangle size={22} />
            </span>
            <h2 className="mt-3 font-display text-base font-extrabold text-ink">Invitation not found</h2>
            <p className="mx-auto mt-1 max-w-sm text-sm text-muted">
              This link is invalid or has been replaced. Ask your teacher for a fresh QR code or link.
            </p>
          </div>
        ) : done ? (
          <div className="card mt-8 p-6 text-center">
            <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-success/10 text-success">
              <CheckCircle2 size={26} />
            </span>
            <h2 className="mt-4 font-display text-lg font-extrabold text-ink">
              Request submitted — awaiting teacher approval
            </h2>
            <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-muted">
              Request <span className="font-mono font-bold text-ink">REQ-{done.slice(0, 8).toUpperCase()}</span> is
              with {group.teacher_name}. Once approved you receive your permanent
              Student ID and can sign in with the email and password you just chose.
            </p>
            <Link href="/login" className="btn btn-primary mt-6">
              Go to sign in <ArrowRight size={15} />
            </Link>
          </div>
        ) : (
          <>
            <div className="card mt-8 p-5">
              <div className="flex items-start gap-3">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand">
                  <BookOpen size={19} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-display text-base font-extrabold leading-snug text-ink">
                    {group.course} — {group.class_level}
                    {group.scope === "subject" && group.subject ? ` · ${group.subject}` : ""}
                  </p>
                  <p className="mt-0.5 text-xs text-muted">
                    {group.college_name} · Section {group.section} · {group.teacher_name}
                  </p>
                </div>
                <span className="chip font-mono !tracking-normal">{group.group_code}</span>
              </div>
              <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg border border-line bg-surface-2/50 px-2 py-2">
                  <p className="flex items-center justify-center gap-1 text-[0.58rem] font-bold uppercase tracking-wider text-muted">
                    <Users size={10} /> Seats left
                  </p>
                  <p className="mt-0.5 font-display text-sm font-extrabold text-ink">{group.seats_left}</p>
                </div>
                <div className="rounded-lg border border-line bg-surface-2/50 px-2 py-2">
                  <p className="flex items-center justify-center gap-1 text-[0.58rem] font-bold uppercase tracking-wider text-muted">
                    <Clock3 size={10} /> Closes
                  </p>
                  <p className="mt-0.5 truncate text-[0.68rem] font-bold text-ink">{fmtDateTime(group.expires_at)}</p>
                </div>
                <div className="rounded-lg border border-line bg-surface-2/50 px-2 py-2">
                  <p className="text-[0.58rem] font-bold uppercase tracking-wider text-muted">Enrollment</p>
                  <p className="mt-0.5 text-[0.68rem] font-bold capitalize text-ink">
                    {group.scope === "subject" ? "Subject group" : "Entire class"}
                  </p>
                </div>
              </div>
            </div>

            {info.available ? (
              <form onSubmit={onSubmit} className="card mt-4 space-y-4 p-5">
                {error && (
                  <p className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/5 px-3.5 py-2.5 text-xs font-semibold text-danger" role="alert">
                    <AlertTriangle size={14} className="mt-0.5 shrink-0" /> {error}
                  </p>
                )}
                <div>
                  <label htmlFor="join-name" className="label">Student full name <span className="text-danger">*</span></label>
                  <input id="join-name" required autoComplete="name" value={form.full_name} onChange={(e) => update("full_name", e.target.value)} placeholder="Your full name" className="input" />
                </div>
                <div>
                  <label htmlFor="join-email" className="label">Email <span className="text-danger">*</span></label>
                  <input id="join-email" type="email" required autoComplete="email" value={form.email} onChange={(e) => update("email", e.target.value)} placeholder="you@example.com" className="input" />
                  <p className="mt-1 text-[0.64rem] text-muted">You’ll sign in with this email + password after approval.</p>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="join-phone" className="label">Phone (optional)</label>
                    <input id="join-phone" type="tel" autoComplete="tel" value={form.phone} onChange={(e) => update("phone", e.target.value)} placeholder="+91 …" className="input" />
                  </div>
                  <div>
                    <label htmlFor="join-reg" className="label">College registration no. (optional)</label>
                    <input id="join-reg" value={form.college_reg_number} onChange={(e) => update("college_reg_number", e.target.value)} placeholder="e.g. 2024-BCA-017" className="input" />
                  </div>
                </div>
                <div>
                  <label htmlFor="join-password" className="label">Password <span className="text-danger">*</span></label>
                  <input id="join-password" type="password" required minLength={8} autoComplete="new-password" value={form.password} onChange={(e) => update("password", e.target.value)} placeholder="At least 8 characters" className="input" />
                </div>
                <button type="submit" disabled={busy} className="btn btn-primary w-full !py-3">
                  {busy ? <Loader2 size={15} className="animate-spin" /> : <ShieldCheck size={15} />}
                  Submit registration request
                </button>
                <p className="text-center text-[0.64rem] leading-relaxed text-muted">
                  No college or classroom selection needed — everything above was assigned by your teacher’s invitation. Enrollment requires teacher approval.
                </p>
              </form>
            ) : (
              <div className="card mt-4 p-5 text-center">
                <p className="flex items-center justify-center gap-2 text-sm font-bold text-warning">
                  <AlertTriangle size={16} /> Registration closed
                </p>
                <p className="mt-1 text-sm text-muted">{info.reason}</p>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
