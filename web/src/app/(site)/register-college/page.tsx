import type { Metadata } from "next";
import {
  BadgeCheck,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Rocket,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import RegisterCollegeForm from "@/components/RegisterCollegeForm";

export const metadata: Metadata = {
  title: "Register your college",
  description:
    "Register your institution on EduPro — institutional details, affiliation and verification. Your college becomes public only after platform approval.",
  robots: { index: false, follow: false },
};

const STEPS = [
  {
    icon: Building2,
    title: "You submit",
    body: "Institutional details, affiliation number and verification documents.",
  },
  {
    icon: ClipboardCheck,
    title: "We verify",
    body: "The platform team checks the institution — usually within 3 days.",
  },
  {
    icon: Rocket,
    title: "You go live",
    body: "Add teachers, import students and create your first exam.",
  },
];

export default function RegisterCollegePage() {
  return (
    <div className="relative">
      <div aria-hidden className="absolute inset-0 hero-glow opacity-60" />
      <div className="relative mx-auto grid max-w-6xl gap-12 px-5 py-16 lg:grid-cols-[1fr_1.15fr] lg:py-24">
        {/* explainer */}
        <div>
          <p className="inline-flex items-center gap-2 rounded-full border border-brand/25 bg-brand/10 px-3.5 py-1.5 text-[0.68rem] font-bold text-brand">
            <Sparkles size={12} /> For institutions
          </p>
          <h1 className="mt-5 font-display text-[clamp(2rem,4.5vw,3.4rem)] font-extrabold leading-[1.05] tracking-[-0.03em] text-ink">
            Register your college on <span className="gradient-text">EduPro</span>.
          </h1>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-muted sm:text-base">
            Submit your institutional details for verification. Nothing becomes
            public — and no teacher or student can join — until the platform
            approves your account.
          </p>

          <ol className="mt-9 space-y-4">
            {STEPS.map((s, i) => (
              <li key={s.title} className="card flex items-start gap-4 p-5">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-md shadow-indigo-500/25">
                  <s.icon size={18} />
                </span>
                <div>
                  <p className="flex items-center gap-2 font-display text-sm font-bold text-ink">
                    <span className="text-[0.62rem] font-extrabold text-muted">0{i + 1}</span>
                    {s.title}
                  </p>
                  <p className="mt-1 text-sm leading-relaxed text-muted">{s.body}</p>
                </div>
              </li>
            ))}
          </ol>

          <div className="mt-8 flex items-start gap-2.5 rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4 text-sm text-muted">
            <ShieldCheck size={16} className="mt-0.5 shrink-0 text-emerald-500" />
            <span>
              <span className="font-semibold text-ink">Your data stays isolated.</span>{" "}
              Every college is a separate tenant — cross-college data access is
              blocked at the query layer.
            </span>
          </div>

          <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-xs font-medium text-muted">
            {["No setup fee", "Approval in 3 days", "Cancel anytime"].map((t) => (
              <li key={t} className="inline-flex items-center gap-1.5">
                <CheckCircle2 size={12} className="text-emerald-500" /> {t}
              </li>
            ))}
          </ul>
        </div>

        {/* form card */}
        <div className="card h-fit p-6 md:p-9">
          <div className="flex items-center gap-3 border-b border-line pb-5">
            <span className="grid h-11 w-11 place-items-center rounded-xl bg-brand-soft text-brand">
              <BadgeCheck size={22} />
            </span>
            <div>
              <h2 className="font-display text-lg font-extrabold text-ink">
                Institution registration
              </h2>
              <p className="text-xs text-muted">
                Takes about 4 minutes · fields marked required
              </p>
            </div>
          </div>
          <RegisterCollegeForm />
        </div>
      </div>
    </div>
  );
}
