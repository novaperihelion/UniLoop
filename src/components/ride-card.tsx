"use client";

import { motion } from "motion/react";
import { rupees } from "@/lib/fare";
import { cabFitFor, formatTripCode } from "@/lib/luggage";
import { formatDurationMin, type RouteEstimate } from "@/lib/routes";
import { formatDay, formatTime, relativeFromNow } from "@/lib/time";
import type { Place, Ride } from "@/lib/types";

interface RideCardProps {
  ride: Ride;
  placesById: Record<string, Place>;
  index: number;
  onSelect: (ride: Ride) => void;
  routeEstimate?: RouteEstimate;
  cabPlate?: string | null;
  cabModel?: string | null;
  badgeText?: string;
  badgeTone?: "warning" | "accent" | "success";
  layout?: "grid" | "list";
}

export function RideCard({
  ride,
  placesById,
  index,
  onSelect,
  routeEstimate,
  cabPlate,
  cabModel,
  badgeText,
  badgeTone = "accent",
  layout = "grid",
}: RideCardProps) {
  const from = placesById[ride.from_place]?.short_name ?? ride.from_place;
  const to = placesById[ride.to_place]?.short_name ?? ride.to_place;
  const isFull = ride.status === "FULL" || ride.seats_left <= 0;
  const isInactive = ride.status === "CANCELLED" || ride.status === "COMPLETED";

  const shareDisplay = ride.i_am_member ? ride.share_now : ride.share_if_join;
  const cabFit = cabFitFor(ride.seats_total, ride.total_bags ?? 0);
  const isList = layout === "list";

  return (
    <motion.button
      type="button"
      onClick={() => onSelect(ride)}
      initial={{ opacity: 0.92, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.14, delay: Math.min(index * 0.015, 0.06), ease: [0.22, 1, 0.36, 1] }}
      whileTap={{ scale: 0.985 }}
      className={`card-shadow group block w-full break-inside-avoid rounded-[22px] border bg-[var(--surface)] text-left transition ${
        isList ? "p-4" : "mb-3 p-3.5 sm:mb-4 sm:rounded-[24px] sm:p-4"
      } ${
        ride.women_only
          ? "border-[var(--her-border)] hover:border-[var(--her)]"
          : "border-[var(--border)] hover:border-[var(--accent)]/50"
      } ${isInactive ? "opacity-75" : ""}`}
    >
      {/* Top row: crisp primary status pill + clean HER/Joined tag */}
      <div className="flex items-center justify-between gap-1.5">
        {badgeText ? (
          <span
            className={`truncate rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
              badgeTone === "warning"
                ? "bg-[var(--warning-soft)] text-[var(--warning)]"
                : badgeTone === "success"
                  ? "bg-[var(--success-soft)] text-[var(--success)]"
                  : "bg-[var(--accent-soft)] text-[var(--accent)]"
            }`}
          >
            {badgeText}
          </span>
        ) : ride.status === "CANCELLED" ? (
          <span className="rounded-full bg-[var(--danger-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--danger)]">
            Cancelled
          </span>
        ) : ride.status === "COMPLETED" ? (
          <span className="rounded-full bg-[var(--surface-muted)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--ink-muted)]">
            Completed
          </span>
        ) : isFull ? (
          <span className="rounded-full bg-[var(--surface-muted)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--ink-muted)]">
            Full
          </span>
        ) : (
          <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent)]">
            {ride.seats_left} left
          </span>
        )}

        <div className="flex shrink-0 items-center gap-1">
          {ride.women_only && (
            <span className="rounded-full bg-[var(--her-soft)] px-2 py-0.5 text-[10px] font-bold tracking-wide text-[var(--her)]">
              HER
            </span>
          )}
          {ride.i_am_member && (
            <span className="rounded-full bg-[var(--success-soft)] px-2 py-0.5 text-[10px] font-bold text-[var(--success)]">
              In
            </span>
          )}
        </div>
      </div>

      {/* Route & Time */}
      <div className="mt-2.5">
        <p className="text-[15px] font-bold leading-snug tracking-tight text-[var(--ink)]">
          {from} <span className="text-[var(--accent)]">→</span> {to}
        </p>

        <p className="mt-1.5 text-xs text-[var(--ink-muted)]">
          {formatDay(ride.depart_at)} ·{" "}
          <span className="font-semibold text-[var(--ink)]">{formatTime(ride.depart_at)}</span>
          {!isInactive && isList && (
            <span className="ml-1.5 text-[var(--ink-muted)]">({relativeFromNow(ride.depart_at)})</span>
          )}
        </p>

        {!isInactive && !isList && (
          <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">{relativeFromNow(ride.depart_at)}</p>
        )}

        {/* Concise highlights: keep narrow 2-col phone cards uncluttered; show full metadata on wider screens & list view */}
        {(ride.trip_code || cabFit.needsSuv || routeEstimate || (ride.creator_completed_rides > 0 && ride.creator_no_shows === 0)) && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {ride.trip_code && (
              <span className="inline-flex items-center rounded-md bg-[var(--ink)] px-2 py-0.5 text-[10px] font-bold tracking-wide text-white">
                {formatTripCode(ride.trip_code)}
              </span>
            )}
            {cabFit.needsSuv && (
              <span className="inline-flex items-center rounded-md bg-[var(--warning-soft)] px-2 py-0.5 text-[10px] font-bold text-[var(--warning)]">
                SUV · {ride.total_bags} bags
              </span>
            )}
            {routeEstimate && (
              <span
                className={`${
                  isList ? "inline-flex" : "hidden sm:inline-flex"
                } items-center rounded-md bg-[var(--surface-muted)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink-muted)]`}
              >
                {routeEstimate.distanceKm.toFixed(1)} km · {formatDurationMin(routeEstimate.durationMin)}
              </span>
            )}
            {ride.creator_completed_rides > 0 && ride.creator_no_shows === 0 && (
              <span
                className={`${
                  isList ? "inline-flex" : "hidden sm:inline-flex"
                } items-center rounded-md bg-[var(--success-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--success)]`}
              >
                ✓ {ride.creator_completed_rides} trip{ride.creator_completed_rides === 1 ? "" : "s"}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Saved cab plate & model (shown in My Rides upcoming & past history) */}
      {(cabPlate || cabModel) && (
        <div className="mt-2.5 flex items-center gap-1.5 rounded-xl bg-[var(--surface-muted)] px-2.5 py-1.5 text-[11px]">
          <span aria-hidden="true">🚕</span>
          <span className="truncate font-bold tracking-wide text-[var(--ink)]">
            {cabPlate || cabModel}
          </span>
          {cabPlate && cabModel && (
            <span className={`${isList ? "inline" : "hidden sm:inline"} truncate text-[10px] text-[var(--ink-muted)]`}>
              · {cabModel}
            </span>
          )}
        </div>
      )}

      {/* Optional note — clean, quiet, max 2 lines on narrow phone cards */}
      {ride.note && (
        <p className={`mt-2.5 text-xs leading-relaxed text-[var(--ink-muted)] ${isList ? "line-clamp-2" : "line-clamp-2 sm:line-clamp-3"}`}>
          “{ride.note}”
        </p>
      )}

      {/* Footer: estimated share + visual seats (roomy on narrow 2-col phones) */}
      <div className="mt-3 flex items-baseline justify-between gap-1.5 border-t border-[var(--border)]/70 pt-2.5">
        <div className="min-w-0">
          <p
            className={`whitespace-nowrap font-bold tracking-tight text-[var(--ink)] ${
              isList ? "text-[15px] sm:text-base" : "text-sm sm:text-base"
            }`}
          >
            ~{rupees(shareDisplay)}
            <span className="text-[10px] font-medium text-[var(--ink-muted)] sm:text-[11px]">/head</span>
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <div
            className={`${isList ? "flex" : "hidden sm:flex"} items-center gap-1`}
            aria-hidden="true"
          >
            {Array.from({ length: ride.seats_total }).map((_, idx) => (
              <span
                key={idx}
                className={`h-1.5 w-1.5 rounded-full sm:h-2 sm:w-2 ${
                  idx < ride.member_count ? "bg-[var(--accent)]" : "bg-[var(--border)]"
                }`}
              />
            ))}
          </div>
          <span className="whitespace-nowrap text-[11px] font-semibold text-[var(--ink-muted)]">
            {ride.member_count}/{ride.seats_total}
          </span>
        </div>
      </div>
    </motion.button>
  );
}
