// Server-only Google Maps Platform Routes API (v2:computeRoutes) and
// Places API (New) Autocomplete (v1/places:autocomplete) integration.
// Official docs:
//   Routes API: https://developers.google.com/maps/documentation/routes/compute_route_directions?utm_campaign=gmp_git_agentskills_v1
//   Places API (New): https://developers.google.com/maps/documentation/places/web-service/place-autocomplete?utm_campaign=gmp_git_agentskills_v1
//
// Runs strictly server-side (never in the browser) to protect the API key
// and avoid CORS blocks on googleapis.com.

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
const ROUTES_FIELD_MASK =
  "routes.distanceMeters,routes.duration,routes.staticDuration,routes.legs.startLocation,routes.legs.endLocation";

const PLACES_AUTOCOMPLETE_ENDPOINT = "https://places.googleapis.com/v1/places:autocomplete";
const PLACES_FIELD_MASK =
  "suggestions.placePrediction.placeId,suggestions.placePrediction.text.text,suggestions.placePrediction.structuredFormat,suggestions.placePrediction.distanceMeters";

const PLACES_NEARBY_ENDPOINT = "https://places.googleapis.com/v1/places:searchNearby";
const PLACES_NEARBY_FIELD_MASK =
  "places.id,places.displayName,places.shortFormattedAddress,places.addressComponents";

// Visakhapatnam metropolitan search-restriction circle (viewport area only, not a place coordinate)
const VIZAG_AREA_CENTER = { latitude: 17.75, longitude: 83.31 };
const VIZAG_AREA_RADIUS_METERS = 50000.0;

const CACHE_TTL_MS = 5 * 60_000; // 5 minutes transient in-memory deduplication (never persisted to DB)
const AUTOCOMPLETE_TTL_MS = 2 * 60_000;
const ERROR_LATCH_MS = 5 * 60_000; // Guardrail: halt retries on 400 / 403 / 429

type RouteCacheEntry =
  | { ok: true; estimate: RouteEstimate; expiresAt: number }
  | { ok: false; status: number; message: string; expiresAt: number };

const routeMemoryCache = new Map<string, RouteCacheEntry>();
const routeInFlight = new Map<string, Promise<RouteEstimateResult>>();

export interface PlacePrediction {
  id: string;
  placeId?: string;
  mainText: string;
  secondaryText: string;
  fullText: string;
  /** Straight-line distance in meters when returned by Google Places API (> 0). */
  distanceMeters?: number;
  /** Value saved when the user taps this suggestion (<= 120 chars). */
  value: string;
}

export type PlaceAutocompleteResult = {
  ok: true;
  provider: "google_maps" | "osm";
  predictions: PlacePrediction[];
} | {
  ok: false;
  error: string;
  predictions: [];
};

type AutocompleteCacheEntry =
  | { ok: true; provider: "google_maps" | "osm"; predictions: PlacePrediction[]; expiresAt: number }
  | { ok: false; status: number; error: string; expiresAt: number };

const autocompleteCache = new Map<string, AutocompleteCacheEntry>();
const autocompleteInFlight = new Map<string, Promise<PlaceAutocompleteResult>>();

export type ReverseLookupResult =
  | {
      ok: true;
      provider: "google_maps" | "osm";
      label: string;
      placeId?: string;
    }
  | {
      ok: false;
      error: string;
    };

type NearbyCacheEntry =
  | { ok: true; provider: "google_maps" | "osm"; label: string; placeId?: string; expiresAt: number }
  | { ok: false; status: number; error: string; expiresAt: number };

const nearbyCache = new Map<string, NearbyCacheEntry>();
const nearbyInFlight = new Map<string, Promise<ReverseLookupResult>>();

export type RouteEstimateResult =
  | { ok: true; data: RouteEstimate }
  | { ok: false; reason: "no_key" | "invalid" | "api_error"; error: string };

function parseDurationSeconds(raw?: string): number | null {
  if (!raw) return null;
  const match = /^(\d+(?:\.\d+)?)s$/.exec(raw.trim());
  return match ? Number(match[1]) : null;
}

function compactPlaceValue(mainText: string, secondaryText: string): string {
  const main = mainText.trim();
  const sec = secondaryText
    .replace(/,?\s*Andhra Pradesh,?\s*India$/i, "")
    .replace(/,?\s*Andhra Pradesh$/i, "")
    .replace(/,?\s*India$/i, "")
    .trim();
  const combined = sec && !main.toLowerCase().includes(sec.toLowerCase()) ? `${main}, ${sec}` : main;
  return combined.slice(0, 120);
}

/**
 * Live type-ahead location predictions biased to Visakhapatnam, India.
 * Uses Google Places API (New) when GOOGLE_MAPS_API_KEY is configured, and
 * falls back to OpenStreetMap Photon only when no Google key is present
 * (never mixing Google and non-Google results).
 */
