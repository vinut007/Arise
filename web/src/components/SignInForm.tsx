"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  ArrowRight,
  Building2,
  Eye,
  EyeOff,
  GraduationCap,
  Loader2,
  UserCheck,
} from "lucide-react";

const DEMO = [
  {
    label: "College admin",
    email: "admin@sunrise.demo",
    password: "Admin@1234",
    icon: UserCheck,
  },
  {
    label: "Teacher",
    email: "teacher1@sunrise.demo",
    password: "Teacher@1234",
    icon: Building2,
  },
  {
    label: "Student",
    email: "student001@sunrise.demo",
    password: "Student@1234",
    icon: GraduationCap,
  },
];

export default function SignInForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<string | null>(null);

  async function submit(emailValue: string, passwordValue: string, who: string) {
    setError(null);
    setLoading(who);

    try {
      const res = await fetch("/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          email: emailValue.trim(),
          password: passwordValue,
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setError(
          res.status === 429
            ? "Too many failed attempts. This account is locked for 15 minutes."
            : (data?.error ?? "Sign in failed. Please try again."),
        );
        return;
      }

      router.push("/dashboard");
      router.refresh();
    } catch {
      setError("Cannot reach the server. Is the backend running on :3001?");
    } finally {
      setLoading(null);
    }
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    void submit(email, password, "form");
  }

  return (
    <div>
      {error && (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2.5 rounded border border-danger/30 bg-danger/10 px-3 py-2.5 text-[0.8rem] text-danger"
        >
          <span>{error}</span>
        </div>
      )}

      <form className="flex flex-col gap-4" onSubmit={onSubmit}>
        <div>
          <label htmlFor="email" className="label">
            Institutional email
          </label>
          <input
            id="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@sunrise.edu"
            className="input min-h-11"
          />
        </div>

        <div>
          <div className="flex items-center justify-between">
            <label htmlFor="password" className="label !mb-0">
              Password
            </label>
            <span className="text-[0.68rem] font-medium text-muted">
              12-hour session
            </span>
          </div>
          <div className="relative mt-1.5">
            <input
              id="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••••••"
              className="input min-h-11 !pr-10"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              className="absolute right-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded text-muted transition hover:text-ink"
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          </div>
        </div>

        <button
          type="submit"
          disabled={loading !== null}
          className="btn btn-primary min-h-11 w-full"
        >
          {loading === "form" ? (
            <>
              <Loader2 size={16} className="animate-spin" /> Signing in…
            </>
          ) : (
            "Sign In to Workspace"
          )}
        </button>
      </form>

      <div className="mt-4 flex items-center justify-between gap-3 border-t border-line pt-3">
        <span className="text-[0.76rem] text-muted">New student?</span>
        <Link
          href="/colleges"
          className="text-[0.76rem] font-semibold text-brand hover:underline"
        >
          Join via Teacher QR / Invite Link
        </Link>
      </div>

      <div className="mt-5 rounded border border-line bg-surface-2/50 p-3">
        <p className="text-[0.66rem] font-semibold text-muted">Demo accounts</p>
        <div className="mt-2 grid gap-1.5">
          {DEMO.map((d) => (
            <button
              key={d.email}
              type="button"
              disabled={loading !== null}
              onClick={() => void submit(d.email, d.password, d.label)}
              className="group flex items-center gap-2.5 rounded border border-line bg-surface px-2.5 py-2 text-left transition hover:border-brand/50 disabled:opacity-60"
            >
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded bg-surface-2 text-brand">
                {loading === d.label ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <d.icon size={14} />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[0.76rem] font-semibold text-ink">
                  {d.label}
                </span>
                <span className="block truncate font-mono text-[0.62rem] text-muted">
                  {d.email}
                </span>
              </span>
              <ArrowRight
                size={13}
                className="shrink-0 text-muted transition group-hover:translate-x-0.5 group-hover:text-brand"
              />
            </button>
          ))}
        </div>
        <p className="mt-2 text-center font-mono text-[0.6rem] text-muted">
          student001 … student100 · Student@1234
        </p>
      </div>
    </div>
  );
}
