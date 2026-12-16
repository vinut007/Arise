import Link from "next/link";
import { ArrowLeft, Compass, GraduationCap } from "lucide-react";

export default function NotFound() {
  return (
    <div className="relative grid min-h-[70vh] place-items-center overflow-hidden px-5">
      <div aria-hidden className="absolute inset-0 hero-glow opacity-70" />
      <div
        aria-hidden
        className="absolute inset-0 bg-grid opacity-30 [mask-image:radial-gradient(ellipse_at_center,black,transparent_70%)]"
      />
      <div className="relative max-w-md text-center">
        <span className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-xl shadow-indigo-500/30">
          <GraduationCap size={28} />
        </span>
        <p className="kicker mt-6">404 · page not found</p>
        <h1 className="mt-2 font-display text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">
          This page has left the campus.
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-muted">
          The college profile does not exist, is not yet approved, or has been
          made private by the institution.
        </p>
        <div className="mt-7 flex flex-wrap justify-center gap-2.5">
          <Link href="/colleges" className="btn btn-primary">
            <Compass size={15} /> Browse directory
          </Link>
          <Link href="/" className="btn btn-secondary">
            <ArrowLeft size={15} /> Back home
          </Link>
        </div>
      </div>
    </div>
  );
}
