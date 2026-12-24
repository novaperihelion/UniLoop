// Server-side helpers to read the logged-in user's profile and static data.
import { redirect } from "next/navigation";
import { createSupabaseServer } from "@/lib/supabase/server";
import type { MyProfile, Place } from "@/lib/types";

export async function getCurrentProfile(): Promise<MyProfile | null> {
  const supabase = await createSupabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data } = await supabase.rpc("get_my_profile");
  const row = Array.isArray(data) ? data[0] : data;
  return (row as MyProfile) ?? null;
}

/**
 * Use in protected pages: ensures the user is logged in AND has completed
 * their name + phone setup.
 */
export async function requireProfile(): Promise<MyProfile> {
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");
  if (!profile.full_name || !profile.phone || !profile.gender) redirect("/onboarding");
  return profile;
}

export async function getPlaces(): Promise<Place[]> {
  const supabase = await createSupabaseServer();
  const { data } = await supabase.from("places").select("*").order("sort_order");
  return (data as Place[]) ?? [];
}

export async function getUnreadNotificationCount(): Promise<number> {
  const supabase = await createSupabaseServer();
  const { count } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .is("read_at", null);
  return count ?? 0;
}
