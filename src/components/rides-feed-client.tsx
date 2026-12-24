"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { motion } from "motion/react";
import { CreateRideSheet } from "@/components/create-ride-sheet";
import { ReportMemberSheet } from "@/components/report-member-sheet";
import { RideCard } from "@/components/ride-card";
import { RideDetailSheet } from "@/components/ride-detail-sheet";
import { matchesPlace } from "@/lib/places-match";
import { routeKey, type RouteEstimate } from "@/lib/routes";
import { getSupabase } from "@/lib/supabase/client";
import { istDate, istInputToISO } from "@/lib/time";
import type { Place, Ride, RideMember } from "@/lib/types";

interface RidesFeedClientProps {
  rides: Ride[];
  places: Place[];
  currentUserId: string;
  isFemale: boolean;
  routeEstimates: Record<string, RouteEstimate>;
  initialSelectedRideId?: string;
}

export function RidesFeedClient({
  rides,
  places,
  currentUserId,
  isFemale,
  routeEstimates,
  initialSelectedRideId,
}: RidesFeedClientProps) {
  const router = useRouter();
  const placesById = useMemo(
    () => Object.fromEntries(places.map((p) => [p.id, p])),
    [places],
  );

  // Live sync: reflect newly created rides, seat changes, and fare updates automatically.
  useEffect(() => {
    const supabase = getSupabase();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const channel = supabase
      .channel("rides-feed-live")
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

  // Search filters
  const [fromFilter, setFromFilter] = useState<string>("");
  const [toFilter, setToFilter] = useState<string>("");
  const [queryFilter, setQueryFilter] = useState<string>("");
  const [dateFilter, setDateFilter] = useState<string>("");
  const [timeFilter, setTimeFilter] = useState<string>("");
  const [onlyOpen, setOnlyOpen] = useState<boolean>(false);
  const [herMode, setHerMode] = useState<boolean>(false);

  // Modals
  const [selectedRideId, setSelectedRideId] = useState<string | null>(initialSelectedRideId ?? null);
  const [createOpen, setCreateOpen] = useState(false);
  const [reportTarget, setReportTarget] = useState<{ rideId: string; member: RideMember } | null>(null);

  const selectedRide = useMemo(
    () => rides.find((r) => r.id === selectedRideId) ?? null,
    [rides, selectedRideId],
  );

  const filteredRides = useMemo(() => {
    let targetMs: number | null = null;
    if (dateFilter && timeFilter) {
      try {
        targetMs = new Date(istInputToISO(dateFilter, timeFilter)).getTime();
      } catch {
        targetMs = null;
      }
    }

    const q = queryFilter.trim().toLowerCase();

    return rides.filter((r) => {
      if (herMode && !(r.women_only && r.all_members_female)) return false;
      if (fromFilter && !matchesPlace(r.from_place, fromFilter, placesById)) return false;
      if (toFilter && !matchesPlace(r.to_place, toFilter, placesById)) return false;
      if (onlyOpen && (r.status !== "OPEN" || r.seats_left <= 0)) return false;

      if (q) {
        const fromLabel = (placesById[r.from_place]?.name ?? r.from_place).toLowerCase();
        const toLabel = (placesById[r.to_place]?.name ?? r.to_place).toLowerCase();
        const noteText = (r.note ?? "").toLowerCase();
        const codeText = (r.trip_code ?? "").toLowerCase();
        const codeCompact = codeText.replace(/[^a-z0-9]/g, "");
        const qCompact = q.replace(/[^a-z0-9]/g, "");
        if (
          !fromLabel.includes(q) &&
          !toLabel.includes(q) &&
          !noteText.includes(q) &&
          !codeText.includes(q) &&
          !(qCompact.length >= 2 && codeCompact.includes(qCompact))
        ) {
          return false;
        }
      }

      if (targetMs !== null) {
        // ±60 minutes window around the chosen IST date & time
        const diffMs = Math.abs(new Date(r.depart_at).getTime() - targetMs);
        if (diffMs > 60 * 60_000) return false;
      } else if (dateFilter) {
        if (istDate(r.depart_at) !== dateFilter) return false;
      }

      return true;
    });
  }, [rides, placesById, herMode, fromFilter, toFilter, queryFilter, dateFilter, timeFilter, onlyOpen]);

  const hasFilters = Boolean(fromFilter || toFilter || queryFilter.trim() || dateFilter || timeFilter || onlyOpen || herMode);

  function clearFilters() {
    setFromFilter("");
    setToFilter("");
    setQueryFilter("");
    setDateFilter("");
    setTimeFilter("");
    setOnlyOpen(false);
    setHerMode(false);
  }

  function swapRoute() {
    setFromFilter(toFilter);
    setToFilter(fromFilter);
  }

  function handleReportMember(rideId: string, member: RideMember) {
    setReportTarget({ rideId, member });
  }

  return (
    <div className="space-y-5">
      {/* Header + Post Ride button */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Find a cab pool</h1>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">
            Search by route &amp; time (matches within 60 min) or browse all upcoming rides.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {isFemale && (
            <motion.button
              type="button"
              role="switch"
              aria-checked={herMode}
              whileTap={{ scale: 0.96 }}
              onClick={() => setHerMode((v) => !v)}
              className={`inline-flex h-11 items-center gap-2 rounded-full border px-4 text-xs font-bold tracking-wide transition ${
                herMode
                  ? "border-[var(--her)] bg-[var(--her)] text-white shadow-sm"
                  : "border-[var(--her-border)] bg-[var(--her-soft)] text-[var(--her)] hover:border-[var(--her)]"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${herMode ? "bg-white" : "bg-[var(--her)]"}`}
              />
              <span>HER Mode</span>
            </motion.button>
          )}

          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={() => setCreateOpen(true)}
            className="inline-flex h-11 items-center gap-2 rounded-full bg-[var(--accent)] px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-[var(--accent-hover)]"
          >
            <span className="text-base leading-none">+</span>
            <span>{herMode ? "Post HER ride" : "Post ride"}</span>
          </motion.button>
        </div>
      </div>

      {/* Active HER Mode safety strip */}
      {herMode && (
        <motion.div
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
          className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--her-border)] bg-[var(--her-soft)] px-4 py-3 text-xs font-semibold text-[var(--her)]"
        >
          <span>
            HER Mode active — showing verified women-only rides with female co-riders only.
          </span>
          <button
            type="button"
            onClick={() => setHerMode(false)}
            className="underline"
          >
            Show all rides
          </button>
        </motion.div>
      )}

      {/* Search & Filter card */}
      <section
        aria-label="Search rides"
        className="card-shadow rounded-[24px] border border-[var(--border)] bg-[var(--surface)] p-4"
      >
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-[1fr_auto_1fr_1fr_1fr]">
          <select
            aria-label="From place"
            value={fromFilter}
            onChange={(e) => setFromFilter(e.target.value)}
            className="h-11 rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm font-medium outline-none focus:border-[var(--accent)]"
          >
            <option value="">Any pickup</option>
            {places.map((p) => (
              <option key={p.id} value={p.id}>
                From: {p.short_name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={swapRoute}
            aria-label="Swap pickup and drop"
            className="hidden h-11 w-10 items-center justify-center rounded-2xl border border-[var(--border)] bg-[var(--surface-muted)] text-sm text-[var(--ink-muted)] hover:text-[var(--ink)] lg:flex"
          >
            ⇄
          </button>

          <select
            aria-label="To place"
            value={toFilter}
            onChange={(e) => setToFilter(e.target.value)}
            className="h-11 rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm font-medium outline-none focus:border-[var(--accent)]"
          >
            <option value="">Any destination</option>
            {places.map((p) => (
              <option key={p.id} value={p.id}>
                To: {p.short_name}
              </option>
            ))}
          </select>

          <input
            type="date"
            aria-label="Travel date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="h-11 rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm font-medium outline-none focus:border-[var(--accent)]"
          />

          <input
            type="time"
            aria-label="Target time (±60 min)"
            value={timeFilter}
            onChange={(e) => {
              setTimeFilter(e.target.value);
              if (!dateFilter && e.target.value) setDateFilter(istDate());
            }}
            className="h-11 rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm font-medium outline-none focus:border-[var(--accent)]"
          />
        </div>

        <div className="mt-2.5">
          <input
            type="search"
            aria-label="Search custom pickup, drop location, or flight/train number"
            value={queryFilter}
            onChange={(e) => setQueryFilter(e.target.value)}
            placeholder="Search location or flight/train # (e.g. 6E-512, 12727, NAD Junction, Airport…)"
            className="h-10 w-full rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm outline-none focus:border-[var(--accent)]"
          />
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setOnlyOpen((v) => !v)}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                onlyOpen
                  ? "bg-[var(--ink)] text-white"
                  : "bg-[var(--surface-muted)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
              }`}
            >
              Seats available
            </button>
            {timeFilter && (
              <span className="rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-semibold text-[var(--accent)]">
                Showing ±60 min window
              </span>
            )}
          </div>

          {hasFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="text-xs font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]"
            >
              Clear filters
            </button>
          )}
        </div>
      </section>

      {/* Masonry Ride Grid */}
      {filteredRides.length === 0 ? (
        <div className="card-shadow rounded-[28px] border border-[var(--border)] bg-[var(--surface)] px-6 py-12 text-center">
          <p className="text-base font-bold">No matching rides found</p>
          <p className="mt-1.5 text-sm text-[var(--ink-muted)]">
            {hasFilters
              ? "Nobody has posted a ride within 60 minutes of that slot yet. Be the first!"
              : "No upcoming rides right now. Post yours and others going the same way can join."}
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2.5">
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={() => setCreateOpen(true)}
              className="h-11 rounded-full bg-[var(--accent)] px-5 text-sm font-semibold text-white hover:bg-[var(--accent-hover)]"
            >
              Post a ride for this slot
            </motion.button>
            {hasFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="h-11 rounded-full border border-[var(--border)] bg-[var(--surface-muted)] px-5 text-sm font-semibold"
              >
                Show all rides
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="columns-2 gap-3.5 md:columns-3 lg:columns-4">
          {filteredRides.map((ride, idx) => (
            <RideCard
              key={ride.id}
              ride={ride}
              placesById={placesById}
              routeEstimate={routeEstimates[routeKey(ride.from_place, ride.to_place)]}
              index={idx}
              onSelect={(r) => setSelectedRideId(r.id)}
            />
          ))}
        </div>
      )}

      {/* Sheets */}
      <CreateRideSheet
        key={`create-${herMode ? "her" : "all"}-${createOpen ? "open" : "closed"}`}
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        places={places}
        existingRides={rides}
        canUseHer={isFemale}
        defaultWomenOnly={herMode}
        defaultFrom={fromFilter || undefined}
        defaultTo={toFilter || undefined}
        defaultDate={dateFilter || undefined}
        defaultTime={timeFilter || undefined}
        onCreated={(id) => setSelectedRideId(id)}
        onSelectExistingRide={(id) => {
          setCreateOpen(false);
          setSelectedRideId(id);
        }}
      />

      <RideDetailSheet
        ride={selectedRide}
        currentUserId={currentUserId}
        placesById={placesById}
        routeEstimate={
          selectedRide ? routeEstimates[routeKey(selectedRide.from_place, selectedRide.to_place)] : undefined
        }
        onClose={() => setSelectedRideId(null)}
        onReportMember={handleReportMember}
      />

      <ReportMemberSheet target={reportTarget} onClose={() => setReportTarget(null)} />
    </div>
  );
}
