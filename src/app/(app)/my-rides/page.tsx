import { getPlaces, requireProfile } from "@/lib/auth";
import { getRouteEstimatesForRides } from "@/lib/routes.server";
import { createSupabaseServer } from "@/lib/supabase/server";
import { MyRidesClient } from "@/components/my-rides-client";
import type { MyRide } from "@/lib/types";

export default async function MyRidesPage() {
  const [profile, places] = await Promise.all([requireProfile(), getPlaces()]);
  const supabase = await createSupabaseServer();
  const { data } = await supabase
    .from("my_ride_feed")
    .select("*")
    .order("depart_at", { ascending: true })
    .limit(100);

  const rides = (data as MyRide[]) ?? [];
  const routeEstimates = await getRouteEstimatesForRides(rides, places);

  return (
    <MyRidesClient
      rides={rides}
      places={places}
      currentUserId={profile.id}
      routeEstimates={routeEstimates}
      nowIso={new Date().toISOString()}
    />
  );
}
