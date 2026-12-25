"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { deleteWatchAction, watchRouteAction } from "@/app/rides/actions";
import { CreateRideSheet } from "@/components/create-ride-sheet";
import { ReportMemberSheet } from "@/components/report-member-sheet";
import { RideCard } from "@/components/ride-card";
import { RideDetailSheet } from "@/components/ride-detail-sheet";
import { findEnRouteMatches } from "@/lib/corridor";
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

  // Mobile ergonomics: collapse advanced route/date/time filters on phones by default
  const [filtersOpen, setFiltersOpen] = useState<boolean>(false);
  const [mobileLayout, setMobileLayout] = useState<"grid" | "list">("grid");
  const [sortBy, setSortBy] = useState<"soonest" | "cheapest">("soonest");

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

    const matched = rides.filter((r) => {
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

    if (sortBy === "cheapest") {
      return [...matched].sort((a, b) => {
        const shareA = a.i_am_member ? a.share_now : a.share_if_join;
        const shareB = b.i_am_member ? b.share_now : b.share_if_join;
        if (shareA !== shareB) return shareA - shareB;
        return new Date(a.depart_at).getTime() - new Date(b.depart_at).getTime();
      });
    }

    return matched;
  }, [rides, placesById, herMode, fromFilter, toFilter, queryFilter, dateFilter, timeFilter, onlyOpen, sortBy]);

  const advancedFilterCount =
    (fromFilter ? 1 : 0) + (toFilter ? 1 : 0) + (dateFilter ? 1 : 0) + (timeFilter ? 1 : 0);
  const hasFilters = Boolean(
    fromFilter || toFilter || queryFilter.trim() || dateFilter || timeFilter || onlyOpen || herMode,
  );

  // Quick-destination tiles (Uber/Rapido-style 1-tap shortcuts with live ride counts)
  const quickDestinations = useMemo(() => {
    const basePool = rides.filter((r) => {
      if (herMode && !(r.women_only && r.all_members_female)) return false;
      if (onlyOpen && (r.status !== "OPEN" || r.seats_left <= 0)) return false;
      return true;
    });
    const defs = [
      { id: "vtz-airport", label: "Airport", icon: "✈" },
      { id: "vskp-station", label: "Station", icon: "🚆" },
      { id: "rtc-complex", label: "RTC Bus", icon: "🚌" },
    ];
    return defs.map((d) => ({
      ...d,
      count: basePool.filter((r) => matchesPlace(r.to_place, d.id, placesById)).length,
    }));
  }, [rides, herMode, onlyOpen, placesById]);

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
        `Route alert set! We'll notify you when someone posts ${placesById[fromVal]?.short_name ?? fromVal} → ${placesById[toVal]?.short_name ?? toVal}.`,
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
    <div className="space-y-4 sm:space-y-5">
      {/* Clean, single-row header on phones so ride cards appear immediately */}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-bold tracking-tight sm:text-3xl">Find a cab pool</h1>
          <p className="mt-0.5 hidden text-sm text-[var(--ink-muted)] sm:block">
            Search by route &amp; time (matches within 60 min) or browse all upcoming rides.
          </p>
        </div>

        <motion.button
          type="button"
          whileTap={{ scale: 0.96 }}
          onClick={() => {
            setCreatePreset(null);
            setCreateOpen(true);
          }}
          className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-[var(--accent-hover)] sm:px-5"
        >
          <span className="text-base leading-none">+</span>
          <span>{herMode ? "Post HER" : "Post ride"}</span>
        </motion.button>
      </div>

      {/* 1-tap Return Trip Suggestion after posting an outbound ride */}
      {returnSuggestion && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--success)]/35 bg-[var(--success-soft)] px-4 py-3 text-xs">
          <div className="min-w-0">
            <p className="font-bold text-[var(--success)]">Ride posted! Plan your return cab?</p>
            <p className="mt-0.5 text-[var(--ink-muted)]">
              Pre-fill {placesById[returnSuggestion.fromPlace]?.short_name ?? returnSuggestion.fromPlace} →{" "}
              {placesById[returnSuggestion.toPlace]?.short_name ?? returnSuggestion.toPlace} so seats fill early.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={openReturnRideSheet}
              className="min-h-10 rounded-xl bg-[var(--success)] px-3.5 text-xs font-semibold text-white"
            >
              Plan return →
            </button>
            <button
              type="button"
              onClick={() => setReturnSuggestion(null)}
              className="min-h-10 px-2 text-xs font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Compact, spacious Search Bar + Mobile Collapsible Filter Drawer */}
      <section
        aria-label="Search rides"
        className="card-shadow rounded-[24px] border border-[var(--border)] bg-[var(--surface)] p-3.5 sm:p-4"
      >
        {/* Row 1: Uber-style "Where to?" search input + Filters button (mobile) */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <SearchMiniIcon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]" />
            <input
              type="search"
              aria-label="Where to? Search destination, pickup, or flight and train number"
              value={queryFilter}
              onChange={(e) => setQueryFilter(e.target.value)}
              placeholder="Where to? Airport, Station, 6E-512…"
              className="h-11 w-full rounded-2xl border border-[var(--border)] bg-[var(--bg)] pl-10 pr-3.5 text-base font-medium outline-none transition focus:border-[var(--accent)] sm:text-sm"
            />
          </div>

          <button
            type="button"
            aria-expanded={filtersOpen}
            aria-controls="route-time-filters"
            onClick={() => setFiltersOpen((v) => !v)}
            className={`inline-flex h-11 shrink-0 items-center gap-1.5 rounded-2xl border px-3.5 text-xs font-semibold transition md:hidden ${
              filtersOpen || advancedFilterCount > 0
                ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                : "border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
            }`}
          >
            <FilterIcon className="h-4 w-4" />
            <span>Filters</span>
            {advancedFilterCount > 0 && (
              <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[10px] font-bold text-white">
                {advancedFilterCount}
              </span>
            )}
          </button>
        </div>

        {/* 1-tap Quick Destination Shortcut Tiles */}
        <div
          role="group"
          aria-label="Quick destinations"
          className="mt-2.5 grid grid-cols-3 gap-2"
        >
          {quickDestinations.map((dest) => {
            const active = toFilter === dest.id;
            return (
              <motion.button
                key={dest.id}
                type="button"
                whileTap={{ scale: 0.97 }}
                aria-pressed={active}
                onClick={() => setToFilter((cur) => (cur === dest.id ? "" : dest.id))}
                className={`flex min-h-12 flex-col items-center justify-center rounded-2xl border px-2 py-2 text-center transition ${
                  active
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "border-[var(--border)] bg-[var(--bg)] text-[var(--ink)] hover:border-[var(--accent)]/60"
                }`}
              >
                <span className="flex items-center gap-1 text-xs font-bold leading-tight">
                  <span aria-hidden="true">{dest.icon}</span>
                  <span>{dest.label}</span>
                </span>
                <span
                  className={`mt-0.5 text-[10px] font-semibold ${
                    active ? "text-[var(--accent)]" : "text-[var(--ink-muted)]"
                  }`}
                >
                  {dest.count} {dest.count === 1 ? "ride" : "rides"}
                </span>
              </motion.button>
            );
          })}
        </div>

        {/* Row 2: Route, Date & Time filters — collapsed by default on phones, always visible on desktop */}
        <div
          id="route-time-filters"
          className={`${filtersOpen ? "mt-3 space-y-2.5" : "hidden md:mt-3 md:block md:space-y-2.5"}`}
        >
          {/* 1-tap popular Visakhapatnam route shortcuts */}
          <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-0.5">
            <span className="shrink-0 text-[11px] font-semibold text-[var(--ink-muted)]">
              Popular:
            </span>
            {[
              { label: "GITAM → Airport", from: "campus", to: "vtz-airport" },
              { label: "GITAM → Station", from: "campus", to: "vskp-station" },
              { label: "Airport → GITAM", from: "vtz-airport", to: "campus" },
            ].map((preset) => {
              const active = fromFilter === preset.from && toFilter === preset.to;
              return (
                <button
                  key={preset.label}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    if (active) {
                      setFromFilter("");
                      setToFilter("");
                    } else {
                      setFromFilter(preset.from);
                      setToFilter(preset.to);
                    }
                  }}
                  className={`h-8 shrink-0 rounded-full border px-3 text-xs font-semibold transition ${
                    active
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                      : "border-[var(--border)] bg-[var(--bg)] text-[var(--ink)] hover:border-[var(--accent)]"
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <div className="grid gap-2.5 md:grid-cols-[1fr_auto_1fr_1fr_1fr]">
            {/* From + Swap on mobile */}
            <div className="flex items-center gap-2 md:contents">
              <select
                aria-label="From place"
                value={fromFilter}
                onChange={(e) => setFromFilter(e.target.value)}
                className="h-11 min-w-0 flex-1 rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-3.5 text-base font-medium outline-none focus:border-[var(--accent)] sm:text-sm"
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
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[var(--border)] bg-[var(--surface-muted)] text-sm font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]"
              >
                ⇄
              </button>
            </div>

            <select
              aria-label="To place"
              value={toFilter}
              onChange={(e) => setToFilter(e.target.value)}
              className="h-11 w-full rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-3.5 text-base font-medium outline-none focus:border-[var(--accent)] sm:text-sm"
            >
              <option value="">Any destination</option>
              {places.map((p) => (
                <option key={p.id} value={p.id}>
                  To: {p.short_name}
                </option>
              ))}
            </select>

            {/* Date & Time side-by-side on phones to avoid tall stacking */}
            <div className="grid grid-cols-2 gap-2.5 md:contents">
              <input
                type="date"
                aria-label="Travel date"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
                className="h-11 w-full rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-3 text-base font-medium outline-none focus:border-[var(--accent)] sm:text-sm"
              />

              <input
                type="time"
                aria-label="Target time (±60 min)"
                value={timeFilter}
                onChange={(e) => {
                  setTimeFilter(e.target.value);
                  if (!dateFilter && e.target.value) setDateFilter(istDate());
                }}
                className="h-11 w-full rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-3 text-base font-medium outline-none focus:border-[var(--accent)] sm:text-sm"
              />
            </div>
          </div>
        </div>

        {/* Row 3: Quick-pill bar (HER Mode, Open Seats, active time chip, Watch, Clear) */}
        <div className="no-scrollbar mt-3 flex items-center gap-2 overflow-x-auto pb-0.5">
          {isFemale && (
            <button
              type="button"
              role="switch"
              aria-checked={herMode}
              onClick={() => setHerMode((v) => !v)}
              className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-xs font-bold transition ${
                herMode
                  ? "border-[var(--her)] bg-[var(--her)] text-white"
                  : "border-[var(--her-border)] bg-[var(--her-soft)] text-[var(--her)]"
              }`}
            >
              <span className={`h-2 w-2 rounded-full ${herMode ? "bg-white" : "bg-[var(--her)]"}`} />
              <span>HER Mode</span>
            </button>
          )}

          <button
            type="button"
            aria-pressed={onlyOpen}
            onClick={() => setOnlyOpen((v) => !v)}
            className={`inline-flex h-9 shrink-0 items-center rounded-full px-3.5 text-xs font-semibold transition ${
              onlyOpen
                ? "bg-[var(--ink)] text-white"
                : "bg-[var(--surface-muted)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
            }`}
          >
            Open seats
          </button>

          {timeFilter && (
            <button
              type="button"
              onClick={() => {
                setTimeFilter("");
                setDateFilter("");
              }}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-[var(--accent-soft)] px-3 text-xs font-semibold text-[var(--accent)]"
            >
              <span>{timeFilter} (±1h)</span>
              <span aria-hidden="true">✕</span>
            </button>
          )}

          {fromFilter && toFilter && (
            <button
              type="button"
              disabled={watchPending}
              onClick={handleWatchSlot}
              className="inline-flex h-9 shrink-0 items-center rounded-full border border-[var(--border)] bg-[var(--bg)] px-3 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]"
            >
              🔔 Watch route
            </button>
          )}

          {hasFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex h-9 shrink-0 items-center px-2 text-xs font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]"
            >
              Clear all
            </button>
          )}
        </div>
      </section>

      {/* Active HER Mode banner */}
      <AnimatePresence>
        {herMode && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18 }}
            className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--her-border)] bg-[var(--her-soft)] px-4 py-2.5 text-xs font-semibold text-[var(--her)]"
          >
            <span>HER Mode: verified women-only rides only.</span>
            <button
              type="button"
              onClick={() => setHerMode(false)}
              className="shrink-0 underline"
            >
              Show all
            </button>
          </motion.div>
        )}
      </AnimatePresence>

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
        <div className="no-scrollbar flex items-center gap-2 overflow-x-auto">
          <span className="shrink-0 text-xs font-semibold text-[var(--ink-muted)]">Watching:</span>
          {activeWatches.map((w) => (
            <span
              key={w.id}
              className="inline-flex shrink-0 items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] py-1 pl-3 pr-1.5 text-xs font-medium text-[var(--ink)]"
            >
              <span>
                🔔 {placesById[w.from_place]?.short_name ?? w.from_place} →{" "}
                {placesById[w.to_place]?.short_name ?? w.to_place} · {formatWhen(w.target_at)}
              </span>
              <button
                type="button"
                aria-label="Remove route watch"
                onClick={() => handleDeleteWatch(w.id)}
                className="flex h-6 w-6 items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--danger)]"
              >
                ✕
              </button>
            </span>
          ))}
        </div>
      )}

      {/* Compact results bar: count + Sort (Soonest / Cheapest) + phone Grid/List switcher */}
      {filteredRides.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
          <p className="text-xs font-semibold text-[var(--ink-muted)]">
            {filteredRides.length} {hasFilters ? "matching " : ""}ride{filteredRides.length === 1 ? "" : "s"}
          </p>

          <div className="flex items-center gap-2">
            <div
              role="group"
              aria-label="Sort rides"
              className="inline-flex rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5"
            >
              <button
                type="button"
                aria-pressed={sortBy === "soonest"}
                onClick={() => setSortBy("soonest")}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                  sortBy === "soonest" ? "bg-[var(--ink)] text-white" : "text-[var(--ink-muted)]"
                }`}
              >
                Soonest
              </button>
              <button
                type="button"
                aria-pressed={sortBy === "cheapest"}
                onClick={() => setSortBy("cheapest")}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                  sortBy === "cheapest" ? "bg-[var(--ink)] text-white" : "text-[var(--ink-muted)]"
                }`}
              >
                Cheapest
              </button>
            </div>

            <div
              role="group"
              aria-label="Card layout"
              className="inline-flex rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5 md:hidden"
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
        </div>
      )}

      {/* Masonry Ride Grid (2-col default on phones, optional roomy 1-col list on phones, 3-4 cols on desktop) */}
      {filteredRides.length === 0 ? (
        <div className="card-shadow rounded-[28px] border border-[var(--border)] bg-[var(--surface)] px-6 py-10 text-center">
          <p className="text-base font-bold">No matching rides found</p>
          <p className="mt-1.5 text-sm text-[var(--ink-muted)]">
            {hasFilters
              ? "Nobody has posted a ride within 60 minutes of that slot yet. Be the first!"
              : "No upcoming rides right now. Post yours and others going the same way can join."}
          </p>
          <div className="mt-5 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:justify-center">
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
      ) : mobileLayout === "list" ? (
        <div className="space-y-3 md:columns-3 md:gap-4 md:space-y-0 lg:columns-4">
          {filteredRides.map((ride, idx) => (
            <RideCard
              key={ride.id}
              ride={ride}
              placesById={placesById}
              routeEstimate={routeEstimates[routeKey(ride.from_place, ride.to_place)]}
              layout="list"
              index={idx}
              onSelect={(r) => setSelectedRideId(r.id)}
            />
          ))}
        </div>
      ) : (
        <div className="columns-2 gap-3 sm:gap-4 md:columns-3 lg:columns-4">
          {filteredRides.map((ride, idx) => (
            <RideCard
              key={ride.id}
              ride={ride}
              placesById={placesById}
              routeEstimate={routeEstimates[routeKey(ride.from_place, ride.to_place)]}
              layout="grid"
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
              En-route rides passing your stop
            </h2>
            <p className="text-xs text-[var(--ink-muted)]">
              Headed farther along the Visakhapatnam corridor — ask in chat to hop off on the way.
            </p>
          </div>
          <div
            className={
              mobileLayout === "list"
                ? "space-y-3 md:columns-3 md:gap-4 md:space-y-0 lg:columns-4"
                : "columns-2 gap-3 sm:gap-4 md:columns-3 lg:columns-4"
            }
          >
            {enRouteMatches.map((m, idx) => (
              <RideCard
                key={`enroute-${m.ride.id}`}
                ride={m.ride}
                placesById={placesById}
                routeEstimate={routeEstimates[routeKey(m.ride.from_place, m.ride.to_place)]}
                badgeText="En-route"
                badgeTone="success"
                layout={mobileLayout}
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

function SearchMiniIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.3-4.3" />
    </svg>
  );
}

function FilterIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <line x1="4" y1="6" x2="20" y2="6" />
      <line x1="7" y1="12" x2="17" y2="12" />
      <line x1="10" y1="18" x2="14" y2="18" />
    </svg>
  );
}
