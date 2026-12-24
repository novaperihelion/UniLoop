"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveProfileAction } from "@/app/profile/actions";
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
}: {
  initialName: string;
  initialPhone: string;
  initialGender: Gender | null;
}) {
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [phone, setPhone] = useState(initialPhone);
  const [gender, setGender] = useState<Gender | null>(initialGender);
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
      const res = await saveProfileAction(name, phone, gender);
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
        <div className="input-glow mt-1.5" data-processing={pending ? "true" : "false"}>
          <input
            id="full-name"
            type="text"
            required
            minLength={2}
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Asha Verma"
            className="h-12 px-4 text-base text-[var(--ink)] placeholder:text-[var(--ink-muted)] outline-none"
          />
        </div>
      </div>

      <div>
        <label htmlFor="phone" className="block text-sm font-semibold">
          Mobile number (India)
        </label>
        <div className="input-glow mt-1.5" data-processing={pending ? "true" : "false"}>
          <div className="input-glow-inner flex items-center">
            <span className="pl-4 text-sm font-medium text-[var(--ink-muted)]">+91</span>
            <input
              id="phone"
              type="tel"
              inputMode="numeric"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="98765 43210"
              className="h-12 w-full rounded-r-full bg-transparent px-3 text-base text-[var(--ink)] outline-none"
            />
          </div>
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
              aria-pressed={gender === opt.value}
              onClick={() => setGender(opt.value)}
              className={`btn-fluid h-11 border px-3 text-xs font-semibold ${
                gender === opt.value
                  ? opt.value === "female"
                    ? "border-[var(--her)] bg-[var(--her-soft)] text-[var(--her)]"
                    : "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]"
                  : "border-[var(--border)] bg-[var(--surface-solid)] text-[var(--ink)] hover:border-[var(--accent)]"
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

      {error && (
        <div role="alert" className="rounded-2xl bg-[var(--danger-soft)] px-4 py-3 text-xs font-medium text-[var(--danger)]">
          {error}
        </div>
      )}

      <button
        type="submit"
        disabled={pending}
        className="btn-fluid btn-primary flex h-12 w-full items-center justify-center text-sm font-semibold disabled:opacity-60"
      >
        {pending ? "Saving…" : "Save and explore rides"}
      </button>
    </form>
  );
}
