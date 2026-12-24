import { getPlaces, requireProfile } from "@/lib/auth";
import { getRouteEstimatesForRides } from "@/lib/routes.server";
import { createSupabaseServer } from "@/lib/supabase/server";
import { RidesFeedClient } from "@/components/rides-feed-client";
import type { Ride } from "@/lib/types";

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ ride?: string }>;
}) {
  const [profile, places, params] = await Promise.all([
    requireProfile(),
    getPlaces(),
    searchParams,
  ]);

  const supabase = await createSupabaseServer();
  const { data } = await supabase
    .from("ride_feed")
    .select("*")
    .in("status", ["OPEN", "FULL"])
    .gte("depart_at", new Date().toISOString())
    .order("depart_at", { ascending: true })
    .limit(100);

  const rides = (data as Ride[]) ?? [];
  const routeEstimates = await getRouteEstimatesForRides(rides, places);

  return (
    <RidesFeedClient
      rides={rides}
      places={places}
      currentUserId={profile.id}
      isFemale={profile.gender === "female"}
      routeEstimates={routeEstimates}
      initialSelectedRideId={params.ride}
    />
  );
}
