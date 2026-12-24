// Client-safe helpers for route distance/ETA formatting, smart cab fare
// estimation, and pre-filled Uber / Rapido / Google Maps deep links.
import type { Place } from "@/lib/types";

export interface LatLngPoint {
  latitude: number;
  longitude: number;
}

export interface RouteEstimate {
  distanceKm: number;
  durationMin: number;
  staticDurationMin: number;
  suggestedFare: number;
  fareBreakdown: string;
  startLocation?: LatLngPoint;
  endLocation?: LatLngPoint;
  source: "google_maps";
}

/**
 * Unambiguous Visakhapatnam address strings passed to Google Maps Routes API
 * (and used in Google Maps / Uber deep links). No hardcoded LLM lat/lng
 * coordinates — live coordinates come exclusively from the Routes API.
 */
const PLACE_ADDRESSES: Record<string, string> = {
  campus: "GITAM Deemed to be University, Rushikonda, Visakhapatnam, Andhra Pradesh, India",
  "vtz-airport": "Visakhapatnam International Airport, Visakhapatnam, Andhra Pradesh, India",
  "vskp-station": "Visakhapatnam Railway Station, Visakhapatnam, Andhra Pradesh, India",
  duvvada: "Duvvada Railway Station, Visakhapatnam, Andhra Pradesh, India",
  "rtc-complex": "Dwaraka Bus Station RTC Complex, Visakhapatnam, Andhra Pradesh, India",
  maddilapalem: "Maddilapalem, Visakhapatnam, Andhra Pradesh, India",
};

export function getPlaceAddress(placeId: string, place?: Place): string {
  if (PLACE_ADDRESSES[placeId]) return PLACE_ADDRESSES[placeId];
  const label = (place?.name ?? placeId).trim();
  // Bias custom typed locations to Visakhapatnam, Andhra Pradesh unless already specified.
  if (/visakhapatnam|vizag|andhra|india/i.test(label)) return label;
  return `${label}, Visakhapatnam, Andhra Pradesh, India`;
}

/**
 * Computes a transparent Indian cab fare estimate from Google Maps driving
 * distance and traffic-aware duration, rounded to the nearest ₹50.
 */
export function calculateSmartFare(input: {
  distanceKm: number;
  durationMin: number;
  isAirport: boolean;
}): { totalFare: number; breakdown: string } {
  const BASE_FARE = 100;
  const RATE_PER_KM = 16;
  const RATE_PER_MIN = 1.5;
  const AIRPORT_FEE = input.isAirport ? 120 : 0;

  const raw =
    BASE_FARE +
    input.distanceKm * RATE_PER_KM +
    input.durationMin * RATE_PER_MIN +
    AIRPORT_FEE;

  const rounded = Math.round(raw / 50) * 50;
  const totalFare = Math.min(10000, Math.max(100, rounded));

  const parts = [
    `₹${BASE_FARE} base`,
    `${input.distanceKm.toFixed(1)} km × ₹${RATE_PER_KM}`,
    `${Math.round(input.durationMin)} min × ₹${RATE_PER_MIN}`,
  ];
  if (AIRPORT_FEE > 0) parts.push(`₹${AIRPORT_FEE} airport/toll`);

  return {
    totalFare,
    breakdown: parts.join(" + "),
  };
}

/** Formats minutes into a compact string like "45 min" or "1h 15m". */
export function formatDurationMin(minutes: number): string {
  const m = Math.max(1, Math.round(minutes));
  const h = Math.floor(m / 60);
  const rem = m % 60;
  if (h === 0) return `${rem} min`;
  return rem === 0 ? `${h}h` : `${h}h ${rem}m`;
}

export function routeKey(fromPlace: string, toPlace: string): string {
  return `${fromPlace}->${toPlace}`;
}

export interface ExternalRideLinks {
  googleMapsUrl: string;
  uberUrl: string;
  rapidoUrl: string;
}

/**
 * Builds pre-filled deep links for Google Maps, Uber, and Rapido.
 * Uses live coordinates returned by Google Maps Routes API when available,
 * and clean address strings otherwise.
 */
export function buildExternalRideLinks(input: {
  fromPlace: string;
  toPlace: string;
  fromObj?: Place;
  toObj?: Place;
  estimate?: RouteEstimate | null;
}): ExternalRideLinks {
  const fromName = input.fromObj?.name ?? input.fromPlace;
  const toName = input.toObj?.name ?? input.toPlace;
  const fromAddress = getPlaceAddress(input.fromPlace, input.fromObj);
  const toAddress = getPlaceAddress(input.toPlace, input.toObj);
  const start = input.estimate?.startLocation;
  const end = input.estimate?.endLocation;

  // 1) Official Google Maps Directions Universal Link
  const mapsParams = new URLSearchParams({
    api: "1",
    origin: start ? `${start.latitude},${start.longitude}` : fromAddress,
    destination: end ? `${end.latitude},${end.longitude}` : toAddress,
    travelmode: "driving",
  });
  const googleMapsUrl = `https://www.google.com/maps/dir/?${mapsParams.toString()}`;

  // 2) Official Uber Universal Link (opens Uber app on mobile with pickup & drop pre-filled)
  const uberParams = new URLSearchParams({
    action: "setPickup",
    "pickup[nickname]": fromName,
    "pickup[formatted_address]": fromAddress,
    "dropoff[nickname]": toName,
    "dropoff[formatted_address]": toAddress,
  });
  if (start) {
    uberParams.set("pickup[latitude]", String(start.latitude));
    uberParams.set("pickup[longitude]", String(start.longitude));
  }
  if (end) {
    uberParams.set("dropoff[latitude]", String(end.latitude));
    uberParams.set("dropoff[longitude]", String(end.longitude));
  }
  const uberUrl = `https://m.uber.com/ul/?${uberParams.toString()}`;

  // 3) Rapido launcher (Rapido does not publish a public pickup/drop URL API)
  const rapidoUrl = "https://www.rapido.bike/";

  return { googleMapsUrl, uberUrl, rapidoUrl };
}
