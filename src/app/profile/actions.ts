"use server";

import { revalidatePath } from "next/cache";
import { normalisePhone } from "@/lib/fare";
import { createSupabaseServer } from "@/lib/supabase/server";

export interface ProfileActionResult {
  ok: boolean;
  error?: string;
}

export async function saveProfileAction(fullNameRaw: string, phoneRaw: string): Promise<ProfileActionResult> {
  const fullName = fullNameRaw.trim();
  if (fullName.length < 2 || fullName.length > 60) {
    return { ok: false, error: "Name must be between 2 and 60 characters." };
  }

  const phone = normalisePhone(phoneRaw);
  if (!phone) {
    return { ok: false, error: "Enter a valid 10-digit Indian mobile number (starting with 6–9)." };
  }

  const supabase = await createSupabaseServer();
  const { error } = await supabase.rpc("save_profile", {
    p_full_name: fullName,
    p_phone: phone,
  });

  if (error) {
    return { ok: false, error: error.message };
  }

  revalidatePath("/");
  revalidatePath("/profile");
  return { ok: true };
}
