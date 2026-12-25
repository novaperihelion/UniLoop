import { requireProfile } from "@/lib/auth";
import { createSupabaseServer } from "@/lib/supabase/server";
import { computeUserSavings } from "@/lib/travel-utils";
import type { MyRide } from "@/lib/types";
import { ProfileClient } from "./profile-client";

export default async function ProfilePage() {
  const [profile, supabase] = await Promise.all([
    requireProfile(),
    createSupabaseServer(),
  ]);

  const { data } = await supabase
    .from("my_ride_feed")
    .select("*")
    .order("depart_at", { ascending: false })
    .limit(100);

  const myRides = (data as MyRide[]) ?? [];
  const savings = computeUserSavings(myRides);

  return <ProfileClient profile={profile} savings={savings} />;
}
