import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { OnboardingForm } from "./onboarding-form";

export default async function OnboardingPage() {
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");
  if (profile.full_name && profile.phone && profile.gender) redirect("/");

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-10">
      <div className="card-shadow rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-7">
        <span className="inline-block rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-semibold text-[var(--accent)]">
          One-time setup
        </span>
        <h1 className="mt-4 text-2xl font-bold tracking-tight">Finish your profile</h1>
        <p className="mt-1.5 text-sm text-[var(--ink-muted)]">
          Add your name and phone number once so co-riders can coordinate pickup.
        </p>
        <div className="mt-6">
          <OnboardingForm
            initialName={profile.full_name ?? ""}
            initialPhone={profile.phone ?? ""}
            initialGender={profile.gender}
            initialUpiId={profile.upi_id ?? ""}
            initialUpiNumber={profile.upi_number ?? ""}
            initialUpiQr={profile.upi_qr_data ?? null}
          />
        </div>
      </div>
    </main>
  );
}
