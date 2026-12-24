// Server-only Google Maps Platform Routes API (v2:computeRoutes) integration.
// Official replacement for legacy Directions API & Distance Matrix API:
// https://developers.google.com/maps/documentation/routes/compute_route_directions?utm_campaign=gmp_git_agentskills_v1
//
// Runs strictly server-side (never in the browser) to protect the API key
// and avoid CORS blocks on routes.googleapis.com.

import { googleMapsApiKey } from "@/lib/env";
import {
  calculateSmartFare,
  getPlaceAddress,
  routeKey,
  type LatLngPoint,
  type RouteEstimate,
} from "@/lib/routes";
import type { Place, Ride } from "@/lib/types";

const ROUTES_ENDPOINT = "https://routes.googleapis.com/directions/v2:computeRoutes";
const FIELD_MASK =
  "routes.distanceMeters,routes.duration,routes.staticDuration,routes.legs.startLocation,routes.legs.endLocation";

const CACHE_TTL_MS = 5 * 60_000; // 5 minutes transient in-memory deduplication (never persisted to DB)
const ERROR_LATCH_MS = 5 * 60_000; // Guardrail: halt retries on 400 / 403 / 429

type CacheEntry =
  | { ok: true; estimate: RouteEstimate; expiresAt: number }
  | { ok: false; status: number; message: string; expiresAt: number };

const memoryCache = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<RouteEstimateResult>>();

export type RouteEstimateResult =
  | { ok: true; data: RouteEstimate }
  | { ok: false; reason: "no_key" | "invalid" | "api_error"; error: string };

function parseDurationSeconds(raw?: string): number | null {
  if (!raw) return null;
  const match = /^(\d+(?:\.\d+)?)s$/.exec(raw.trim());
  return match ? Number(match[1]) : null;
}