export async function suggestPlaces(input: {
  query: string;
  sessionToken?: string;
}): Promise<PlaceAutocompleteResult> {
  const q = input.query.trim();
  if (q.length < 2) {
    return { ok: true, provider: googleMapsApiKey() ? "google_maps" : "osm", predictions: [] };
  }

  const apiKey = googleMapsApiKey();
  const cacheKey = `${apiKey ? "g" : "o"}:${q.toLowerCase()}`;
  const now = Date.now();
  const cached = autocompleteCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.ok
      ? { ok: true, provider: cached.provider, predictions: cached.predictions }
      : { ok: false, error: cached.error, predictions: [] };
  }

  const pending = autocompleteInFlight.get(cacheKey);
  if (pending) return pending;

  const promise = (async (): Promise<PlaceAutocompleteResult> => {
    try {
      if (apiKey) {
        const body: Record<string, unknown> = {
          input: q,
          includedRegionCodes: ["in"],
          regionCode: "in",
          languageCode: "en",
          origin: VIZAG_AREA_CENTER,
          locationRestriction: {
            circle: {
              center: VIZAG_AREA_CENTER,
              radius: VIZAG_AREA_RADIUS_METERS,
            },
          },
        };
        if (input.sessionToken) {
          body.sessionToken = input.sessionToken;
        }

        const res = await fetch(PLACES_AUTOCOMPLETE_ENDPOINT, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Goog-Api-Key": apiKey,
            "X-Goog-FieldMask": PLACES_FIELD_MASK,
            "X-Goog-Maps-Solution-ID": "gmp_git_agentskills_v1",
          },
          body: JSON.stringify(body),
          cache: "no-store",
        });

        if (!res.ok) {
          const error =
            res.status === 429
              ? "Places search daily quota reached."
              : res.status === 403
                ? "Places API (New) is not enabled for this API key."
                : `Places autocomplete error (${res.status}).`;

          // Guardrail: never auto-retry 400 / 403 / 429 — latch failure for this query.
          if (res.status === 400 || res.status === 403 || res.status === 429) {
            autocompleteCache.set(cacheKey, {
              ok: false,
              status: res.status,
              error,
              expiresAt: Date.now() + ERROR_LATCH_MS,
            });
          }
          return { ok: false, error, predictions: [] };
        }

        const json = (await res.json()) as {
          suggestions?: Array<{
            placePrediction?: {
              placeId?: string;
              distanceMeters?: number;
              text?: { text?: string };
              structuredFormat?: {
                mainText?: { text?: string };
                secondaryText?: { text?: string };
              };
            };
          }>;
        };

        const predictions: PlacePrediction[] = [];
        for (const item of json.suggestions ?? []) {
          const p = item.placePrediction;
          if (!p?.placeId) continue;
          const mainText = p.structuredFormat?.mainText?.text ?? p.text?.text ?? "";
          const secondaryText = p.structuredFormat?.secondaryText?.text ?? "";
          const fullText = p.text?.text ?? [mainText, secondaryText].filter(Boolean).join(", ");
          if (!mainText) continue;
          const dist =
            typeof p.distanceMeters === "number" && p.distanceMeters > 0
              ? p.distanceMeters
              : undefined;
          predictions.push({
            id: p.placeId,
            placeId: p.placeId,
            mainText,
            secondaryText,
            fullText,
            distanceMeters: dist,
            value: compactPlaceValue(mainText, secondaryText),
          });
        }

        autocompleteCache.set(cacheKey, {
          ok: true,
          provider: "google_maps",
          predictions,
          expiresAt: Date.now() + AUTOCOMPLETE_TTL_MS,
        });
        return { ok: true, provider: "google_maps", predictions };
      }

      // Separate zero-key fallback (OpenStreetMap Photon, restricted to Visakhapatnam bbox)
      const url = new URL("https://photon.komoot.io/api/");
      url.searchParams.set("q", q);
      url.searchParams.set("lat", String(VIZAG_AREA_CENTER.latitude));
      url.searchParams.set("lon", String(VIZAG_AREA_CENTER.longitude));
      url.searchParams.set("bbox", "82.8,17.4,83.8,18.2");
      url.searchParams.set("limit", "6");
      url.searchParams.set("lang", "en");

      const res = await fetch(url.toString(), {
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      if (!res.ok) {
        return { ok: false, error: "Location search unavailable right now.", predictions: [] };
      }

      const json = (await res.json()) as {
        features?: Array<{
          properties?: {
            osm_id?: number;
            name?: string;
            street?: string;
            district?: string;
            locality?: string;
            city?: string;
            state?: string;
            countrycode?: string;
          };
        }>;
      };

      const seen = new Set<string>();
      const predictions: PlacePrediction[] = [];
      for (const feat of json.features ?? []) {
        const props = feat.properties;
        if (!props?.name) continue;
        if (props.countrycode && props.countrycode.toUpperCase() !== "IN") continue;
        const mainText = props.name.trim();
        const secondaryParts = [props.street, props.locality || props.district, props.city, props.state]
          .filter((x): x is string => Boolean(x && x.trim() && x.trim().toLowerCase() !== mainText.toLowerCase()));
        const secondaryText = Array.from(new Set(secondaryParts)).join(", ");
        const fullText = [mainText, secondaryText].filter(Boolean).join(", ");
        const dedupeKey = fullText.toLowerCase();
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);
        predictions.push({
          id: `osm-${props.osm_id ?? predictions.length}-${dedupeKey}`,
          mainText,
          secondaryText,
          fullText,
          value: compactPlaceValue(mainText, secondaryText),
        });
      }

      autocompleteCache.set(cacheKey, {
        ok: true,
        provider: "osm",
        predictions: predictions.slice(0, 5),
        expiresAt: Date.now() + AUTOCOMPLETE_TTL_MS,
      });
      return { ok: true, provider: "osm", predictions: predictions.slice(0, 5) };
    } catch {
      return { ok: false, error: "Could not load place predictions.", predictions: [] };
    } finally {
      autocompleteInFlight.delete(cacheKey);
    }
  })();

  autocompleteInFlight.set(cacheKey, promise);
  return promise;
}

