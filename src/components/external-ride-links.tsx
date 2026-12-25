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
 * Pre-filled deep links for checking live cab fares and navigation outside
 * UniLoop (both Uber and Google Maps open directly with the exact pickup
 * and drop route pre-filled).
 */
export function ExternalRideLinksBar({
  fromPlace,
  toPlace,
  fromObj,
  toObj,
  estimate,
  label = "Check live cab price & route",
}: ExternalRideLinksBarProps) {
  if (!fromPlace || !toPlace || fromPlace === toPlace) return null;

  const { googleMapsUrl, uberUrl } = buildExternalRideLinks({
    fromPlace,
    toPlace,
    fromObj,
    toObj,
    estimate,
  });

  return (
    <div className="space-y-2">
      {label && (
        <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
          {label}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <a
          href={uberUrl}
          target="_blank"
          rel="noreferrer"
          className="flex min-h-11 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--ink)] px-3 py-2 text-center text-xs font-semibold text-white transition hover:opacity-90"
        >
          Check in Uber
        </a>
        <a
          href={googleMapsUrl}
          target="_blank"
          rel="noreferrer"
          className="flex min-h-11 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] px-3 py-2 text-center text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]"
        >
          Route in Google Maps
        </a>
      </div>
    </div>
  );
}
