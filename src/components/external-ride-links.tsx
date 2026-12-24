"use client";

import { buildExternalRideLinks, type RouteEstimate } from "@/lib/routes";
import type { Place } from "@/lib/types";

interface ExternalRideLinksBarProps {
  fromPlace: string;
  toPlace: string;
  fromObj?: Place;
  toObj?: Place;
  estimate?: RouteEstimate | null;
  label?: string;
}

/**
 * Clean deep-link strip for checking live cab fares and navigation outside
 * UniLoop (Uber & Rapido have no public student fare APIs; these pre-fill
 * the route so students can check live surge pricing in one tap).
 */
export function ExternalRideLinksBar({
  fromPlace,
  toPlace,
  fromObj,
  toObj,
  estimate,
  label = "Check live cab prices & route",
}: ExternalRideLinksBarProps) {
  if (!fromPlace || !toPlace || fromPlace === toPlace) return null;

  const { googleMapsUrl, uberUrl, rapidoUrl } = buildExternalRideLinks({
    fromPlace,
    toPlace,
    fromObj,
    toObj,
    estimate,
  });

  return (
    <div className="space-y-2">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
        {label}
      </p>
      <div className="grid grid-cols-3 gap-2">
        <a
          href={uberUrl}
          target="_blank"
          rel="noreferrer"
          className="flex min-h-10 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--ink)] px-2.5 py-2 text-center text-[11px] font-semibold text-white transition hover:opacity-90"
        >
          Check in Uber
        </a>
        <a
          href={rapidoUrl}
          target="_blank"
          rel="noreferrer"
          className="flex min-h-10 items-center justify-center rounded-xl border border-[var(--border)] bg-[#f9d649] px-2.5 py-2 text-center text-[11px] font-bold text-[#1d1b18] transition hover:brightness-95"
        >
          Open Rapido
        </a>
        <a
          href={googleMapsUrl}
          target="_blank"
          rel="noreferrer"
          className="flex min-h-10 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] px-2.5 py-2 text-center text-[11px] font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]"
        >
          Google Maps
        </a>
      </div>
    </div>
  );
}
