"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { motion, AnimatePresence } from "motion/react";
import { demoLoginAction, sendOtpAction, verifyOtpAction } from "./actions";

interface LoginFormProps {
  allowedDomain: string;
  demoEnabled: boolean;
  nextPath: string;
  initialError?: string | null;
}

export function LoginForm({ allowedDomain, demoEnabled, nextPath, initialError = null }: LoginFormProps) {
  const router = useRouter();
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(initialError);
  const [info, setInfo] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<"otp" | "verify" | "student" | "student2" | "admin" | null>(null);
  const [pending, startTransition] = useTransition();

  function handleSendCode(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setBusyAction("otp");
    startTransition(async () => {
      try {
        const res = await sendOtpAction(email, nextPath);
        if (!res.ok) {
          setError(res.error ?? "Could not send sign-in email.");
          return;
        }
        setStep("code");
        setInfo(
          `Sign-in email sent to ${email.trim().toLowerCase()}. Tap the "Sign in" link in your email (open in this browser) — or enter the 6-digit code below if shown.`,
        );
      } finally {
        setBusyAction(null);
      }
    });
  }

  function handleVerifyCode(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusyAction("verify");
    startTransition(async () => {
      try {
        const res = await verifyOtpAction(email, code);
        if (!res.ok) {
          setError(res.error ?? "Invalid code.");
          return;
        }
        router.push(nextPath || "/");
        router.refresh();
      } finally {
        setBusyAction(null);
      }
    });
  }

  function handleDemo(kind: "student" | "student2" | "admin") {
    setError(null);
    setInfo(null);
    setBusyAction(kind);
    startTransition(async () => {
      try {
        const res = await demoLoginAction(kind);
        if (!res.ok) {
          setError(res.error ?? "Demo login failed.");
          return;
        }
        router.push(kind === "admin" ? "/admin" : "/");
        router.refresh();
      } finally {
        setBusyAction(null);
      }
    });
  }

  return (
    <div className="space-y-6">
      <AnimatePresence mode="wait" initial={false}>
        {step === "email" ? (
          <motion.form
            key="email-step"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2 }}
            onSubmit={handleSendCode}
            className="space-y-4"
          >
            <div>
              <label htmlFor="email" className="block text-sm font-semibold text-[var(--ink)]">
                College email
              </label>
              <input
                id="email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={allowedDomain ? `you@${allowedDomain}` : "you@college.edu"}
                className="mt-1.5 h-12 w-full rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-4 text-base text-[var(--ink)] outline-none transition focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]"
              />
              {allowedDomain && (
                <p className="mt-1.5 text-xs text-[var(--ink-muted)]">
                  Only <strong>@{allowedDomain}</strong> emails can sign in.
                </p>
              )}
            </div>

            <motion.button
              type="submit"
              disabled={pending}
              whileTap={{ scale: 0.98 }}
              className="flex h-12 w-full items-center justify-center rounded-2xl bg-[var(--accent)] text-sm font-semibold text-white transition hover:bg-[var(--accent-hover)] disabled:opacity-60"
            >
              {busyAction === "otp" ? "Sending email…" : "Send sign-in link / code"}
            </motion.button>
          </motion.form>
        ) : (
          <motion.form
            key="code-step"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2 }}
            onSubmit={handleVerifyCode}
            className="space-y-4"
          >
            <div>
              <label htmlFor="otp" className="block text-sm font-semibold text-[var(--ink)]">
                Have a 6-digit code? Enter it here
              </label>
              <input
                id="otp"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                required
                maxLength={8}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="123456"
                className="mt-1.5 h-12 w-full rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-4 text-center text-lg font-semibold tracking-[0.25em] text-[var(--ink)] outline-none transition focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]"
              />
              <p className="mt-1.5 text-xs text-[var(--ink-muted)]">
                If your email has a <strong>Sign in</strong> button instead of a code, just tap that link to log straight in.
              </p>
            </div>

            <motion.button
              type="submit"
              disabled={pending}
              whileTap={{ scale: 0.98 }}
              className="flex h-12 w-full items-center justify-center rounded-2xl bg-[var(--accent)] text-sm font-semibold text-white transition hover:bg-[var(--accent-hover)] disabled:opacity-60"
            >
              {busyAction === "verify" ? "Verifying…" : "Verify & continue"}
            </motion.button>

            <button
              type="button"
              disabled={pending}
              onClick={() => {
                setStep("email");
                setCode("");
                setError(null);
              }}
              className="w-full py-2 text-center text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
            >
              Use a different email
            </button>
          </motion.form>
        )}
      </AnimatePresence>

      {info && (
        <div className="rounded-2xl bg-[var(--success-soft)] px-4 py-3 text-xs font-medium text-[var(--success)]">
          {info}
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-2xl bg-[var(--danger-soft)] px-4 py-3 text-xs font-medium text-[var(--danger)]">
          {error}
        </div>
      )}

      {demoEnabled && (
        <div className="border-t border-[var(--border)] pt-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            Judge / Demo preview
          </p>
          <p className="mt-1 text-xs text-[var(--ink-muted)]">
            Try the full app with isolated sample data — use Asha &amp; Kabir in two tabs to test live chat, HER Mode &amp; last-seat locking.
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <motion.button
              type="button"
              disabled={pending}
              whileTap={{ scale: 0.98 }}
              onClick={() => handleDemo("student")}
              className="h-11 rounded-2xl border border-[var(--border)] bg-[var(--surface-muted)] px-3 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)] disabled:opacity-60"
            >
              {busyAction === "student" ? "Signing in…" : "Asha (HER)"}
            </motion.button>
            <motion.button
              type="button"
              disabled={pending}
              whileTap={{ scale: 0.98 }}
              onClick={() => handleDemo("student2")}
              className="h-11 rounded-2xl border border-[var(--border)] bg-[var(--surface-muted)] px-3 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)] disabled:opacity-60"
            >
              {busyAction === "student2" ? "Signing in…" : "Kabir (Student 2)"}
            </motion.button>
          </div>
          <motion.button
            type="button"
            disabled={pending}
            whileTap={{ scale: 0.98 }}
            onClick={() => handleDemo("admin")}
            className="mt-2 h-11 w-full rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-3 text-xs font-semibold text-[var(--ink-muted)] transition hover:border-[var(--accent)] hover:text-[var(--ink)] disabled:opacity-60"
          >
            {busyAction === "admin" ? "Signing in…" : "Demo Admin (Moderation & Job Simulator)"}
          </motion.button>
        </div>
      )}
    </div>
  );
}