export async function getLiveRouteEstimate(input: {
  fromPlace: string;
  toPlace: string;
  fromObj?: Place;
  toObj?: Place;
  departAtIso?: string;
}): Promise<RouteEstimateResult> {
  if (!input.fromPlace || !input.toPlace || input.fromPlace === input.toPlace) {
    return { ok: false, reason: "invalid", error: "Pick two different places." };
  }

  const apiKey = googleMapsApiKey();
  if (!apiKey) {
    return {
      ok: false,
      reason: "no_key",
      error: "Google Maps API key not configured.",
    };
  }

  // Only pass departureTime when it's safely (>5 min) in the future to avoid
  // past-timestamp INVALID_ARGUMENT errors due to clock skew or latency.
  let futureDeparture: string | undefined;
  let timeBucket = "now";
  if (input.departAtIso) {
    const depMs = new Date(input.departAtIso).getTime();
    if (Number.isFinite(depMs) && depMs > Date.now() + 5 * 60_000) {
      futureDeparture = new Date(depMs).toISOString();
      // Bucket to 30-min intervals so identical trips share deduplication
      timeBucket = String(Math.floor(depMs / (30 * 60_000)));
    }
  }

  const key = `${routeKey(input.fromPlace, input.toPlace)}@${timeBucket}`;
  const now = Date.now();
  const cached = memoryCache.get(key);
  if (cached && cached.expiresAt > now) {
    return cached.ok
      ? { ok: true, data: cached.estimate }
      : { ok: false, reason: "api_error", error: cached.message };
  }

  const existingPromise = inFlight.get(key);
  if (existingPromise) return existingPromise;

  const isAirport =
    input.fromObj?.kind === "AIRPORT" ||
    input.toObj?.kind === "AIRPORT" ||
    /airport|vtz/i.test(input.fromPlace) ||
    /airport|vtz/i.test(input.toPlace);

  const promise = (async (): Promise<RouteEstimateResult> => {
    try {
      const body: Record<string, unknown> = {
        origin: { address: getPlaceAddress(input.fromPlace, input.fromObj) },
        destination: { address: getPlaceAddress(input.toPlace, input.toObj) },
        travelMode: "DRIVE",
        routingPreference: "TRAFFIC_AWARE",
        regionCode: "in",
      };
      if (futureDeparture) {
        body.departureTime = futureDeparture;
      }

      const res = await fetch(ROUTES_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": apiKey,
          "X-Goog-FieldMask": FIELD_MASK,
          "X-Goog-Maps-Solution-ID": "gmp_git_agentskills_v1",
        },
        body: JSON.stringify(body),
        cache: "no-store",
      });

      if (!res.ok) {
        const msg =
          res.status === 429
            ? "Google Maps daily quota reached."
            : res.status === 403
              ? "Google Maps Routes API is not enabled or key is restricted."
              : `Google Maps Routes API error (${res.status}).`;

        // Guardrail: never automatically retry 400 / 403 / 429 — latch failure for this key.
        if (res.status === 400 || res.status === 403 || res.status === 429) {
          memoryCache.set(key, {
            ok: false,
            status: res.status,
            message: msg,
            expiresAt: Date.now() + ERROR_LATCH_MS,
          });
        }
        return { ok: false, reason: "api_error", error: msg };
      }

      const json = (await res.json()) as {
        routes?: Array<{
          distanceMeters?: number;
          duration?: string;
          staticDuration?: string;
          legs?: Array<{
            startLocation?: { latLng?: LatLngPoint };
            endLocation?: { latLng?: LatLngPoint };
          }>;
        }>;
      };

      const route = json.routes?.[0];
      const distanceMeters = route?.distanceMeters;
      const durationSec = parseDurationSeconds(route?.duration);
      const staticSec = parseDurationSeconds(route?.staticDuration) ?? durationSec;

      if (!distanceMeters || !durationSec) {
        return { ok: false, reason: "api_error", error: "No driving route found." };
      }

      const distanceKm = Math.round((distanceMeters / 1000) * 10) / 10;
      const durationMin = Math.max(1, Math.round(durationSec / 60));
      const staticDurationMin = Math.max(1, Math.round((staticSec ?? durationSec) / 60));
      const { totalFare, breakdown } = calculateSmartFare({
        distanceKm,
        durationMin,
        isAirport,
      });

      const estimate: RouteEstimate = {
        distanceKm,
        durationMin,
        staticDurationMin,
        suggestedFare: totalFare,
        fareBreakdown: breakdown,
        startLocation: route.legs?.[0]?.startLocation?.latLng,
        endLocation: route.legs?.[0]?.endLocation?.latLng,
        source: "google_maps",
      };

      memoryCache.set(key, {
        ok: true,
        estimate,
        expiresAt: Date.now() + CACHE_TTL_MS,
      });

      return { ok: true, data: estimate };
    } catch {
      return { ok: false, reason: "api_error", error: "Could not reach Google Maps Routes API." };
    } finally {
      inFlight.delete(key);
    }
  })();

  inFlight.set(key, promise);
  return promise;
}

/**
 * Fetches live Google Maps route estimates for the unique (from_place, to_place)
 * pairs currently visible on a feed. Returns an empty map if no API key is set.
 */
export async function getRouteEstimatesForRides(
  rides: Pick<Ride, "from_place" | "to_place">[],
  places: Place[],
): Promise<Record<string, RouteEstimate>> {
  if (!googleMapsApiKey() || rides.length === 0) return {};

  const placesById = Object.fromEntries(places.map((p) => [p.id, p]));
  const uniquePairs = new Map<string, { from: string; to: string }>();
  for (const r of rides) {
    const k = routeKey(r.from_place, r.to_place);
    if (!uniquePairs.has(k)) {
      uniquePairs.set(k, { from: r.from_place, to: r.to_place });
    }
  }

  const entries = await Promise.all(
    Array.from(uniquePairs.entries()).map(async ([k, pair]) => {
      const res = await getLiveRouteEstimate({
        fromPlace: pair.from,
        toPlace: pair.to,
        fromObj: placesById[pair.from],
        toObj: placesById[pair.to],
      });
      return res.ok ? ([k, res.data] as const) : null;
    }),
  );

  const map: Record<string, RouteEstimate> = {};
  for (const entry of entries) {
    if (entry) map[entry[0]] = entry[1];
  }
  return map;
}
