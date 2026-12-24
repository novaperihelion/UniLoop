"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { motion } from "motion/react";
import { createRideAction, getRouteEstimateAction } from "@/app/rides/actions";
import { BottomSheet } from "@/components/bottom-sheet";
import { ExternalRideLinksBar } from "@/components/external-ride-links";
import { rupees, shareFor, suggestedFare } from "@/lib/fare";
import { formatDurationMin, type RouteEstimate } from "@/lib/routes";
import { suggestedDeparture } from "@/lib/time";
import type { Place } from "@/lib/types";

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

  const [fromPlace, setFromPlace] = useState(defaultFrom || places[0]?.id || "campus");
  const [toPlace, setToPlace] = useState(defaultTo || places[1]?.id || "hyd-airport");
  const [date, setDate] = useState(defaultDate || initialSlot.date);
  const [time, setTime] = useState(defaultTime || initialSlot.time);
  const [seats, setSeats] = useState(4);
  const [womenOnly, setWomenOnly] = useState(Boolean(canUseHer && defaultWomenOnly));
  const [fare, setFare] = useState(() => {
    const f = places.find((p) => p.id === (defaultFrom || "campus"));
    const t = places.find((p) => p.id === (defaultTo || "hyd-airport"));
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

  // Fetch live Google Maps Routes API distance, traffic ETA & smart fare when
  // the sheet is open and the route changes (deduplicated, never polled).
  useEffect(() => {
    if (!open || !fromPlace || !toPlace || fromPlace === toPlace) return;
    const reqKey = `${fromPlace}->${toPlace}|${date}|${time}`;
    if (lastFetchedKey.current === reqKey) return;
    lastFetchedKey.current = reqKey;

    let active = true;
    const timer = setTimeout(() => {
      setLoadingRoute(true);
      getRouteEstimateAction({ fromPlace, toPlace, date, time }).then((res) => {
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
    }, 250);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [open, fromPlace, toPlace, date, time, fareEditedManually]);

  function handleSwap() {
    setFareEditedManually(false);
    setFromPlace(toPlace);
    setToPlace(fromPlace);
  }

  function handleRouteChange(nextFrom: string, nextTo: string) {
    setFromPlace(nextFrom);
    setToPlace(nextTo);
    setFareEditedManually(false);
    const f = places.find((p) => p.id === nextFrom);
    const t = places.find((p) => p.id === nextTo);
    setFare(suggestedFare(f?.kind, t?.kind));
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await createRideAction({
        fromPlace,
        toPlace,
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
      subtitle="Times are in IST (Asia/Kolkata). You can update the fare later after booking."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Route */}
        <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
          <div>
            <label htmlFor="create-from" className="block text-xs font-semibold text-[var(--ink-muted)]">
              From
            </label>
            <select
              id="create-from"
              value={fromPlace}
              onChange={(e) => handleRouteChange(e.target.value, toPlace)}
              className="mt-1 h-12 w-full rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-3 text-sm font-medium outline-none focus:border-[var(--accent)]"
            >
              {places.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.short_name}
                </option>
              ))}
            </select>
          </div>

          <motion.button
            type="button"
            whileTap={{ scale: 0.92 }}
            onClick={handleSwap}
            aria-label="Swap places"
            className="flex h-12 w-10 items-center justify-center rounded-2xl border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--ink-muted)] transition hover:text-[var(--ink)]"
          >
            ⇄
          </motion.button>

          <div>
            <label htmlFor="create-to" className="block text-xs font-semibold text-[var(--ink-muted)]">
              To
            </label>
            <select
              id="create-to"
              value={toPlace}
              onChange={(e) => handleRouteChange(fromPlace, e.target.value)}
              className="mt-1 h-12 w-full rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-3 text-sm font-medium outline-none focus:border-[var(--accent)]"
            >
              {places.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.short_name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Live Google Maps Distance, ETA & Smart Fare card */}
        {loadingRoute ? (
          <div className="h-14 animate-pulse rounded-2xl bg-[var(--surface-muted)]" />
        ) : routeEstimate ? (
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-4 py-3">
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
                className="rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--accent)]"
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
              className="mt-1 h-12 w-full rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-3 text-sm font-medium outline-none focus:border-[var(--accent)]"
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
              className="mt-1 h-12 w-full rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-3 text-sm font-medium outline-none focus:border-[var(--accent)]"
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
                onClick={() => setSeats(n)}
                className={`h-11 rounded-2xl text-sm font-bold transition ${
                  seats === n
                    ? "bg-[var(--ink)] text-white"
                    : "border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)] hover:border-[var(--accent)]"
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
            <span className="text-xs font-semibold text-[var(--accent)]">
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
            className="mt-1 h-12 w-full rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-4 text-base font-semibold outline-none focus:border-[var(--accent)]"
          />
        </div>

        {/* Quick-check Uber / Rapido / Google Maps */}
        <ExternalRideLinksBar
          fromPlace={fromPlace}
          toPlace={toPlace}
          fromObj={fromObj}
          toObj={toObj}
          estimate={routeEstimate}
          label="Verify live price before posting"
        />

        {/* HER Mode (women-only) switch — shown only to female students */}
        {canUseHer && (
          <button
            type="button"
            role="switch"
            aria-checked={womenOnly}
            onClick={() => setWomenOnly((v) => !v)}
            className={`flex w-full items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-left transition ${
              womenOnly
                ? "border-[var(--her)] bg-[var(--her-soft)]"
                : "border-[var(--border)] bg-[var(--bg)]"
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
            placeholder="e.g. Indigo 6E-512, meeting at Main Gate."
            className="mt-1 w-full resize-none rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-3.5 text-sm outline-none focus:border-[var(--accent)]"
          />
        </div>

        {error && (
          <div role="alert" className="rounded-2xl bg-[var(--danger-soft)] px-4 py-3 text-xs font-medium text-[var(--danger)]">
            {error}
          </div>
        )}

        <motion.button
          type="submit"
          disabled={pending}
          whileTap={{ scale: 0.98 }}
          className="flex h-12 w-full items-center justify-center rounded-2xl bg-[var(--accent)] text-sm font-semibold text-white transition hover:bg-[var(--accent-hover)] disabled:opacity-60"
        >
          {pending ? "Posting ride…" : "Post ride"}
        </motion.button>
      </form>
    </BottomSheet>
  );
}
