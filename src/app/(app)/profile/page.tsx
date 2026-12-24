import { getPlaces, requireProfile } from "@/lib/auth";
import { getRouteEstimatesForRides } from "@/lib/routes.server";
import { createSupabaseServer } from "@/lib/supabase/server";
import { computeUserImpact } from "@/lib/travel-utils";
import type { MyRide } from "@/lib/types";
import { ProfileClient } from "./profile-client";

export default async function ProfilePage() {
  const [profile, places, supabase] = await Promise.all([
    requireProfile(),
    getPlaces(),
    createSupabaseServer(),
  ]);

  const { data } = await supabase
    .from("my_ride_feed")
    .select("*")
    .order("depart_at", { ascending: false })
    .limit(100);

  const myRides = (data as MyRide[]) ?? [];
  const placesById = Object.fromEntries(places.map((p) => [p.id, p]));
  const routeEstimates = await getRouteEstimatesForRides(myRides, places);
  const impact = computeUserImpact(myRides, placesById, routeEstimates);

  return <ProfileClient profile={profile} impact={impact} />;
}
