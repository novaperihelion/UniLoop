"use client";

import { motion } from "motion/react";
import { rupees } from "@/lib/fare";
import { formatDurationMin, type RouteEstimate } from "@/lib/routes";
import { formatDay, formatTime, relativeFromNow } from "@/lib/time";
import type { Place, Ride } from "@/lib/types";

interface RideCardProps {
  ride: Ride;
  placesById: Record<string, Place>;
  index: number;
  onSelect: (ride: Ride) => void;
  routeEstimate?: RouteEstimate;
  badgeText?: string;
  badgeTone?: "warning" | "accent" | "success";
}

export function RideCard({
  ride,
  placesById,
  index,
  onSelect,
  routeEstimate,
  badgeText,
  badgeTone = "accent",
}: RideCardProps) {
  const from = placesById[ride.from_place]?.short_name ?? ride.from_place;
  const to = placesById[ride.to_place]?.short_name ?? ride.to_place;
  const isFull = ride.status === "FULL" || ride.seats_left <= 0;
  const isInactive = ride.status === "CANCELLED" || ride.status === "COMPLETED";

  const shareDisplay = ride.i_am_member ? ride.share_now : ride.share_if_join;

  return (
    <motion.button
      type="button"
      onClick={() => onSelect(ride)}
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        duration: 0.45,
        delay: Math.min(index * 0.045, 0.28),
        ease: [0.2, 0.8, 0.2, 1],
      }}
      whileHover={{ y: -2, transition: { duration: 0.15, ease: [0.2, 0.8, 0.2, 1] } }}
      whileTap={{ scale: 0.98, transition: { duration: 0.12, ease: [0.2, 0.8, 0.2, 1] } }}
      className={`surface-card group mb-3.5 block w-full break-inside-avoid p-4 text-left transition-colors duration-150 ${
        ride.women_only
          ? "border-[var(--her-border)] hover:border-[var(--her)]"
          : "hover:border-[var(--accent)]/50"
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
                  : "bg-[var(--accent-soft)] text-[var(--accent-text)]"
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
          <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent-text)]">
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
          {from} <span className="text-[var(--accent-text)]">→</span> {to}
        </p>
        <p className="mt-1 text-xs font-medium text-[var(--ink-muted)]">
          {formatDay(ride.depart_at)} ·{" "}
          <span className="font-semibold text-[var(--ink)]">{formatTime(ride.depart_at)}</span>
        </p>
        {!isInactive && (
          <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">{relativeFromNow(ride.depart_at)}</p>
        )}
        {routeEstimate && (
          <p className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-[var(--surface-muted)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--ink-muted)]">
            <span>{routeEstimate.distanceKm.toFixed(1)} km</span>
            <span>·</span>
            <span>{formatDurationMin(routeEstimate.durationMin)}</span>
          </p>
        )}
      </div>

      {/* Optional note */}
      {ride.note && (
        <p className="mt-2.5 line-clamp-3 rounded-2xl bg-[var(--surface-muted)] px-3 py-2 text-xs leading-relaxed text-[var(--ink-muted)]">
          “{ride.note}”
        </p>
      )}

      {/* Footer: estimated share + seat dots */}
      <div className="mt-3.5 flex items-end justify-between border-t border-[var(--border)] pt-3">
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
              className={`h-2 w-2 rounded-full transition-colors ${
                idx < ride.member_count ? "bg-[var(--accent)]" : "bg-[var(--border)]"
              }`}
            />
          ))}
        </div>
      </div>
    </motion.button>
  );
}
