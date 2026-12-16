"use client";

import { useCallback, useEffect, useState } from "react";
import { ShieldCheck, FileText, Award } from "lucide-react";

type Certificate = {
  id: string;
  title: string;
  course: string;
  exam_name: string;
  score: string;
  issued_on: string;
  verification_code: string;
  student_name: string | null;
};

export default function VerifiedCertificatesExamHallTicketsView() {
  const [role, setRole] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [certificates, setCertificates] = useState<Certificate[]>([]);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/v1/auth/me", { credentials: "include" })
      .then((r) => r.json())
      .then((d) => {
        if (alive) setRole(d.role ?? "");
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const loadCertificates = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/certificates", { credentials: "include" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setCertificates(data.items ?? []);
      setLoadError("");
    } catch {
      setLoadError("Could not load certificates. Please retry.");
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => void loadCertificates(), 0);
    return () => window.clearTimeout(t);
  }, [loadCertificates]);

  const downloadCertificate = useCallback((id: string, code: string) => {
    window.open(`/api/v1/certificates/download/${id}`, "_blank");
    setToast(`Certificate ${code} downloading…`);
  }, []);

  if (loading) return <p className="p-gutter-xl text-center">Loading…</p>;

  const isStaff = role === "teacher" || role === "college_admin" || role === "super_admin";

  return (
    <main className="flex-1 p-gutter-xl max-w-[1280px] w-full mx-auto flex flex-col gap-gutter-xl">
      <div className="flex items-center justify-between gap-4 px-4">
        <h1 className="font-title text-title-lg text-light-on-surface">
          Verified Certificates &amp; Hall Tickets
        </h1>
      </div>

      {toast && (
        <div
          role="status"
          className="mx-4 px-4 py-3 rounded border border-light-primary bg-light-secondary-container/40 text-body-sm text-light-on-surface flex items-center justify-between gap-3"
        >
          <span>{toast}</span>
          <button onClick={() => setToast(null)} className="underline text-label-sm" aria-label="Dismiss notification">
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-xl items-start">
        <section
          aria-label="Certificate list"
          className="lg:col-span-8 bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 flex flex-col gap-4"
        >
          <h2 className="font-title text-title-lg text-light-on-surface">
            {isStaff ? "Issued Certificates" : "My Certificates"}
          </h2>
          {loadError && (
            <p role="alert" className="text-body-sm text-light-error">
              {loadError}{" "}
              <button onClick={() => void loadCertificates()} className="underline">
                Retry
              </button>
            </p>
          )}
          <div className="space-y-3">
            {!loadError && certificates.length === 0 && (
              <p className="text-body-sm text-light-on-surface-variant">
                No certificates issued yet.
              </p>
            )}
            {certificates.map((cert) => (
              <div
                key={cert.id}
                className="p-4 rounded border border-light-outline-variant flex flex-wrap items-center justify-between gap-3 hover:bg-light-surface-container-high transition-colors"
              >
                <div className="flex items-center gap-3">
                  <Award size={18} className="text-light-primary" aria-hidden="true" />
                  <div>
                    <span className="font-medium text-light-on-surface">
                      {cert.student_name ?? cert.title}
                    </span>
                    <span className="text-body-sm text-light-on-surface-variant block">
                      {cert.course} • {cert.exam_name}
                    </span>
                    <span className="font-mono text-mono-sm text-light-on-surface-variant block">
                      {cert.verification_code}
                    </span>
                  </div>
                </div>
                <div className="text-right">
                  <span className="font-mono text-lg text-light-on-surface tabular-nums block">{cert.score}</span>
                  <span className="text-body-sm text-light-on-surface-variant">issued {cert.issued_on}</span>
                </div>
                <button
                  onClick={() => downloadCertificate(cert.id, cert.verification_code)}
                  className="px-3 py-1 rounded bg-light-primary text-light-on-primary text-xs hover:bg-light-primary-container transition-colors"
                >
                  Download
                </button>
              </div>
            ))}
          </div>
        </section>

        <section
          aria-label="Hall tickets"
          className="lg:col-span-4 bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 flex flex-col gap-4"
        >
          <h2 className="font-title text-title-lg text-light-on-surface">Hall Tickets</h2>
          <div className="space-y-3">
            {certificates.length === 0 ? (
              <p className="text-body-sm text-light-on-surface-variant">
                Hall tickets appear here once examinations are scheduled.
              </p>
            ) : (
              certificates.map((cert) => (
                <div
                  key={`hall-${cert.id}`}
                  className="p-3 rounded border border-light-outline-variant flex items-center justify-between"
                >
                  <div>
                    <span className="font-medium text-light-on-surface block">
                      {cert.student_name ?? "Student"}
                    </span>
                    <span className="text-body-sm text-light-on-surface-variant">{cert.course}</span>
                  </div>
                  <FileText size={16} className="text-light-on-surface-variant" aria-hidden="true" />
                </div>
              ))
            )}
          </div>
          <div className="flex items-center justify-center gap-2 text-body-xs text-light-on-surface-variant pt-3 border-t border-light-outline-variant">
            <ShieldCheck size={14} className="text-success" aria-hidden="true" />
            Every certificate carries a public verification code.
          </div>
        </section>
      </div>
    </main>
  );
}
