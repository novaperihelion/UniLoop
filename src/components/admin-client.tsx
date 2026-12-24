"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  adminCancelRideAction,
  adminResolveReportAction,
  adminSetBlockedAction,
} from "@/app/admin/actions";
import { rupees } from "@/lib/fare";
import { formatWhen, relativeFromNow } from "@/lib/time";
import type { Place, ReportReason, Ride } from "@/lib/types";

export interface AdminReportRow {
  id: number;
  ride_id: string;
  reason: ReportReason;
  details: string | null;
  status: "PENDING" | "UPHELD" | "DISMISSED";
  created_at: string;
  reporter_id: string;
  reporter_name: string | null;
  reported_id: string;
  reported_name: string | null;
  reported_blocked: boolean;
  reported_no_shows: number;
  from_place: string;
  to_place: string;
  depart_at: string;
}

export interface AdminUserRow {
  id: string;
  full_name: string | null;
  email: string;
  role: string;
  is_blocked: boolean;
  no_show_count: number;
  reports_against: number;
  created_at: string;
}

interface AdminClientProps {
  currentUserId: string;
  reports: AdminReportRow[];
  rides: Ride[];
  users: AdminUserRow[];
  places: Place[];
}

export function AdminClient({ currentUserId, reports, rides, users, places }: AdminClientProps) {
  const router = useRouter();
  const [tab, setTab] = useState<"reports" | "rides" | "users">("reports");
  const [userSearch, setUserSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const placesById = useMemo(
    () => Object.fromEntries(places.map((p) => [p.id, p.short_name])),
    [places],
  );

  const pendingReportsCount = reports.filter((r) => r.status === "PENDING").length;

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        (u.full_name ?? "").toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q),
    );
  }, [users, userSearch]);

  function resolveReport(reportId: number, uphold: boolean) {
    setError(null);
    setFeedback(null);
    startTransition(async () => {
      const res = await adminResolveReportAction(reportId, uphold, "");
      if (!res.ok) {
        setError(res.error ?? "Action failed.");
        return;
      }
      setFeedback(uphold ? "Report upheld." : "Report dismissed.");
      router.refresh();
    });
  }

  function upholdAndBlock(reportId: number, userId: string) {
    setError(null);
    setFeedback(null);
    startTransition(async () => {
      const r1 = await adminResolveReportAction(reportId, true, "Blocked for HER Mode misuse");
      if (!r1.ok) {
        setError(r1.error ?? "Could not resolve report.");
        return;
      }
      const r2 = await adminSetBlockedAction(userId, true);
      if (!r2.ok) {
        setError(r2.error ?? "Report upheld, but could not block user.");
        return;
      }
      setFeedback("Report upheld and user blocked immediately (removed from all upcoming rides).");
      router.refresh();
    });
  }

  function removeRide(rideId: string) {
    const reason = window.prompt("Reason for removing this ride? (Shown to ride members)", "Duplicate or spam listing");
    if (reason === null) return;
    setError(null);
    setFeedback(null);
    startTransition(async () => {
      const res = await adminCancelRideAction(rideId, reason);
      if (!res.ok) {
        setError(res.error ?? "Could not remove ride.");
        return;
      }
      setFeedback("Ride removed and members notified.");
      router.refresh();
    });
  }

  function toggleBlock(userId: string, currentlyBlocked: boolean) {
    setError(null);
    setFeedback(null);
    startTransition(async () => {
      const res = await adminSetBlockedAction(userId, !currentlyBlocked);
      if (!res.ok) {
        setError(res.error ?? "Could not update user.");
        return;
      }
      setFeedback(!currentlyBlocked ? "User blocked and removed from upcoming rides." : "User unblocked.");
      router.refresh();
    });
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <span className="inline-block rounded-full bg-[var(--accent-soft)] px-3 py-0.5 text-[11px] font-bold text-[var(--accent-text)]">
            Admin moderation
          </span>
          <h1 className="mt-1 text-2xl font-bold tracking-tight">Campus safety &amp; overrides</h1>
        </div>

        <div className="glass-panel inline-flex rounded-full p-1">
          <button
            type="button"
            onClick={() => setTab("reports")}
            className={`btn-fluid px-3.5 py-1.5 text-xs font-semibold ${
              tab === "reports"
                ? "bg-[var(--accent)] text-[var(--accent-ink)]"
                : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
            }`}
          >
            Reports ({pendingReportsCount})
          </button>
          <button
            type="button"
            onClick={() => setTab("rides")}
            className={`btn-fluid px-3.5 py-1.5 text-xs font-semibold ${
              tab === "rides"
                ? "bg-[var(--accent)] text-[var(--accent-ink)]"
                : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
            }`}
          >
            Rides ({rides.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("users")}
            className={`btn-fluid px-3.5 py-1.5 text-xs font-semibold ${
              tab === "users"
                ? "bg-[var(--accent)] text-[var(--accent-ink)]"
                : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
            }`}
          >
            Users ({users.length})
          </button>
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

      {/* REPORTS TAB */}
      {tab === "reports" && (
        <div className="space-y-3">
          {reports.length === 0 ? (
            <div className="surface-card p-8 text-center text-sm text-[var(--ink-muted)]">
              No reports submitted yet.
            </div>
          ) : (
            reports.map((r) => (
              <div
                key={r.id}
                className="surface-card p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          r.status === "PENDING"
                            ? "bg-[var(--warning-soft)] text-[var(--warning)]"
                            : r.status === "UPHELD"
                              ? "bg-[var(--danger-soft)] text-[var(--danger)]"
                              : "bg-[var(--surface-muted)] text-[var(--ink-muted)]"
                        }`}
                      >
                        {r.status}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          r.reason === "HER_MISUSE"
                            ? "bg-[var(--her-soft)] font-bold text-[var(--her)]"
                            : "bg-[var(--surface-muted)]"
                        }`}
                      >
                        {r.reason === "HER_MISUSE" ? "HER MISUSE" : r.reason.replace("_", " ")}
                      </span>
                      <span className="text-xs text-[var(--ink-muted)]">{relativeFromNow(r.created_at)}</span>
                    </div>

                    <p className="text-sm font-bold">
                      {r.reported_name ?? "User"}{" "}
                      <span className="font-normal text-[var(--ink-muted)]">reported by</span>{" "}
                      {r.reporter_name ?? "Student"}
                    </p>
                    <p className="text-xs text-[var(--ink-muted)]">
                      Ride: {placesById[r.from_place] ?? r.from_place} → {placesById[r.to_place] ?? r.to_place} ·{" "}
                      {formatWhen(r.depart_at)} · Past no-shows: {r.reported_no_shows}
                    </p>
                    {r.details && (
                      <p className="mt-2 rounded-2xl bg-[var(--surface-muted)] px-3 py-2 text-xs text-[var(--ink)]">
                        “{r.details}”
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {r.status === "PENDING" && (
                      <>
                        {r.reason === "HER_MISUSE" && !r.reported_blocked && r.reported_id !== currentUserId && (
                          <button
                            type="button"
                            disabled={pending}
                            onClick={() => upholdAndBlock(r.id, r.reported_id)}
                            className="btn-fluid h-9 bg-[var(--her)] px-3.5 text-xs font-semibold text-white"
                          >
                            Uphold &amp; Block
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => resolveReport(r.id, true)}
                          className="btn-fluid h-9 bg-[var(--danger)] px-3.5 text-xs font-semibold text-white"
                        >
                          Uphold
                        </button>
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => resolveReport(r.id, false)}
                          className="btn-fluid h-9 border border-[var(--border)] bg-[var(--surface-muted)] px-3.5 text-xs font-semibold"
                        >
                          Dismiss
                        </button>
                      </>
                    )}
                    {r.reported_id !== currentUserId && (
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => toggleBlock(r.reported_id, r.reported_blocked)}
                        className="btn-fluid h-9 border border-[var(--border)] px-3.5 text-xs font-semibold text-[var(--ink)] hover:border-[var(--danger)] hover:text-[var(--danger)]"
                      >
                        {r.reported_blocked ? "Unblock user" : "Block user"}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* ACTIVE RIDES TAB */}
      {tab === "rides" && (
        <div className="space-y-3">
          {rides.length === 0 ? (
            <div className="surface-card p-8 text-center text-sm text-[var(--ink-muted)]">
              No active rides right now.
            </div>
          ) : (
            rides.map((r) => (
              <div
                key={r.id}
                className="surface-card flex flex-wrap items-center justify-between gap-3 p-4"
              >
                <div>
                  <p className="text-sm font-bold">
                    {placesById[r.from_place] ?? r.from_place} → {placesById[r.to_place] ?? r.to_place}
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                    {formatWhen(r.depart_at)} · {r.member_count}/{r.seats_total} seats · {rupees(r.est_fare)} · Owner:{" "}
                    {r.creator_name ?? "Student"}
                  </p>
                  {r.note && <p className="mt-1 text-xs text-[var(--ink-muted)]">“{r.note}”</p>}
                </div>

                <button
                  type="button"
                  disabled={pending}
                  onClick={() => removeRide(r.id)}
                  className="btn-fluid h-9 bg-[var(--danger-soft)] px-4 text-xs font-semibold text-[var(--danger)] hover:bg-[var(--danger)] hover:text-white"
                >
                  Remove ride
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {/* USERS TAB */}
      {tab === "users" && (
        <div className="space-y-3">
          <div className="input-glow">
            <input
              type="search"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Search by name or email…"
              className="h-11 px-4 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)] outline-none"
            />
          </div>

          <div className="space-y-2.5">
            {filteredUsers.map((u) => (
              <div
                key={u.id}
                className="surface-card flex flex-wrap items-center justify-between gap-3 p-4"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-bold">{u.full_name ?? "(Onboarding incomplete)"}</p>
                    {u.role === "admin" && (
                      <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[10px] font-bold text-[var(--accent-text)]">
                        Admin
                      </span>
                    )}
                    {u.is_blocked && (
                      <span className="rounded-full bg-[var(--danger-soft)] px-2.5 py-0.5 text-[10px] font-bold text-[var(--danger)]">
                        Blocked
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                    {u.email} · {u.no_show_count} no-show{u.no_show_count === 1 ? "" : "s"} · {u.reports_against} report
                    {u.reports_against === 1 ? "" : "s"}
                  </p>
                </div>

                {u.id !== currentUserId && (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => toggleBlock(u.id, u.is_blocked)}
                    className={`btn-fluid h-9 px-4 text-xs font-semibold ${
                      u.is_blocked
                        ? "border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--ink)]"
                        : "bg-[var(--danger-soft)] text-[var(--danger)] hover:bg-[var(--danger)] hover:text-white"
                    }`}
                  >
                    {u.is_blocked ? "Unblock" : "Block"}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
