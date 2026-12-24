"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServer } from "@/lib/supabase/server";
import type { ReportReason } from "@/lib/types";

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
