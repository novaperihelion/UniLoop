"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { motion } from "motion/react";
import { deleteWatchAction, watchRouteAction } from "@/app/rides/actions";
import { CreateRideSheet } from "@/components/create-ride-sheet";
import { ReportMemberSheet } from "@/components/report-member-sheet";
import { RideCard } from "@/components/ride-card";
import { RideDetailSheet } from "@/components/ride-detail-sheet";
import { computeDemandClusters, findEnRouteMatches } from "@/lib/corridor";
import { matchesPlace } from "@/lib/places-match";
import { routeKey, type RouteEstimate } from "@/lib/routes";
import { getSupabase } from "@/lib/supabase/client";
import { formatWhen, istDate, istInputToISO, suggestedDeparture } from "@/lib/time";
import type { Place, Ride, RideMember, RideWatch } from "@/lib/types";

interface RidesFeedClientProps {
  rides: Ride[];
  places: Place[];
  watches?: RideWatch[];
  currentUserId: string;
  isFemale: boolean;
  routeEstimates: Record<string, RouteEstimate>;
  initialSelectedRideId?: string;
}

export function RidesFeedClient({
  rides,
  places,
  watches = [],
  currentUserId,
  isFemale,
  routeEstimates,
  initialSelectedRideId,
}: RidesFeedClientProps) {
  const router = useRouter();
  const [watchPending, startWatchTransition] = useTransition();
  const [watchMsg, setWatchMsg] = useState<string | null>(null);
  const [watchErr, setWatchErr] = useState<string | null>(null);
  const [returnSuggestion, setReturnSuggestion] = useState<{
    fromPlace: string;
    toPlace: string;
    date: string;
  } | null>(null);
  const [createPreset, setCreatePreset] = useState<{
    from?: string;
    to?: string;
    date?: string;
    time?: string;
  } | null>(null);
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

  // Demand cluster pills ("Busy departure slots") from open upcoming rides
  const demandClusters = useMemo(() => {
    const visiblePool = herMode
      ? rides.filter((r) => r.women_only && r.all_members_female)
      : rides;
    return computeDemandClusters(visiblePool);
  }, [rides, herMode]);

  // Visakhapatnam corridor en-route matches (cabs heading farther past user's desired stop)
  const enRouteMatches = useMemo(() => {
    const targetFrom = fromFilter || (queryFilter.trim().length >= 2 ? "campus" : "");
    const targetTo = toFilter || queryFilter.trim();
    if (!targetFrom || !targetTo) return [];
    return findEnRouteMatches(rides, {
      fromFilter: targetFrom,
      toFilter: targetTo,
      alreadyMatchedIds: new Set(filteredRides.map((r) => r.id)),
      herMode,
      placesById,
    });
  }, [rides, filteredRides, fromFilter, toFilter, queryFilter, herMode, placesById]);

  const activeWatches = useMemo(
    () => watches.filter((w) => !w.notified_at),
    [watches],
  );

  function handleWatchSlot() {
    const fromVal = fromFilter || "campus";
    const toVal = toFilter || queryFilter.trim() || "vtz-airport";
    const slot = suggestedDeparture(120);
    const useDate = dateFilter || slot.date;
    const useTime = timeFilter || slot.time;
    setWatchMsg(null);
    setWatchErr(null);
    startWatchTransition(async () => {
      const res = await watchRouteAction({
        fromPlace: fromVal,
        toPlace: toVal,
        date: useDate,
        time: useTime,
        womenOnly: herMode,
      });
      if (!res.ok) {
        setWatchErr(res.error ?? "Could not create route alert.");
        return;
      }
      setWatchMsg(
        `Route alert set! We'll notify you the moment someone posts ${placesById[fromVal]?.short_name ?? fromVal} → ${placesById[toVal]?.short_name ?? toVal}.`,
      );
      router.refresh();
    });
  }

  function handleDeleteWatch(id: number) {
    startWatchTransition(async () => {
      await deleteWatchAction(id);
      router.refresh();
    });
  }

  function openReturnRideSheet() {
    if (!returnSuggestion) return;
    setCreatePreset({
      from: returnSuggestion.fromPlace,
      to: returnSuggestion.toPlace,
      date: returnSuggestion.date,
    });
    setReturnSuggestion(null);
    setCreateOpen(true);
  }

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
            onClick={() => {
              setCreatePreset(null);
              setCreateOpen(true);
            }}
            className="inline-flex h-11 items-center gap-2 rounded-full bg-[var(--accent)] px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-[var(--accent-hover)]"
          >
            <span className="text-base leading-none">+</span>
            <span>{herMode ? "Post HER ride" : "Post ride"}</span>
          </motion.button>
        </div>
      </div>

      {/* 1-tap Return Trip Suggestion after posting an outbound ride */}
      {returnSuggestion && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--success)]/35 bg-[var(--success-soft)] px-4 py-3 text-xs">
          <div>
            <p className="font-bold text-[var(--success)]">Ride posted! Coming back after your trip?</p>
            <p className="text-[var(--ink-muted)]">
              Pre-fill your return pool ({placesById[returnSuggestion.fromPlace]?.short_name ?? returnSuggestion.fromPlace} →{" "}
              {placesById[returnSuggestion.toPlace]?.short_name ?? returnSuggestion.toPlace}) so seats fill early.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={openReturnRideSheet}
              className="rounded-xl bg-[var(--success)] px-3 py-1.5 font-semibold text-white"
            >
              Plan return trip →
            </button>
            <button
              type="button"
              onClick={() => setReturnSuggestion(null)}
              className="text-[var(--ink-muted)] hover:text-[var(--ink)]"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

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
            {(fromFilter && toFilter) && (
              <button
                type="button"
                disabled={watchPending}
                onClick={handleWatchSlot}
                className="rounded-full border border-[var(--border)] bg-[var(--bg)] px-3 py-1 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]"
              >
                🔔 Alert me for new rides
              </button>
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

        {/* Demand Cluster Pills ("Busy departure slots") */}
        {demandClusters.length > 0 && !timeFilter && (
          <div className="mt-3 flex items-center gap-2 overflow-x-auto border-t border-[var(--border)]/70 pt-3">
            <span className="shrink-0 text-[11px] font-semibold text-[var(--ink-muted)]">
              Busy slots:
            </span>
            {demandClusters.map((c) => (
              <button
                key={c.key}
                type="button"
                onClick={() => {
                  setDateFilter(c.date);
                  setTimeFilter(c.time);
                }}
                className="shrink-0 rounded-full border border-[var(--border)] bg-[var(--bg)] px-3 py-1 text-[11px] font-semibold text-[var(--ink)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
              >
                {c.label} · {c.rideCount} ride{c.rideCount === 1 ? "" : "s"}
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Route watch feedback & active watched slots */}
      {watchMsg && (
        <div className="rounded-2xl bg-[var(--success-soft)] px-4 py-3 text-xs font-semibold text-[var(--success)]">
          {watchMsg}
        </div>
      )}
      {watchErr && (
        <div role="alert" className="rounded-2xl bg-[var(--danger-soft)] px-4 py-3 text-xs font-semibold text-[var(--danger)]">
          {watchErr}
        </div>
      )}

      {activeWatches.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-semibold text-[var(--ink-muted)]">Watching:</span>
          {activeWatches.map((w) => (
            <span
              key={w.id}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1 text-[11px] font-medium text-[var(--ink)]"
            >
              <span>
                🔔 {placesById[w.from_place]?.short_name ?? w.from_place} →{" "}
                {placesById[w.to_place]?.short_name ?? w.to_place} · {formatWhen(w.target_at)}
              </span>
              <button
                type="button"
                aria-label="Remove route watch"
                onClick={() => handleDeleteWatch(w.id)}
                className="ml-0.5 text-[var(--ink-muted)] hover:text-[var(--danger)]"
              >
                ✕
              </button>
            </span>
          ))}
        </div>
      )}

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
              onClick={() => {
                setCreatePreset(null);
                setCreateOpen(true);
              }}
              className="h-11 rounded-full bg-[var(--accent)] px-5 text-sm font-semibold text-white hover:bg-[var(--accent-hover)]"
            >
              Post a ride for this slot
            </motion.button>
            {hasFilters && (
              <button
                type="button"
                disabled={watchPending}
                onClick={handleWatchSlot}
                className="h-11 rounded-full border border-[var(--accent)] bg-[var(--accent-soft)] px-5 text-sm font-semibold text-[var(--accent)]"
              >
                🔔 Alert me if someone posts
              </button>
            )}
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

      {/* En-Route / Along-The-Way Corridor Matches (Visakhapatnam NH-16 corridor) */}
      {enRouteMatches.length > 0 && (
        <section aria-label="En-route rides passing your stop" className="space-y-3 pt-2">
          <div>
            <h2 className="text-sm font-bold tracking-tight text-[var(--ink)]">
              En-route matches along the Visakhapatnam corridor
            </h2>
            <p className="text-xs text-[var(--ink-muted)]">
              These cabs are heading farther in the same direction and pass right by your stop — ask in chat to hop off on the way!
            </p>
          </div>
          <div className="columns-2 gap-3.5 md:columns-3 lg:columns-4">
            {enRouteMatches.map((m, idx) => (
              <RideCard
                key={`enroute-${m.ride.id}`}
                ride={m.ride}
                placesById={placesById}
                routeEstimate={routeEstimates[routeKey(m.ride.from_place, m.ride.to_place)]}
                badgeText="En-route match"
                badgeTone="success"
                index={idx}
                onSelect={(r) => setSelectedRideId(r.id)}
              />
            ))}
          </div>
        </section>
      )}

      {/* Sheets */}
      <CreateRideSheet
        key={`create-${herMode ? "her" : "all"}-${createOpen ? "open" : "closed"}-${createPreset?.from ?? ""}-${createPreset?.to ?? ""}`}
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        places={places}
        existingRides={rides}
        canUseHer={isFemale}
        defaultWomenOnly={herMode}
        defaultFrom={createPreset?.from ?? (fromFilter || undefined)}
        defaultTo={createPreset?.to ?? (toFilter || undefined)}
        defaultDate={createPreset?.date ?? (dateFilter || undefined)}
        defaultTime={createPreset?.time ?? (timeFilter || undefined)}
        onCreated={({ id, fromPlace, toPlace }) => {
          setSelectedRideId(id);
          // Suggest planning the return ride 3 days later
          const retDate = istDate(new Date(Date.now() + 3 * 86_400_000));
          setReturnSuggestion({ fromPlace: toPlace, toPlace: fromPlace, date: retDate });
        }}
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
