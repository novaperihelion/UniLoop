"use server";

import { revalidatePath } from "next/cache";
import {
  getLiveRouteEstimate,
  suggestPlaces,
  type PlaceAutocompleteResult,
  type RouteEstimateResult,
} from "@/lib/routes.server";
import { createSupabaseServer } from "@/lib/supabase/server";
import { istInputToISO } from "@/lib/time";
import type { Place, Ride, RideMember, RideMessage } from "@/lib/types";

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
  womenOnly?: boolean;
  tripCode?: string;
  bags?: number;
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
    p_women_only: Boolean(input.womenOnly),
    p_trip_code: input.tripCode?.trim() || null,
    p_bags: typeof input.bags === "number" ? input.bags : 1,
  });

  if (error) return { ok: false, error: error.message };

  revalidatePath("/");
  revalidatePath("/my-rides");
  return { ok: true, data: data as Ride };
}

export async function joinRideAction(rideId: string, bags = 1): Promise<ActionResult<Ride>> {
  const supabase = await createSupabaseServer();
  const { data, error } = await supabase.rpc("join_ride", { p_ride: rideId, p_bags: bags });
  if (error) return { ok: false, error: error.message };

  revalidatePath("/");
  revalidatePath("/my-rides");
  return { ok: true, data: data as Ride };
}

export async function updateMyBagsAction(rideId: string, bags: number): Promise<ActionResult> {
  const supabase = await createSupabaseServer();
  const { error } = await supabase.rpc("update_my_bags", { p_ride: rideId, p_bags: bags });
  if (error) return { ok: false, error: error.message };

  revalidatePath("/");
  revalidatePath("/my-rides");
  return { ok: true };
}

export async function markAtPickupAction(rideId: string): Promise<ActionResult> {
  const supabase = await createSupabaseServer();
  const { error } = await supabase.rpc("mark_at_pickup", { p_ride: rideId });
  if (error) return { ok: false, error: error.message };

  revalidatePath("/");
  revalidatePath("/my-rides");
  return { ok: true };
}

export async function leaveRideAction(rideId: string): Promise<ActionResult> {
  const supabase = await createSupabaseServer();
  const { error } = await supabase.rpc("leave_ride", { p_ride: rideId });
  if (error) return { ok: false, error: error.message };

  revalidatePath("/");
  revalidatePath("/my-rides");
  return { ok: true };
}

export async function joinWaitlistAction(rideId: string): Promise<ActionResult> {
  const supabase = await createSupabaseServer();
  const { error } = await supabase.rpc("join_waitlist", { p_ride: rideId });
  if (error) return { ok: false, error: error.message };

  revalidatePath("/");
  revalidatePath("/my-rides");
  return { ok: true };
}

export async function leaveWaitlistAction(rideId: string): Promise<ActionResult> {
  const supabase = await createSupabaseServer();
  const { error } = await supabase.rpc("leave_waitlist", { p_ride: rideId });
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

export async function updateRideFareAction(rideId: string, fare: number): Promise<ActionResult<Ride>> {
  const supabase = await createSupabaseServer();
  const { data, error } = await supabase.rpc("update_ride_fare", {
    p_ride: rideId,
    p_fare: Math.round(fare),
  });
  if (error) return { ok: false, error: error.message };

  revalidatePath("/");
  revalidatePath("/my-rides");
  return { ok: true, data: data as Ride };
}

export async function getRideMessagesAction(rideId: string): Promise<ActionResult<RideMessage[]>> {
  const supabase = await createSupabaseServer();
  const { data, error } = await supabase.rpc("get_ride_messages", { p_ride: rideId });
  if (error) return { ok: false, error: error.message };
  return { ok: true, data: (data as RideMessage[]) ?? [] };
}

export async function sendRideMessageAction(rideId: string, body: string): Promise<ActionResult<RideMessage>> {
  const supabase = await createSupabaseServer();
  const { data, error } = await supabase.rpc("send_ride_message", {
    p_ride: rideId,
    p_body: body,
  });
  if (error) return { ok: false, error: error.message };
  const row = Array.isArray(data) ? data[0] : data;
  return { ok: true, data: row as RideMessage };
}

export async function suggestPlacesAction(input: {
  query: string;
  sessionToken?: string;
}): Promise<PlaceAutocompleteResult> {
  return suggestPlaces(input);
}

export async function getRouteEstimateAction(input: {
  fromPlace: string;
  toPlace: string;
  fromPlaceId?: string;
  toPlaceId?: string;
  date?: string;
  time?: string;
}): Promise<RouteEstimateResult> {
  let departAtIso: string | undefined;
  if (input.date && input.time) {
    try {
      departAtIso = istInputToISO(input.date, input.time);
    } catch {
      departAtIso = undefined;
    }
  }

  const supabase = await createSupabaseServer();
  const { data: places } = await supabase
    .from("places")
    .select("*")
    .in("id", [input.fromPlace, input.toPlace]);

  const list = (places as Place[]) ?? [];
  const fromObj = list.find((p) => p.id === input.fromPlace);
  const toObj = list.find((p) => p.id === input.toPlace);

  return getLiveRouteEstimate({
    fromPlace: input.fromPlace,
    toPlace: input.toPlace,
    fromPlaceId: input.fromPlaceId,
    toPlaceId: input.toPlaceId,
    fromObj,
    toObj,
    departAtIso,
  });
}
