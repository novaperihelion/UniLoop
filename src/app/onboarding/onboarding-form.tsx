"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { motion } from "motion/react";
import { saveProfileAction } from "@/app/profile/actions";
import { UpiCredentialsFields } from "@/components/upi-credentials-fields";
import type { Gender } from "@/lib/types";

const GENDER_OPTIONS: { value: Gender; label: string }[] = [
  { value: "female", label: "Female" },
  { value: "male", label: "Male" },
  { value: "other", label: "Other" },
  { value: "prefer_not_to_say", label: "Prefer not to say" },
];

export function OnboardingForm({
  initialName,
  initialPhone,
  initialGender,
  initialUpiId = "",
  initialUpiNumber = "",
  initialUpiQr = null,
}: {
  initialName: string;
  initialPhone: string;
  initialGender: Gender | null;
  initialUpiId?: string;
  initialUpiNumber?: string;
  initialUpiQr?: string | null;
}) {
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [phone, setPhone] = useState(initialPhone);
  const [gender, setGender] = useState<Gender | null>(initialGender);
  const [upiId, setUpiId] = useState(initialUpiId);
  const [upiNumber, setUpiNumber] = useState(initialUpiNumber);
  const [upiQrData, setUpiQrData] = useState<string | null>(initialUpiQr);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!gender) {
      setError("Please select your gender to finish setup.");
      return;
    }
    startTransition(async () => {
      const res = await saveProfileAction(name, phone, gender, {
        upiId,
        upiNumber,
        upiQrData,
      });
      if (!res.ok) {
        setError(res.error ?? "Could not save profile.");
        return;
      }
      router.push("/");
      router.refresh();
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label htmlFor="full-name" className="block text-sm font-semibold">
          Your name
        </label>
        <input
          id="full-name"
          type="text"
          required
          minLength={2}
          maxLength={60}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Asha Verma"
          className="mt-1.5 h-12 w-full rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-4 text-base outline-none transition focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]"
        />
      </div>

      <div>
        <label htmlFor="phone" className="block text-sm font-semibold">
          Mobile number (India)
        </label>
        <div className="mt-1.5 flex items-center rounded-2xl border border-[var(--border)] bg-[var(--bg)] focus-within:border-[var(--accent)] focus-within:ring-2 focus-within:ring-[var(--accent-soft)]">
          <span className="pl-4 text-sm font-medium text-[var(--ink-muted)]">+91</span>
          <input
            id="phone"
            type="tel"
            inputMode="numeric"
            required
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="98765 43210"
            className="h-12 w-full bg-transparent px-3 text-base outline-none"
          />
        </div>
        <p className="mt-1.5 text-xs text-[var(--ink-muted)]">
          Private by default: only visible to students who are in the same ride with you.
        </p>
      </div>

      <div>
        <label className="block text-sm font-semibold">Gender</label>
        <div className="mt-1.5 grid grid-cols-2 gap-2">
          {GENDER_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setGender(opt.value)}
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
          Selected once for <strong>HER</strong> (women-only) mode safety. Never shown publicly on ride cards.
        </p>
      </div>

      {/* Optional UPI QR, UPI ID, and UPI Number — users can skip and continue immediately */}
      <UpiCredentialsFields
        mode="onboarding"
        upiId={upiId}
        upiNumber={upiNumber}
        upiQrData={upiQrData}
        onChangeUpiId={setUpiId}
        onChangeUpiNumber={setUpiNumber}
        onChangeUpiQrData={setUpiQrData}
      />

      {error && (
        <div role="alert" className="rounded-2xl bg-[var(--danger-soft)] px-4 py-3 text-xs font-medium text-[var(--danger)]">
          {error}
        </div>
      )}

      <motion.button
        type="submit"
        disabled={pending}
        whileTap={{ scale: 0.98 }}
        className="flex h-12 w-full items-center justify-center rounded-2xl bg-[var(--accent)] text-sm font-semibold text-white transition hover:bg-[var(--accent-hover)] disabled:opacity-60"
      >
        {pending ? "Saving…" : "Save and explore rides"}
      </motion.button>
    </form>
  );
}
