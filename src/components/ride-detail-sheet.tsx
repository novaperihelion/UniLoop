"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import {
  acceptTimeChangeAction,
  cancelRideAction,
  confirmFareReceivedAction,
  confirmSeatAction,
  getRideMembersAction,
  getRideMessagesAction,
  getRidePrivateDetailsAction,
  joinRideAction,
  joinWaitlistAction,
  leaveRideAction,
  leaveWaitlistAction,
  markAtPickupAction,
  markFarePaidAction,
  updateMyBagsAction,
  updateRideCabAndUpiAction,
  updateRideFareAction,
  updateRideTimeAction,
} from "@/app/rides/actions";
import { BottomSheet } from "@/components/bottom-sheet";
import { ExternalRideLinksBar } from "@/components/external-ride-links";
import { RideChat } from "@/components/ride-chat";
import { buildUpiLink } from "@/lib/corridor";
import { rupees, shareFor } from "@/lib/fare";
import { BAG_OPTIONS, cabFitFor, formatTripCode } from "@/lib/luggage";
import { formatDurationMin, type RouteEstimate } from "@/lib/routes";
import { formatWhen, istDate, istTime, minutesUntil, relativeFromNow } from "@/lib/time";
import type { MyRide, Place, Ride, RideMember, RideMessage, RidePrivateDetails } from "@/lib/types";

interface RideDetailSheetProps {
  ride: Ride | MyRide | null;
  currentUserId: string;
  placesById: Record<string, Place>;
  routeEstimate?: RouteEstimate;
  onClose: () => void;
  onReportMember?: (rideId: string, member: RideMember) => void;
}

export function RideDetailSheet({
  ride,
  currentUserId,
  placesById,
  routeEstimate,
  onClose,
  onReportMember,
}: RideDetailSheetProps) {
  if (!ride) {
    return (
      <BottomSheet open={false} onClose={onClose} title="">
        <div />
      </BottomSheet>
    );
  }

  return (
    <RideDetailBody
      key={ride.id}
      ride={ride}
      currentUserId={currentUserId}
      placesById={placesById}
      routeEstimate={routeEstimate}
      onClose={onClose}
      onReportMember={onReportMember}
    />
  );
}

