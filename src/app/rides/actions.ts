"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServer } from "@/lib/supabase/server";
import { istInputToISO } from "@/lib/time";
import type { Ride, RideMember } from "@/lib/types";

export interface ActionResult<T = undefined> {
  ok: boolean;
  data?: T;
  error?: string;
}

export async function createRideAction(input: {
  fromPlace: string;
  toPlace: string;
  date: string;
  time: string;
  seats: number;
  fare: number;
  note: string;
}): Promise<ActionResult<Ride>> {
  let departAt: string;
  try {
    departAt = istInputToISO(input.date, input.time);
  } catch {
    return { ok: false, error: "Please pick a valid date and time." };
  }

  const supabase = await createSupabaseServer();
  const { data, error } = await supabase.rpc("create_ride", {
    p_from: input.fromPlace,
    p_to: input.toPlace,
    p_depart_at: departAt,
    p_seats: input.seats,
    p_fare: input.fare,
    p_note: input.note.trim() || null,
  });

  if (error) return { ok: false, error: error.message };

  revalidatePath("/");
  revalidatePath("/my-rides");
  return { ok: true, data: data as Ride };
}

export async function joinRideAction(rideId: string): Promise<ActionResult<Ride>> {
  const supabase = await createSupabaseServer();
  const { data, error } = await supabase.rpc("join_ride", { p_ride: rideId });
  if (error) return { ok: false, error: error.message };

  revalidatePath("/");
  revalidatePath("/my-rides");
  return { ok: true, data: data as Ride };
}

export async function leaveRideAction(rideId: string): Promise<ActionResult> {
  const supabase = await createSupabaseServer();
  const { error } = await supabase.rpc("leave_ride", { p_ride: rideId });
  if (error) return { ok: false, error: error.message };

  revalidatePath("/");
  revalidatePath("/my-rides");
  return { ok: true };
}

export async function updateRideTimeAction(rideId: string, date: string, time: string): Promise<ActionResult<Ride>> {
  let departAt: string;
  try {
    departAt = istInputToISO(date, time);
  } catch {
    return { ok: false, error: "Please pick a valid date and time." };
  }

  const supabase = await createSupabaseServer();
  const { data, error } = await supabase.rpc("update_ride_time", {
    p_ride: rideId,
    p_depart_at: departAt,
  });
  if (error) return { ok: false, error: error.message };

  revalidatePath("/");
  revalidatePath("/my-rides");
  return { ok: true, data: data as Ride };
}

export async function cancelRideAction(rideId: string): Promise<ActionResult> {
  const supabase = await createSupabaseServer();
  const { error } = await supabase.rpc("cancel_ride", { p_ride: rideId });
  if (error) return { ok: false, error: error.message };

  revalidatePath("/");
  revalidatePath("/my-rides");
  return { ok: true };
}

export async function getRideMembersAction(rideId: string): Promise<ActionResult<RideMember[]>> {
  const supabase = await createSupabaseServer();
  const { data, error } = await supabase.rpc("get_ride_members", { p_ride: rideId });
  if (error) return { ok: false, error: error.message };
  return { ok: true, data: (data as RideMember[]) ?? [] };
}

export async function confirmSeatAction(rideId: string): Promise<ActionResult> {
  const supabase = await createSupabaseServer();
  const { error } = await supabase.rpc("confirm_seat", { p_ride: rideId });
  if (error) return { ok: false, error: error.message };

  revalidatePath("/");
  revalidatePath("/my-rides");
  revalidatePath("/alerts");
  return { ok: true };
}

export async function acceptTimeChangeAction(rideId: string): Promise<ActionResult> {
  const supabase = await createSupabaseServer();
  const { error } = await supabase.rpc("accept_time_change", { p_ride: rideId });
  if (error) return { ok: false, error: error.message };

  revalidatePath("/");
  revalidatePath("/my-rides");
  revalidatePath("/alerts");
  return { ok: true };
}
