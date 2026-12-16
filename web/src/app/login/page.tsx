import type { Metadata } from "next";
import Link from "next/link";
import { GraduationCap } from "lucide-react";
import SignInForm from "@/components/SignInForm";

export const metadata: Metadata = {
  title: "Sign in",
  robots: { index: false, follow: false },
};

export default function LoginPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-bg px-4 py-12 sm:px-6">
      <main className="flex w-full max-w-[440px] flex-col gap-6">
        {/* brand header */}
        <div className="flex flex-col items-center gap-2 text-center">
          <span className="grid h-12 w-12 place-items-center rounded-md bg-brand text-[#dce1ff] dark:bg-[#24305c]">
            <GraduationCap size={24} aria-hidden />
          </span>
          <h1 className="font-display text-[1.6rem] font-semibold leading-tight text-ink">
            Sign in to EduPro
          </h1>
          <p className="max-w-sm text-[0.8rem] leading-relaxed text-muted">
            Enter your institutional account. Your college and role are detected
            automatically.
          </p>
        </div>

        {/* sign-in card */}
        <section className="rounded-lg border border-line bg-surface p-6">
          <SignInForm />
        </section>

        {/* security footer */}
        <p className="text-center font-mono text-[0.66rem] leading-relaxed text-muted">
          Argon2id KDF · HttpOnly session cookie · Tenant-scoped API
        </p>
        <p className="text-center">
          <Link
            href="/"
            className="text-[0.72rem] font-semibold text-brand hover:underline"
          >
            Back to EduPro
          </Link>
        </p>
      </main>
    </div>
  );
}
