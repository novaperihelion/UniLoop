import Link from "next/link";

export default function OfflinePage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-10 text-center">
      <div className="card-shadow rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-7">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-lg font-bold text-[var(--accent)]">
          !
        </div>
        <h1 className="mt-4 text-xl font-bold tracking-tight">You&apos;re offline</h1>
        <p className="mt-2 text-sm text-[var(--ink-muted)]">
          UniLoop needs an internet connection to check live seat counts and prevent double bookings.
        </p>
        <Link
          href="/"
          className="mt-6 inline-flex h-11 w-full items-center justify-center rounded-2xl bg-[var(--accent)] text-sm font-semibold text-white hover:bg-[var(--accent-hover)]"
        >
          Try again
        </Link>
      </div>
    </main>
  );
}
