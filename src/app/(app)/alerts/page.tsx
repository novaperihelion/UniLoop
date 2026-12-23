import { getPlaces, requireProfile } from "@/lib/auth";
import { createSupabaseServer } from "@/lib/supabase/server";
import { AlertsClient } from "@/components/alerts-client";
import type { AppNotification, MyRide } from "@/lib/types";

export default async function AlertsPage() {
  const [profile, places] = await Promise.all([requireProfile(), getPlaces()]);
  const placesById = Object.fromEntries(places.map((p) => [p.id, p.short_name]));
  const supabase = await createSupabaseServer();

  const [{ data: notifs }, { data: myRides }] = await Promise.all([
    supabase
      .from("notifications")
      .select("id, ride_id, kind, title, body, read_at, created_at")
      .order("created_at", { ascending: false })
      .limit(80),
    supabase
      .from("my_ride_feed")
      .select("*")
      .in("status", ["OPEN", "FULL"])
      .gte("depart_at", new Date().toISOString()),
  ]);

  const pendingActions = ((myRides as MyRide[]) ?? [])
    .filter((r) => r.needs_confirm || r.needs_time_accept)
    .map((r) => ({
      ...r,
      from_place: placesById[r.from_place] ?? r.from_place,
      to_place: placesById[r.to_place] ?? r.to_place,
    }));

  return (
    <AlertsClient
      userId={profile.id}
      initialNotifications={(notifs as AppNotification[]) ?? []}
      pendingActions={pendingActions}
    />
  );
}