/**
 * Resolves user-consented GPS coordinates (triggered explicitly via button tap)
 * into a concise pickup label using Places API (New) Nearby Search when
 * GOOGLE_MAPS_API_KEY is configured, or a separate zero-key OpenStreetMap
 * Nominatim lookup when no Google key is set (never mixing results).
 */
export async function reverseLookupCoordinates(input: {
  latitude: number;
  longitude: number;
}): Promise<ReverseLookupResult> {
  const { latitude, longitude } = input;
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return { ok: false, error: "Invalid coordinates received from device." };
  }

  const apiKey = googleMapsApiKey();
  const cacheKey = `${apiKey ? "g" : "o"}:${latitude.toFixed(3)},${longitude.toFixed(3)}`;
  const now = Date.now();
  const cached = nearbyCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.ok
      ? { ok: true, provider: cached.provider, label: cached.label, placeId: cached.placeId }
      : { ok: false, error: cached.error };
  }

  const existing = nearbyInFlight.get(cacheKey);
  if (existing) return existing;

  const promise = (async (): Promise<ReverseLookupResult> => {
    try {
      if (apiKey) {
        const res = await fetch(PLACES_NEARBY_ENDPOINT, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Goog-Api-Key": apiKey,
            "X-Goog-FieldMask": PLACES_NEARBY_FIELD_MASK,
            "X-Goog-Maps-Solution-ID": "gmp_git_agentskills_v1",
          },
          body: JSON.stringify({
            maxResultCount: 3,
            rankPreference: "DISTANCE",
            languageCode: "en",
            regionCode: "in",
            locationRestriction: {
              circle: {
                center: { latitude, longitude },
                radius: 500.0,
              },
            },
          }),
          cache: "no-store",
        });

        if (!res.ok) {
          const error =
            res.status === 429
              ? "Location lookup daily quota reached. Please type your pickup manually."
              : res.status === 403
                ? "Places API (New) is not enabled for this key. Please type your pickup manually."
                : `Could not resolve current location (${res.status}).`;

          if (res.status === 400 || res.status === 403 || res.status === 429) {
            nearbyCache.set(cacheKey, {
              ok: false,
              status: res.status,
              error,
              expiresAt: Date.now() + ERROR_LATCH_MS,
            });
          }
          return { ok: false, error };
        }

        const json = (await res.json()) as {
          places?: Array<{
            id?: string;
            displayName?: { text?: string };
            shortFormattedAddress?: string;
            addressComponents?: Array<{ longText?: string; types?: string[] }>;
          }>;
        };

        const place = json.places?.[0];
        if (!place) {
          return {
            ok: false,
            error: "No landmark found right at your GPS spot — please type your pickup.",
          };
        }

        const pickComponent = (types: string[]) =>
          place.addressComponents?.find((c) =>
            (c.types ?? []).some((t) => types.includes(t)),
          )?.longText;

        const parts = Array.from(
          new Set(
            [
              pickComponent(["sublocality_level_2", "neighborhood", "route"]),
              pickComponent(["sublocality_level_1", "sublocality"]),
              pickComponent(["locality"]),
            ].filter((x): x is string => Boolean(x && x.trim())),
          ),
        );

        const rawLabel =
          parts.length >= 2
            ? parts.join(", ")
            : place.shortFormattedAddress?.trim() ||
              place.displayName?.text?.trim() ||
              parts[0] ||
              "";

        const label = rawLabel.slice(0, 120);
        if (!label) {
          return { ok: false, error: "Could not read street name — please type your pickup." };
        }

        nearbyCache.set(cacheKey, {
          ok: true,
          provider: "google_maps",
          label,
          placeId: place.id,
          expiresAt: Date.now() + AUTOCOMPLETE_TTL_MS,
        });
        return { ok: true, provider: "google_maps", label, placeId: place.id };
      }

      // Separate zero-key fallback (OpenStreetMap Nominatim) only when no Google key is present
      const url = new URL("https://nominatim.openstreetmap.org/reverse");
      url.searchParams.set("format", "jsonv2");
      url.searchParams.set("lat", String(latitude));
      url.searchParams.set("lon", String(longitude));
      url.searchParams.set("accept-language", "en");

      const res = await fetch(url.toString(), {
        headers: {
          Accept: "application/json",
          "User-Agent": "UniLoopCampusCabPool/1.0",
        },
        cache: "no-store",
      });

      if (!res.ok) {
        return { ok: false, error: "Location lookup unavailable — please type your pickup." };
      }

      const json = (await res.json()) as {
        name?: string;
        display_name?: string;
        address?: {
          road?: string;
          neighbourhood?: string;
          suburb?: string;
          city?: string;
          town?: string;
          village?: string;
        };
      };

      const addr = json.address;
      const parts = Array.from(
        new Set(
          [
            json.name || addr?.neighbourhood || addr?.road,
            addr?.suburb,
            addr?.city || addr?.town || addr?.village,
          ].filter((x): x is string => Boolean(x && x.trim())),
        ),
      );
      const label = (parts.join(", ") || json.display_name || "").slice(0, 120);
      if (!label) {
        return { ok: false, error: "Could not identify address — please type your pickup." };
      }

      nearbyCache.set(cacheKey, {
        ok: true,
        provider: "osm",
        label,
        expiresAt: Date.now() + AUTOCOMPLETE_TTL_MS,
      });
      return { ok: true, provider: "osm", label };
    } catch {
      return { ok: false, error: "Could not resolve your GPS location. Please type it manually." };
    } finally {
      nearbyInFlight.delete(cacheKey);
    }
  })();

  nearbyInFlight.set(cacheKey, promise);
  return promise;
}

