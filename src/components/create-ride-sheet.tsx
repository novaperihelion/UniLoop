"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createRideAction, getRouteEstimateAction } from "@/app/rides/actions";
import { BottomSheet } from "@/components/bottom-sheet";
import { ExternalRideLinksBar } from "@/components/external-ride-links";
import { rupees, shareFor, suggestedFare } from "@/lib/fare";
import { formatDurationMin, type RouteEstimate } from "@/lib/routes";
import { suggestedDeparture } from "@/lib/time";
import type { Place } from "@/lib/types";

const CUSTOM_OPTION = "__custom__";

interface CreateRideSheetProps {
  open: boolean;
  onClose: () => void;
  places: Place[];
  canUseHer?: boolean;
  defaultWomenOnly?: boolean;
  defaultFrom?: string;
  defaultTo?: string;
  defaultDate?: string;
  defaultTime?: string;
  onCreated?: (rideId: string) => void;
}

export function CreateRideSheet({
  open,
  onClose,
  places,
  canUseHer = false,
  defaultWomenOnly = false,
  defaultFrom,
  defaultTo,
  defaultDate,
  defaultTime,
  onCreated,
}: CreateRideSheetProps) {
  const router = useRouter();
  const initialSlot = suggestedDeparture(90);
  const presetIds = new Set(places.map((p) => p.id));

  const initFromVal = defaultFrom || places[0]?.id || "campus";
  const initToVal = defaultTo || places[1]?.id || "vtz-airport";

  const [fromCustomMode, setFromCustomMode] = useState(
    Boolean(defaultFrom && !presetIds.has(defaultFrom)),
  );
  const [toCustomMode, setToCustomMode] = useState(
    Boolean(defaultTo && !presetIds.has(defaultTo)),
  );
  const [fromPlace, setFromPlace] = useState(initFromVal);
  const [toPlace, setToPlace] = useState(initToVal);
  const [date, setDate] = useState(defaultDate || initialSlot.date);
  const [time, setTime] = useState(defaultTime || initialSlot.time);
  const [seats, setSeats] = useState(4);
  const [womenOnly, setWomenOnly] = useState(Boolean(canUseHer && defaultWomenOnly));
  const [fare, setFare] = useState(() => {
    const f = places.find((p) => p.id === initFromVal);
    const t = places.find((p) => p.id === initToVal);
    return suggestedFare(f?.kind, t?.kind);
  });
  const [fareEditedManually, setFareEditedManually] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [routeEstimate, setRouteEstimate] = useState<RouteEstimate | null>(null);
  const [loadingRoute, setLoadingRoute] = useState(false);
  const [pending, startTransition] = useTransition();

  const lastFetchedKey = useRef<string>("");

  const fromObj = places.find((p) => p.id === fromPlace);
  const toObj = places.find((p) => p.id === toPlace);
  const trimmedFrom = fromPlace.trim();
  const trimmedTo = toPlace.trim();

  // Fetch live Google Maps Routes API distance, traffic ETA & smart fare when
  // the sheet is open and the route changes (debounced & deduplicated, never polled).
  useEffect(() => {
    if (
      !open ||
      trimmedFrom.length < 2 ||
      trimmedTo.length < 2 ||
      trimmedFrom.toLowerCase() === trimmedTo.toLowerCase()
    ) {
      return;
    }
    const reqKey = `${trimmedFrom}->${trimmedTo}|${date}|${time}`;
    if (lastFetchedKey.current === reqKey) return;
    lastFetchedKey.current = reqKey;

    let active = true;
    const timer = setTimeout(() => {
      setLoadingRoute(true);
      getRouteEstimateAction({ fromPlace: trimmedFrom, toPlace: trimmedTo, date, time }).then((res) => {
        if (!active) return;
        setLoadingRoute(false);
        if (res.ok) {
          setRouteEstimate(res.data);
          if (!fareEditedManually) {
            setFare(res.data.suggestedFare);
          }
        } else {
          setRouteEstimate(null);
        }
      });
    }, 450);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [open, trimmedFrom, trimmedTo, date, time, fareEditedManually]);

  function handleSwap() {
    setFareEditedManually(false);
    setFromPlace(toPlace);
    setToPlace(fromPlace);
    setFromCustomMode(toCustomMode);
    setToCustomMode(fromCustomMode);
  }

  function updateSuggestedFare(nextFrom: string, nextTo: string) {
    setFareEditedManually(false);
    const f = places.find((p) => p.id === nextFrom);
    const t = places.find((p) => p.id === nextTo);
    const fKind =
      f?.kind ??
      (/airport|vtz/i.test(nextFrom) ? "AIRPORT" : /station|stn/i.test(nextFrom) ? "RAILWAY" : undefined);
    const tKind =
      t?.kind ??
      (/airport|vtz/i.test(nextTo) ? "AIRPORT" : /station|stn/i.test(nextTo) ? "RAILWAY" : undefined);
    setFare(suggestedFare(fKind, tKind));
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (trimmedFrom.length < 2 || trimmedTo.length < 2) {
      setError("Enter both pickup and drop locations (at least 2 characters).");
      return;
    }
    startTransition(async () => {
      const res = await createRideAction({
        fromPlace: trimmedFrom,
        toPlace: trimmedTo,
        date,
        time,
        seats,
        fare: Number(fare),
        note,
        womenOnly: canUseHer ? womenOnly : false,
      });
      if (!res.ok) {
        setError(res.error ?? "Could not create ride.");
        return;
      }
      setNote("");
      setFareEditedManually(false);
      router.refresh();
      onClose();
      if (res.data?.id && onCreated) onCreated(res.data.id);
    });
  }

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Post a ride"
      subtitle="Pick a Visakhapatnam hub or type any custom pickup & drop location."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Route: From & To (Preset OR Manual Custom Location) */}
        <div className="space-y-3">
          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="create-from" className="text-xs font-semibold text-[var(--ink-muted)]">
                Pickup location (From)
              </label>
              <button
                type="button"
                onClick={() => {
                  if (fromCustomMode) {
                    const fallback = places[0]?.id || "campus";
                    setFromCustomMode(false);
                    setFromPlace(fallback);
                    updateSuggestedFare(fallback, toPlace);
                  } else {
                    setFromCustomMode(true);
                    setFromPlace("");
                  }
                }}
                className="text-[11px] font-semibold text-[var(--accent-text)] hover:underline"
              >
                {fromCustomMode ? "Choose preset" : "✎ Type custom"}
              </button>
            </div>

            {fromCustomMode ? (
              <div className="input-glow mt-1">
                <input
                  id="create-from"
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={fromPlace}
                  onChange={(e) => setFromPlace(e.target.value)}
                  placeholder="e.g. Rushikonda Beach, MVP Colony, Hostel Gate…"
                  className="h-11 px-4 text-sm font-medium text-[var(--ink)] placeholder:text-[var(--ink-muted)] outline-none"
                />
              </div>
            ) : (
              <select
                id="create-from"
                value={presetIds.has(fromPlace) ? fromPlace : CUSTOM_OPTION}
                onChange={(e) => {
                  if (e.target.value === CUSTOM_OPTION) {
                    setFromCustomMode(true);
                    setFromPlace("");
                    return;
                  }
                  setFromPlace(e.target.value);
                  updateSuggestedFare(e.target.value, toPlace);
                }}
                className="mt-1 h-12 w-full rounded-full border border-[var(--border)] bg-[var(--surface-solid)] px-4 text-sm font-medium text-[var(--ink)] outline-none focus:border-[var(--accent)]"
              >
                {places.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
                <option value={CUSTOM_OPTION}>✎ Enter custom pickup location…</option>
              </select>
            )}
          </div>

          <div className="flex justify-center">
            <button
              type="button"
              onClick={handleSwap}
              aria-label="Swap pickup and drop locations"
              className="btn-fluid inline-flex h-8 items-center gap-1.5 border border-[var(--border)] bg-[var(--surface-muted)] px-3.5 text-[11px] font-semibold text-[var(--ink-muted)] hover:border-[var(--accent)] hover:text-[var(--ink)]"
            >
              <span>⇅</span>
              <span>Swap</span>
            </button>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="create-to" className="text-xs font-semibold text-[var(--ink-muted)]">
                Drop location (To)
              </label>
              <button
                type="button"
                onClick={() => {
                  if (toCustomMode) {
                    const fallback = places[1]?.id || "vtz-airport";
                    setToCustomMode(false);
                    setToPlace(fallback);
                    updateSuggestedFare(fromPlace, fallback);
                  } else {
                    setToCustomMode(true);
                    setToPlace("");
                  }
                }}
                className="text-[11px] font-semibold text-[var(--accent-text)] hover:underline"
              >
                {toCustomMode ? "Choose preset" : "✎ Type custom"}
              </button>
            </div>

            {toCustomMode ? (
              <div className="input-glow mt-1">
                <input
                  id="create-to"
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={toPlace}
                  onChange={(e) => setToPlace(e.target.value)}
                  placeholder="e.g. NAD Junction, Siripuram, Gajuwaka…"
                  className="h-11 px-4 text-sm font-medium text-[var(--ink)] placeholder:text-[var(--ink-muted)] outline-none"
                />
              </div>
            ) : (
              <select
                id="create-to"
                value={presetIds.has(toPlace) ? toPlace : CUSTOM_OPTION}
                onChange={(e) => {
                  if (e.target.value === CUSTOM_OPTION) {
                    setToCustomMode(true);
                    setToPlace("");
                    return;
                  }
                  setToPlace(e.target.value);
                  updateSuggestedFare(fromPlace, e.target.value);
                }}
                className="mt-1 h-12 w-full rounded-full border border-[var(--border)] bg-[var(--surface-solid)] px-4 text-sm font-medium text-[var(--ink)] outline-none focus:border-[var(--accent)]"
              >
                {places.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
                <option value={CUSTOM_OPTION}>✎ Enter custom drop location…</option>
              </select>
            )}
          </div>
        </div>

        {/* Live Google Maps Distance, ETA & Smart Fare card (pulsing gradient glow while loading) */}
        {loadingRoute ? (
          <div className="skeleton-glow h-14 rounded-2xl" aria-label="Calculating route estimate" />
        ) : routeEstimate ? (
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-muted)] px-4 py-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-[var(--ink)]">
                {routeEstimate.distanceKm.toFixed(1)} km · {formatDurationMin(routeEstimate.durationMin)} in traffic
              </p>
              <button
                type="button"
                onClick={() => {
                  setFare(routeEstimate.suggestedFare);
                  setFareEditedManually(false);
                }}
                className="btn-fluid bg-[var(--accent-soft)] px-3 py-1 text-[11px] font-bold text-[var(--accent-text)]"
              >
                Use ~{rupees(routeEstimate.suggestedFare)}
              </button>
            </div>
            <p className="mt-1 text-[11px] text-[var(--ink-muted)]">
              Smart estimate ({routeEstimate.fareBreakdown}) · Powered by Google Maps
            </p>
          </div>
        ) : null}

        {/* Date & Time */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="create-date" className="block text-xs font-semibold text-[var(--ink-muted)]">
              Date (IST)
            </label>
            <input
              id="create-date"
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="mt-1 h-12 w-full rounded-full border border-[var(--border)] bg-[var(--surface-solid)] px-4 text-sm font-medium text-[var(--ink)] outline-none focus:border-[var(--accent)]"
            />
          </div>
          <div>
            <label htmlFor="create-time" className="block text-xs font-semibold text-[var(--ink-muted)]">
              Departure time (IST)
            </label>
            <input
              id="create-time"
              type="time"
              required
              value={time}
              onChange={(e) => setTime(e.target.value)}
              className="mt-1 h-12 w-full rounded-full border border-[var(--border)] bg-[var(--surface-solid)] px-4 text-sm font-medium text-[var(--ink)] outline-none focus:border-[var(--accent)]"
            />
          </div>
        </div>

        {/* Total seats */}
        <div>
          <label className="block text-xs font-semibold text-[var(--ink-muted)]">
            Total seats in cab (including you)
          </label>
          <div className="mt-1.5 grid grid-cols-5 gap-2">
            {[2, 3, 4, 5, 6].map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={seats === n}
                onClick={() => setSeats(n)}
                className={`btn-fluid h-11 text-sm font-bold ${
                  seats === n
                    ? "bg-[var(--accent)] text-[var(--accent-ink)]"
                    : "border border-[var(--border)] bg-[var(--surface-solid)] text-[var(--ink)] hover:border-[var(--accent)]"
                }`}
              >
                {n}
              </button>
            ))}
          </div>
        </div>

        {/* Estimated total fare */}
        <div>
          <div className="flex items-center justify-between">
            <label htmlFor="create-fare" className="text-xs font-semibold text-[var(--ink-muted)]">
              Estimated whole-cab fare (₹)
            </label>
            <span className="text-xs font-semibold text-[var(--accent-text)]">
              ~{rupees(shareFor(fare || 0, seats))}/person when full
            </span>
          </div>
          <input
            id="create-fare"
            type="number"
            min={50}
            max={10000}
            step={50}
            required
            value={fare}
            onChange={(e) => {
              setFare(Number(e.target.value));
              setFareEditedManually(true);
            }}
            className="mt-1 h-12 w-full rounded-full border border-[var(--border)] bg-[var(--surface-solid)] px-4 text-base font-semibold text-[var(--ink)] outline-none focus:border-[var(--accent)]"
          />
        </div>

        {/* Quick-check Uber / Rapido / Google Maps */}
        {trimmedFrom.length >= 2 && trimmedTo.length >= 2 && (
          <ExternalRideLinksBar
            fromPlace={trimmedFrom}
            toPlace={trimmedTo}
            fromObj={fromObj}
            toObj={toObj}
            estimate={routeEstimate}
            label="Verify live price before posting"
          />
        )}

        {/* HER Mode (women-only) switch — shown only to female students */}
        {canUseHer && (
          <button
            type="button"
            role="switch"
            aria-checked={womenOnly}
            onClick={() => setWomenOnly((v) => !v)}
            className={`flex w-full items-center justify-between gap-3 rounded-[24px] border px-4 py-3 text-left transition ${
              womenOnly
                ? "border-[var(--her)] bg-[var(--her-soft)]"
                : "border-[var(--border)] bg-[var(--surface-muted)]"
            }`}
          >
            <div>
              <p className={`text-sm font-bold ${womenOnly ? "text-[var(--her)]" : "text-[var(--ink)]"}`}>
                HER Mode (Women-only ride)
              </p>
              <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                Only female students can see and join this ride.
              </p>
            </div>
            <span
              className={`flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition ${
                womenOnly ? "justify-end bg-[var(--her)]" : "justify-start bg-[var(--border)]"
              }`}
            >
              <span className="h-5 w-5 rounded-full bg-white shadow-xs" />
            </span>
          </button>
        )}

        {/* Note */}
        <div>
          <label htmlFor="create-note" className="block text-xs font-semibold text-[var(--ink-muted)]">
            Note (optional — flight/train number, luggage, meeting gate)
          </label>
          <textarea
            id="create-note"
            rows={2}
            maxLength={200}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. IndiGo 6E-512, meeting at GITAM Main Gate."
            className="mt-1 w-full resize-none rounded-[20px] border border-[var(--border)] bg-[var(--surface-solid)] p-3.5 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)] outline-none focus:border-[var(--accent)]"
          />
        </div>

        {error && (
          <div role="alert" className="rounded-2xl bg-[var(--danger-soft)] px-4 py-3 text-xs font-medium text-[var(--danger)]">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={pending}
          className="btn-fluid btn-primary flex h-12 w-full items-center justify-center text-sm font-semibold disabled:opacity-60"
        >
          {pending ? "Posting ride…" : "Post ride"}
        </button>
      </form>
    </BottomSheet>
  );
}
