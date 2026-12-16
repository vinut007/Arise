"use client";

import { useState, useEffect } from "react";
import { ShieldCheck } from "lucide-react";

export default function SystemErrorEmptyStatesView() {
  const [role, setRole] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/v1/auth/me", { credentials: "include" })
      .then((r) => r.json())
      .then((d) => setRole(d.role ?? ""))
      .then(() => setLoading(false));
  }, []);

  if (loading) return <p className="p-gutter-xl text-center">Loading…</p>;

  return (
    <main className="flex-1 p-gutter-xl max-w-[1280px] w-full mx-auto flex flex-col gap-4">
      <div className="p-6 rounded bg-light-surface-container-low text-center">
        <span className="material-symbols-outlined text-4xl text-light-on-surface">error</span>
        <h3 className="font-title text-title-md text-light-on-surface mt-3">Access Denied</h3>
        <p className="text-body-sm text-light-on-surface-variant mt-2">You don&apos;t have permission to access this resource.</p>
        <button className="mt-4 px-4 py-2 rounded bg-light-primary text-light-on-primary">Go Home</button>
      </div>
    </main>
  );
}