import { getPlaces, requireProfile } from "@/lib/auth";
import { getRouteEstimatesForRides } from "@/lib/routes.server";
import { createSupabaseServer } from "@/lib/supabase/server";
import { RidesFeedClient } from "@/components/rides-feed-client";
import type { Ride, RideWatch } from "@/lib/types";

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
  const nowIso = new Date().toISOString();
  const [{ data: ridesData }, { data: watchesData }] = await Promise.all([
    supabase
      .from("ride_feed")
      .select("*")
      .in("status", ["OPEN", "FULL"])
      .gte("depart_at", nowIso)
      .order("depart_at", { ascending: true })
      .limit(100),
    supabase
      .from("ride_watches")
      .select("id, from_place, to_place, target_at, women_only, notified_at, created_at")
      .gte("target_at", nowIso)
      .order("target_at", { ascending: true })
      .limit(10),
  ]);

  const rides = (ridesData as Ride[]) ?? [];
  const watches = (watchesData as RideWatch[]) ?? [];
  const routeEstimates = await getRouteEstimatesForRides(rides, places);

  return (
    <RidesFeedClient
      rides={rides}
      places={places}
      watches={watches}
      currentUserId={profile.id}
      isFemale={profile.gender === "female"}
      routeEstimates={routeEstimates}
      initialSelectedRideId={params.ride}
    />
  );
}
