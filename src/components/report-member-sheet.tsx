"use client";

import { useState, useTransition } from "react";
import { motion } from "motion/react";
import { reportUserAction } from "@/app/admin/actions";
import { BottomSheet } from "@/components/bottom-sheet";
import type { ReportReason, RideMember } from "@/lib/types";

interface ReportMemberSheetProps {
  target: { rideId: string; member: RideMember } | null;
  onClose: () => void;
}

const REASONS: { value: ReportReason; label: string; hint: string }[] = [
  { value: "NO_SHOW", label: "No-show", hint: "Did not turn up for pickup (available near/after departure)" },
  { value: "HER_MISUSE", label: "HER Mode misuse", hint: "Misrepresented gender or unsafe behaviour in a women-only ride" },
  { value: "SPAM", label: "Spam or fake ride", hint: "Fake listing or misleading details" },
  { value: "RUDE", label: "Unruly behaviour", hint: "Harassment or unsafe behaviour" },
  { value: "OTHER", label: "Other issue", hint: "Something else admins should review" },
];

export function ReportMemberSheet({ target, onClose }: ReportMemberSheetProps) {
  const [reason, setReason] = useState<ReportReason>("NO_SHOW");
  const [details, setDetails] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, startTransition] = useTransition();

  function handleClose() {
    setError(null);
    setSent(false);
    setDetails("");
    onClose();
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!target) return;
    setError(null);
    startTransition(async () => {
      const res = await reportUserAction({
        rideId: target.rideId,
        userId: target.member.user_id,
        reason,
        details,
      });
      if (!res.ok) {
        setError(res.error ?? "Could not submit report.");
        return;
      }
      setSent(true);
    });
  }

  return (
    <BottomSheet
      open={Boolean(target)}
      onClose={handleClose}
      title={target ? `Report ${target.member.full_name}` : "Report member"}
      subtitle="Admins review reports and can record no-shows or block repeat offenders."
    >
      {sent ? (
        <div className="space-y-4 py-4 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--success-soft)] text-xl font-bold text-[var(--success)]">
            ✓
          </div>
          <div>
            <p className="text-base font-bold">Report submitted</p>
            <p className="mt-1 text-xs text-[var(--ink-muted)]">
              Thank you for keeping campus rides reliable. You&apos;ll get an alert once an admin reviews it.
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="h-11 w-full rounded-2xl bg-[var(--ink)] text-sm font-semibold text-white"
          >
            Done
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            {REASONS.map((r) => (
              <label
                key={r.value}
                className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-3.5 transition ${
                  reason === r.value
                    ? "border-[var(--accent)] bg-[var(--accent-soft)]/50"
                    : "border-[var(--border)] bg-[var(--bg)]"
                }`}
              >
                <input
                  type="radio"
                  name="reason"
                  value={r.value}
                  checked={reason === r.value}
                  onChange={() => setReason(r.value)}
                  className="mt-1 accent-[var(--accent)]"
                />
                <div>
                  <p className="text-sm font-semibold">{r.label}</p>
                  <p className="text-xs text-[var(--ink-muted)]">{r.hint}</p>
                </div>
              </label>
            ))}
          </div>

          <div>
            <label htmlFor="report-details" className="block text-xs font-semibold text-[var(--ink-muted)]">
              Details (optional)
            </label>
            <textarea
              id="report-details"
              rows={3}
              maxLength={500}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder="What happened? e.g. Waited 15 mins at main gate, phone unreachable."
              className="mt-1 w-full resize-none rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-3.5 text-base outline-none focus:border-[var(--accent)] sm:text-sm"
            />
          </div>

          {error && (
            <div role="alert" className="rounded-2xl bg-[var(--danger-soft)] px-4 py-3 text-xs font-medium text-[var(--danger)]">
              {error}
            </div>
          )}

          <motion.button
            type="submit"
            disabled={pending}
            whileTap={{ scale: 0.98 }}
            className="flex h-12 w-full items-center justify-center rounded-2xl bg-[var(--danger)] text-sm font-semibold text-white disabled:opacity-60"
          >
            {pending ? "Submitting…" : "Submit report"}
          </motion.button>
        </form>
      )}
    </BottomSheet>
  );
}
