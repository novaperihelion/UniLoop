"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ReportMemberSheet } from "@/components/report-member-sheet";
import { RideCard } from "@/components/ride-card";
import { RideDetailSheet } from "@/components/ride-detail-sheet";
import { routeKey, type RouteEstimate } from "@/lib/routes";
import { getSupabase } from "@/lib/supabase/client";
import type { MyRide, Place, RideMember } from "@/lib/types";

interface MyRidesClientProps {
  rides: MyRide[];
  places: Place[];
  currentUserId: string;
  routeEstimates: Record<string, RouteEstimate>;
  nowIso: string;
}

export function MyRidesClient({
  rides,
  places,
  currentUserId,
  routeEstimates,
  nowIso,
}: MyRidesClientProps) {
  const router = useRouter();
  const [tab, setTab] = useState<"upcoming" | "past">("upcoming");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reportTarget, setReportTarget] = useState<{ rideId: string; member: RideMember } | null>(null);

  useEffect(() => {
    const supabase = getSupabase();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const channel = supabase
      .channel("my-rides-live")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "rides" },
        () => {
          if (timer) clearTimeout(timer);
          timer = setTimeout(() => router.refresh(), 300);
        },
      )
      .subscribe();

    return () => {
      if (timer) clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [router]);

  const placesById = useMemo(
    () => Object.fromEntries(places.map((p) => [p.id, p])),
    [places],
  );

  const nowMs = new Date(nowIso).getTime();
  const upcoming = useMemo(
    () =>
      rides
        .filter((r) => (r.status === "OPEN" || r.status === "FULL") && new Date(r.depart_at).getTime() > nowMs)
        .sort((a, b) => new Date(a.depart_at).getTime() - new Date(b.depart_at).getTime()),
    [rides, nowMs],
  );

  const past = useMemo(
    () =>
      rides
        .filter((r) => r.status === "COMPLETED" || r.status === "CANCELLED" || new Date(r.depart_at).getTime() <= nowMs)
        .sort((a, b) => new Date(b.depart_at).getTime() - new Date(a.depart_at).getTime()),
    [rides, nowMs],
  );

  const list = tab === "upcoming" ? upcoming : past;
  const actionCount = upcoming.filter((r) => r.needs_confirm || r.needs_time_accept).length;
  const selectedRide = useMemo(() => rides.find((r) => r.id === selectedId) ?? null, [rides, selectedId]);

  return (
    <div className="space-y-5">
      {actionCount > 0 && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--accent)]/35 bg-[var(--accent-soft)] px-4 py-3 text-xs font-semibold text-[var(--accent)]">
          <span>
            {actionCount} upcoming ride{actionCount === 1 ? " needs" : "s need"} your confirmation or time approval.
          </span>
          <Link href="/alerts" className="shrink-0 underline">
            Review
          </Link>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">My rides</h1>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">
            Tap a ride to view co-rider phone numbers, confirm your seat, or manage timing.
          </p>
        </div>

        <div className="inline-flex rounded-full border border-[var(--border)] bg-[var(--surface)] p-1">
          <button
            type="button"
            onClick={() => setTab("upcoming")}
            className={`rounded-full px-4 py-1.5 text-xs font-semibold transition ${
              tab === "upcoming" ? "bg-[var(--ink)] text-white" : "text-[var(--ink-muted)]"
            }`}
          >
            Upcoming ({upcoming.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("past")}
            className={`rounded-full px-4 py-1.5 text-xs font-semibold transition ${
              tab === "past" ? "bg-[var(--ink)] text-white" : "text-[var(--ink-muted)]"
            }`}
          >
            Past ({past.length})
          </button>
        </div>
      </div>

      {list.length === 0 ? (
        <div className="card-shadow rounded-[28px] border border-[var(--border)] bg-[var(--surface)] px-6 py-12 text-center">
          <p className="text-base font-bold">
            {tab === "upcoming" ? "No upcoming rides yet" : "No past rides yet"}
          </p>
          <p className="mt-1.5 text-sm text-[var(--ink-muted)]">
            {tab === "upcoming"
              ? "Search for an existing cab pool or post your own departure time."
              : "Completed and cancelled rides will appear here."}
          </p>
          {tab === "upcoming" && (
            <Link
              href="/"
              className="mt-5 inline-flex h-11 items-center rounded-full bg-[var(--accent)] px-5 text-sm font-semibold text-white hover:bg-[var(--accent-hover)]"
            >
              Browse rides
            </Link>
          )}
        </div>
      ) : (
        <div className="columns-2 gap-3.5 md:columns-3 lg:columns-4">
          {list.map((ride, idx) => {
            let badgeText: string | undefined;
            let badgeTone: "warning" | "accent" | "success" = "accent";
            if (ride.needs_time_accept) {
              badgeText = "Time changed — accept";
              badgeTone = "warning";
            } else if (ride.needs_confirm) {
              badgeText = "Confirm seat now";
              badgeTone = "accent";
            }

            return (
              <RideCard
                key={ride.id}
                ride={ride}
                placesById={placesById}
                routeEstimate={routeEstimates[routeKey(ride.from_place, ride.to_place)]}
                cabPlate={ride.cab_plate}
                cabModel={ride.cab_model}
                index={idx}
                badgeText={badgeText}
                badgeTone={badgeTone}
                onSelect={(r) => setSelectedId(r.id)}
              />
            );
          })}
        </div>
      )}

      <RideDetailSheet
        ride={selectedRide}
        currentUserId={currentUserId}
        placesById={placesById}
        routeEstimate={
          selectedRide ? routeEstimates[routeKey(selectedRide.from_place, selectedRide.to_place)] : undefined
        }
        onClose={() => setSelectedId(null)}
        onReportMember={(rideId, member) => setReportTarget({ rideId, member })}
      />

      <ReportMemberSheet target={reportTarget} onClose={() => setReportTarget(null)} />
    </div>
  );
}
