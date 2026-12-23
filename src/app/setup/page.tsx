import Link from "next/link";

export default function SetupPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center px-5 py-10">
      <div className="card-shadow rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-7">
        <span className="inline-block rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-semibold text-[var(--accent)]">
          First-time setup
        </span>
        <h1 className="mt-4 text-2xl font-bold tracking-tight">Connect Supabase to start UniLoop</h1>
        <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">
          Environment variables are not set yet. Copy <code className="rounded bg-[var(--surface-muted)] px-1.5 py-0.5 text-xs">.env.example</code> to{" "}
          <code className="rounded bg-[var(--surface-muted)] px-1.5 py-0.5 text-xs">.env.local</code> and add your Supabase project URL and anon key.
        </p>
        <ol className="mt-5 space-y-2.5 text-sm text-[var(--ink)]">
          <li>1. Create a free Supabase project and copy Project URL &amp; anon key.</li>
          <li>2. Set <code className="rounded bg-[var(--surface-muted)] px-1.5 py-0.5 text-xs">ALLOWED_EMAIL_DOMAIN</code> and <code className="rounded bg-[var(--surface-muted)] px-1.5 py-0.5 text-xs">DEMO_PASSWORD</code>.</li>
          <li>3. Run <code className="rounded bg-[var(--surface-muted)] px-1.5 py-0.5 text-xs">npm run db:setup</code> and <code className="rounded bg-[var(--surface-muted)] px-1.5 py-0.5 text-xs">npm run db:seed</code>.</li>
          <li>4. Restart <code className="rounded bg-[var(--surface-muted)] px-1.5 py-0.5 text-xs">npm run dev</code>.</li>
        </ol>
        <Link
          href="/login"
          className="mt-6 inline-flex h-12 w-full items-center justify-center rounded-2xl bg-[var(--accent)] text-sm font-semibold text-white transition hover:bg-[var(--accent-hover)]"
        >
          I&apos;ve added .env.local — retry
        </Link>
      </div>
    </main>
  );
}
