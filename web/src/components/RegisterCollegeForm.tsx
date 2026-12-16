"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowRight, CheckCircle2, Loader2, ShieldCheck } from "lucide-react";

const FIELDS: {
  name: string;
  label: string;
  placeholder: string;
  type?: string;
  span?: boolean;
  required?: boolean;
}[] = [
  { name: "name", label: "College name", placeholder: "Sunrise College of Engineering", span: true, required: true },
  { name: "email", label: "Official college email", placeholder: "registrar@college.edu", type: "email", span: true, required: true },
  { name: "principal_name", label: "Principal / authorized representative", placeholder: "Dr. Anitha Rao", required: true },
  { name: "phone", label: "Contact number", placeholder: "080-40001000", type: "tel" },
  { name: "website", label: "College website", placeholder: "https://college.edu" },
  { name: "affiliation_number", label: "Affiliation / registration no.", placeholder: "AICTE-2011-KA-4471" },
  { name: "state", label: "State", placeholder: "Karnataka" },
  { name: "city", label: "District / city", placeholder: "Bengaluru" },
  { name: "password", label: "College Admin password", placeholder: "At least 8 characters", type: "password", span: true, required: true },
];

export default function RegisterCollegeForm() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const fd = new FormData(e.currentTarget);
    const body: Record<string, string> = {};
    for (const [k, v] of fd.entries()) {
      if (typeof v === "string" && v.trim()) body[k] = v.trim();
    }
    try {
      const res = await fetch("/api/v1/public/register-college", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error ?? "Could not submit your application. Please try again.");
        return;
      }
      setDone(true);
    } catch {
      setError("Cannot reach the server. Please try again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="mt-8 text-center">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-success/10 text-success">
          <CheckCircle2 size={26} />
        </span>
        <h3 className="mt-4 font-display text-lg font-extrabold text-ink">
          Application received — pending verification
        </h3>
        <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-muted">
          Our platform team will review your institution. Once approved you receive
          your College ID (EDU-COL-…) and your College Admin account activates
          automatically — nothing is public until then.
        </p>
        <Link href="/login" className="btn btn-primary mt-6">
          Go to sign in <ArrowRight size={15} />
        </Link>
      </div>
    );
  }

  return (
    <form className="mt-8 grid gap-5 sm:grid-cols-2" onSubmit={onSubmit}>
      {error && (
        <p className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/5 px-3.5 py-2.5 text-xs font-semibold text-danger sm:col-span-2" role="alert">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" /> {error}
        </p>
      )}
      {FIELDS.map((f) => (
        <div key={f.name} className={f.span ? "sm:col-span-2" : ""}>
          <label htmlFor={`rc-${f.name}`} className="label">
            {f.label} {f.required && <span className="text-danger">*</span>}
          </label>
          <input
            id={`rc-${f.name}`}
            name={f.name}
            type={f.type ?? "text"}
            placeholder={f.placeholder}
            required={f.required}
            autoComplete={f.name === "password" ? "new-password" : "off"}
            className="input"
          />
        </div>
      ))}
      <div className="sm:col-span-2">
        <label htmlFor="rc-address" className="label">
          Address
        </label>
        <textarea
          id="rc-address"
          name="address"
          rows={3}
          placeholder="Street, area, city, state, PIN code"
          className="input resize-none"
        />
      </div>

      <label className="flex items-start gap-3 text-sm leading-relaxed text-muted sm:col-span-2">
        <input
          type="checkbox"
          required
          className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--brand)]"
        />
        <span>
          I am authorized to register this institution and agree to the
          platform&apos;s terms and privacy commitments (including DPDP-aware
          handling of student data).
        </span>
      </label>

      <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
        <button type="submit" disabled={busy} className="btn btn-primary">
          {busy ? <Loader2 size={15} className="animate-spin" /> : null}
          Submit for verification <ArrowRight size={15} />
        </button>
        <Link href="/login" className="text-sm font-semibold text-brand hover:underline">
          Already approved? Sign in
        </Link>
      </div>

      <p className="flex items-start gap-2.5 rounded-xl border border-dashed border-line bg-surface-2 p-3.5 text-xs leading-relaxed text-muted sm:col-span-2">
        <ShieldCheck size={14} className="mt-0.5 shrink-0 text-brand" />
        Nothing becomes public until the platform verifies your institution. Your
        College Admin credentials activate only after Super Admin approval.
      </p>
    </form>
  );
}
