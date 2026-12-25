import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { allowedEmailDomain, demoPassword } from "@/lib/env";
import { LoginForm } from "./login-form";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const profile = await getCurrentProfile();
  if (profile) {
    if (!profile.full_name || !profile.phone || !profile.gender) redirect("/onboarding");
    redirect("/");
  }

  const { next, error } = await searchParams;
  const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : "/";

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-10">
      <div className="mb-7 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--accent)] text-lg font-bold text-white shadow-sm">
          U
        </div>
        <h1 className="mt-4 text-2xl font-bold tracking-tight">UniLoop</h1>
        <p className="mt-1.5 text-sm text-[var(--ink-muted)]">
          Split airport &amp; station cabs with students from your college.
        </p>
      </div>

      <div className="card-shadow rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-7">
        <LoginForm
          allowedDomain={allowedEmailDomain()}
          demoEnabled={Boolean(demoPassword())}
          nextPath={safeNext}
          initialError={error ?? null}
        />
      </div>

      <p className="mt-6 text-center text-xs leading-relaxed text-[var(--ink-muted)]">
        UniLoop connects students travelling at similar times — it does not book cabs or handle payments.
      </p>
    </main>
  );
}
