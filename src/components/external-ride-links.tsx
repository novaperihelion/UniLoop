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
 * UniLoop. Uses theme tokens exclusively so default, dark, and HER themes
 * stay cohesive with >= 4.5:1 contrast.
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
          className="btn-fluid flex min-h-10 items-center justify-center bg-[var(--btn-secondary-bg)] px-2.5 py-2 text-center text-[11px] font-semibold text-[var(--btn-secondary-ink)]"
        >
          Check in Uber
        </a>
        <a
          href={rapidoUrl}
          target="_blank"
          rel="noreferrer"
          className="btn-fluid flex min-h-10 items-center justify-center border border-[var(--border)] bg-[var(--accent-soft)] px-2.5 py-2 text-center text-[11px] font-bold text-[var(--accent-text)] hover:border-[var(--accent)]"
        >
          Open Rapido
        </a>
        <a
          href={googleMapsUrl}
          target="_blank"
          rel="noreferrer"
          className="btn-fluid flex min-h-10 items-center justify-center border border-[var(--border)] bg-[var(--surface-muted)] px-2.5 py-2 text-center text-[11px] font-semibold text-[var(--ink)] hover:border-[var(--accent)]"
        >
          Google Maps
        </a>
      </div>
    </div>
  );
}
