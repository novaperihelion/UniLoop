"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { motion } from "motion/react";
import { markAllNotificationsReadAction } from "@/app/alerts/actions";
import { acceptTimeChangeAction, confirmSeatAction } from "@/app/rides/actions";
import { ensureRealtimeAuth } from "@/lib/supabase/client";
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
  const [notifPerm, setNotifPerm] = useState<string>(() => {
    if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
    return Notification.permission;
  });
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const items = [
    ...realtimeItems,
    ...initialNotifications.filter((n) => !realtimeItems.some((r) => r.id === n.id)),
  ].map((n) => (markedAllRead ? { ...n, read_at: n.read_at ?? "read" } : n));

  // Mark unread notifications as read when opening the Alerts screen and sync nav badge.
  useEffect(() => {
    window.dispatchEvent(new Event("uniloop-alerts-read"));
    const hasUnread = initialNotifications.some((n) => !n.read_at);
    if (hasUnread) {
      markAllNotificationsReadAction().then(() => {
        window.dispatchEvent(new Event("uniloop-alerts-read"));
        router.refresh();
      });
    }
  }, [initialNotifications, router]);

  // Listen for new notifications in real time via authenticated Supabase Realtime.
  useEffect(() => {
    let active = true;
    let clientRef: Awaited<ReturnType<typeof ensureRealtimeAuth>> | null = null;
    let channelRef: ReturnType<Awaited<ReturnType<typeof ensureRealtimeAuth>>["channel"]> | null = null;

    ensureRealtimeAuth().then((supabase) => {
      if (!active) return;
      clientRef = supabase;
      channelRef = supabase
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
            if (!active) return;
            const row = payload.new as AppNotification;
            setRealtimeItems((prev) => [row, ...prev.filter((p) => String(p.id) !== String(row.id))]);
          },
        )
        .subscribe();
    });

    return () => {
      active = false;
      if (clientRef && channelRef) clientRef.removeChannel(channelRef);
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
      window.dispatchEvent(new Event("uniloop-alerts-read"));
      router.refresh();
    });
  }

  async function handleEnableBrowserAlerts() {
    if (typeof window === "undefined" || !("Notification" in window)) return;
    const perm = await Notification.requestPermission();
    setNotifPerm(perm);
    if (perm === "granted") {
      try {
        localStorage.setItem("uniloop-browser-alerts", "on");
      } catch {}
      setFeedback("Browser alerts enabled! You'll get notified of confirmations, open seats & chat even in another tab.");
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Alerts</h1>
          <p className="mt-0.5 text-xs text-[var(--ink-muted)] sm:text-sm">
            Confirmations, ride updates, and seat alerts in one place.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {notifPerm === "default" && (
            <button
              type="button"
              onClick={handleEnableBrowserAlerts}
              className="h-10 rounded-full bg-[var(--accent-soft)] px-4 text-xs font-semibold text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white"
            >
              Enable alerts
            </button>
          )}
          {notifPerm === "granted" && (
            <span className="inline-flex h-8 items-center rounded-full bg-[var(--success-soft)] px-3 text-xs font-semibold text-[var(--success)]">
              Alerts on
            </span>
          )}
          {items.some((n) => !n.read_at) && (
            <button
              type="button"
              disabled={pending}
              onClick={handleMarkAllRead}
              className="h-10 rounded-full px-3 text-xs font-semibold text-[var(--accent)] hover:underline"
            >
              Mark all read
            </button>
          )}
        </div>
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
          <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--accent)]">
            Action needed now
          </h2>
          {pendingActions.map((ride) => (
            <div
              key={ride.id}
              className="card-shadow rounded-[24px] border border-[var(--accent)]/40 bg-[var(--surface)] p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <span className="inline-block rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--accent)]">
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
                <div className="flex w-full items-center gap-2 sm:w-auto">
                  {ride.needs_time_accept ? (
                    <motion.button
                      type="button"
                      disabled={pending}
                      whileTap={{ scale: 0.97 }}
                      onClick={() => handleAcceptTime(ride.id)}
                      className="h-11 flex-1 rounded-xl bg-[var(--ink)] px-4 text-xs font-semibold text-white sm:flex-none"
                    >
                      Accept time
                    </motion.button>
                  ) : (
                    <motion.button
                      type="button"
                      disabled={pending}
                      whileTap={{ scale: 0.97 }}
                      onClick={() => handleConfirm(ride.id)}
                      className="h-11 flex-1 rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] sm:flex-none"
                    >
                      Yes, I&apos;m coming
                    </motion.button>
                  )}
                  <Link
                    href={`/?ride=${ride.id}`}
                    className="inline-flex h-11 items-center rounded-xl border border-[var(--border)] px-4 text-xs font-semibold text-[var(--ink)]"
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
        <div className="card-shadow rounded-[28px] border border-[var(--border)] bg-[var(--surface)] px-6 py-12 text-center">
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
              initial={{ opacity: 0.92, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.14, delay: Math.min(idx * 0.015, 0.06) }}
              className={`card-shadow rounded-[22px] border bg-[var(--surface)] p-4 ${
                !n.read_at ? "border-[var(--accent)]/40" : "border-[var(--border)]"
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
                    className="inline-flex h-10 shrink-0 items-center rounded-xl bg-[var(--surface-muted)] px-3.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--border)]"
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
