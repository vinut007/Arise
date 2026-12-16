"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowRight, CheckCircle2, Loader2, ShieldCheck } from "lucide-react";
import { appGet, appPost } from "@/lib/app-api";

type CollegeOption = { slug: string; name: string; city: string | null; state: string | null };

export default function RegisterTeacherForm() {
  const [colleges, setColleges] = useState<CollegeOption[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      const data = await appGet<{ items: CollegeOption[] }>("/api/v1/public/colleges?per_page=50");
      if (alive) setColleges(data?.items ?? []);
    })();
    return () => {
      alive = false;
    };
  }, []);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const fd = new FormData(e.currentTarget);
    const get = (k: string) => {
      const v = fd.get(k);
      return typeof v === "string" && v.trim() ? v.trim() : undefined;
    };
    const res = await appPost("/api/v1/auth/register-teacher", {
      full_name: get("full_name"),
      email: get("email"),
      phone: get("phone"),
      password: get("password"),
      college_slug: get("college_slug"),
      employee_id: get("employee_id"),
      department: get("department"),
      designation: get("designation"),
      qualification: get("qualification"),
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error ?? "Could not submit your application.");
      return;
    }
    setDone(true);
  }

  if (done) {
    return (
      <div className="text-center">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-success/10 text-success">
          <CheckCircle2 size={26} />
        </span>
        <h3 className="mt-4 font-display text-lg font-extrabold text-ink">
          Application submitted — awaiting College Admin approval
        </h3>
        <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-muted">
          Your account stays inactive until your college approves it. Once approved
          you receive your permanent Teacher ID and can sign in immediately.
        </p>
        <Link href="/login" className="btn btn-primary mt-6">
          Go to sign in <ArrowRight size={15} />
        </Link>
      </div>
    );
  }

  return (
    <form className="grid gap-5 sm:grid-cols-2" onSubmit={onSubmit}>
      {error && (
        <p className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/5 px-3.5 py-2.5 text-xs font-semibold text-danger sm:col-span-2" role="alert">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" /> {error}
        </p>
      )}

      <div className="sm:col-span-2">
        <label htmlFor="rt-college" className="label">
          College <span className="text-danger">*</span>
        </label>
        <select id="rt-college" name="college_slug" required className="select w-full">
          <option value="">Select your college…</option>
          {colleges.map((c) => (
            <option key={c.slug} value={c.slug}>
              {c.name}
              {[c.city, c.state].filter(Boolean).length ? ` — ${[c.city, c.state].filter(Boolean).join(", ")}` : ""}
            </option>
          ))}
        </select>
        {colleges.length === 0 && (
          <p className="mt-1 text-[0.66rem] text-muted">
            No approved colleges are listed yet. If your college is new, ask them to register first.
          </p>
        )}
      </div>

      <div>
        <label htmlFor="rt-name" className="label">Full name <span className="text-danger">*</span></label>
        <input id="rt-name" name="full_name" required autoComplete="name" placeholder="Prof. Rajesh Kumar" className="input" />
      </div>
      <div>
        <label htmlFor="rt-email" className="label">Email <span className="text-danger">*</span></label>
        <input id="rt-email" name="email" type="email" required autoComplete="email" placeholder="you@college.edu" className="input" />
      </div>
      <div>
        <label htmlFor="rt-phone" className="label">Phone number</label>
        <input id="rt-phone" name="phone" type="tel" autoComplete="tel" placeholder="+91 …" className="input" />
      </div>
      <div>
        <label htmlFor="rt-password" className="label">Password <span className="text-danger">*</span></label>
        <input id="rt-password" name="password" type="password" required minLength={8} autoComplete="new-password" placeholder="At least 8 characters" className="input" />
      </div>
      <div>
        <label htmlFor="rt-employee" className="label">Employee ID</label>
        <input id="rt-employee" name="employee_id" placeholder="SUNR-EMP-001 (assigned by your college)" className="input" />
      </div>
      <div>
        <label htmlFor="rt-department" className="label">Department</label>
        <input id="rt-department" name="department" placeholder="Computer Science" className="input" />
      </div>
      <div>
        <label htmlFor="rt-designation" className="label">Designation</label>
        <input id="rt-designation" name="designation" placeholder="Assistant Professor" className="input" />
      </div>
      <div>
        <label htmlFor="rt-qualification" className="label">Qualification (optional)</label>
        <input id="rt-qualification" name="qualification" placeholder="M.Tech, PhD" className="input" />
      </div>

      <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
        <button type="submit" disabled={busy} className="btn btn-primary">
          {busy ? <Loader2 size={15} className="animate-spin" /> : null}
          Submit for approval <ArrowRight size={15} />
        </button>
        <Link href="/login" className="text-sm font-semibold text-brand hover:underline">
          Already approved? Sign in
        </Link>
      </div>

      <p className="flex items-start gap-2.5 rounded-xl border border-dashed border-line bg-surface-2 p-3.5 text-xs leading-relaxed text-muted sm:col-span-2">
        <ShieldCheck size={14} className="mt-0.5 shrink-0 text-brand" />
        Your account activates only after your College Admin approves this request
        and assigns your permanent Teacher ID.
      </p>
    </form>
  );
}
