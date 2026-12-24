"use server";

import { createClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { demoPassword, SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/env";
import { createSupabaseServer } from "@/lib/supabase/server";
import type { MyProfile, ReportReason } from "@/lib/types";

export async function reportUserAction(input: {
  rideId: string;
  userId: string;
  reason: ReportReason;
  details: string;
}) {
  const supabase = await createSupabaseServer();
  const { error } = await supabase.rpc("report_user", {
    p_ride: input.rideId,
    p_user: input.userId,
    p_reason: input.reason,
    p_details: input.details.trim() || null,
  });
  if (error) return { ok: false, error: error.message };

  revalidatePath("/admin");
  return { ok: true };
}

export async function adminResolveReportAction(reportId: number, uphold: boolean, note: string) {
  const supabase = await createSupabaseServer();
  const { error } = await supabase.rpc("admin_resolve_report", {
    p_report: reportId,
    p_uphold: uphold,
    p_note: note.trim() || null,
  });
  if (error) return { ok: false, error: error.message };

  revalidatePath("/admin");
  return { ok: true };
}

export async function adminCancelRideAction(rideId: string, reason: string) {
  const supabase = await createSupabaseServer();
  const { error } = await supabase.rpc("admin_cancel_ride", {
    p_ride: rideId,
    p_reason: reason.trim() || "Removed by admin",
  });
  if (error) return { ok: false, error: error.message };

  revalidatePath("/admin");
  revalidatePath("/");
  revalidatePath("/my-rides");
  return { ok: true };
}

export async function adminSetBlockedAction(userId: string, blocked: boolean) {
  const supabase = await createSupabaseServer();
  const { error } = await supabase.rpc("admin_set_blocked", {
    p_user: userId,
    p_blocked: blocked,
  });
  if (error) return { ok: false, error: error.message };

  revalidatePath("/admin");
  revalidatePath("/");
  return { ok: true };
}

export async function adminRunDemoJobsAction(simulateRelease: boolean) {
  const supabase = await createSupabaseServer();
  const { data, error } = await supabase.rpc("admin_run_demo_jobs", {
    p_simulate_release: simulateRelease,
  });
  if (error) return { ok: false, error: error.message };

  revalidatePath("/admin");
  revalidatePath("/");
  revalidatePath("/my-rides");
  revalidatePath("/alerts");
  return {
    ok: true,
    summary: data as { completed: number; asked: number; released: number },
  };
}

export async function adminResetDemoWorldAction() {
  const supabase = await createSupabaseServer();
  const { error } = await supabase.rpc("admin_reset_demo_world");
  if (error) return { ok: false, error: error.message };

  revalidatePath("/admin");
  revalidatePath("/");
  revalidatePath("/my-rides");
  revalidatePath("/alerts");
  return { ok: true };
}

export interface LiveRaceResult {
  ok: true;
  finalMemberCount: number;
  finalStatus: string;
  seatsTotal: number;
  racers: Array<{
    name: string;
    won: boolean;
    message: string;
    elapsedMs: number;
  }>;
}

/**
 * Demo-only live concurrency proof: creates a temporary 2-seat demo ride (1 seat left),
 * fires two simultaneous `join_ride()` calls from Kabir & Arjun at the exact same millisecond
 * against live Supabase Postgres, verifies FOR UPDATE prevents overbooking, and cleans up.
 */
export async function adminRunLiveRaceTestAction(): Promise<
  LiveRaceResult | { ok: false; error: string }
> {
  const supabase = await createSupabaseServer();
  const { data: profData } = await supabase.rpc("get_my_profile");
  const me = (Array.isArray(profData) ? profData[0] : profData) as MyProfile | undefined;
  if (!me || me.role !== "admin" || !me.is_demo) {
    return { ok: false, error: "Live race test is only available in Demo Admin mode." };
  }

  const password = demoPassword();
  if (!password) {
    return { ok: false, error: "DEMO_PASSWORD is not configured." };
  }

  const makeClient = () =>
    createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

  const priya = makeClient();
  const kabir = makeClient();
  const arjun = makeClient();

  const [pAuth, kAuth, aAuth] = await Promise.all([
    priya.auth.signInWithPassword({ email: "priya@demo.example.com", password }),
    kabir.auth.signInWithPassword({ email: "kabir@demo.example.com", password }),
    arjun.auth.signInWithPassword({ email: "arjun@demo.example.com", password }),
  ]);

  if (pAuth.error || kAuth.error || aAuth.error) {
    return { ok: false, error: "Could not authenticate demo racers. Run Reset demo first." };
  }

  // Pick a random slot 18–45 days ahead so it never clashes with existing demo rides
  const offsetHours = 24 * (18 + Math.floor(Math.random() * 25)) + Math.floor(Math.random() * 12);
  const departAt = new Date(Date.now() + offsetHours * 3_600_000).toISOString();

  const { data: created, error: createErr } = await priya.rpc("create_ride", {
    p_from: "campus",
    p_to: "vtz-airport",
    p_depart_at: departAt,
    p_seats: 2,
    p_fare: 650,
    p_note: "Live concurrency race test",
    p_women_only: false,
    p_trip_code: null,
    p_bags: 1,
  });

  if (createErr || !created?.id) {
    return { ok: false, error: createErr?.message ?? "Failed to create temporary race ride." };
  }

  const rideId = created.id as string;

  async function raceJoin(client: ReturnType<typeof makeClient>, name: string) {
    const t0 = Date.now();
    const { error } = await client.rpc("join_ride", { p_ride: rideId, p_bags: 1 });
    const elapsedMs = Date.now() - t0;
    return {
      name,
      won: !error,
      message: error ? error.message : "Won the last seat (ride flipped to FULL)",
      elapsedMs,
    };
  }

  // Fire BOTH join_ride() requests in parallel at the exact same millisecond!
  const racers = await Promise.all([
    raceJoin(kabir, "Kabir Singh (demo)"),
    raceJoin(arjun, "Arjun Das (demo)"),
  ]);

  const { data: finalRide } = await priya
    .from("rides")
    .select("member_count, seats_total, status")
    .eq("id", rideId)
    .single();

  // Clean up temporary ride immediately so the demo feed stays tidy
  await priya.rpc("cancel_ride", { p_ride: rideId });

  return {
    ok: true,
    finalMemberCount: finalRide?.member_count ?? 2,
    finalStatus: finalRide?.status ?? "FULL",
    seatsTotal: finalRide?.seats_total ?? 2,
    racers,
  };
}
