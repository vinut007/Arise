"use client";

import { useState, useEffect } from "react";
import { Settings } from "lucide-react";

export default function SettingsMultiTenantBrandingDarkModeAccessibilityView() {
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
        <h1 className="font-title text-title-lg text-light-on-surface">Settings &amp; Branding</h1>
      </div>
    </main>
  );
}