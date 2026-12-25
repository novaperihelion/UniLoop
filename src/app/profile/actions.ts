"use server";

import { revalidatePath } from "next/cache";
import { normalisePhone } from "@/lib/fare";
import { createSupabaseServer } from "@/lib/supabase/server";
import type { Gender } from "@/lib/types";

export interface ProfileActionResult {
  ok: boolean;
  error?: string;
}

export interface ProfileUpiInput {
  upiId?: string | null;
  upiNumber?: string | null;
  upiQrData?: string | null;
}

export async function saveProfileAction(
  fullNameRaw: string,
  phoneRaw: string,
  gender?: Gender | null,
  upi?: ProfileUpiInput,
): Promise<ProfileActionResult> {
  const fullName = fullNameRaw.trim();
  if (fullName.length < 2 || fullName.length > 60) {
    return { ok: false, error: "Name must be between 2 and 60 characters." };
  }

  const phone = normalisePhone(phoneRaw);
  if (!phone) {
    return { ok: false, error: "Enter a valid 10-digit Indian mobile number (starting with 6–9)." };
  }

  const updateUpi = Boolean(upi);
  let cleanUpiId: string | null = null;
  let cleanUpiNumber: string | null = null;
  let cleanUpiQr: string | null = null;

  if (upi) {
    const rawId = (upi.upiId ?? "").trim().toLowerCase();
    if (rawId) {
      if (!/^[a-z0-9._-]{2,64}@[a-z]{2,32}$/.test(rawId)) {
        return { ok: false, error: "Enter a valid UPI ID (e.g. name@okaxis or 9876543210@ybl)." };
      }
      cleanUpiId = rawId;
    }

    const rawNum = (upi.upiNumber ?? "").trim();
    if (rawNum) {
      const normalised = normalisePhone(rawNum);
      if (!normalised) {
        return { ok: false, error: "UPI number must be a valid 10-digit Indian mobile number (or leave blank)." };
      }
      cleanUpiNumber = normalised;
    }

    const rawQr = (upi.upiQrData ?? "").trim();
    if (rawQr) {
      if (rawQr.length > 280_000 || !/^data:image\/(png|jpeg|webp);base64,/.test(rawQr)) {
        return { ok: false, error: "UPI QR image must be a valid PNG, JPEG, or WebP under 200 KB." };
      }
      cleanUpiQr = rawQr;
    }
  }

  const supabase = await createSupabaseServer();
  const { error } = await supabase.rpc("save_profile", {
    p_full_name: fullName,
    p_phone: phone,
    p_gender: gender ?? null,
    p_upi_id: cleanUpiId,
    p_upi_number: cleanUpiNumber,
    p_upi_qr_data: cleanUpiQr,
    p_update_upi: updateUpi,
  });

  if (error) {
    return { ok: false, error: error.message };
  }

  revalidatePath("/");
  revalidatePath("/my-rides");
  revalidatePath("/profile");
  return { ok: true };
}