export async function getLiveRouteEstimate(input: {
  fromPlace: string;
  toPlace: string;
  fromPlaceId?: string;
  toPlaceId?: string;
  fromObj?: Place;
  toObj?: Place;
  departAtIso?: string;
}): Promise<RouteEstimateResult> {
  if (!input.fromPlace || !input.toPlace || input.fromPlace.toLowerCase() === input.toPlace.toLowerCase()) {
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
      timeBucket = String(Math.floor(depMs / (30 * 60_000)));
    }
  }

  const originKey = input.fromPlaceId || input.fromPlace;
  const destKey = input.toPlaceId || input.toPlace;
  const key = `${routeKey(originKey, destKey)}@${timeBucket}`;
  const now = Date.now();
  const cached = routeMemoryCache.get(key);
  if (cached && cached.expiresAt > now) {
    return cached.ok
      ? { ok: true, data: cached.estimate }
      : { ok: false, reason: "api_error", error: cached.message };
  }

  const existingPromise = routeInFlight.get(key);
  if (existingPromise) return existingPromise;

  const isAirport =
    input.fromObj?.kind === "AIRPORT" ||
    input.toObj?.kind === "AIRPORT" ||
    /airport|vtz/i.test(input.fromPlace) ||
    /airport|vtz/i.test(input.toPlace);

  const promise = (async (): Promise<RouteEstimateResult> => {
    try {
      const originWaypoint = input.fromPlaceId
        ? { placeId: input.fromPlaceId }
        : { address: getPlaceAddress(input.fromPlace, input.fromObj) };
      const destinationWaypoint = input.toPlaceId
        ? { placeId: input.toPlaceId }
        : { address: getPlaceAddress(input.toPlace, input.toObj) };

      const body: Record<string, unknown> = {
        origin: originWaypoint,
        destination: destinationWaypoint,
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
          "X-Goog-FieldMask": ROUTES_FIELD_MASK,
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
          routeMemoryCache.set(key, {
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

      routeMemoryCache.set(key, {
        ok: true,
        estimate,
        expiresAt: Date.now() + CACHE_TTL_MS,
      });

      return { ok: true, data: estimate };
    } catch {
      return { ok: false, reason: "api_error", error: "Could not reach Google Maps Routes API." };
    } finally {
      routeInFlight.delete(key);
    }
  })();

  routeInFlight.set(key, promise);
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
