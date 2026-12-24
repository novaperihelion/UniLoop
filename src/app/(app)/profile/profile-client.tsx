"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { motion } from "motion/react";
import { signOutAction } from "@/app/login/actions";
import { saveProfileAction } from "@/app/profile/actions";
import type { Gender, MyProfile } from "@/lib/types";

const GENDER_OPTIONS: { value: Gender; label: string }[] = [
  { value: "female", label: "Female" },
  { value: "male", label: "Male" },
  { value: "other", label: "Other" },
  { value: "prefer_not_to_say", label: "Prefer not to say" },
];

export function ProfileClient({ profile }: { profile: MyProfile }) {
  const [name, setName] = useState(profile.full_name ?? "");
  const [phone, setPhone] = useState(profile.phone ?? "");
  const [gender, setGender] = useState<Gender>(profile.gender ?? "prefer_not_to_say");
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaved(false);
    setError(null);
    startTransition(async () => {
      const res = await saveProfileAction(name, phone, gender);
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

      <div className="card-shadow rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-6">
        <div className="mb-5 flex items-center justify-between gap-3 border-b border-[var(--border)] pb-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">College email</p>
            <p className="mt-0.5 text-sm font-semibold">{profile.email}</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {profile.role === "admin" && (
              <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--accent)]">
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
              className="mt-1.5 h-12 w-full rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-4 text-base outline-none transition focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]"
            />
          </div>

          <div>
            <label htmlFor="profile-phone" className="block text-sm font-semibold">
              Mobile number (India)
            </label>
            <div className="mt-1.5 flex items-center rounded-2xl border border-[var(--border)] bg-[var(--bg)] focus-within:border-[var(--accent)] focus-within:ring-2 focus-within:ring-[var(--accent-soft)]">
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
                className="h-12 w-full bg-transparent px-3 text-base outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-semibold">Gender</label>
            <div className="mt-1.5 grid grid-cols-2 gap-2">
              {GENDER_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    setGender(opt.value);
                    setSaved(false);
                  }}
                  className={`h-11 rounded-2xl border px-3 text-xs font-semibold transition ${
                    gender === opt.value
                      ? opt.value === "female"
                        ? "border-[var(--her)] bg-[var(--her-soft)] text-[var(--her)]"
                        : "border-[var(--ink)] bg-[var(--ink)] text-white"
                      : "border-[var(--border)] bg-[var(--bg)] text-[var(--ink)] hover:border-[var(--accent)]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-[var(--ink-muted)]">
              Female accounts get access to <strong>HER Mode</strong> (women-only rides).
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

          <motion.button
            type="submit"
            disabled={pending}
            whileTap={{ scale: 0.98 }}
            className="flex h-12 w-full items-center justify-center rounded-2xl bg-[var(--accent)] text-sm font-semibold text-white transition hover:bg-[var(--accent-hover)] disabled:opacity-60"
          >
            {pending ? "Saving…" : "Save changes"}
          </motion.button>
        </form>
      </div>

      {profile.role === "admin" && (
        <Link
          href="/admin"
          className="card-shadow flex items-center justify-between rounded-3xl border border-[var(--border)] bg-[var(--surface)] px-6 py-4 transition hover:border-[var(--accent)]"
        >
          <div>
            <p className="text-sm font-bold">Admin moderation</p>
            <p className="text-xs text-[var(--ink-muted)]">Review no-show reports, remove rides, or block users.</p>
          </div>
          <span className="text-sm font-semibold text-[var(--accent)]">Open →</span>
        </Link>
      )}

      <form action={signOutAction}>
        <motion.button
          type="submit"
          whileTap={{ scale: 0.98 }}
          className="flex h-12 w-full items-center justify-center rounded-2xl border border-[var(--border)] bg-[var(--surface)] text-sm font-semibold text-[var(--ink)] transition hover:bg-[var(--surface-muted)]"
        >
          Sign out
        </motion.button>
      </form>
    </div>
  );
}
