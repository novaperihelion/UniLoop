"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { signOutAction } from "@/app/login/actions";
import { saveProfileAction } from "@/app/profile/actions";
import type { MyProfile } from "@/lib/types";

const GENDER_LABELS: Record<string, string> = {
  female: "Female (HER Mode enabled)",
  male: "Male",
  other: "Other",
  prefer_not_to_say: "Prefer not to say",
};

export function ProfileClient({ profile }: { profile: MyProfile }) {
  const [name, setName] = useState(profile.full_name ?? "");
  const [phone, setPhone] = useState(profile.phone ?? "");
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaved(false);
    setError(null);
    startTransition(async () => {
      const res = await saveProfileAction(name, phone);
      if (!res.ok) {
        setError(res.error ?? "Could not update profile.");
        return;
      }
      setSaved(true);
    });
  }

  return (
    <div className="mx-auto max-w-lg space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Profile</h1>
        <p className="mt-1 text-sm text-[var(--ink-muted)]">
          Your phone number is only shared with members of the rides you join.
        </p>
      </div>

      <div className="surface-card p-6">
        <div className="mb-5 flex items-center justify-between gap-3 border-b border-[var(--border)] pb-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">College email</p>
            <p className="mt-0.5 text-sm font-semibold">{profile.email}</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {profile.role === "admin" && (
              <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--accent-text)]">
                Admin
              </span>
            )}
            {profile.is_demo && (
              <span className="rounded-full bg-[var(--surface-muted)] px-2.5 py-1 text-xs font-semibold text-[var(--ink-muted)]">
                Demo
              </span>
            )}
          </div>
        </div>

        {profile.no_show_count > 0 && (
          <div className="mb-5 rounded-2xl bg-[var(--warning-soft)] px-4 py-3 text-xs font-medium text-[var(--warning)]">
            You have {profile.no_show_count} upheld no-show report{profile.no_show_count > 1 ? "s" : ""}. Please confirm or leave rides on time so co-riders aren&apos;t stranded.
          </div>
        )}

        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label htmlFor="profile-name" className="block text-sm font-semibold">
              Full name
            </label>
            <div className="input-glow mt-1.5" data-processing={pending ? "true" : "false"}>
              <input
                id="profile-name"
                type="text"
                required
                minLength={2}
                maxLength={60}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setSaved(false);
                }}
                className="h-12 px-4 text-base text-[var(--ink)] outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="profile-phone" className="block text-sm font-semibold">
              Mobile number (India)
            </label>
            <div className="input-glow mt-1.5" data-processing={pending ? "true" : "false"}>
              <div className="input-glow-inner flex items-center">
                <span className="pl-4 text-sm font-medium text-[var(--ink-muted)]">+91</span>
                <input
                  id="profile-phone"
                  type="tel"
                  inputMode="numeric"
                  required
                  value={phone}
                  onChange={(e) => {
                    setPhone(e.target.value);
                    setSaved(false);
                  }}
                  className="h-12 w-full rounded-r-full bg-transparent px-3 text-base text-[var(--ink)] outline-none"
                />
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-muted)] px-4 py-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--ink-muted)]">Gender (locked)</span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                  profile.gender === "female"
                    ? "bg-[var(--her-soft)] text-[var(--her)]"
                    : "bg-[var(--surface-solid)] text-[var(--ink)]"
                }`}
              >
                {GENDER_LABELS[profile.gender ?? ""] ?? "Not set"}
              </span>
            </div>
            <p className="mt-1 text-[11px] text-[var(--ink-muted)]">
              Set once during onboarding to protect HER Mode. Contact an admin if this needs correction.
            </p>
          </div>

          {error && (
            <div role="alert" className="rounded-2xl bg-[var(--danger-soft)] px-4 py-3 text-xs font-medium text-[var(--danger)]">
              {error}
            </div>
          )}

          {saved && (
            <div className="rounded-2xl bg-[var(--success-soft)] px-4 py-3 text-xs font-medium text-[var(--success)]">
              Profile updated.
            </div>
          )}

          <button
            type="submit"
            disabled={pending}
            className="btn-fluid btn-primary flex h-12 w-full items-center justify-center text-sm font-semibold disabled:opacity-60"
          >
            {pending ? "Saving…" : "Save changes"}
          </button>
        </form>
      </div>

      {profile.role === "admin" && (
        <Link
          href="/admin"
          className="surface-card flex items-center justify-between px-6 py-4 transition hover:border-[var(--accent)]"
        >
          <div>
            <p className="text-sm font-bold">Admin moderation</p>
            <p className="text-xs text-[var(--ink-muted)]">Review no-show reports, remove rides, or block users.</p>
          </div>
          <span className="text-sm font-semibold text-[var(--accent-text)]">Open →</span>
        </Link>
      )}

      <form action={signOutAction}>
        <button
          type="submit"
          className="btn-fluid flex h-12 w-full items-center justify-center border border-[var(--border)] bg-[var(--surface)] text-sm font-semibold text-[var(--ink)] hover:bg-[var(--surface-muted)]"
        >
          Sign out
        </button>
      </form>
    </div>
  );
}
