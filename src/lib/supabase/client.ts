"use client";
// Supabase client for code that runs in the browser.
// It uses the public "anon" key; Row Level Security in Postgres decides
// what each logged-in user may read or change.
import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/env";

let client: SupabaseClient | null = null;

export function getSupabase() {
  if (!client) client = createBrowserClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  return client;
}

/**
 * Ensures the browser Realtime WebSocket is authenticated with the current
 * user's cookie-backed JWT before subscribing to RLS-protected tables
 * (ride_messages, rides, notifications). Needed when sign-in happened via
 * a Next.js Server Action rather than client-side signInWithPassword.
 */
export async function ensureRealtimeAuth(): Promise<SupabaseClient> {
  const supabase = getSupabase();
  try {
    const { data } = await supabase.auth.getSession();
    if (data.session?.access_token) {
      await supabase.realtime.setAuth(data.session.access_token);
    }
  } catch {
    // Proceed gracefully; callers also have server-action fallback refresh.
  }
  return supabase;
}
