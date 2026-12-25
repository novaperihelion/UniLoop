// Visakhapatnam NH-16 / Beach-to-Airport corridor graph for en-route matching
// and standard NPCI UPI payment deep links.
import type { Place, Ride } from "@/lib/types";

interface CorridorNode {
  index: number;
  label: string;
  keywords: string[];
}

// Ordered corridor stops from GITAM Rushikonda -> City -> Airport -> Duvvada
const VIZAG_CORRIDOR: CorridorNode[] = [
  { index: 0, label: "GITAM Rushikonda", keywords: ["campus", "gitam", "rushikonda", "yendada", "endada", "gandhi nagar"] },
  { index: 1, label: "Maddilapalem / MVP", keywords: ["maddilapalem", "mvp", "cmr central", "hanumanthawaka", "venkojipalem"] },
  { index: 2, label: "RTC Complex / Station", keywords: ["rtc-complex", "rtc complex", "dwaraka", "siripuram", "jagadamba", "vskp-station", "vskp", "visakhapatnam railway", "vizag station"] },
  { index: 3, label: "NAD Junction", keywords: ["nad", "gopalapatnam", "kancharapalem", "marripalem", "birla"] },
  { index: 4, label: "Airport (VTZ)", keywords: ["vtz-airport", "airport", "vtz", "sheela nagar"] },
  { index: 5, label: "Duvvada / Gajuwaka", keywords: ["duvvada", "dvd", "gajuwaka", "kurmannapalem"] },
];

export function corridorPosition(place: string, placesById: Record<string, Place>): CorridorNode | null {
  const preset = placesById[place];
  const text = `${place} ${preset?.name ?? ""} ${preset?.short_name ?? ""}`.toLowerCase();
  for (const node of VIZAG_CORRIDOR) {
    if (node.keywords.some((kw) => text.includes(kw))) return node;
  }
  return null;
}

export interface EnRouteMatch {
  ride: Ride;
  note: string;
}

/**
 * Finds active OPEN rides that don't have the exact same endpoint as the user's
 * search, but physically pass through the user's requested pickup & drop stops
 * along the Visakhapatnam Rushikonda <-> Airport/Duvvada corridor.
 */
export function findEnRouteMatches(
  rides: Ride[],
  input: {
    fromFilter: string;
    toFilter: string;
    alreadyMatchedIds: Set<string>;
    herMode: boolean;
    placesById: Record<string, Place>;
  },
): EnRouteMatch[] {
  if (!input.fromFilter || !input.toFilter) return [];
  const wantFrom = corridorPosition(input.fromFilter, input.placesById);
  const wantTo = corridorPosition(input.toFilter, input.placesById);
  if (!wantFrom || !wantTo || wantFrom.index === wantTo.index) return [];

  const wantDir = Math.sign(wantTo.index - wantFrom.index);
  const matches: EnRouteMatch[] = [];

  for (const r of rides) {
    if (input.alreadyMatchedIds.has(r.id)) continue;
    if (r.status !== "OPEN" || r.seats_left <= 0) continue;
    if (input.herMode && !(r.women_only && r.all_members_female)) continue;

    const rFrom = corridorPosition(r.from_place, input.placesById);
    const rTo = corridorPosition(r.to_place, input.placesById);
    if (!rFrom || !rTo || rFrom.index === rTo.index) continue;

    const rDir = Math.sign(rTo.index - rFrom.index);
    if (rDir !== wantDir) continue;

    // Ride covers the requested segment in the same travel direction
    const coversForward = wantDir > 0 && rFrom.index <= wantFrom.index && rTo.index >= wantTo.index;
    const coversReverse = wantDir < 0 && rFrom.index >= wantFrom.index && rTo.index <= wantTo.index;
    if (!coversForward && !coversReverse) continue;

    const toLabel = input.placesById[r.to_place]?.short_name ?? r.to_place;
    const dropLabel = input.placesById[input.toFilter]?.short_name ?? input.toFilter;
    matches.push({
      ride: r,
      note: `Heading to ${toLabel} — passes ${dropLabel} along the way`,
    });
  }

  return matches.slice(0, 4);
}

/**
 * Builds a standard NPCI UPI payment deep link (opens GPay, PhonePe, Paytm, BHIM
 * with the ride owner's UPI ID and exact split pre-filled).
 */
export function buildUpiLink(input: {
  upiId: string;
  payeeName: string;
  amount: number;
  note: string;
}): string {
  const params = new URLSearchParams({
    pa: input.upiId.trim(),
    pn: input.payeeName.trim(),
    am: String(Math.max(1, Math.round(input.amount))),
    cu: "INR",
    tn: input.note.slice(0, 80),
  });
  return `upi://pay?${params.toString()}`;
}
