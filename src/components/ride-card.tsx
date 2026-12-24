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
}: RideCardProps) {
  const from = placesById[ride.from_place]?.short_name ?? ride.from_place;
  const to = placesById[ride.to_place]?.short_name ?? ride.to_place;
  const isFull = ride.status === "FULL" || ride.seats_left <= 0;
  const isInactive = ride.status === "CANCELLED" || ride.status === "COMPLETED";

  const shareDisplay = ride.i_am_member ? ride.share_now : ride.share_if_join;
  const cabFit = cabFitFor(ride.seats_total, ride.total_bags ?? 0);

  return (
    <motion.button
      type="button"
      onClick={() => onSelect(ride)}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24, delay: Math.min(index * 0.04, 0.24), ease: [0.22, 1, 0.36, 1] }}
      whileTap={{ scale: 0.98 }}
      className={`card-shadow group mb-3.5 block w-full break-inside-avoid rounded-[24px] border bg-[var(--surface)] p-4 text-left transition ${
        ride.women_only
          ? "border-[var(--her-border)] hover:border-[var(--her)]"
          : "border-[var(--border)] hover:border-[var(--accent)]/50"
      } ${isInactive ? "opacity-75" : ""}`}
    >
      {/* Top row: status / seat pill */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        {badgeText ? (
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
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
            Full ({ride.seats_total}/{ride.seats_total})
          </span>
        ) : (
          <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent)]">
            {ride.seats_left} seat{ride.seats_left === 1 ? "" : "s"} left
          </span>
        )}

        <div className="flex items-center gap-1">
          {ride.women_only && (
            <span className="rounded-full bg-[var(--her-soft)] px-2 py-0.5 text-[10px] font-bold tracking-wide text-[var(--her)]">
              HER
            </span>
          )}
          {ride.i_am_member && (
            <span className="rounded-full bg-[var(--success-soft)] px-2 py-0.5 text-[10px] font-bold text-[var(--success)]">
              Joined
            </span>
          )}
        </div>
      </div>

      {/* Route */}
      <div className="mt-3">
        <p className="text-[15px] font-bold leading-snug tracking-tight text-[var(--ink)]">
          {from} <span className="text-[var(--accent)]">→</span> {to}
        </p>
        <p className="mt-1 text-xs font-medium text-[var(--ink-muted)]">
          {formatDay(ride.depart_at)} · <span className="font-semibold text-[var(--ink)]">{formatTime(ride.depart_at)}</span>
        </p>
        {!isInactive && (
          <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">{relativeFromNow(ride.depart_at)}</p>
        )}
        <div className="mt-1.5 flex flex-wrap items-center gap-1">
          {ride.trip_code && (
            <span className="inline-flex items-center rounded-lg bg-[var(--ink)] px-2 py-0.5 text-[10px] font-bold tracking-wide text-white">
              {formatTripCode(ride.trip_code)}
            </span>
          )}
          {routeEstimate && (
            <span className="inline-flex items-center gap-1 rounded-lg bg-[var(--surface-muted)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink-muted)]">
              {routeEstimate.distanceKm.toFixed(1)} km · {formatDurationMin(routeEstimate.durationMin)}
            </span>
          )}
          {cabFit.needsSuv && (
            <span className="inline-flex items-center rounded-lg bg-[var(--warning-soft)] px-2 py-0.5 text-[10px] font-bold text-[var(--warning)]">
              🧳 {ride.total_bags} bags · SUV
            </span>
          )}
          {ride.creator_completed_rides > 0 && ride.creator_no_shows === 0 && (
            <span className="inline-flex items-center rounded-lg bg-[var(--success-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--success)]">
              ✓ {ride.creator_completed_rides} trip{ride.creator_completed_rides === 1 ? "" : "s"}
            </span>
          )}
        </div>
      </div>

      {/* Saved cab plate & model (shown in My Rides upcoming & past history!) */}
      {(cabPlate || cabModel) && (
        <div className="mt-2.5 flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] px-2.5 py-1.5 text-[11px]">
          <span aria-hidden="true">🚕</span>
          <span className="truncate font-bold tracking-wide text-[var(--ink)]">
            {cabPlate || cabModel}
          </span>
          {cabPlate && cabModel && (
            <span className="truncate text-[10px] text-[var(--ink-muted)]">· {cabModel}</span>
          )}
        </div>
      )}

      {/* Optional note gives natural masonry height variation */}
      {ride.note && (
        <p className="mt-2.5 line-clamp-3 rounded-xl bg-[var(--bg)] px-2.5 py-2 text-xs leading-relaxed text-[var(--ink-muted)]">
          “{ride.note}”
        </p>
      )}

      {/* Footer: estimated share + seats dots */}
      <div className="mt-3.5 flex items-end justify-between border-t border-[var(--border)]/70 pt-3">
        <div>
          <p className="text-base font-bold tracking-tight text-[var(--ink)]">
            ~{rupees(shareDisplay)}
            <span className="text-[11px] font-medium text-[var(--ink-muted)]">/head</span>
          </p>
          <p className="text-[11px] text-[var(--ink-muted)]">
            {ride.member_count}/{ride.seats_total} going
          </p>
        </div>

        {/* Visual seat dots */}
        <div className="flex items-center gap-1" aria-hidden="true">
          {Array.from({ length: ride.seats_total }).map((_, idx) => (
            <span
              key={idx}
              className={`h-2 w-2 rounded-full ${
                idx < ride.member_count ? "bg-[var(--accent)]" : "bg-[var(--border)]"
              }`}
            />
          ))}
        </div>
      </div>
    </motion.button>
  );
}
