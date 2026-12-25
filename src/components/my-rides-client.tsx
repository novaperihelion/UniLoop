"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ReportMemberSheet } from "@/components/report-member-sheet";
import { RideCard } from "@/components/ride-card";
import { RideDetailSheet } from "@/components/ride-detail-sheet";
import { routeKey, type RouteEstimate } from "@/lib/routes";
import { ensureRealtimeAuth } from "@/lib/supabase/client";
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
  const [mobileLayout, setMobileLayout] = useState<"grid" | "list">("grid");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reportTarget, setReportTarget] = useState<{ rideId: string; member: RideMember } | null>(null);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let clientRef: Awaited<ReturnType<typeof ensureRealtimeAuth>> | null = null;
    let channelRef: ReturnType<Awaited<ReturnType<typeof ensureRealtimeAuth>>["channel"]> | null = null;

    const triggerRefresh = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => router.refresh(), 250);
    };

    ensureRealtimeAuth().then((supabase) => {
      if (!active) return;
      clientRef = supabase;
      channelRef = supabase
        .channel("my-rides-live")
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "rides" },
          triggerRefresh,
        )
        .subscribe();
    });

    const onVisible = () => {
      if (document.visibilityState === "visible") triggerRefresh();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      if (clientRef && channelRef) clientRef.removeChannel(channelRef);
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
      <div className="space-y-3 sm:flex sm:items-end sm:justify-between sm:space-y-0">
        <div>
          <h1 className="text-xl font-bold tracking-tight sm:text-2xl">My rides</h1>
          <p className="mt-0.5 text-xs text-[var(--ink-muted)] sm:text-sm">
            Tap any ride for phone numbers, saved cab details, UPI split, and chat.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-1 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-1 sm:inline-flex sm:rounded-full">
          <button
            type="button"
            onClick={() => setTab("upcoming")}
            className={`h-10 rounded-xl px-4 text-xs font-semibold transition sm:h-9 sm:rounded-full ${
              tab === "upcoming" ? "bg-[var(--ink)] text-white" : "text-[var(--ink-muted)]"
            }`}
          >
            Upcoming ({upcoming.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("past")}
            className={`h-10 rounded-xl px-4 text-xs font-semibold transition sm:h-9 sm:rounded-full ${
              tab === "past" ? "bg-[var(--ink)] text-white" : "text-[var(--ink-muted)]"
            }`}
          >
            Past ({past.length})
          </button>
        </div>
      </div>

      {list.length > 0 && (
        <div className="flex items-center justify-between gap-2 md:hidden">
          <p className="text-xs font-semibold text-[var(--ink-muted)]">
            {list.length} {tab} ride{list.length === 1 ? "" : "s"}
          </p>
          <div
            role="group"
            aria-label="Card layout"
            className="inline-flex rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5"
          >
            <button
              type="button"
              aria-pressed={mobileLayout === "grid"}
              onClick={() => setMobileLayout("grid")}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                mobileLayout === "grid" ? "bg-[var(--ink)] text-white" : "text-[var(--ink-muted)]"
              }`}
            >
              Grid
            </button>
            <button
              type="button"
              aria-pressed={mobileLayout === "list"}
              onClick={() => setMobileLayout("list")}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                mobileLayout === "list" ? "bg-[var(--ink)] text-white" : "text-[var(--ink-muted)]"
              }`}
            >
              List
            </button>
          </div>
        </div>
      )}

      {list.length === 0 ? (
        <div className="card-shadow rounded-[28px] border border-[var(--border)] bg-[var(--surface)] px-6 py-12 text-center">
          <p className="text-base font-bold">
            {tab === "upcoming" ? "No upcoming rides yet" : "No past rides yet"}
          </p>
          <p className="mt-1.5 text-sm text-[var(--ink-muted)]">
            {tab === "upcoming"
              ? "Search for an existing cab pool or post your own departure time."
              : "Completed and cancelled rides will appear here with saved cab details."}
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
        <div
          className={
            mobileLayout === "list"
              ? "space-y-3 md:columns-3 md:gap-4 md:space-y-0 lg:columns-4"
              : "columns-2 gap-3 sm:gap-4 md:columns-3 lg:columns-4"
          }
        >
          {list.map((ride, idx) => {
            let badgeText: string | undefined;
            let badgeTone: "warning" | "accent" | "success" = "accent";
            if (ride.needs_time_accept) {
              badgeText = "Accept time";
              badgeTone = "warning";
            } else if (ride.needs_confirm) {
              badgeText = "Confirm seat";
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
                layout={mobileLayout}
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
