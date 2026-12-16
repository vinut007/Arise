import type { Metadata } from "next";
import { GraduationCap, ShieldCheck, Sparkles } from "lucide-react";
import RegisterTeacherForm from "@/components/RegisterTeacherForm";

export const metadata: Metadata = {
  title: "Register as a teacher",
  description:
    "Apply to join an approved college on EduPro. Your College Admin verifies your application and assigns your permanent Teacher ID.",
  robots: { index: false, follow: false },
};

export default function RegisterTeacherPage() {
  return (
    <div className="relative mx-auto w-full max-w-3xl px-5 py-14 lg:py-20">
      <div aria-hidden className="absolute inset-0 hero-glow opacity-50" />
      <div className="relative">
        <p className="inline-flex items-center gap-2 rounded-full border border-brand/25 bg-brand/10 px-3.5 py-1.5 text-[0.68rem] font-bold text-brand">
          <Sparkles size={12} /> For teachers
        </p>
        <h1 className="mt-5 font-display text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">
          Join your college on <span className="gradient-text">EduPro</span>.
        </h1>
        <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted sm:text-base">
          Choose your college and submit your details. Your College Admin verifies
          the request, assigns your Teacher ID, and only then does your account
          activate.
        </p>

        <div className="card mt-8 p-6 md:p-8">
          <div className="flex items-center gap-3 border-b border-line pb-5">
            <span className="grid h-11 w-11 place-items-center rounded-xl bg-brand-soft text-brand">
              <GraduationCap size={22} />
            </span>
            <div>
              <h2 className="font-display text-lg font-extrabold text-ink">Teacher registration</h2>
              <p className="text-xs text-muted">Pending College Admin approval · fields marked required</p>
            </div>
          </div>
          <div className="mt-6">
            <RegisterTeacherForm />
          </div>
          <p className="mt-6 flex items-start gap-2.5 rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3.5 text-xs leading-relaxed text-muted">
            <ShieldCheck size={14} className="mt-0.5 shrink-0 text-emerald-500" />
            <span>
              <span className="font-semibold text-ink">No access until approved.</span>{" "}
              Students can only join classrooms through teacher invitations — teachers
              can only join colleges through College Admin approval.
            </span>
          </p>
        </div>
      </div>
    </div>
  );
}
