// Smart place matching for Visakhapatnam presets + Google Places / custom text.
// Fixes exact-ID mismatches when someone posts a ride via Google Places
// autocomplete (e.g. "GITAM, Gandhi Nagar, Rushikonda") and another student
// searches using the preset hub ("GITAM Rushikonda").
import { normalizeTripCode } from "@/lib/luggage";
import type { Place, Ride } from "@/lib/types";

const PRESET_ALIASES: Record<string, string[]> = {
  campus: ["campus", "gitam", "rushikonda", "gandhi nagar"],
  "vtz-airport": ["vtz-airport", "airport", "vtz", "visakhapatnam international"],
  "vskp-station": ["vskp-station", "vskp", "visakhapatnam railway", "visakhapatnam junction", "vizag station"],
  duvvada: ["duvvada", "dvd"],
  "rtc-complex": ["rtc-complex", "rtc complex", "dwaraka", "dwarka bus"],
  maddilapalem: ["maddilapalem", "cmr central"],
};

const STOP_WORDS = new Set([
  "visakhapatnam",
  "vizag",
  "andhra",
  "pradesh",
  "india",
  "road",
  "street",
  "junction",
  "station",
  "gate",
  "near",
  "main",
]);

function placeSearchText(value: string, placesById: Record<string, Place>): string {
  const preset = placesById[value];
  if (preset) return `${preset.id} ${preset.name} ${preset.short_name}`.toLowerCase();
  return value.trim().toLowerCase();
}

function significantTokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
}

/**
 * Returns true if a ride's `from_place` or `to_place` matches a selected
 * preset filter OR free-text place string.
 */
export function matchesPlace(
  ridePlace: string,
  targetPlace: string,
  placesById: Record<string, Place>,
): boolean {
  const target = targetPlace.trim().toLowerCase();
  if (!target) return true;

  const rideLower = ridePlace.trim().toLowerCase();
  if (rideLower === target) return true;

  const rideText = placeSearchText(ridePlace, placesById);
  const targetText = placeSearchText(targetPlace, placesById);

  // Check canonical preset aliases in both directions
  for (const [presetId, aliases] of Object.entries(PRESET_ALIASES)) {
    const targetIsPreset = target === presetId || aliases.some((a) => targetText.includes(a));
    const rideIsPreset = rideLower === presetId || aliases.some((a) => rideText.includes(a));
    if (targetIsPreset && rideIsPreset) return true;
  }

  if (rideText.includes(target) || targetText.includes(rideLower)) return true;

  // Fallback token overlap for custom typed locations (e.g. "NAD Flyover" vs "NAD Junction")
  const rideTokens = new Set(significantTokens(rideText));
  const targetTokens = significantTokens(targetText);
  if (targetTokens.length === 0 || rideTokens.size === 0) return false;
  return targetTokens.some((t) => rideTokens.has(t));
}

/**
 * Finds existing active OPEN rides heading on a similar route within ±60 minutes,
 * helping prevent fragmented duplicate cab posts.
 */
export function findSimilarOpenRides(
  rides: Ride[],
  input: {
    fromPlace: string;
    toPlace: string;
    departAtIso: string;
    tripCode?: string;
    womenOnly?: boolean;
    placesById: Record<string, Place>;
  },
): Ride[] {
  const from = input.fromPlace.trim();
  const to = input.toPlace.trim();
  if (from.length < 2 || to.length < 2) return [];

  const targetMs = new Date(input.departAtIso).getTime();
  if (!Number.isFinite(targetMs)) return [];
  const normCode = normalizeTripCode(input.tripCode);

  return rides
    .filter((r) => {
      if (r.status !== "OPEN" || r.seats_left <= 0 || r.i_am_member) return false;
      if (input.womenOnly && !(r.women_only && r.all_members_female)) return false;
      const diffMs = Math.abs(new Date(r.depart_at).getTime() - targetMs);
      const sameTrip = Boolean(normCode && normalizeTripCode(r.trip_code) === normCode);
      // Same flight/train matches within ±3 hours; regular route matches within ±60 min
      if (sameTrip) {
        return diffMs <= 180 * 60_000;
      }
      if (diffMs > 60 * 60_000) return false;
      return (
        matchesPlace(r.from_place, from, input.placesById) &&
        matchesPlace(r.to_place, to, input.placesById)
      );
    })
    .sort((a, b) => {
      const aSame = normCode && normalizeTripCode(a.trip_code) === normCode ? 0 : 1;
      const bSame = normCode && normalizeTripCode(b.trip_code) === normCode ? 0 : 1;
      if (aSame !== bSame) return aSame - bSame;
      return (
        Math.abs(new Date(a.depart_at).getTime() - targetMs) -
        Math.abs(new Date(b.depart_at).getTime() - targetMs)
      );
    })
    .slice(0, 3);
}
