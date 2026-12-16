"use client";

import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  ClipboardList,
  Command,
  ExternalLink,
  GraduationCap,
  Keyboard,
  LifeBuoy,
  ShieldCheck,
  Trophy,
} from "lucide-react";
import { roleLabel } from "@/lib/app-api";
import SupportDesk from "@/components/dashboard/SupportDesk";

const DEMO_ACCOUNTS: { role: string; email: string; password: string; lands: string }[] = [
  { role: "College admin", email: "admin@sunrise.demo", password: "Admin@1234", lands: "Approvals · roster · analytics" },
  { role: "Teacher", email: "teacher1@sunrise.demo", password: "Teacher@1234", lands: "Exam studio · control centre" },
  { role: "Student", email: "student001@sunrise.demo", password: "Student@1234", lands: "Exam portal · results" },
  { role: "Super admin", email: "super@edupro.demo", password: "Super@1234", lands: "Every college · approvals" },
];

const SHORTCUTS: { keys: string; action: string }[] = [
  { keys: "Ctrl / Cmd + K", action: "Open the command palette — jump to any page or search colleges" },
  { keys: "← → (in an exam)", action: "Previous / next question" },
  { keys: "Esc", action: "Close dialogs, palette and notifications" },
  { keys: "Tab / Shift + Tab", action: "Move through controls — every action is keyboard reachable" },
];

export default function HelpView({ role }: { role: string }) {
  return (
    <div className="space-y-4">
      <div>
        <p className="kicker">Preferences</p>
        <h2 className="mt-1 font-display text-xl font-extrabold tracking-tight text-ink">
          Help &amp; support
        </h2>
        <p className="mt-1 text-sm text-muted">
          Everything you need to run EduPro smoothly as a {roleLabel(role).toLowerCase()}.
        </p>
      </div>

      <SupportDesk role={role} variant="user" />

      <div className="grid gap-3 lg:grid-cols-2">
        <div className="panel p-4">
          <div className="flex items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-soft text-brand">
              <ClipboardList size={16} />
            </span>
            <h3 className="font-display text-sm font-extrabold text-ink">Getting started</h3>
          </div>
          <ol className="mt-3 space-y-2.5 text-xs leading-relaxed text-muted">
            <li className="flex gap-2">
              <span className="font-bold text-brand">1.</span>
              <span><span className="font-bold text-ink">Approvals first.</span> New members and colleges appear in the approval queue — approve once and records go live everywhere.</span>
            </li>
            <li className="flex gap-2">
              <span className="font-bold text-brand">2.</span>
              <span><span className="font-bold text-ink">Build in the Exam Studio.</span> Set details, add questions (or import JSON / Excel), choose rules and schedule, then publish to a course · class · section.</span>
            </li>
            <li className="flex gap-2">
              <span className="font-bold text-brand">3.</span>
              <span><span className="font-bold text-ink">Monitor live.</span> The control centre shows who is writing, autosave progress and pending descriptive answers.</span>
            </li>
            <li className="flex gap-2">
              <span className="font-bold text-brand">4.</span>
              <span><span className="font-bold text-ink">Release results.</span> Marks, percentages and pass/fail become visible only after you publish — answer keys never leave the server.</span>
            </li>
          </ol>
        </div>

        <div className="panel p-4">
          <div className="flex items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-soft text-brand">
              <Keyboard size={16} />
            </span>
            <h3 className="font-display text-sm font-extrabold text-ink">Keyboard shortcuts</h3>
          </div>
          <ul className="mt-3 divide-y divide-line">
            {SHORTCUTS.map((s) => (
              <li key={s.keys} className="flex items-start justify-between gap-3 py-2.5">
                <span className="text-xs leading-relaxed text-muted">{s.action}</span>
                <kbd className="shrink-0 rounded-md border border-line bg-surface-2 px-1.5 py-0.5 font-mono text-[0.62rem] font-bold text-ink">
                  {s.keys}
                </kbd>
              </li>
            ))}
          </ul>
          <p className="mt-2 flex items-center gap-1.5 text-[0.64rem] text-muted">
            <Command size={11} className="text-brand" />
            Tip: press Ctrl+K and type “exams”, “results” or a college name.
          </p>
        </div>

        <div className="panel p-4">
          <div className="flex items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-soft text-brand">
              <ShieldCheck size={16} />
            </span>
            <h3 className="font-display text-sm font-extrabold text-ink">Demo accounts</h3>
          </div>
          <ul className="mt-3 divide-y divide-line">
            {DEMO_ACCOUNTS.map((a) => (
              <li key={a.email} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-ink">{a.role}</p>
                  <p className="truncate font-mono text-[0.64rem] text-muted">{a.email}</p>
                </div>
                <div className="text-right">
                  <p className="font-mono text-[0.64rem] font-bold text-ink">{a.password}</p>
                  <p className="text-[0.6rem] text-muted">{a.lands}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="panel p-4">
          <div className="flex items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-soft text-brand">
              <LifeBuoy size={16} />
            </span>
            <h3 className="font-display text-sm font-extrabold text-ink">Support</h3>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-muted">
            Stuck on an approval, an exam window or a result release? Use the live
            chat above — the EduPro Assistant replies instantly and the Platform
            Super Admin receives your request in their Support Desk inbox. Include
            the exam title and the time it happened for the fastest fix.
          </p>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            <Link href="/colleges" className="btn btn-secondary justify-start">
              <ExternalLink size={14} /> Public directory
            </Link>
            <Link href="/" className="btn btn-secondary justify-start">
              <GraduationCap size={14} /> Marketing site
            </Link>
          </div>
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-line bg-surface-2/40 px-3 py-2.5">
            <BookOpen size={13} className="mt-0.5 shrink-0 text-brand" />
            <p className="text-[0.66rem] leading-relaxed text-muted">
              <span className="font-bold text-ink">Privacy note:</span> students only
              appear on public rankings if they opt in. Answer keys, rubrics and
              contact details are never public.
            </p>
          </div>
          <p className="mt-3 flex items-center gap-1.5 text-[0.64rem] font-semibold text-muted">
            <Trophy size={11} className="text-brand" />
            Good luck this term
            <ArrowRight size={11} />
          </p>
        </div>
      </div>
    </div>
  );
}
