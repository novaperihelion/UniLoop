"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServer } from "@/lib/supabase/server";

export async function markAllNotificationsReadAction() {
  const supabase = await createSupabaseServer();
  const { error } = await supabase.rpc("mark_notifications_read");
  if (error) return { ok: false, error: error.message };
  revalidatePath("/alerts");
  revalidatePath("/");
  return { ok: true };
}
