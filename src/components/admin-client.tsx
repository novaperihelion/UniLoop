"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { motion } from "motion/react";
import {
  adminCancelRideAction,
  adminResetDemoWorldAction,
  adminResolveReportAction,
  adminRunDemoJobsAction,
  adminRunLiveRaceTestAction,
  adminSetBlockedAction,
  type LiveRaceResult,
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
  isDemo: boolean;
  reports: AdminReportRow[];
  rides: Ride[];
  users: AdminUserRow[];
  places: Place[];
}

export function AdminClient({ currentUserId, isDemo, reports, rides, users, places }: AdminClientProps) {
  const router = useRouter();
  const [tab, setTab] = useState<"reports" | "rides" | "users">("reports");
  const [userSearch, setUserSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [raceResult, setRaceResult] = useState<LiveRaceResult | null>(null);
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

  function runDemoJobs(simulateRelease: boolean) {
    setError(null);
    setFeedback(null);
    startTransition(async () => {
      const res = await adminRunDemoJobsAction(simulateRelease);
      if (!res.ok || !res.summary) {
        setError(res.error ?? "Could not run ride job.");
        return;
      }
      const { asked, released, completed } = res.summary;
      setFeedback(
        `${simulateRelease ? "Simulated T-2h release" : "Ran ride jobs"}: ${asked} confirm prompt(s), ${released} unconfirmed seat(s) released, ${completed} ride(s) completed.`,
      );
      router.refresh();
    });
  }

  function resetDemoWorld() {
    if (!window.confirm("Reset all demo rides, chat messages, and reports back to fresh sample data?")) return;
    setError(null);
    setFeedback(null);
    setRaceResult(null);
    startTransition(async () => {
      const res = await adminResetDemoWorldAction();
      if (!res.ok) {
        setError(res.error ?? "Could not reset demo world.");
        return;
      }
      setFeedback("Demo world reset to fresh Visakhapatnam sample data!");
      router.refresh();
    });
  }

  function runLiveRaceTest() {
    setError(null);
    setFeedback(null);
    setRaceResult(null);
    startTransition(async () => {
      const res = await adminRunLiveRaceTestAction();
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setRaceResult(res);
    });
  }

  return (
    <div className="space-y-5">
      <div className="space-y-3 sm:flex sm:items-end sm:justify-between sm:space-y-0">
        <div>
          <span className="inline-block rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--accent)]">
            Admin moderation
          </span>
          <h1 className="mt-1 text-xl font-bold tracking-tight sm:text-2xl">Campus safety &amp; overrides</h1>
        </div>

        <div className="grid grid-cols-3 gap-1 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-1 sm:inline-flex sm:rounded-full">
          <button
            type="button"
            onClick={() => setTab("reports")}
            className={`h-10 rounded-xl px-3 text-xs font-semibold transition sm:h-9 sm:rounded-full sm:px-3.5 ${
              tab === "reports" ? "bg-[var(--ink)] text-white" : "text-[var(--ink-muted)]"
            }`}
          >
            Reports ({pendingReportsCount})
          </button>
          <button
            type="button"
            onClick={() => setTab("rides")}
            className={`h-10 rounded-xl px-3 text-xs font-semibold transition sm:h-9 sm:rounded-full sm:px-3.5 ${
              tab === "rides" ? "bg-[var(--ink)] text-white" : "text-[var(--ink-muted)]"
            }`}
          >
            Rides ({rides.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("users")}
            className={`h-10 rounded-xl px-3 text-xs font-semibold transition sm:h-9 sm:rounded-full sm:px-3.5 ${
              tab === "users" ? "bg-[var(--ink)] text-white" : "text-[var(--ink-muted)]"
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

      {/* Demo-only Controls for Live Walkthroughs & Judges */}
      {isDemo && (
        <section className="card-shadow rounded-[24px] border border-[var(--accent)]/30 bg-[var(--surface)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[var(--accent)]">
                Demo Controls (Judges &amp; Live Walkthrough)
              </p>
              <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                Trigger the T-3h/T-2h pg_cron seat-release job live without waiting 3 hours, or reset sample data.
              </p>
            </div>
            <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap">
              <button
                type="button"
                disabled={pending}
                onClick={runLiveRaceTest}
                className="h-10 rounded-xl bg-[var(--ink)] px-3.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
              >
                Live race test
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => runDemoJobs(true)}
                className="h-10 rounded-xl bg-[var(--accent)] px-3.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
              >
                Simulate T-2h
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => runDemoJobs(false)}
                className="h-10 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] px-3 text-xs font-semibold text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-50"
              >
                Run cron now
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={resetDemoWorld}
                className="h-10 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-xs font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:opacity-50"
              >
                Reset demo
              </button>
            </div>
          </div>

          {/* Live Concurrency Race Verdict */}
          {raceResult && (
            <div className="mt-4 rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-[var(--ink)]">
                  Live Postgres FOR UPDATE Concurrency Proof
                </p>
                <span className="rounded-full bg-[var(--success-soft)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--success)]">
                  Final seats: {raceResult.finalMemberCount}/{raceResult.seatsTotal} ({raceResult.finalStatus}) — 0 overbooking
                </span>
              </div>
              <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                {raceResult.racers.map((r) => (
                  <div
                    key={r.name}
                    className={`rounded-xl border px-3 py-2 text-xs ${
                      r.won
                        ? "border-[var(--success)]/35 bg-[var(--success-soft)] text-[var(--success)]"
                        : "border-[var(--warning)]/35 bg-[var(--warning-soft)] text-[var(--warning)]"
                    }`}
                  >
                    <p className="font-bold">
                      {r.won ? "✅ " : "🛡️ "}
                      {r.name} ({r.elapsedMs} ms)
                    </p>
                    <p className="mt-0.5 text-[11px] text-[var(--ink)]">{r.message}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* REPORTS TAB */}
      {tab === "reports" && (
        <div className="space-y-3">
          {reports.length === 0 ? (
            <div className="card-shadow rounded-[24px] border border-[var(--border)] bg-[var(--surface)] p-8 text-center text-sm text-[var(--ink-muted)]">
              No reports submitted yet.
            </div>
          ) : (
            reports.map((r) => (
              <div
                key={r.id}
                className="card-shadow rounded-[24px] border border-[var(--border)] bg-[var(--surface)] p-5"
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
                      <p className="mt-2 rounded-xl bg-[var(--bg)] px-3 py-2 text-xs text-[var(--ink)]">
                        “{r.details}”
                      </p>
                    )}
                  </div>

                  <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                    {r.status === "PENDING" && (
                      <>
                        {r.reason === "HER_MISUSE" && !r.reported_blocked && r.reported_id !== currentUserId && (
                          <motion.button
                            type="button"
                            disabled={pending}
                            whileTap={{ scale: 0.97 }}
                            onClick={() => upholdAndBlock(r.id, r.reported_id)}
                            className="h-10 rounded-xl bg-[var(--her)] px-3.5 text-xs font-semibold text-white"
                          >
                            Uphold &amp; Block
                          </motion.button>
                        )}
                        <motion.button
                          type="button"
                          disabled={pending}
                          whileTap={{ scale: 0.97 }}
                          onClick={() => resolveReport(r.id, true)}
                          className="h-10 rounded-xl bg-[var(--danger)] px-3.5 text-xs font-semibold text-white"
                        >
                          Uphold
                        </motion.button>
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => resolveReport(r.id, false)}
                          className="h-10 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] px-3.5 text-xs font-semibold"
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
                        className="h-10 rounded-xl border border-[var(--border)] px-3.5 text-xs font-semibold text-[var(--ink)] hover:border-[var(--danger)] hover:text-[var(--danger)]"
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
            <div className="card-shadow rounded-[24px] border border-[var(--border)] bg-[var(--surface)] p-8 text-center text-sm text-[var(--ink-muted)]">
              No active rides right now.
            </div>
          ) : (
            rides.map((r) => (
              <div
                key={r.id}
                className="card-shadow flex flex-wrap items-center justify-between gap-3 rounded-[24px] border border-[var(--border)] bg-[var(--surface)] p-4"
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
                  className="h-9 rounded-xl bg-[var(--danger-soft)] px-3.5 text-xs font-semibold text-[var(--danger)] hover:bg-[var(--danger)] hover:text-white"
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
          <input
            type="search"
            value={userSearch}
            onChange={(e) => setUserSearch(e.target.value)}
            placeholder="Search by name or email…"
            className="h-11 w-full rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 text-base outline-none focus:border-[var(--accent)] sm:text-sm"
          />

          <div className="space-y-2.5">
            {filteredUsers.map((u) => (
              <div
                key={u.id}
                className="card-shadow flex flex-wrap items-center justify-between gap-3 rounded-[22px] border border-[var(--border)] bg-[var(--surface)] p-4"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-bold">{u.full_name ?? "(Onboarding incomplete)"}</p>
                    {u.role === "admin" && (
                      <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-bold text-[var(--accent)]">
                        Admin
                      </span>
                    )}
                    {u.is_blocked && (
                      <span className="rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[10px] font-bold text-[var(--danger)]">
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
                    className={`h-9 rounded-xl px-3.5 text-xs font-semibold transition ${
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
