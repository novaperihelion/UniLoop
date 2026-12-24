import { redirect } from "next/navigation";
import { getPlaces, requireProfile } from "@/lib/auth";
import { createSupabaseServer } from "@/lib/supabase/server";
import { AdminClient, type AdminReportRow, type AdminUserRow } from "@/components/admin-client";
import type { Ride } from "@/lib/types";

export default async function AdminPage() {
  const [profile, places] = await Promise.all([requireProfile(), getPlaces()]);
  if (profile.role !== "admin") redirect("/");

  const supabase = await createSupabaseServer();
  const [{ data: reports }, { data: rides }, { data: users }] = await Promise.all([
    supabase.rpc("admin_list_reports"),
    supabase
      .from("ride_feed")
      .select("*")
      .in("status", ["OPEN", "FULL"])
      .gte("depart_at", new Date().toISOString())
      .order("depart_at", { ascending: true })
      .limit(100),
    supabase.rpc("admin_list_users", { p_search: null }),
  ]);

  return (
    <AdminClient
      currentUserId={profile.id}
      isDemo={profile.is_demo}
      reports={(reports as AdminReportRow[]) ?? []}
      rides={(rides as Ride[]) ?? []}
      users={(users as AdminUserRow[]) ?? []}
      places={places}
    />
  );
}
