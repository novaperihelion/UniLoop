import { getPlaces, requireProfile } from "@/lib/auth";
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

  return (
    <RidesFeedClient
      rides={(data as Ride[]) ?? []}
      places={places}
      currentUserId={profile.id}
      initialSelectedRideId={params.ride}
    />
  );
}
