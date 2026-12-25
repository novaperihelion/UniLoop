"use client";

import Link from "next/link";
import { useState, useSyncExternalStore, useTransition } from "react";
import { motion } from "motion/react";
import { signOutAction } from "@/app/login/actions";
import { saveProfileAction } from "@/app/profile/actions";
import { PwaInstallCard } from "@/components/pwa-install-card";
import { UpiCredentialsFields } from "@/components/upi-credentials-fields";
import { rupees } from "@/lib/fare";
import {
  clearEmergencyContact,
  readEmergencyContact,
  saveEmergencyContact,
  subscribeEmergencyContact,
  type UserSavings,
} from "@/lib/travel-utils";
import type { MyProfile } from "@/lib/types";

const GENDER_LABELS: Record<string, string> = {
  female: "Female (HER Mode enabled)",
  male: "Male",
  other: "Other",
  prefer_not_to_say: "Prefer not to say",
};

interface ProfileClientProps {
  profile: MyProfile;
  savings: UserSavings;
}

export function ProfileClient({ profile, savings }: ProfileClientProps) {
  const [name, setName] = useState(profile.full_name ?? "");
  const [phone, setPhone] = useState(profile.phone ?? "");
  const [upiId, setUpiId] = useState(profile.upi_id ?? "");
  const [upiNumber, setUpiNumber] = useState(profile.upi_number ?? "");
  const [upiQrData, setUpiQrData] = useState<string | null>(profile.upi_qr_data ?? null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // Trusted family / emergency WhatsApp contact (stored privately on device)
  const savedEmergency = useSyncExternalStore(
    subscribeEmergencyContact,
    readEmergencyContact,
    () => null,
  );
  const [editingEmergency, setEditingEmergency] = useState(false);
  const [emergencyName, setEmergencyName] = useState("");
  const [emergencyPhone, setEmergencyPhone] = useState("");
  const [emergencyMsg, setEmergencyMsg] = useState<string | null>(null);
  const [emergencyErr, setEmergencyErr] = useState<string | null>(null);

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaved(false);
    setError(null);
    startTransition(async () => {
      const res = await saveProfileAction(name, phone, null, {
        upiId,
        upiNumber,
        upiQrData,
      });
      if (!res.ok) {
        setError(res.error ?? "Could not update profile.");
        return;
      }
      setSaved(true);
    });
  }

  function startEditEmergency() {
    setEmergencyName(savedEmergency?.name ?? "");
    setEmergencyPhone(savedEmergency?.phone ?? "");
    setEmergencyErr(null);
    setEmergencyMsg(null);
    setEditingEmergency(true);
  }

  function handleSaveEmergency(e: React.FormEvent) {
    e.preventDefault();
    setEmergencyErr(null);
    setEmergencyMsg(null);
    const savedContact = saveEmergencyContact(emergencyName, emergencyPhone);
    if (!savedContact) {
      setEmergencyErr("Enter a valid 10-digit Indian mobile number.");
      return;
    }
    setEditingEmergency(false);
    setEmergencyMsg(`Saved ${savedContact.name} (+91 ${savedContact.phone}) for 1-tap Safety Cards.`);
  }

  function handleClearEmergency() {
    clearEmergencyContact();
    setEditingEmergency(false);
    setEmergencyMsg(null);
    setEmergencyErr(null);
  }

  return (
    <div className="mx-auto max-w-lg space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Profile</h1>
        <p className="mt-0.5 text-xs text-[var(--ink-muted)] sm:text-sm">
          Your phone number is only shared with members of the rides you join.
        </p>
      </div>

      {/* Pooling Savings & Reliability summary card (factual metrics only) */}
      <section
        aria-label="Your pooling summary"
        className="card-shadow rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5"
      >
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-bold uppercase tracking-wider text-[var(--ink-muted)]">
            Your pooling summary
          </p>
          {profile.completed_rides > 0 && profile.no_show_count === 0 && (
            <span className="rounded-full bg-[var(--success-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--success)]">
              ✓ 0 no-shows
            </span>
          )}
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2.5 text-center">
          <div className="rounded-2xl bg-[var(--accent-soft)]/70 px-2 py-3">
            <p className="text-lg font-bold tracking-tight text-[var(--accent)]">
              {rupees(savings.totalSavedRs)}
            </p>
            <p className="mt-0.5 text-[11px] font-medium text-[var(--ink-muted)]">Est. saved</p>
          </div>
          <div className="rounded-2xl bg-[var(--bg)] px-2 py-3">
            <p className="text-lg font-bold tracking-tight text-[var(--ink)]">
              {savings.sharedTrips}
            </p>
            <p className="mt-0.5 text-[11px] font-medium text-[var(--ink-muted)]">Shared cabs</p>
          </div>
          <div className="rounded-2xl bg-[var(--success-soft)] px-2 py-3">
            <p className="text-lg font-bold tracking-tight text-[var(--success)]">
              {profile.completed_rides}
            </p>
            <p className="mt-0.5 text-[11px] font-medium text-[var(--ink-muted)]">Completed</p>
          </div>
        </div>

        <p className="mt-3 text-[11px] leading-relaxed text-[var(--ink-muted)]">
          {savings.sharedTrips > 0
            ? `Estimated across ${savings.sharedTrips} pooled ride${savings.sharedTrips === 1 ? "" : "s"} compared to paying the full cab fare alone.`
            : "Join or share a cab pool to start tracking your estimated fare savings."}
        </p>
      </section>

      {/* Account & Contact Details */}
      <div className="card-shadow rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-4">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">College email</p>
            <p className="mt-0.5 truncate text-sm font-semibold">{profile.email}</p>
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

          <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-4 py-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--ink-muted)]">Gender (locked)</span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                  profile.gender === "female"
                    ? "bg-[var(--her-soft)] text-[var(--her)]"
                    : "bg-[var(--surface-muted)] text-[var(--ink)]"
                }`}
              >
                {GENDER_LABELS[profile.gender ?? ""] ?? "Not set"}
              </span>
            </div>
            <p className="mt-1 text-[11px] text-[var(--ink-muted)]">
              Set once during onboarding to protect HER Mode. Contact an admin if this needs correction.
            </p>
          </div>

          <UpiCredentialsFields
            mode="profile"
            upiId={upiId}
            upiNumber={upiNumber}
            upiQrData={upiQrData}
            onChangeUpiId={(val) => {
              setUpiId(val);
              setSaved(false);
            }}
            onChangeUpiNumber={(val) => {
              setUpiNumber(val);
              setSaved(false);
            }}
            onChangeUpiQrData={(val) => {
              setUpiQrData(val);
              setSaved(false);
            }}
          />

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

      {/* Saved Family / Emergency WhatsApp Contact for 1-Tap Safety Card */}
      <section
        aria-label="Trusted family WhatsApp contact"
        className="card-shadow rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-bold text-[var(--ink)]">🛡️ Safety Card family contact</p>
            <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
              Saved privately on this phone so &ldquo;Share Safety Card&rdquo; opens their WhatsApp chat in 1 tap.
            </p>
          </div>
          {!editingEmergency && (
            <button
              type="button"
              onClick={startEditEmergency}
              className="h-9 shrink-0 rounded-full border border-[var(--border)] bg-[var(--bg)] px-3.5 text-xs font-semibold text-[var(--accent)]"
            >
              {savedEmergency ? "Edit" : "+ Add"}
            </button>
          )}
        </div>

        {emergencyMsg && (
          <div className="mt-3 rounded-2xl bg-[var(--success-soft)] px-3.5 py-2.5 text-xs font-semibold text-[var(--success)]">
            {emergencyMsg}
          </div>
        )}
        {emergencyErr && (
          <div role="alert" className="mt-3 rounded-2xl bg-[var(--danger-soft)] px-3.5 py-2.5 text-xs font-semibold text-[var(--danger)]">
            {emergencyErr}
          </div>
        )}

        {editingEmergency ? (
          <form onSubmit={handleSaveEmergency} className="mt-3.5 space-y-3">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <input
                type="text"
                maxLength={40}
                value={emergencyName}
                onChange={(e) => setEmergencyName(e.target.value)}
                placeholder="Label (e.g. Mom, Dad, Bestie)"
                className="h-11 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 text-base outline-none focus:border-[var(--accent)] sm:text-sm"
              />
              <div className="flex items-center rounded-xl border border-[var(--border)] bg-[var(--bg)] focus-within:border-[var(--accent)]">
                <span className="pl-3 text-xs font-semibold text-[var(--ink-muted)]">+91</span>
                <input
                  type="tel"
                  inputMode="numeric"
                  required
                  value={emergencyPhone}
                  onChange={(e) => setEmergencyPhone(e.target.value)}
                  placeholder="9876543210"
                  className="h-11 w-full bg-transparent px-2.5 text-base outline-none sm:text-sm"
                />
              </div>
            </div>

            <div className="flex gap-2">
              <button
                type="submit"
                className="h-10 flex-1 rounded-xl bg-[var(--ink)] text-xs font-semibold text-white"
              >
                Save contact
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingEmergency(false);
                  setEmergencyErr(null);
                }}
                className="h-10 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-4 text-xs font-semibold"
              >
                Cancel
              </button>
            </div>
          </form>
        ) : savedEmergency ? (
          <div className="mt-3 flex items-center justify-between gap-2 rounded-2xl bg-[var(--bg)] px-4 py-3 text-xs">
            <div className="min-w-0">
              <p className="truncate font-bold text-[var(--ink)]">{savedEmergency.name}</p>
              <p className="text-[var(--ink-muted)]">+91 {savedEmergency.phone}</p>
            </div>
            <button
              type="button"
              onClick={handleClearEmergency}
              className="h-9 shrink-0 rounded-xl px-2.5 text-xs font-semibold text-[var(--ink-muted)] hover:text-[var(--danger)]"
            >
              Remove
            </button>
          </div>
        ) : null}
      </section>

      {/* Install UniLoop PWA card */}
      <PwaInstallCard />

      {profile.role === "admin" && (
        <Link
          href="/admin"
          className="card-shadow flex items-center justify-between rounded-3xl border border-[var(--border)] bg-[var(--surface)] px-5 py-4 transition hover:border-[var(--accent)]"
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
