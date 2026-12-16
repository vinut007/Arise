import Link from "next/link";
import { GraduationCap } from "lucide-react";

export default function SiteFooter() {
  return (
    <footer className="mt-24 border-t border-white/5 bg-[#0b1120] text-slate-300">
      <div className="mx-auto grid max-w-6xl gap-10 px-5 py-14 md:grid-cols-4">
        <div className="md:col-span-2">
          <Link href="/" className="flex items-center gap-2.5" aria-label="EduPro home">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 via-violet-600 to-fuchsia-500 text-white shadow-lg shadow-indigo-500/25">
              <GraduationCap size={19} strokeWidth={2.2} />
            </span>
            <span className="font-display text-[1.15rem] font-extrabold tracking-tight text-white">
              Edu<span className="text-indigo-400">Pro</span>
            </span>
          </Link>
          <p className="mt-4 max-w-sm text-sm leading-relaxed text-slate-400">
            The operating system for modern colleges — examinations, analytics,
            results, ranks, events and public profiles in one tenant-isolated
            platform.
          </p>
          <div className="mt-6 inline-flex items-center gap-2 rounded-full border border-emerald-400/20 bg-emerald-400/10 px-3 py-1.5 text-xs font-medium text-emerald-300">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
            </span>
            All systems operational
          </div>
        </div>

        <div>
          <p className="font-display text-xs font-bold uppercase tracking-[0.14em] text-slate-500">
            Explore
          </p>
          <ul className="mt-4 space-y-2.5 text-sm text-slate-400">
            <li>
              <Link href="/colleges" className="transition hover:text-white">
                College directory
              </Link>
            </li>
            <li>
              <Link href="/#platform" className="transition hover:text-white">
                Platform features
              </Link>
            </li>
            <li>
              <Link href="/#roles" className="transition hover:text-white">
                Built for every role
              </Link>
            </li>
            <li>
              <Link href="/#how" className="transition hover:text-white">
                How it works
              </Link>
            </li>
          </ul>
        </div>

        <div>
          <p className="font-display text-xs font-bold uppercase tracking-[0.14em] text-slate-500">
            Institutions
          </p>
          <ul className="mt-4 space-y-2.5 text-sm text-slate-400">
            <li>
              <Link href="/register-college" className="transition hover:text-white">
                Register your college
              </Link>
            </li>
            <li>
              <Link href="/login" className="transition hover:text-white">
                Admin / teacher sign in
              </Link>
            </li>
            <li>
              <Link href="/login" className="transition hover:text-white">
                Student sign in
              </Link>
            </li>
            <li>
              <Link href="/colleges" className="transition hover:text-white">
                Public rankings
              </Link>
            </li>
          </ul>
        </div>
      </div>

      <div className="border-t border-white/5">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-5 py-5 text-xs text-slate-500 md:flex-row md:items-center md:justify-between">
          <span>© 2026 EduPro. Built for colleges that mean business.</span>
          <span className="font-mono text-[0.68rem] uppercase tracking-[0.14em]">
            DPDP-aware · tenant-isolated · audit-logged
          </span>
        </div>
      </div>
    </footer>
  );
}
