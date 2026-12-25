"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { motion } from "motion/react";
import { createRideAction, getRouteEstimateAction, locatePickupAction } from "@/app/rides/actions";
import { BottomSheet } from "@/components/bottom-sheet";
import { ExternalRideLinksBar } from "@/components/external-ride-links";
import { LocationAutocompleteInput } from "@/components/location-autocomplete-input";
import { rupees, shareFor, suggestedFare } from "@/lib/fare";
import { BAG_OPTIONS, formatTripCode } from "@/lib/luggage";
import { findSimilarOpenRides } from "@/lib/places-match";
import { formatDurationMin, type RouteEstimate } from "@/lib/routes";
import { formatTime, istInputToISO, suggestedDeparture } from "@/lib/time";
import type { Place, Ride } from "@/lib/types";

interface CreateRideSheetProps {
  open: boolean;
  onClose: () => void;
  places: Place[];
  existingRides?: Ride[];
  canUseHer?: boolean;
  defaultWomenOnly?: boolean;
  defaultFrom?: string;
  defaultTo?: string;
  defaultDate?: string;
  defaultTime?: string;
  onCreated?: (ride: { id: string; fromPlace: string; toPlace: string }) => void;
  onSelectExistingRide?: (rideId: string) => void;
}

export function CreateRideSheet({
  open,
  onClose,
  places,
  existingRides = [],
  canUseHer = false,
  defaultWomenOnly = false,
  defaultFrom,
  defaultTo,
  defaultDate,
  defaultTime,
  onCreated,
  onSelectExistingRide,
}: CreateRideSheetProps) {
  const router = useRouter();
  const initialSlot = suggestedDeparture(90);

  const initFromId = defaultFrom || places[0]?.id || "campus";
  const initToId = defaultTo || places[1]?.id || "vtz-airport";
  const initFromObj = places.find((p) => p.id === initFromId);
  const initToObj = places.find((p) => p.id === initToId);

  const [fromPlace, setFromPlace] = useState(initFromId);
  const [toPlace, setToPlace] = useState(initToId);
  const [fromText, setFromText] = useState(initFromObj?.name ?? initFromId);
  const [toText, setToText] = useState(initToObj?.name ?? initToId);
  const [fromPlaceId, setFromPlaceId] = useState<string | undefined>(undefined);
  const [toPlaceId, setToPlaceId] = useState<string | undefined>(undefined);

  const [date, setDate] = useState(defaultDate || initialSlot.date);
  const [time, setTime] = useState(defaultTime || initialSlot.time);
  const [seats, setSeats] = useState(4);
  const [bags, setBags] = useState(1);
  const [tripCode, setTripCode] = useState("");
  const [womenOnly, setWomenOnly] = useState(Boolean(canUseHer && defaultWomenOnly));
  const [fare, setFare] = useState(() => suggestedFare(initFromObj?.kind, initToObj?.kind));
  const [fareEditedManually, setFareEditedManually] = useState(false);
  const [note, setNote] = useState("");
  const [showExtras, setShowExtras] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [locatingGps, setLocatingGps] = useState(false);
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);
  const [routeEstimate, setRouteEstimate] = useState<RouteEstimate | null>(null);
  const [loadingRoute, setLoadingRoute] = useState(false);
  const [pending, startTransition] = useTransition();

  const lastFetchedKey = useRef<string>("");

  const fromObj = places.find((p) => p.id === fromPlace);
  const toObj = places.find((p) => p.id === toPlace);
  const trimmedFrom = fromPlace.trim();
  const trimmedTo = toPlace.trim();

  const placesById = useMemo(
    () => Object.fromEntries(places.map((p) => [p.id, p])),
    [places],
  );

  // Detect existing OPEN rides on a similar route within ±60 min to prevent fragmented duplicates
  const similarRides = useMemo(() => {
    if (!date || !time || trimmedFrom.length < 2 || trimmedTo.length < 2) return [];
    let iso: string;
    try {
      iso = istInputToISO(date, time);
    } catch {
      return [];
    }
    return findSimilarOpenRides(existingRides, {
      fromPlace: trimmedFrom,
      toPlace: trimmedTo,
      departAtIso: iso,
      tripCode,
      womenOnly: canUseHer && womenOnly,
      placesById,
    });
  }, [existingRides, trimmedFrom, trimmedTo, date, time, tripCode, canUseHer, womenOnly, placesById]);

  useEffect(() => {
    if (
      !open ||
      trimmedFrom.length < 2 ||
      trimmedTo.length < 2 ||
      trimmedFrom.toLowerCase() === trimmedTo.toLowerCase()
    ) {
      return;
    }
    const reqKey = `${fromPlaceId || trimmedFrom}->${toPlaceId || trimmedTo}|${date}|${time}`;
    if (lastFetchedKey.current === reqKey) return;
    lastFetchedKey.current = reqKey;

    let active = true;
    const timer = setTimeout(() => {
      setLoadingRoute(true);
      getRouteEstimateAction({
        fromPlace: trimmedFrom,
        toPlace: trimmedTo,
        fromPlaceId,
        toPlaceId,
        date,
        time,
      }).then((res) => {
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
  }, [open, trimmedFrom, trimmedTo, fromPlaceId, toPlaceId, date, time, fareEditedManually]);

  function handleSwap() {
    setFareEditedManually(false);
    setFromPlace(toPlace);
    setToPlace(fromPlace);
    setFromText(toText);
    setToText(fromText);
    setFromPlaceId(toPlaceId);
    setToPlaceId(fromPlaceId);
  }

  function handleUseCurrentLocation() {
    if (locatingGps) return;
    setError(null);
    setGpsStatus(null);
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setGpsStatus("Location is not supported in this browser — type your pickup above.");
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const res = await locatePickupAction({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
        });
        setLocatingGps(false);
        if (!res.ok) {
          setGpsStatus(res.error);
          return;
        }
        setFromPlace(res.label);
        setFromText(res.label);
        setFromPlaceId(res.placeId);
        updateSuggestedFare(res.label, toPlace);
        setGpsStatus(
          res.provider === "google_maps"
            ? "Pickup set from GPS · Powered by Google"
            : "Pickup set from GPS",
        );
      },
      (geoErr) => {
        setLocatingGps(false);
        if (geoErr.code === geoErr.PERMISSION_DENIED) {
          setGpsStatus("Location permission denied — just type your pickup location above.");
        } else {
          setGpsStatus("Could not get GPS signal — try again or type your pickup above.");
        }
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60_000 },
    );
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
        tripCode,
        bags,
      });
      if (!res.ok) {
        setError(res.error ?? "Could not create ride.");
        return;
      }
      setNote("");
      setTripCode("");
      setFareEditedManually(false);
      router.refresh();
      onClose();
      if (res.data?.id && onCreated) {
        onCreated({ id: res.data.id, fromPlace: trimmedFrom, toPlace: trimmedTo });
      }
    });
  }

  const extrasSummary = [
    `${bags} bag${bags === 1 ? "" : "s"}`,
    tripCode.trim() ? formatTripCode(tripCode.trim()) : null,
    note.trim() ? "Note added" : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Post a ride"
      subtitle="Pick a Visakhapatnam hub or type any pickup & drop."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Step 1: Connected ● Pickup → ■ Drop route timeline */}
        <div className="rounded-[22px] border border-[var(--border)] bg-[var(--surface)] p-3.5">
          <div className="grid grid-cols-[18px_1fr] gap-x-3">
            {/* Pickup node + descending dashed connector */}
            <div className="flex flex-col items-center pt-8" aria-hidden="true">
              <span className="h-3 w-3 shrink-0 rounded-full bg-[var(--accent)] ring-4 ring-[var(--accent-soft)]" />
              <span className="my-1 w-0 flex-1 border-l-2 border-dashed border-[var(--border)]" />
            </div>

            <div className="min-w-0 pb-2">
              <LocationAutocompleteInput
                id="create-from"
                label="Pickup (From)"
                placeholder="e.g. GITAM Main Gate, Rushikonda…"
                displayText={fromText}
                places={places}
                onChangeText={(text) => {
                  setFromText(text);
                  setFromPlace(text);
                  setFromPlaceId(undefined);
                }}
                onSelectPlace={({ storedValue, displayText, placeId }) => {
                  setFromPlace(storedValue);
                  setFromText(displayText);
                  setFromPlaceId(placeId);
                  setGpsStatus(null);
                  updateSuggestedFare(storedValue, toPlace);
                }}
              />

              {/* Optional user-initiated GPS pickup helper (never runs automatically) */}
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={locatingGps}
                  onClick={handleUseCurrentLocation}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg)] px-3 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-60"
                >
                  <span aria-hidden="true">📍</span>
                  <span>{locatingGps ? "Finding your location…" : "Use my current location"}</span>
                </button>
                {gpsStatus && (
                  <span className="text-[11px] font-medium text-[var(--ink-muted)]">
                    {gpsStatus}
                  </span>
                )}
              </div>
            </div>

            {/* Connector bridge + inline Swap control */}
            <div className="flex justify-center" aria-hidden="true">
              <span className="w-0 border-l-2 border-dashed border-[var(--border)]" />
            </div>

            <div className="flex items-center gap-2 py-1">
              <div className="h-px flex-1 bg-[var(--border)]/80" />
              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                onClick={handleSwap}
                aria-label="Swap pickup and drop locations"
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface-muted)] px-3 text-xs font-semibold text-[var(--ink-muted)] transition hover:border-[var(--accent)] hover:text-[var(--ink)]"
              >
                <span>⇅</span>
                <span>Swap</span>
              </motion.button>
            </div>

            {/* Drop node */}
            <div className="flex flex-col items-center" aria-hidden="true">
              <span className="h-8 w-0 border-l-2 border-dashed border-[var(--border)]" />
              <span className="h-3 w-3 shrink-0 rounded-[3px] bg-[var(--ink)] ring-4 ring-[var(--surface-muted)]" />
            </div>

            <div className="min-w-0 pt-1">
              <LocationAutocompleteInput
                id="create-to"
                label="Destination (To)"
                placeholder="e.g. Vizag Airport, Railway Station…"
                displayText={toText}
                places={places}
                onChangeText={(text) => {
                  setToText(text);
                  setToPlace(text);
                  setToPlaceId(undefined);
                }}
                onSelectPlace={({ storedValue, displayText, placeId }) => {
                  setToPlace(storedValue);
                  setToText(displayText);
                  setToPlaceId(placeId);
                  updateSuggestedFare(fromPlace, storedValue);
                }}
              />
            </div>
          </div>
        </div>

        {/* Live Google Maps Distance & Smart Fare strip */}
        {loadingRoute ? (
          <div className="flex h-12 items-center gap-2 rounded-2xl border border-[var(--border)]/70 bg-[var(--surface-muted)]/70 px-3.5 text-xs font-medium text-[var(--ink-muted)]">
            <span className="h-2 w-2 animate-pulse rounded-full bg-[var(--accent)]" />
            <span>Checking Visakhapatnam route &amp; smart fare…</span>
          </div>
        ) : routeEstimate ? (
          <div className="flex items-center justify-between gap-2 rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5">
            <div className="min-w-0">
              <p className="text-xs font-bold text-[var(--ink)]">
                {routeEstimate.distanceKm.toFixed(1)} km · {formatDurationMin(routeEstimate.durationMin)}
              </p>
              <p className="truncate text-[11px] text-[var(--ink-muted)]">
                Est. ~{rupees(routeEstimate.suggestedFare)} · Google Maps
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setFare(routeEstimate.suggestedFare);
                setFareEditedManually(false);
              }}
              className="h-8 shrink-0 rounded-full bg-[var(--accent-soft)] px-3 text-xs font-bold text-[var(--accent)]"
            >
              Use ~{rupees(routeEstimate.suggestedFare)}
            </button>
          </div>
        ) : null}

        {/* Step 2: Date & Time side-by-side */}
        <div className="grid grid-cols-2 gap-2.5">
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
              className="mt-1 h-12 w-full rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-3 text-base font-medium outline-none focus:border-[var(--accent)] sm:text-sm"
            />
          </div>
          <div>
            <label htmlFor="create-time" className="block text-xs font-semibold text-[var(--ink-muted)]">
              Time (IST)
            </label>
            <input
              id="create-time"
              type="time"
              required
              value={time}
              onChange={(e) => setTime(e.target.value)}
              className="mt-1 h-12 w-full rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-3 text-base font-medium outline-none focus:border-[var(--accent)] sm:text-sm"
            />
          </div>
        </div>

        {/* Step 3: Total seats */}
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

        {/* Step 4: Estimated total fare */}
        <div>
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="create-fare" className="text-xs font-semibold text-[var(--ink-muted)]">
              Estimated whole-cab fare (₹)
            </label>
            <span className="text-xs font-semibold text-[var(--accent)]">
              ~{rupees(shareFor(fare || 0, seats))}/head when full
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

        {/* HER Mode switch — shown only to female students */}
        {canUseHer && (
          <button
            type="button"
            role="switch"
            aria-checked={womenOnly}
            onClick={() => setWomenOnly((v) => !v)}
            className={`flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-left transition ${
              womenOnly
                ? "border-[var(--her)] bg-[var(--her-soft)]"
                : "border-[var(--border)] bg-[var(--bg)]"
            }`}
          >
            <div>
              <p className={`text-sm font-bold ${womenOnly ? "text-[var(--her)]" : "text-[var(--ink)]"}`}>
                HER Mode (Women-only)
              </p>
              <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                Only female students can view and join.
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

        {/* Collapsible optional extras: keeps posting effortless on phones */}
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg)]">
          <button
            type="button"
            aria-expanded={showExtras}
            onClick={() => setShowExtras((v) => !v)}
            className="flex min-h-12 w-full items-center justify-between gap-2 px-4 py-3 text-left"
          >
            <div className="min-w-0">
              <p className="text-xs font-bold text-[var(--ink)]">
                More options (luggage, flight #, note, live prices)
              </p>
              <p className="truncate text-[11px] text-[var(--ink-muted)]">{extrasSummary}</p>
            </div>
            <span className="shrink-0 text-xs font-semibold text-[var(--accent)]">
              {showExtras ? "Hide" : "Edit"}
            </span>
          </button>

          {showExtras && (
            <div className="space-y-4 border-t border-[var(--border)] px-4 py-4">
              <div>
                <label className="block text-xs font-semibold text-[var(--ink-muted)]">
                  Your luggage (boot fit)
                </label>
                <div className="mt-1.5 grid grid-cols-4 gap-1.5">
                  {BAG_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setBags(opt.value)}
                      className={`h-10 rounded-xl text-xs font-bold transition ${
                        bags === opt.value
                          ? "bg-[var(--ink)] text-white"
                          : "border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]"
                      }`}
                    >
                      {opt.short}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="create-trip-code" className="block text-xs font-semibold text-[var(--ink-muted)]">
                  Flight / Train # (optional)
                </label>
                <input
                  id="create-trip-code"
                  type="text"
                  maxLength={16}
                  value={tripCode}
                  onChange={(e) => setTripCode(e.target.value.toUpperCase())}
                  placeholder="e.g. 6E-512 or 12727"
                  className="mt-1 h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-base font-semibold uppercase outline-none focus:border-[var(--accent)] sm:text-sm"
                />
              </div>

              <div>
                <label htmlFor="create-note" className="block text-xs font-semibold text-[var(--ink-muted)]">
                  Note (optional — meeting gate, timing)
                </label>
                <textarea
                  id="create-note"
                  rows={2}
                  maxLength={200}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="e.g. Meeting at GITAM Main Gate."
                  className="mt-1 w-full resize-none rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-base outline-none focus:border-[var(--accent)] sm:text-sm"
                />
              </div>

              {trimmedFrom.length >= 2 && trimmedTo.length >= 2 && (
                <ExternalRideLinksBar
                  fromPlace={trimmedFrom}
                  toPlace={trimmedTo}
                  fromObj={fromObj}
                  toObj={toObj}
                  estimate={routeEstimate}
                  label="Verify live cab price"
                />
              )}
            </div>
          )}
        </div>

        {/* Duplicate-ride detector banner */}
        {similarRides.length > 0 && (
          <div className="rounded-2xl border border-[var(--warning)]/35 bg-[var(--warning-soft)] p-3.5">
            <p className="text-xs font-bold text-[var(--warning)]">
              {similarRides.length === 1
                ? "A similar ride leaves within 60 min!"
                : `${similarRides.length} similar rides leave within 60 min!`}
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
              Join an existing cab to lower everyone&apos;s fare:
            </p>
            <div className="mt-2 space-y-2">
              {similarRides.map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between gap-2 rounded-xl bg-[var(--surface)] px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-[var(--ink)]">
                      {r.trip_code ? `${formatTripCode(r.trip_code)} · ` : ""}
                      {formatTime(r.depart_at)} · {r.seats_left} left · ~{rupees(r.share_if_join)}
                    </p>
                    <p className="truncate text-[11px] text-[var(--ink-muted)]">
                      {placesById[r.from_place]?.short_name ?? r.from_place} → {placesById[r.to_place]?.short_name ?? r.to_place}
                    </p>
                  </div>
                  {onSelectExistingRide && (
                    <button
                      type="button"
                      onClick={() => onSelectExistingRide(r.id)}
                      className="h-9 shrink-0 rounded-lg bg-[var(--accent)] px-3 text-xs font-semibold text-white hover:bg-[var(--accent-hover)]"
                    >
                      View
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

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
