"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { motion } from "motion/react";
import { markAllNotificationsReadAction } from "@/app/alerts/actions";
import { acceptTimeChangeAction, confirmSeatAction } from "@/app/rides/actions";
import { getSupabase } from "@/lib/supabase/client";
import { formatWhen, relativeFromNow } from "@/lib/time";
import type { AppNotification, MyRide } from "@/lib/types";

interface AlertsClientProps {
  userId: string;
  initialNotifications: AppNotification[];
  pendingActions: MyRide[];
}

export function AlertsClient({
  userId,
  initialNotifications,
  pendingActions,
}: AlertsClientProps) {
  const router = useRouter();
  const [realtimeItems, setRealtimeItems] = useState<AppNotification[]>([]);
  const [markedAllRead, setMarkedAllRead] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const items = [
    ...realtimeItems,
    ...initialNotifications.filter((n) => !realtimeItems.some((r) => r.id === n.id)),
  ].map((n) => (markedAllRead ? { ...n, read_at: n.read_at ?? "read" } : n));

  // Mark unread notifications as read when opening the Alerts screen.
  useEffect(() => {
    const hasUnread = initialNotifications.some((n) => !n.read_at);
    if (hasUnread) {
      markAllNotificationsReadAction();
    }
  }, [initialNotifications]);

  // Listen for new notifications in real time.
  useEffect(() => {
    const supabase = getSupabase();
    const channel = supabase
      .channel(`alerts-feed-${userId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          const row = payload.new as AppNotification;
          setRealtimeItems((prev) => [row, ...prev.filter((p) => p.id !== row.id)]);
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId]);

  function handleConfirm(rideId: string) {
    setError(null);
    setFeedback(null);
    startTransition(async () => {
      const res = await confirmSeatAction(rideId);
      if (!res.ok) {
        setError(res.error ?? "Could not confirm seat.");
        return;
      }
      setFeedback("Seat confirmed! See you at pickup.");
      router.refresh();
    });
  }

  function handleAcceptTime(rideId: string) {
    setError(null);
    setFeedback(null);
    startTransition(async () => {
      const res = await acceptTimeChangeAction(rideId);
      if (!res.ok) {
        setError(res.error ?? "Could not accept time change.");
        return;
      }
      setFeedback("New departure time accepted.");
      router.refresh();
    });
  }

  function handleMarkAllRead() {
    startTransition(async () => {
      await markAllNotificationsReadAction();
      setMarkedAllRead(true);
      router.refresh();
    });
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Alerts</h1>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">
            Confirmations, ride updates, and seat alerts in one place.
          </p>
        </div>

        {items.some((n) => !n.read_at) && (
          <button
            type="button"
            disabled={pending}
            onClick={handleMarkAllRead}
            className="btn-fluid px-3 py-1.5 text-xs font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-soft)]"
          >
            Mark all read
          </button>
        )}
      </div>

      {feedback && (
        <div className="rounded-2xl bg-[var(--success-soft)] px-4 py-3 text-xs font-semibold text-[var(--success)]">
          {feedback}
        </div>
      )}
      {error && (
        <div role="alert" className="rounded-2xl bg-[var(--danger-soft)] px-4 py-3 text-xs font-semibold text-[var(--danger)]">
          {error}
        </div>
      )}

      {/* Action-needed cards (T-3h confirmation or time-change re-accept) */}
      {pendingActions.length > 0 && (
        <section aria-label="Action required" className="space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--accent-text)]">
            Action needed now
          </h2>
          {pendingActions.map((ride) => (
            <div
              key={ride.id}
              className="surface-card border-[var(--accent)]/40 p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <span className="inline-block rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--accent-text)]">
                    {ride.needs_time_accept ? "Time changed" : "Confirm seat"}
                  </span>
                  <p className="mt-2 text-sm font-bold">
                    {ride.from_place} → {ride.to_place} · {formatWhen(ride.depart_at)}
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                    {ride.needs_time_accept
                      ? "The ride owner changed the departure time. Accept to keep your seat."
                      : "Departure is within 3 hours. Confirm now or your seat releases 2 hours before."}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {ride.needs_time_accept ? (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => handleAcceptTime(ride.id)}
                      className="btn-fluid btn-primary h-10 px-4 text-xs font-semibold"
                    >
                      Accept time
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => handleConfirm(ride.id)}
                      className="btn-fluid btn-primary h-10 px-4 text-xs font-semibold"
                    >
                      Yes, I&apos;m coming
                    </button>
                  )}
                  <Link
                    href={`/?ride=${ride.id}`}
                    className="btn-fluid inline-flex h-10 items-center border border-[var(--border)] bg-[var(--surface-muted)] px-3.5 text-xs font-semibold text-[var(--ink)]"
                  >
                    Details
                  </Link>
                </div>
              </div>
            </div>
          ))}
        </section>
      )}

      {/* Notification list */}
      {items.length === 0 ? (
        <div className="surface-card px-6 py-12 text-center">
          <p className="text-base font-bold">All caught up</p>
          <p className="mt-1.5 text-sm text-[var(--ink-muted)]">
            You&apos;ll see alerts here when someone joins your ride, a time changes, or it&apos;s time to confirm.
          </p>
        </div>
      ) : (
        <ul className="space-y-2.5">
          {items.map((n, idx) => (
            <motion.li
              key={n.id}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                duration: 0.4,
                delay: Math.min(idx * 0.04, 0.24),
                ease: [0.2, 0.8, 0.2, 1],
              }}
              className={`surface-card p-4 ${
                !n.read_at ? "border-[var(--accent)]/45" : ""
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    {!n.read_at && <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--accent)]" />}
                    <p className="text-sm font-bold text-[var(--ink)]">{n.title}</p>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)]">{n.body}</p>
                  <p className="mt-2 text-[11px] text-[var(--ink-muted)]">{relativeFromNow(n.created_at)}</p>
                </div>

                {n.ride_id && (
                  <Link
                    href={`/?ride=${n.ride_id}`}
                    className="btn-fluid shrink-0 bg-[var(--surface-muted)] px-3.5 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-hover)]"
                  >
                    View
                  </Link>
                )}
              </div>
            </motion.li>
          ))}
        </ul>
      )}
    </div>
  );
}
