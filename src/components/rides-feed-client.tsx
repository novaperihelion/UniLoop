"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { motion } from "motion/react";
import { CreateRideSheet } from "@/components/create-ride-sheet";
import { useHerTheme } from "@/components/providers";
import { ReportMemberSheet } from "@/components/report-member-sheet";
import { RideCard } from "@/components/ride-card";
import { RideDetailSheet } from "@/components/ride-detail-sheet";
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
  const { isHerTheme, setHerTheme } = useHerTheme();
  const herBtnRef = useRef<HTMLButtonElement | null>(null);
  const [herBurst, setHerBurst] = useState(false);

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

  // Search filters (HER mode state stays synced with persistent HER visual theme for female accounts)
  const [fromFilter, setFromFilter] = useState<string>("");
  const [toFilter, setToFilter] = useState<string>("");
  const [queryFilter, setQueryFilter] = useState<string>("");
  const [dateFilter, setDateFilter] = useState<string>("");
  const [timeFilter, setTimeFilter] = useState<string>("");
  const [onlyOpen, setOnlyOpen] = useState<boolean>(false);

  const herMode = isFemale && isHerTheme;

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
      if (fromFilter && r.from_place !== fromFilter) return false;
      if (toFilter && r.to_place !== toFilter) return false;
      if (onlyOpen && (r.status !== "OPEN" || r.seats_left <= 0)) return false;

      if (q) {
        const fromLabel = (placesById[r.from_place]?.name ?? r.from_place).toLowerCase();
        const toLabel = (placesById[r.to_place]?.name ?? r.to_place).toLowerCase();
        const noteText = (r.note ?? "").toLowerCase();
        if (!fromLabel.includes(q) && !toLabel.includes(q) && !noteText.includes(q)) {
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

  const hasFilters = Boolean(
    fromFilter || toFilter || queryFilter.trim() || dateFilter || timeFilter || onlyOpen || herMode,
  );

  function handleToggleHer() {
    setHerBurst(true);
    setHerTheme(!isHerTheme, herBtnRef.current);
    window.setTimeout(() => setHerBurst(false), 560);
  }

  function clearFilters() {
    setFromFilter("");
    setToFilter("");
    setQueryFilter("");
    setDateFilter("");
    setTimeFilter("");
    setOnlyOpen(false);
    if (isHerTheme) setHerTheme(false, herBtnRef.current);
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
      {/* Header + HER Mode + Post Ride */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Find a cab pool</h1>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">
            Search by route &amp; time (matches within 60 min) or browse all upcoming rides.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {isFemale && (
            <button
              ref={herBtnRef}
              type="button"
              aria-pressed={herMode}
              onClick={handleToggleHer}
              className={`btn-fluid inline-flex h-11 items-center gap-2 border px-4 text-xs font-bold tracking-wide ${
                herBurst ? "her-pulse" : ""
              } ${
                herMode
                  ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)] shadow-sm"
                  : "border-[var(--her-border)] bg-[var(--her-soft)] text-[var(--her)] hover:border-[var(--her)]"
              }`}
            >
              <span
                aria-hidden="true"
                className={`h-2 w-2 rounded-full ${herMode ? "bg-white" : "bg-[var(--her)]"}`}
              />
              <span>HER Mode</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="btn-fluid btn-primary inline-flex h-11 items-center gap-2 px-5 text-sm font-semibold"
          >
            <span className="text-base leading-none">+</span>
            <span>{herMode ? "Post HER ride" : "Post ride"}</span>
          </button>
        </div>
      </div>

      {/* Active HER Mode safety strip */}
      {herMode && (
        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, ease: [0.2, 0.8, 0.2, 1] }}
          className="surface-card flex flex-wrap items-center justify-between gap-2 border-[var(--her-border)] bg-[var(--her-soft)] px-4 py-3 text-xs font-semibold text-[var(--her)]"
        >
          <span>
            HER Mode active — showing verified women-only rides with female co-riders only.
          </span>
          <button
            type="button"
            onClick={() => setHerTheme(false, herBtnRef.current)}
            className="underline"
          >
            Show all rides
          </button>
        </motion.div>
      )}

      {/* Floating Liquid Glass Search & Filter Toolbar */}
      <section
        aria-label="Search rides"
        className="glass-panel rounded-[24px] p-4"
      >
        {/* Main search input with AI-style gradient glow ring on focus */}
        <div className="input-glow mb-3">
          <input
            type="search"
            aria-label="Search custom pickup or drop location"
            value={queryFilter}
            onChange={(e) => setQueryFilter(e.target.value)}
            placeholder="Search any location (e.g. NAD Junction, MVP Colony, Airport, Rushikonda…)"
            className="h-11 px-4 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)] outline-none"
          />
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-[1fr_auto_1fr_1fr_1fr]">
          <select
            aria-label="From place"
            value={fromFilter}
            onChange={(e) => setFromFilter(e.target.value)}
            className="h-11 rounded-full border border-[var(--border)] bg-[var(--surface-solid)] px-4 text-sm font-medium text-[var(--ink)] outline-none transition focus:border-[var(--accent)]"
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
            className="btn-fluid hidden h-11 w-11 items-center justify-center border border-[var(--border)] bg-[var(--surface-solid)] text-sm text-[var(--ink-muted)] hover:border-[var(--accent)] hover:text-[var(--ink)] lg:flex"
          >
            ⇄
          </button>

          <select
            aria-label="To place"
            value={toFilter}
            onChange={(e) => setToFilter(e.target.value)}
            className="h-11 rounded-full border border-[var(--border)] bg-[var(--surface-solid)] px-4 text-sm font-medium text-[var(--ink)] outline-none transition focus:border-[var(--accent)]"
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
            className="h-11 rounded-full border border-[var(--border)] bg-[var(--surface-solid)] px-4 text-sm font-medium text-[var(--ink)] outline-none transition focus:border-[var(--accent)]"
          />

          <input
            type="time"
            aria-label="Target time (±60 min)"
            value={timeFilter}
            onChange={(e) => {
              setTimeFilter(e.target.value);
              if (!dateFilter && e.target.value) setDateFilter(istDate());
            }}
            className="h-11 rounded-full border border-[var(--border)] bg-[var(--surface-solid)] px-4 text-sm font-medium text-[var(--ink)] outline-none transition focus:border-[var(--accent)]"
          />
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-pressed={onlyOpen}
              onClick={() => setOnlyOpen((v) => !v)}
              className={`btn-fluid px-3.5 py-1.5 text-xs font-semibold ${
                onlyOpen
                  ? "bg-[var(--accent)] text-[var(--accent-ink)]"
                  : "bg-[var(--surface-solid)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
              }`}
            >
              Seats available
            </button>
            {timeFilter && (
              <span className="rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-semibold text-[var(--accent-text)]">
                Showing ±60 min window
              </span>
            )}
          </div>

          {hasFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="btn-fluid px-2.5 py-1 text-xs font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]"
            >
              Clear filters
            </button>
          )}
        </div>
      </section>

      {/* Masonry Ride Grid (near-solid 24px cards) */}
      {filteredRides.length === 0 ? (
        <div className="surface-card px-6 py-12 text-center">
          <p className="text-base font-bold">No matching rides found</p>
          <p className="mt-1.5 text-sm text-[var(--ink-muted)]">
            {hasFilters
              ? "Nobody has posted a ride matching that slot yet. Be the first!"
              : "No upcoming rides right now. Post yours and others going the same way can join."}
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2.5">
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="btn-fluid btn-primary h-11 px-5 text-sm font-semibold"
            >
              {herMode ? "Post a HER ride for this slot" : "Post a ride for this slot"}
            </button>
            {hasFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="btn-fluid h-11 border border-[var(--border)] bg-[var(--surface-muted)] px-5 text-sm font-semibold text-[var(--ink)]"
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
        canUseHer={isFemale}
        defaultWomenOnly={herMode}
        defaultFrom={fromFilter || undefined}
        defaultTo={toFilter || undefined}
        defaultDate={dateFilter || undefined}
        defaultTime={timeFilter || undefined}
        onCreated={(id) => setSelectedRideId(id)}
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
