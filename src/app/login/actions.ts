"use server";

import { redirect } from "next/navigation";
import { allowedEmailDomain, demoPassword } from "@/lib/env";
import { emailAllowed } from "@/lib/fare";
import { createSupabaseServer } from "@/lib/supabase/server";

export interface AuthActionResult {
  ok: boolean;
  error?: string;
}

export async function sendOtpAction(emailRaw: string): Promise<AuthActionResult> {
  const email = emailRaw.trim().toLowerCase();
  const domain = allowedEmailDomain();

  if (!emailAllowed(email, domain)) {
    return {
      ok: false,
      error: domain
        ? `Please use your @${domain} college email address.`
        : "Please enter a valid email address.",
    };
  }

  const supabase = await createSupabaseServer();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: true },
  });

  if (error) {
    return { ok: false, error: error.message };
  }
  return { ok: true };
}

export async function verifyOtpAction(emailRaw: string, codeRaw: string): Promise<AuthActionResult> {
  const email = emailRaw.trim().toLowerCase();
  const token = codeRaw.replace(/\s+/g, "");
  if (token.length < 6) {
    return { ok: false, error: "Enter the 6-digit code from your email." };
  }

  const supabase = await createSupabaseServer();
  const { error } = await supabase.auth.verifyOtp({
    email,
    token,
    type: "email",
  });

  if (error) {
    return { ok: false, error: "Invalid or expired code. Please try again." };
  }
  return { ok: true };
}

export async function demoLoginAction(kind: "student" | "student2" | "admin"): Promise<AuthActionResult> {
  const password = demoPassword();
  if (!password) {
    return { ok: false, error: "Demo login is not configured on this server (missing DEMO_PASSWORD)." };
  }

  const email =
    kind === "admin"
      ? "admin@demo.example.com"
      : kind === "student2"
        ? "kabir@demo.example.com"
        : "asha@demo.example.com";
  const supabase = await createSupabaseServer();
  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    return {
      ok: false,
      error: "Demo account not ready yet. Run `npm run db:seed` after setting up Supabase.",
    };
  }

  // Keep demo rides fresh (relative to current time) if stale > 3 hours.
  await supabase.rpc("refresh_demo_if_stale");
  return { ok: true };
}

export async function signOutAction() {
  const supabase = await createSupabaseServer();
  await supabase.auth.signOut();
  redirect("/login");
}