function RideDetailBody({
  ride,
  currentUserId,
  placesById,
  routeEstimate,
  onClose,
  onReportMember,
}: Omit<RideDetailSheetProps, "ride"> & { ride: Ride | MyRide }) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<"details" | "chat">("details");
  const [members, setMembers] = useState<RideMember[] | null>(null);
  const [messages, setMessages] = useState<RideMessage[] | null>(null);
  const [messageCount, setMessageCount] = useState<number>(0);
  const [privateDetails, setPrivateDetails] = useState<RidePrivateDetails>(() => ({
    cab_plate: "cab_plate" in ride ? ride.cab_plate : null,
    cab_model: "cab_model" in ride ? ride.cab_model : null,
    payer_upi: "payer_upi" in ride ? ride.payer_upi : null,
  }));
  const [editingCab, setEditingCab] = useState(false);
  const [cabPlateInput, setCabPlateInput] = useState(() => ("cab_plate" in ride && ride.cab_plate ? ride.cab_plate : ""));
  const [cabModelInput, setCabModelInput] = useState(() => ("cab_model" in ride && ride.cab_model ? ride.cab_model : ""));
  const [payerUpiInput, setPayerUpiInput] = useState(() => ("payer_upi" in ride && ride.payer_upi ? ride.payer_upi : ""));
  const [cabSaved, setCabSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [justJoined, setJustJoined] = useState(false);
  const [joinBags, setJoinBags] = useState(1);
  const [waitlisted, setWaitlisted] = useState<boolean>(() => Boolean(ride.i_am_waitlisted));
  const [copied, setCopied] = useState(false);
  const [splitCopied, setSplitCopied] = useState(false);
  const [editingTime, setEditingTime] = useState(false);
  const [newDate, setNewDate] = useState(() => istDate(ride.depart_at));
  const [newTime, setNewTime] = useState(() => istTime(ride.depart_at));
  const [editingFare, setEditingFare] = useState(false);
  const [newFare, setNewFare] = useState<number>(() => ride.est_fare);
  const [fareSaved, setFareSaved] = useState(false);
  const [pending, startTransition] = useTransition();

  const isMember = Boolean(ride.i_am_member || justJoined);
  const isCreator = ride.creator_id === currentUserId;
  const isActive = ride.status === "OPEN" || ride.status === "FULL";
  const minsLeft = minutesUntil(ride.depart_at);
  const loadingMembers = isMember && members === null;

  // Derived flags if this is a MyRide or from members list
  const myMemberRow = members?.find((m) => m.user_id === currentUserId);
  const needsTimeAccept =
    ("needs_time_accept" in ride && ride.needs_time_accept) ||
    (myMemberRow ? !myMemberRow.accepted_current_time : false);
  const needsConfirm =
    ("needs_confirm" in ride && ride.needs_confirm) ||
    Boolean(isActive && minsLeft > 0 && minsLeft <= 180 && myMemberRow && !myMemberRow.confirmed);

  useEffect(() => {
    if (!ride.i_am_member) return;
    let active = true;
    Promise.all([
      getRideMembersAction(ride.id),
      getRideMessagesAction(ride.id),
      getRidePrivateDetailsAction(ride.id),
    ]).then(([mRes, msgRes, privRes]) => {
      if (!active) return;
      setMembers(mRes.ok && mRes.data ? mRes.data : []);
      const list = msgRes.ok && msgRes.data ? msgRes.data : [];
      setMessages(list);
      setMessageCount(list.length);
      if (privRes.ok && privRes.data) {
        setPrivateDetails(privRes.data);
        setCabPlateInput(privRes.data.cab_plate ?? "");
        setCabModelInput(privRes.data.cab_model ?? "");
        setPayerUpiInput(privRes.data.payer_upi ?? "");
      }
    });
    return () => {
      active = false;
    };
  }, [ride.id, ride.i_am_member]);

  const fromName = placesById[ride.from_place]?.name ?? ride.from_place;
  const toName = placesById[ride.to_place]?.name ?? ride.to_place;
  const fromShort = placesById[ride.from_place]?.short_name ?? ride.from_place;
  const toShort = placesById[ride.to_place]?.short_name ?? ride.to_place;
  const displayMembersCount = justJoined && !ride.i_am_member ? ride.member_count + 1 : ride.member_count;
  const canReportNoShow = isMember && minsLeft <= 15;
  const canCheckInPickup = isMember && isActive && minsLeft <= 45 && minsLeft >= -60;
  const iAmAtPickup = Boolean(myMemberRow?.at_pickup_at);
  const totalBagsNow = members
    ? members.reduce((acc, m) => acc + (m.bags ?? 0), 0)
    : (ride.total_bags ?? 0);
  const cabFit = cabFitFor(ride.seats_total, totalBagsNow);

  function handleJoin() {
    if (!ride) return;
    setError(null);
    startTransition(async () => {
      const res = await joinRideAction(ride.id, joinBags);
      if (!res.ok) {
        setError(res.error ?? "Could not join ride.");
        return;
      }
      setJustJoined(true);
      const [mRes, msgRes, privRes] = await Promise.all([
        getRideMembersAction(ride.id),
        getRideMessagesAction(ride.id),
        getRidePrivateDetailsAction(ride.id),
      ]);
      if (mRes.ok && mRes.data) setMembers(mRes.data);
      if (msgRes.ok && msgRes.data) {
        setMessages(msgRes.data);
        setMessageCount(msgRes.data.length);
      }
      if (privRes.ok && privRes.data) setPrivateDetails(privRes.data);
      router.refresh();
    });
  }

  function handleUpdateMyBags(nextBags: number) {
    setError(null);
    startTransition(async () => {
      const res = await updateMyBagsAction(ride.id, nextBags);
      if (!res.ok) {
        setError(res.error ?? "Could not update luggage.");
        return;
      }
      const mRes = await getRideMembersAction(ride.id);
      if (mRes.ok && mRes.data) setMembers(mRes.data);
      router.refresh();
    });
  }

  function handleSaveCabAndUpi(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setCabSaved(false);
    startTransition(async () => {
      const res = await updateRideCabAndUpiAction({
        rideId: ride.id,
        cabPlate: cabPlateInput,
        cabModel: cabModelInput,
        payerUpi: payerUpiInput,
      });
      if (!res.ok) {
        setError(res.error ?? "Could not save cab details.");
        return;
      }
      setPrivateDetails({
        cab_plate: cabPlateInput.trim().toUpperCase() || null,
        cab_model: cabModelInput.trim() || null,
        payer_upi: payerUpiInput.trim().toLowerCase() || null,
      });
      setEditingCab(false);
      setCabSaved(true);
      router.refresh();
    });
  }

  function handleShareSafetyCard() {
    const riderNames = (members ?? []).map((m) => m.full_name).join(", ") || (ride.creator_name ?? "Verified GITAM students");
    const lines = [
      `🛡️ UniLoop Live Safety Card${ride.women_only ? " (HER Women-Only Ride)" : ""}`,
      `Route: ${fromName} → ${toName}`,
      `Departure: ${formatWhen(ride.depart_at)} (IST)`,
      privateDetails.cab_plate
        ? `Cab Vehicle #: ${privateDetails.cab_plate}${privateDetails.cab_model ? ` (${privateDetails.cab_model})` : ""}`
        : `Cab Vehicle #: Pending (will update when driver arrives)`,
      ride.trip_code ? `Flight / Train: ${ride.trip_code}` : null,
      routeEstimate ? `Est. travel time: ~${formatDurationMin(routeEstimate.durationMin)}` : null,
      `Verified College Co-Riders: ${riderNames}`,
    ].filter(Boolean);
    window.open(`https://wa.me/?text=${encodeURIComponent(lines.join("\n"))}`, "_blank", "noopener,noreferrer");
  }

  function handleMarkFarePaid() {
    setError(null);
    startTransition(async () => {
      const res = await markFarePaidAction(ride.id);
      if (!res.ok) {
        setError(res.error ?? "Could not mark payment.");
        return;
      }
      const mRes = await getRideMembersAction(ride.id);
      if (mRes.ok && mRes.data) setMembers(mRes.data);
      router.refresh();
    });
  }

  function handleConfirmFareReceived(memberId: string) {
    setError(null);
    startTransition(async () => {
      const res = await confirmFareReceivedAction(ride.id, memberId);
      if (!res.ok) {
        setError(res.error ?? "Could not confirm payment.");
        return;
      }
      const mRes = await getRideMembersAction(ride.id);
      if (mRes.ok && mRes.data) setMembers(mRes.data);
      router.refresh();
    });
  }

  function handleMarkAtPickup() {
    setError(null);
    startTransition(async () => {
      const res = await markAtPickupAction(ride.id);
      if (!res.ok) {
        setError(res.error ?? "Could not check in.");
        return;
      }
      const mRes = await getRideMembersAction(ride.id);
      if (mRes.ok && mRes.data) setMembers(mRes.data);
      router.refresh();
    });
  }

  function handleLeave() {
    if (!ride) return;
    setError(null);
    startTransition(async () => {
      const res = await leaveRideAction(ride.id);
      if (!res.ok) {
        setError(res.error ?? "Could not leave ride.");
        return;
      }
      router.refresh();
      onClose();
    });
  }

  function handleCancel() {
    if (!ride) return;
    if (!window.confirm("Cancel this ride for everyone?")) return;
    setError(null);
    startTransition(async () => {
      const res = await cancelRideAction(ride.id);
      if (!res.ok) {
        setError(res.error ?? "Could not cancel ride.");
        return;
      }
      router.refresh();
      onClose();
    });
  }

  function handleConfirmSeat() {
    if (!ride) return;
    setError(null);
    startTransition(async () => {
      const res = await confirmSeatAction(ride.id);
      if (!res.ok) {
        setError(res.error ?? "Could not confirm seat.");
        return;
      }
      const mRes = await getRideMembersAction(ride.id);
      if (mRes.ok && mRes.data) setMembers(mRes.data);
      router.refresh();
    });
  }

  function handleAcceptTime() {
    if (!ride) return;
    setError(null);
    startTransition(async () => {
      const res = await acceptTimeChangeAction(ride.id);
      if (!res.ok) {
        setError(res.error ?? "Could not accept time change.");
        return;
      }
      const mRes = await getRideMembersAction(ride.id);
      if (mRes.ok && mRes.data) setMembers(mRes.data);
      router.refresh();
    });
  }

  function handleUpdateTime(e: React.FormEvent) {
    e.preventDefault();
    if (!ride) return;
    setError(null);
    startTransition(async () => {
      const res = await updateRideTimeAction(ride.id, newDate, newTime);
      if (!res.ok) {
        setError(res.error ?? "Could not update time.");
        return;
      }
      setEditingTime(false);
      const mRes = await getRideMembersAction(ride.id);
      if (mRes.ok && mRes.data) setMembers(mRes.data);
      router.refresh();
    });
  }

  function handleUpdateFare(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFareSaved(false);
    startTransition(async () => {
      const res = await updateRideFareAction(ride.id, Number(newFare));
      if (!res.ok) {
        setError(res.error ?? "Could not update fare.");
        return;
      }
      setEditingFare(false);
      setFareSaved(true);
      router.refresh();
    });
  }

  async function handleCopyLink() {
    if (!ride) return;
    const url = `${window.location.origin}/?ride=${ride.id}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  function handleShareWhatsApp() {
    if (!ride) return;
    const url = `${window.location.origin}/?ride=${ride.id}`;
    const seatsMsg =
      ride.seats_left > 0
        ? `${ride.seats_left} seat${ride.seats_left === 1 ? "" : "s"} left (~${rupees(ride.share_if_join)}/head)`
        : `currently full (join waitlist)`;
    const text = [
      `🚕 Cab pool on UniLoop${ride.women_only ? " (HER Women-Only)" : ""}`,
      `${fromShort} → ${toShort}`,
      `🕒 ${formatWhen(ride.depart_at)} (IST)`,
      `💺 ${seatsMsg}`,
      `Join here: ${url}`,
    ].join("\n");
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
  }

  async function handleCopySplit() {
    if (!ride) return;
    const perPerson = shareFor(ride.est_fare, displayMembersCount);
    const summary = `UniLoop Cab Split · ${fromShort} → ${toShort} (${formatWhen(ride.depart_at)}) · Total ${rupees(ride.est_fare)} ÷ ${displayMembersCount} = ~${rupees(perPerson)}/person`;
    try {
      await navigator.clipboard.writeText(summary);
      setSplitCopied(true);
      setTimeout(() => setSplitCopied(false), 2200);
    } catch {
      setSplitCopied(false);
    }
  }

  function handleToggleWaitlist() {
    if (!ride) return;
    setError(null);
    startTransition(async () => {
      const res = waitlisted
        ? await leaveWaitlistAction(ride.id)
        : await joinWaitlistAction(ride.id);
      if (!res.ok) {
        setError(res.error ?? "Could not update waitlist.");
        return;
      }
      setWaitlisted((w) => !w);
      router.refresh();
    });
  }

  return (
    <BottomSheet
      open={Boolean(ride)}
      onClose={onClose}
      title={`${fromShort} → ${toShort}`}
      subtitle={`${formatWhen(ride.depart_at)} (${relativeFromNow(ride.depart_at)})`}
    >
      <div className="space-y-5">
        {/* Member segmented tabs: Details vs Group Chat */}
        {isMember && (
          <div className="grid grid-cols-2 rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-1">
            <button
              type="button"
              onClick={() => setActiveTab("details")}
              className={`h-9 rounded-xl text-xs font-semibold transition ${
                activeTab === "details" ? "bg-[var(--ink)] text-white" : "text-[var(--ink-muted)]"
              }`}
            >
              Ride details
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("chat")}
              className={`flex h-9 items-center justify-center gap-1.5 rounded-xl text-xs font-semibold transition ${
                activeTab === "chat" ? "bg-[var(--ink)] text-white" : "text-[var(--ink-muted)]"
              }`}
            >
              <span>Group chat</span>
              {messageCount > 0 && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                    activeTab === "chat"
                      ? "bg-white/20 text-white"
                      : "bg-[var(--accent-soft)] text-[var(--accent)]"
                  }`}
                >
                  {messageCount}
                </span>
              )}
            </button>
          </div>
        )}

        {isMember && activeTab === "chat" ? (
          messages === null || members === null ? (
            <div className="space-y-2.5">
              <div className="h-36 animate-pulse rounded-2xl bg-[var(--surface-muted)]" />
              <div className="h-11 animate-pulse rounded-2xl bg-[var(--surface-muted)]" />
            </div>
          ) : (
            <RideChat
              rideId={ride.id}
              currentUserId={currentUserId}
              members={members}
              initialMessages={messages}
              disabled={ride.status === "CANCELLED"}
              onMessageCountChange={setMessageCount}
            />
          )
        ) : (
          <>
        {/* HER Mode (Women-only) badge */}
        {ride.women_only && (
          <div className="flex items-center gap-2.5 rounded-2xl border border-[var(--her-border)] bg-[var(--her-soft)] px-4 py-3 text-[var(--her)]">
            <span className="rounded-full bg-[var(--her)] px-2 py-0.5 text-[10px] font-bold tracking-wider text-white">
              HER
            </span>
            <p className="text-xs font-semibold">
              Women-only ride — only female students can view and join this cab pool.
            </p>
          </div>
        )}

        {/* Join success banner with spring animation */}
        <AnimatePresence>
          {justJoined && (
            <motion.div
              initial={{ opacity: 0, scale: 0.92 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
              className="flex items-center gap-3 rounded-2xl bg-[var(--success-soft)] px-4 py-3 text-[var(--success)]"
            >
              <motion.span
                initial={{ scale: 0.4, rotate: -20 }}
                animate={{ scale: 1, rotate: 0 }}
                transition={{ type: "spring", stiffness: 420, damping: 20 }}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--success)] text-sm font-bold text-white"
              >
                ✓
              </motion.span>
              <div>
                <p className="text-sm font-bold">You&apos;re in!</p>
                <p className="text-xs">Co-rider phone numbers are unlocked below.</p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Action-needed banners (Time changed / Confirm seat) */}
        {isMember && isActive && needsTimeAccept && (
          <div className="rounded-2xl border border-[var(--warning)]/30 bg-[var(--warning-soft)] p-4">
            <p className="text-sm font-bold text-[var(--warning)]">Departure time changed</p>
            <p className="mt-1 text-xs text-[var(--ink)]">
              The owner moved this ride to <strong>{formatWhen(ride.depart_at)}</strong>. Please accept the new time or leave the ride.
            </p>
            <div className="mt-3 flex gap-2">
              <motion.button
                type="button"
                disabled={pending}
                whileTap={{ scale: 0.98 }}
                onClick={handleAcceptTime}
                className="h-10 flex-1 rounded-xl bg-[var(--ink)] text-xs font-semibold text-white"
              >
                Accept new time
              </motion.button>
              <button
                type="button"
                disabled={pending}
                onClick={handleLeave}
                className="h-10 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-semibold"
              >
                Leave
              </button>
            </div>
          </div>
        )}

        {isMember && isActive && !needsTimeAccept && needsConfirm && (
          <div className="rounded-2xl border border-[var(--accent)]/30 bg-[var(--accent-soft)] p-4">
            <p className="text-sm font-bold text-[var(--accent)]">Confirm your seat</p>
            <p className="mt-1 text-xs text-[var(--ink)]">
              Departure is within 3 hours. Confirm now or your seat will be automatically released 2 hours before departure.
            </p>
            <motion.button
              type="button"
              disabled={pending}
              whileTap={{ scale: 0.98 }}
              onClick={handleConfirmSeat}
              className="mt-3 h-10 w-full rounded-xl bg-[var(--accent)] text-xs font-semibold text-white hover:bg-[var(--accent-hover)]"
            >
              Yes, I&apos;m still coming
            </motion.button>
          </div>
        )}

        {/* Final 45-min Pickup Gate Check-In banner */}
        {canCheckInPickup && (
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--success)]/35 bg-[var(--success-soft)] px-4 py-3">
            <div>
              <p className="text-xs font-bold text-[var(--success)]">
                {iAmAtPickup ? "You checked in at the pickup gate ✓" : "Heading out now?"}
              </p>
              <p className="text-[11px] text-[var(--ink-muted)]">
                {iAmAtPickup
                  ? "Co-riders can see you're ready for boarding."
                  : "Let co-riders know you're at the gate in 1 tap."}
              </p>
            </div>
            {!iAmAtPickup && (
              <motion.button
                type="button"
                disabled={pending}
                whileTap={{ scale: 0.96 }}
                onClick={handleMarkAtPickup}
                className="shrink-0 rounded-xl bg-[var(--success)] px-3.5 py-2 text-xs font-semibold text-white"
              >
                I&apos;m at gate ✓
              </motion.button>
            )}
          </div>
        )}

        {/* Route & Fare summary */}
        <div className="rounded-2xl bg-[var(--bg)] p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="space-y-1 text-xs text-[var(--ink-muted)]">
              <p>
                <span className="font-semibold text-[var(--ink)]">From:</span> {fromName}
              </p>
              <p>
                <span className="font-semibold text-[var(--ink)]">To:</span> {toName}
              </p>
            </div>
            {ride.trip_code && (
              <span className="rounded-full bg-[var(--ink)] px-2.5 py-1 text-[11px] font-bold tracking-wide text-white">
                {formatTripCode(ride.trip_code)}
              </span>
            )}
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2 border-t border-[var(--border)] pt-3 text-center">
            <div>
              <p className="text-[11px] text-[var(--ink-muted)]">Total cab</p>
              <p className="text-sm font-bold">{rupees(ride.est_fare)}</p>
            </div>
            <div>
              <p className="text-[11px] text-[var(--ink-muted)]">Seats</p>
              <p className="text-sm font-bold">
                {displayMembersCount} / {ride.seats_total}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[var(--ink-muted)]">Your share</p>
              <p className="text-sm font-bold text-[var(--accent)]">
                ~{rupees(isMember ? shareFor(ride.est_fare, displayMembersCount) : ride.share_if_join)}
              </p>
            </div>
          </div>

          {/* Live Boot-Space / Luggage Fit Meter */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3 text-[11px]">
            <span className="text-[var(--ink-muted)]">
              🧳 Luggage: <strong className="text-[var(--ink)]">{totalBagsNow} large bag{totalBagsNow === 1 ? "" : "s"}</strong>
            </span>
            <span
              className={`rounded-full px-2.5 py-0.5 font-bold ${
                cabFit.needsSuv
                  ? "bg-[var(--warning-soft)] text-[var(--warning)]"
                  : "bg-[var(--success-soft)] text-[var(--success)]"
              }`}
            >
              {cabFit.label}
            </span>
          </div>

          {/* Member 1-tap bag count adjustment */}
          {isMember && isActive && myMemberRow && (
            <div className="mt-2.5 flex items-center justify-between gap-2">
              <span className="text-[11px] text-[var(--ink-muted)]">Your bags:</span>
              <div className="flex gap-1">
                {BAG_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={pending}
                    onClick={() => handleUpdateMyBags(opt.value)}
                    className={`rounded-lg px-2 py-1 text-[10px] font-bold transition ${
                      myMemberRow.bags === opt.value
                        ? "bg-[var(--ink)] text-white"
                        : "bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                    }`}
                  >
                    {opt.short}
                  </button>
                ))}
              </div>
            </div>
          )}

          {routeEstimate && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3 text-[11px] text-[var(--ink-muted)]">
              <span>
                <strong className="text-[var(--ink)]">{routeEstimate.distanceKm.toFixed(1)} km</strong> ·{" "}
                <strong className="text-[var(--ink)]">{formatDurationMin(routeEstimate.durationMin)}</strong> in live traffic
              </span>
              <span>Est. ~{rupees(routeEstimate.suggestedFare)} · Google Maps</span>
            </div>
          )}
        </div>

        {/* Pre-filled Uber / Rapido / Google Maps deep-link buttons */}
        <ExternalRideLinksBar
          fromPlace={ride.from_place}
          toPlace={ride.to_place}
          fromObj={placesById[ride.from_place]}
          toObj={placesById[ride.to_place]}
          estimate={routeEstimate}
        />

        {fareSaved && (
          <div className="rounded-2xl bg-[var(--success-soft)] px-4 py-3 text-xs font-semibold text-[var(--success)]">
            Fare updated! Co-riders have been notified of the new split.
          </div>
        )}

        {cabSaved && (
          <div className="rounded-2xl bg-[var(--success-soft)] px-4 py-3 text-xs font-semibold text-[var(--success)]">
            Cab details &amp; UPI saved (also stored permanently in My Rides history).
          </div>
        )}

        {/* Member-only Cab Details, Family Safety Card & 1-Tap UPI Split */}
        {isMember && ride.status !== "CANCELLED" && (
          <div className="space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                Cab Details, Safety Card &amp; UPI Split
              </p>
              {isCreator && !editingCab && (
                <button
                  type="button"
                  onClick={() => setEditingCab(true)}
                  className="text-xs font-semibold text-[var(--accent)] hover:underline"
                >
                  {privateDetails.cab_plate || privateDetails.payer_upi ? "Edit cab / UPI" : "+ Add cab plate & UPI"}
                </button>
              )}
            </div>

            {editingCab && isCreator ? (
              <form onSubmit={handleSaveCabAndUpi} className="space-y-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    maxLength={20}
                    value={cabPlateInput}
                    onChange={(e) => setCabPlateInput(e.target.value.toUpperCase())}
                    placeholder="Plate: AP 31 TV 4821"
                    className="h-10 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-xs font-semibold uppercase outline-none focus:border-[var(--accent)]"
                  />
                  <input
                    type="text"
                    maxLength={60}
                    value={cabModelInput}
                    onChange={(e) => setCabModelInput(e.target.value)}
                    placeholder="Car: White Swift Dzire"
                    className="h-10 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-xs outline-none focus:border-[var(--accent)]"
                  />
                </div>
                <input
                  type="text"
                  maxLength={80}
                  value={payerUpiInput}
                  onChange={(e) => setPayerUpiInput(e.target.value)}
                  placeholder="Your UPI ID for co-rider split (e.g. name@okaxis)"
                  className="h-10 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-xs outline-none focus:border-[var(--accent)]"
                />
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={pending}
                    className="h-9 flex-1 rounded-xl bg-[var(--ink)] text-xs font-semibold text-white"
                  >
                    {pending ? "Saving…" : "Save to ride & history"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingCab(false)}
                    className="h-9 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-xs font-semibold"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-2.5">
                {privateDetails.cab_plate || privateDetails.cab_model ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--bg)] px-3 py-2.5 text-xs">
                    <div>
                      <span className="font-bold tracking-wide text-[var(--ink)]">
                        🚕 {privateDetails.cab_plate ?? "Cab logged"}
                      </span>
                      {privateDetails.cab_model && (
                        <span className="ml-1.5 text-[var(--ink-muted)]">· {privateDetails.cab_model}</span>
                      )}
                    </div>
                    <span className="rounded-full bg-[var(--success-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--success)]">
                      Saved in history
                    </span>
                  </div>
                ) : (
                  <p className="text-xs text-[var(--ink-muted)]">
                    {isCreator
                      ? "Once you book the cab, log its vehicle plate & your UPI ID so co-riders can share a Safety Card and settle in 1 tap."
                      : "Waiting for the ride owner to log the booked cab number plate & UPI ID."}
                  </p>
                )}

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleShareSafetyCard}
                    className="flex h-10 flex-1 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] px-3 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]"
                  >
                    🛡️ Share Safety Card to Family
                  </button>

                  {!isCreator && privateDetails.payer_upi && (
                    <a
                      href={buildUpiLink({
                        upiId: privateDetails.payer_upi,
                        payeeName: ride.creator_name ?? "UniLoop Rider",
                        amount: shareFor(ride.est_fare, displayMembersCount),
                        note: `UniLoop ${fromShort} to ${toShort}`,
                      })}
                      className="flex h-10 flex-1 items-center justify-center rounded-xl bg-[var(--accent)] px-3 text-xs font-semibold text-white transition hover:bg-[var(--accent-hover)]"
                    >
                      Pay {rupees(shareFor(ride.est_fare, displayMembersCount))} via UPI
                    </a>
                  )}
                </div>

                {/* Co-rider payment settlement button */}
                {!isCreator && myMemberRow && (
                  <div className="flex items-center justify-between gap-2 rounded-xl bg-[var(--bg)] px-3 py-2 text-xs">
                    <span className="text-[var(--ink-muted)]">
                      {myMemberRow.paid_confirmed_at
                        ? "Your split is settled & confirmed ✓"
                        : myMemberRow.paid_at
                          ? "Marked paid — waiting for owner confirmation"
                          : `Your share: ~${rupees(shareFor(ride.est_fare, displayMembersCount))}`}
                    </span>
                    {!myMemberRow.paid_at && !myMemberRow.paid_confirmed_at && (
                      <button
                        type="button"
                        disabled={pending}
                        onClick={handleMarkFarePaid}
                        className="shrink-0 rounded-lg bg-[var(--ink)] px-2.5 py-1 text-[11px] font-semibold text-white"
                      >
                        I paid ✓
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Note */}
        {ride.note && (
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">Note from creator</p>
            <p className="mt-1 text-sm text-[var(--ink)]">{ride.note}</p>
          </div>
        )}

        {/* Co-riders section (phone numbers only if member) */}
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold">Co-riders ({displayMembersCount})</h3>
            <div className="flex items-center gap-2">
              {isMember && (
                <button
                  type="button"
                  onClick={handleCopySplit}
                  className="rounded-lg bg-[var(--surface-muted)] px-2.5 py-1 text-[11px] font-semibold text-[var(--ink)] hover:bg-[var(--border)]"
                >
                  {splitCopied ? "Split copied!" : "Copy UPI split"}
                </button>
              )}
              {isActive && (
                <button
                  type="button"
                  onClick={handleShareWhatsApp}
                  className="rounded-lg bg-[var(--success-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--success)] hover:opacity-90"
                >
                  WhatsApp invite
                </button>
              )}
              <button
                type="button"
                onClick={handleCopyLink}
                className="text-xs font-semibold text-[var(--accent)] hover:underline"
              >
                {copied ? "Copied!" : "Copy link"}
              </button>
            </div>
          </div>

          {!isMember ? (
            <div className="mt-2 rounded-2xl border border-dashed border-[var(--border)] bg-[var(--bg)] p-4 text-center">
              <p className="text-xs font-medium text-[var(--ink-muted)]">
                Posted by <strong className="text-[var(--ink)]">{ride.creator_name ?? "Student"}</strong>. Join this ride to unlock co-rider phone numbers and the ride group chat.
              </p>
            </div>
          ) : loadingMembers ? (
            <div className="mt-2 space-y-2">
              <div className="h-14 animate-pulse rounded-2xl bg-[var(--surface-muted)]" />
              <div className="h-14 animate-pulse rounded-2xl bg-[var(--surface-muted)]" />
            </div>
          ) : (
            <ul className="mt-2 space-y-2">
              {(members ?? []).map((m) => (
                <li
                  key={m.user_id}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-sm font-semibold">
                        {m.full_name}
                        {m.user_id === currentUserId ? " (you)" : ""}
                      </span>
                      {m.is_creator && (
                        <span className="rounded-full bg-[var(--surface-muted)] px-2 py-0.5 text-[10px] font-bold text-[var(--ink-muted)]">
                          Owner
                        </span>
                      )}
                      {m.confirmed && (
                        <span className="rounded-full bg-[var(--success-soft)] px-2 py-0.5 text-[10px] font-bold text-[var(--success)]">
                          Confirmed
                        </span>
                      )}
                      {m.at_pickup_at && (
                        <span className="rounded-full bg-[var(--success)] px-2 py-0.5 text-[10px] font-bold text-white">
                          At gate ✓
                        </span>
                      )}
                      {m.completed_rides > 0 && m.no_show_count === 0 && (
                        <span className="rounded-full bg-[var(--surface-muted)] px-2 py-0.5 text-[10px] font-semibold text-[var(--ink-muted)]">
                          {m.completed_rides} trip{m.completed_rides === 1 ? "" : "s"} · 0 no-shows
                        </span>
                      )}
                      <span className="rounded-full bg-[var(--bg)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink-muted)]">
                        🧳 {m.bags}
                      </span>
                      {!m.is_creator && m.paid_confirmed_at && (
                        <span className="rounded-full bg-[var(--success-soft)] px-2 py-0.5 text-[10px] font-bold text-[var(--success)]">
                          Paid ✓
                        </span>
                      )}
                      {!m.is_creator && m.paid_at && !m.paid_confirmed_at && (
                        <span className="rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[10px] font-bold text-[var(--warning)]">
                          Marked paid
                        </span>
                      )}
                      {m.no_show_count > 0 && (
                        <span className="rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[10px] font-bold text-[var(--warning)]">
                          {m.no_show_count} no-show
                        </span>
                      )}
                    </div>
                    <a
                      href={`tel:+91${m.phone}`}
                      className="mt-0.5 inline-block text-xs font-semibold text-[var(--accent)] hover:underline"
                    >
                      +91 {m.phone}
                    </a>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                    {isCreator && m.user_id !== currentUserId && !m.paid_confirmed_at && (
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => handleConfirmFareReceived(m.user_id)}
                        className="rounded-xl bg-[var(--success-soft)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--success)] hover:bg-[var(--success)] hover:text-white"
                      >
                        Confirm paid ✓
                      </button>
                    )}
                    {m.user_id !== currentUserId && (
                      <a
                        href={`https://wa.me/91${m.phone}`}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-xl bg-[var(--surface-muted)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--ink)] hover:bg-[var(--border)]"
                      >
                        WhatsApp
                      </a>
                    )}
                    {m.user_id !== currentUserId && onReportMember && (
                      <button
                        type="button"
                        onClick={() => onReportMember(ride.id, m)}
                        title={canReportNoShow ? "Report member" : "Report issue (no-show unlocks near departure)"}
                        className="rounded-xl border border-[var(--border)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--ink-muted)] hover:border-[var(--danger)] hover:text-[var(--danger)]"
                      >
                        Report
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Owner: Change time inline form */}
        {isCreator && isActive && editingTime && (
          <form onSubmit={handleUpdateTime} className="space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-4">
            <p className="text-xs font-semibold text-[var(--ink)]">
              Change departure time (other members will be notified to re-accept)
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="date"
                required
                value={newDate}
                onChange={(e) => setNewDate(e.target.value)}
                className="h-11 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-sm"
              />
              <input
                type="time"
                required
                value={newTime}
                onChange={(e) => setNewTime(e.target.value)}
                className="h-11 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-sm"
              />
            </div>
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={pending}
                className="h-10 flex-1 rounded-xl bg-[var(--ink)] text-xs font-semibold text-white"
              >
                {pending ? "Updating…" : "Save new time"}
              </button>
              <button
                type="button"
                onClick={() => setEditingTime(false)}
                className="h-10 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-semibold"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {/* Owner: Update fare inline form */}
        {isCreator && isActive && editingFare && (
          <form onSubmit={handleUpdateFare} className="space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[var(--ink)]">
                Update estimated cab fare (₹)
              </p>
              {routeEstimate && (
                <button
                  type="button"
                  onClick={() => setNewFare(routeEstimate.suggestedFare)}
                  className="text-[11px] font-semibold text-[var(--accent)] hover:underline"
                >
                  Use Google Maps est. ({rupees(routeEstimate.suggestedFare)})
                </button>
              )}
            </div>
            <p className="text-[11px] text-[var(--ink-muted)]">
              Checked Uber or Rapido? Update the whole-cab fare so everyone&apos;s per-head split stays accurate (~{rupees(shareFor(newFare || 0, displayMembersCount))}/person now).
            </p>
            <input
              type="number"
              min={50}
              max={10000}
              step={10}
              required
              value={newFare}
              onChange={(e) => setNewFare(Number(e.target.value))}
              className="h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-sm font-semibold"
            />
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={pending}
                className="h-10 flex-1 rounded-xl bg-[var(--ink)] text-xs font-semibold text-white"
              >
                {pending ? "Saving…" : "Save fare"}
              </button>
              <button
                type="button"
                onClick={() => setEditingFare(false)}
                className="h-10 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-semibold"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {error && (
          <div role="alert" className="rounded-2xl bg-[var(--danger-soft)] px-4 py-3 text-xs font-medium text-[var(--danger)]">
            {error}
          </div>
        )}

        {/* Primary CTA footer */}
        {isActive && (
          <div className="space-y-2.5 pt-1">
            {!isMember ? (
              ride.status === "FULL" || ride.seats_left <= 0 ? (
                <div className="space-y-2">
                  <motion.button
                    type="button"
                    disabled={pending}
                    whileTap={{ scale: 0.98 }}
                    onClick={handleToggleWaitlist}
                    className={`flex h-12 w-full items-center justify-center rounded-2xl text-sm font-semibold transition disabled:opacity-50 ${
                      waitlisted
                        ? "border border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "bg-[var(--ink)] text-white hover:opacity-90"
                    }`}
                  >
                    {pending
                      ? "Updating waitlist…"
                      : waitlisted
                        ? "On waitlist ✓ — Tap to leave"
                        : "Ride full — Notify me if a seat opens"}
                  </motion.button>
                  <p className="text-center text-[11px] text-[var(--ink-muted)]">
                    Unconfirmed seats are released automatically 2 hours before departure
                    {ride.waitlist_count > 0 ? ` · ${ride.waitlist_count} waiting` : ""}.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 rounded-2xl bg-[var(--bg)] px-3.5 py-2.5">
                    <span className="text-xs font-semibold text-[var(--ink-muted)]">Your luggage:</span>
                    <div className="flex gap-1.5">
                      {BAG_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setJoinBags(opt.value)}
                          className={`rounded-xl px-2.5 py-1 text-[11px] font-bold transition ${
                            joinBags === opt.value
                              ? "bg-[var(--ink)] text-white"
                              : "border border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)]"
                          }`}
                        >
                          {opt.short}
                        </button>
                      ))}
                    </div>
                  </div>
                  <motion.button
                    type="button"
                    disabled={pending}
                    whileTap={{ scale: 0.98 }}
                    onClick={handleJoin}
                    className="flex h-12 w-full items-center justify-center rounded-2xl bg-[var(--accent)] text-sm font-semibold text-white transition hover:bg-[var(--accent-hover)] disabled:opacity-50"
                  >
                    {pending ? "Joining…" : `Join ride (~${rupees(ride.share_if_join)}/head)`}
                  </motion.button>
                </div>
              )
            ) : (
              <div className="space-y-2">
                {isCreator && !editingTime && !editingFare && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => setEditingTime(true)}
                      className="h-11 rounded-2xl border border-[var(--border)] bg-[var(--surface-muted)] text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]"
                    >
                      Change time
                    </button>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => {
                        setNewFare(ride.est_fare);
                        setEditingFare(true);
                      }}
                      className="h-11 rounded-2xl border border-[var(--border)] bg-[var(--surface-muted)] text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]"
                    >
                      Update fare
                    </button>
                  </div>
                )}

                <div className="flex gap-2">
                  <motion.button
                    type="button"
                    disabled={pending}
                    whileTap={{ scale: 0.98 }}
                    onClick={handleLeave}
                    className="h-11 flex-1 rounded-2xl border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--danger)] hover:text-[var(--danger)]"
                  >
                    {pending
                      ? "Leaving…"
                      : isCreator && displayMembersCount > 1
                        ? "Leave (hand over ownership)"
                        : isCreator
                          ? "Leave & cancel ride"
                          : "Leave ride"}
                  </motion.button>

                  {isCreator && displayMembersCount > 1 && (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={handleCancel}
                      className="h-11 rounded-2xl bg-[var(--danger-soft)] px-4 text-xs font-semibold text-[var(--danger)]"
                    >
                      Cancel all
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
          </>
        )}
      </div>
    </BottomSheet>
  );
}
