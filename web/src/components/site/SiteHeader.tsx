"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { GraduationCap, Menu, X } from "lucide-react";
import { useState } from "react";
import ThemeToggle from "@/components/ui/ThemeToggle";

const NAV = [
  { href: "/colleges", label: "Colleges" },
  { href: "/#platform", label: "Platform" },
  { href: "/#roles", label: "For every role" },
  { href: "/#how", label: "How it works" },
];

export function Wordmark({ light = false }: { light?: boolean }) {
  return (
    <Link href="/" className="group flex items-center gap-2.5" aria-label="EduPro home">
      <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 via-violet-600 to-fuchsia-500 text-white shadow-lg shadow-indigo-500/30 transition group-hover:shadow-indigo-500/50">
        <GraduationCap size={19} strokeWidth={2.2} />
      </span>
      <span
        className={`font-display text-[1.15rem] font-extrabold tracking-tight ${
          light ? "text-white" : "text-ink"
        }`}
      >
        Edu<span className="text-brand">Pro</span>
      </span>
    </Link>
  );
}

export default function SiteHeader() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 border-b border-line glass">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
        <Wordmark />

        <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
          {NAV.map((item) => {
            const active =
              item.href.startsWith("/colleges") && pathname.startsWith("/colleges");
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`rounded-lg px-3 py-2 text-sm font-medium transition ${
                  active ? "text-ink bg-surface-2" : "text-muted hover:text-ink"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="hidden items-center gap-2 md:flex">
          <ThemeToggle />
          <Link href="/login" className="btn btn-ghost">
            Sign in
          </Link>
          <Link href="/register-college" className="btn btn-primary">
            Get started
          </Link>
        </div>

        <button
          type="button"
          className="grid h-9 w-9 place-items-center rounded-xl border border-line bg-surface text-ink md:hidden"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-label={open ? "Close menu" : "Open menu"}
        >
          {open ? <X size={18} /> : <Menu size={18} />}
        </button>
      </div>

      {open && (
        <div className="border-t border-line bg-surface px-5 py-4 md:hidden">
          <nav className="flex flex-col gap-1" aria-label="Mobile">
            {NAV.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setOpen(false)}
                className="rounded-lg px-3 py-2.5 text-sm font-medium text-muted hover:bg-surface-2 hover:text-ink"
              >
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="mt-4 flex items-center gap-2 border-t border-line pt-4">
            <ThemeToggle />
            <Link href="/login" className="btn btn-secondary flex-1" onClick={() => setOpen(false)}>
              Sign in
            </Link>
            <Link
              href="/register-college"
              className="btn btn-primary flex-1"
              onClick={() => setOpen(false)}
            >
              Get started
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}
