"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import {
  acceptTimeChangeAction,
  cancelRideAction,
  completeRideAction,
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
import { ensureRealtimeAuth } from "@/lib/supabase/client";
import { formatDay, formatTime, formatWhen, istDate, istTime, minutesUntil, relativeFromNow } from "@/lib/time";
import {
  buildRideIcs,
  buildSafetyWhatsAppUrl,
  readEmergencyContact,
  subscribeEmergencyContact,
} from "@/lib/travel-utils";
import type { MyRide, Place, Ride, RideMember, RideMessage, RidePrivateDetails } from "@/lib/types";

interface RideDetailSheetProps {
  ride: Ride | MyRide | null;
  currentUserId: string;
  placesById: Record<string, Place>;
  routeEstimate?: RouteEstimate;
  onClose: () => void;
  onReportMember?: (rideId: string, member: RideMember) => void;
  onRideRemoved?: (rideId: string) => void;
}

export function RideDetailSheet({
  ride,
  currentUserId,
  placesById,
  routeEstimate,
  onClose,
  onReportMember,
  onRideRemoved,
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
      onRideRemoved={onRideRemoved}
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
  onRideRemoved,
}: Omit<RideDetailSheetProps, "ride"> & { ride: Ride | MyRide }) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<"overview" | "cab" | "chat">("overview");
  const [showLivePrices, setShowLivePrices] = useState(false);
  const [members, setMembers] = useState<RideMember[] | null>(null);
  const [messages, setMessages] = useState<RideMessage[] | null>(null);
  const [chatDraft, setChatDraft] = useState("");
  const membersRef = useRef<RideMember[]>([]);
  const editingCabRef = useRef(false);
  const [privateDetails, setPrivateDetails] = useState<RidePrivateDetails>(() => ({
    cab_plate: "cab_plate" in ride ? ride.cab_plate : null,
    cab_model: "cab_model" in ride ? ride.cab_model : null,
    payer_upi: "payer_upi" in ride ? ride.payer_upi : null,
    payer_upi_number: null,
    payer_upi_qr: null,
  }));
  const [privateDetailsLoaded, setPrivateDetailsLoaded] = useState(false);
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
  const [calendarSaved, setCalendarSaved] = useState(false);
  const [splitCopied, setSplitCopied] = useState(false);
  const [upiIdCopied, setUpiIdCopied] = useState(false);
  const [upiNumberCopied, setUpiNumberCopied] = useState(false);
  const [qrExpanded, setQrExpanded] = useState(false);
  const emergencyContact = useSyncExternalStore(
    subscribeEmergencyContact,
    readEmergencyContact,
    () => null,
  );
  const [editingTime, setEditingTime] = useState(false);
  const [newDate, setNewDate] = useState(() => istDate(ride.depart_at));
  const [newTime, setNewTime] = useState(() => istTime(ride.depart_at));
  const [editingFare, setEditingFare] = useState(false);
  const [newFare, setNewFare] = useState<number>(() => ride.est_fare);
  const [fareSaved, setFareSaved] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const actionBusy = busyAction !== null;

  const isMember = Boolean(ride.i_am_member || justJoined);
  const isCreator = ride.creator_id === currentUserId;
  const isActive = ride.status === "OPEN" || ride.status === "FULL";
  const minsLeft = minutesUntil(ride.depart_at);
  const loadingMembers = isMember && members === null;
  const messageCount = messages?.length ?? 0;

  useEffect(() => {
    membersRef.current = members ?? [];
  }, [members]);

  useEffect(() => {
    editingCabRef.current = editingCab;
  }, [editingCab]);

  const myMemberRow = members?.find((m) => m.user_id === currentUserId);
  const needsTimeAccept =
    ("needs_time_accept" in ride && ride.needs_time_accept) ||
    (myMemberRow ? !myMemberRow.accepted_current_time : false);
  const needsConfirm =
    ("needs_confirm" in ride && ride.needs_confirm) ||
    Boolean(isActive && minsLeft > 0 && minsLeft <= 180 && myMemberRow && !myMemberRow.confirmed);

  const mergeMessages = useCallback((incoming: RideMessage[]) => {
    setMessages((prev) => {
      const byId = new Map<string, RideMessage>();
      for (const m of prev ?? []) byId.set(String(m.id), m);
      for (const m of incoming) byId.set(String(m.id), m);
      return Array.from(byId.values()).sort(
        (a, b) =>
          new Date(a.created_at).getTime() - new Date(b.created_at).getTime() ||
          Number(a.id) - Number(b.id),
      );
    });
  }, []);

  const appendMessage = useCallback(
    (msg: RideMessage) => mergeMessages([msg]),
    [mergeMessages],
  );

  const syncMemberData = useCallback(async () => {
    const [mRes, msgRes, privRes] = await Promise.all([
      getRideMembersAction(ride.id),
      getRideMessagesAction(ride.id),
      getRidePrivateDetailsAction(ride.id),
    ]);
    if (mRes.ok && mRes.data) setMembers(mRes.data);
    if (msgRes.ok && msgRes.data) mergeMessages(msgRes.data);
    if (privRes.ok && privRes.data) {
      setPrivateDetails(privRes.data);
      setPrivateDetailsLoaded(true);
      if (!editingCabRef.current) {
        setCabPlateInput(privRes.data.cab_plate ?? "");
        setCabModelInput(privRes.data.cab_model ?? "");
        setPayerUpiInput(privRes.data.payer_upi ?? "");
      }
    }
  }, [ride.id, mergeMessages]);

  // Initial load + automatic re-fetch whenever member count, bags, status, or timing updates
  useEffect(() => {
    if (!isMember) return;
    let active = true;
    Promise.all([
      getRideMembersAction(ride.id),
      getRideMessagesAction(ride.id),
      getRidePrivateDetailsAction(ride.id),
    ]).then(([mRes, msgRes, privRes]) => {
      if (!active) return;
      if (mRes.ok && mRes.data) setMembers(mRes.data);
      if (msgRes.ok && msgRes.data) mergeMessages(msgRes.data);
      if (privRes.ok && privRes.data) {
        setPrivateDetails(privRes.data);
        setPrivateDetailsLoaded(true);
        if (!editingCabRef.current) {
          setCabPlateInput(privRes.data.cab_plate ?? "");
          setCabModelInput(privRes.data.cab_model ?? "");
          setPayerUpiInput(privRes.data.payer_upi ?? "");
        }
      }
    });
    return () => {
      active = false;
    };
  }, [isMember, ride.id, ride.member_count, ride.status, ride.time_version, ride.total_bags, mergeMessages]);

  // Live authenticated Realtime subscription for messages & ride updates + mobile fallback sync
  useEffect(() => {
    if (!isMember) return;
    let active = true;
    let channelRef: ReturnType<Awaited<ReturnType<typeof ensureRealtimeAuth>>["channel"]> | null = null;
    let clientRef: Awaited<ReturnType<typeof ensureRealtimeAuth>> | null = null;

    ensureRealtimeAuth().then((supabase) => {
      if (!active) return;
      clientRef = supabase;
      channelRef = supabase
        .channel(`ride-live-${ride.id}`)
        .on(
          "postgres_changes",
          {
            event: "INSERT",
            schema: "public",
            table: "ride_messages",
            filter: `ride_id=eq.${ride.id}`,
          },
          (payload) => {
            if (!active) return;
            const raw = payload.new as {
              id: number | string;
              ride_id: string;
              user_id: string;
              body: string;
              created_at: string;
            };
            const sender = membersRef.current.find((m) => m.user_id === raw.user_id);
            if (sender) {
              appendMessage({
                id: Number(raw.id),
                ride_id: raw.ride_id,
                user_id: raw.user_id,
                sender_name: sender.full_name,
                body: raw.body,
                created_at: raw.created_at,
              });
            } else {
              // Newly joined co-rider sent a message: refresh both messages & members
              syncMemberData();
            }
          },
        )
        .on(
          "postgres_changes",
          {
            event: "UPDATE",
            schema: "public",
            table: "rides",
            filter: `id=eq.${ride.id}`,
          },
          () => {
            if (!active) return;
            syncMemberData();
            router.refresh();
          },
        )
        .subscribe();
    });

    // Lightweight visible-only sync so flaky mobile networks never miss a join or chat message
    const pollMs = activeTab === "chat" ? 3000 : 6000;
    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      if (activeTab === "chat") {
        getRideMessagesAction(ride.id).then((res) => {
          if (active && res.ok && res.data) mergeMessages(res.data);
        });
      } else {
        syncMemberData();
      }
    }, pollMs);

    const onVisible = () => {
      if (document.visibilityState === "visible") {
        syncMemberData();
      }
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      active = false;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      if (clientRef && channelRef) {
        clientRef.removeChannel(channelRef);
      }
    };
  }, [isMember, ride.id, activeTab, appendMessage, mergeMessages, syncMemberData, router]);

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
  const perHeadNow = shareFor(ride.est_fare, displayMembersCount);
  const pendingConfirmPayments = isCreator
    ? (members ?? []).filter((m) => !m.is_creator && m.paid_at && !m.paid_confirmed_at).length
    : 0;

  function handleJoin() {
    setError(null);
    setBusyAction("join");
    startTransition(async () => {
      try {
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
        if (msgRes.ok && msgRes.data) setMessages(msgRes.data);
        if (privRes.ok && privRes.data) {
          setPrivateDetails(privRes.data);
          setPrivateDetailsLoaded(true);
        }
        router.refresh();
      } finally {
        setBusyAction(null);
      }
    });
  }

  function handleUpdateMyBags(nextBags: number) {
    setError(null);
    setBusyAction("bags");
    startTransition(async () => {
      try {
        const res = await updateMyBagsAction(ride.id, nextBags);
        if (!res.ok) {
          setError(res.error ?? "Could not update luggage.");
          return;
        }
        const mRes = await getRideMembersAction(ride.id);
        if (mRes.ok && mRes.data) setMembers(mRes.data);
        router.refresh();
      } finally {
        setBusyAction(null);
      }
    });
  }

  function handleSaveCabAndUpi(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setCabSaved(false);
    setBusyAction("cab");
    startTransition(async () => {
      try {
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
        const privRes = await getRidePrivateDetailsAction(ride.id);
        if (privRes.ok && privRes.data) {
          setPrivateDetails(privRes.data);
          setPrivateDetailsLoaded(true);
          setCabPlateInput(privRes.data.cab_plate ?? "");
          setCabModelInput(privRes.data.cab_model ?? "");
          setPayerUpiInput(privRes.data.payer_upi ?? "");
        } else {
          setPrivateDetails((prev) => ({
            ...prev,
            cab_plate: cabPlateInput.trim().toUpperCase() || null,
            cab_model: cabModelInput.trim() || null,
            payer_upi: payerUpiInput.trim().toLowerCase() || prev.payer_upi,
          }));
        }
        setEditingCab(false);
        setCabSaved(true);
        router.refresh();
      } finally {
        setBusyAction(null);
      }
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
    window.open(
      buildSafetyWhatsAppUrl(lines.join("\n"), emergencyContact?.phone),
      "_blank",
      "noopener,noreferrer",
    );
  }

  function handleAddToCalendar() {
    const ics = buildRideIcs({
      rideId: ride.id,
      fromName,
      toName,
      departAtIso: ride.depart_at,
      durationMin: routeEstimate?.durationMin,
      estShareRs: isMember ? perHeadNow : ride.share_if_join,
      tripCode: ride.trip_code,
      cabPlate: privateDetails.cab_plate,
      cabModel: privateDetails.cab_model,
      note: ride.note,
      rideUrl: `${window.location.origin}/?ride=${ride.id}`,
    });
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `uniloop-${fromShort.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setCalendarSaved(true);
    setTimeout(() => setCalendarSaved(false), 2500);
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
    setError(null);
    setBusyAction("leave");
    startTransition(async () => {
      try {
        const res = await leaveRideAction(ride.id);
        if (!res.ok) {
          setError(res.error ?? "Could not leave ride.");
          return;
        }
        if (isCreator && displayMembersCount <= 1) {
          onRideRemoved?.(ride.id);
        }
        router.refresh();
        onClose();
      } finally {
        setBusyAction(null);
      }
    });
  }

  function handleCancel() {
    if (!window.confirm("Cancel this ride for everyone?")) return;
    setError(null);
    setBusyAction("cancel");
    startTransition(async () => {
      try {
        const res = await cancelRideAction(ride.id);
        if (!res.ok) {
          setError(res.error ?? "Could not cancel ride.");
          return;
        }
        onRideRemoved?.(ride.id);
        router.refresh();
        onClose();
      } finally {
        setBusyAction(null);
      }
    });
  }

  function handleComplete() {
    if (
      !window.confirm(
        "Mark this ride as completed? It will move to My rides → Past (saved cab details, chat & UPI stay accessible).",
      )
    ) {
      return;
    }
    setError(null);
    setBusyAction("complete");
    startTransition(async () => {
      try {
        const res = await completeRideAction(ride.id);
        if (!res.ok) {
          setError(res.error ?? "Could not complete ride.");
          return;
        }
        onRideRemoved?.(ride.id);
        router.refresh();
        onClose();
      } finally {
        setBusyAction(null);
      }
    });
  }

  function handleConfirmSeat() {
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
    setError(null);
    setBusyAction("time");
    startTransition(async () => {
      try {
        const res = await updateRideTimeAction(ride.id, newDate, newTime);
        if (!res.ok) {
          setError(res.error ?? "Could not update time.");
          return;
        }
        setEditingTime(false);
        const mRes = await getRideMembersAction(ride.id);
        if (mRes.ok && mRes.data) setMembers(mRes.data);
        router.refresh();
      } finally {
        setBusyAction(null);
      }
    });
  }

  function handleUpdateFare(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFareSaved(false);
    setBusyAction("fare");
    startTransition(async () => {
      try {
        const res = await updateRideFareAction(ride.id, Number(newFare));
        if (!res.ok) {
          setError(res.error ?? "Could not update fare.");
          return;
        }
        setEditingFare(false);
        setFareSaved(true);
        router.refresh();
      } finally {
        setBusyAction(null);
      }
    });
  }

  async function handleCopyLink() {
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
    const summary = `UniLoop Cab Split · ${fromShort} → ${toShort} (${formatWhen(ride.depart_at)}) · Total ${rupees(ride.est_fare)} ÷ ${displayMembersCount} = ~${rupees(perHeadNow)}/person`;
    try {
      await navigator.clipboard.writeText(summary);
      setSplitCopied(true);
      setTimeout(() => setSplitCopied(false), 2200);
    } catch {
      setSplitCopied(false);
    }
  }

  async function handleCopyUpiId() {
    if (!privateDetails.payer_upi) return;
    try {
      await navigator.clipboard.writeText(privateDetails.payer_upi);
      setUpiIdCopied(true);
      setTimeout(() => setUpiIdCopied(false), 2000);
    } catch {
      setUpiIdCopied(false);
    }
  }

  async function handleCopyUpiNumber() {
    if (!privateDetails.payer_upi_number) return;
    try {
      await navigator.clipboard.writeText(privateDetails.payer_upi_number);
      setUpiNumberCopied(true);
      setTimeout(() => setUpiNumberCopied(false), 2000);
    } catch {
      setUpiNumberCopied(false);
    }
  }

  function handleToggleWaitlist() {
    setError(null);
    setBusyAction("waitlist");
    startTransition(async () => {
      try {
        const res = waitlisted
          ? await leaveWaitlistAction(ride.id)
          : await joinWaitlistAction(ride.id);
        if (!res.ok) {
          setError(res.error ?? "Could not update waitlist.");
          return;
        }
        setWaitlisted((w) => !w);
        router.refresh();
      } finally {
        setBusyAction(null);
      }
    });
  }

  const coRidersToSettle = (members ?? []).filter((m) => !m.is_creator);
  const creatorMember = members?.find((m) => m.is_creator);
  const ownerDisplayName = creatorMember?.full_name ?? ride.creator_name ?? "the ride admin";

  return (
    <BottomSheet
      open={Boolean(ride)}
      onClose={onClose}
      title={`${fromShort} → ${toShort}`}
      subtitle={`${formatWhen(ride.depart_at)} · ${relativeFromNow(ride.depart_at)}`}
    >
      <div className="space-y-4">
        {/* Member segmented navigation: 3 focused, clutter-free tabs */}
        {isMember && (
          <div
            role="tablist"
            aria-label="Ride sections"
            className="grid grid-cols-3 gap-1 rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "overview"}
              onClick={() => {
                setActiveTab("overview");
                syncMemberData();
              }}
              className={`h-10 rounded-xl text-xs font-semibold transition ${
                activeTab === "overview" ? "bg-[var(--ink)] text-white" : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
              }`}
            >
              Overview
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "cab"}
              onClick={() => {
                setActiveTab("cab");
                syncMemberData();
              }}
              className={`flex h-10 items-center justify-center gap-1.5 rounded-xl text-xs font-semibold transition ${
                activeTab === "cab" ? "bg-[var(--ink)] text-white" : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
              }`}
            >
              <span>Cab &amp; Pay</span>
              {(pendingConfirmPayments > 0 || privateDetails.cab_plate) && (
                <span
                  className={`h-2 w-2 rounded-full ${
                    pendingConfirmPayments > 0
                      ? "bg-[var(--accent)]"
                      : activeTab === "cab"
                        ? "bg-[var(--success-soft)]"
                        : "bg-[var(--success)]"
                  }`}
                />
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "chat"}
              onClick={() => {
                setActiveTab("chat");
                getRideMessagesAction(ride.id).then((res) => {
                  if (res.ok && res.data) mergeMessages(res.data);
                });
              }}
              className={`flex h-10 items-center justify-center gap-1.5 rounded-xl text-xs font-semibold transition ${
                activeTab === "chat" ? "bg-[var(--ink)] text-white" : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
              }`}
            >
              <span>Chat</span>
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

        {/* Global error alert */}
        {error && (
          <div role="alert" className="rounded-2xl bg-[var(--danger-soft)] px-4 py-3 text-xs font-medium text-[var(--danger)]">
            {error}
          </div>
        )}

        {/* TAB 3: PRIVATE GROUP CHAT */}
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
              messages={messages}
              draft={chatDraft}
              onDraftChange={setChatDraft}
              onMessageAppended={appendMessage}
              disabled={ride.status === "CANCELLED"}
            />
          )
        ) : isMember && activeTab === "cab" ? (
          /* TAB 2: CAB DETAILS, SAFETY CARD, LIVE APPS & UPI SPLIT */
          <div className="space-y-4">
            {cabSaved && (
              <div className="rounded-2xl bg-[var(--success-soft)] px-4 py-3 text-xs font-semibold text-[var(--success)]">
                Cab details &amp; UPI saved — also kept permanently in My Rides history.
              </div>
            )}

            {/* Booked Cab & Family Safety Card */}
            <div className="space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[var(--ink)]">Booked cab &amp; safety</h3>
                {isCreator && !editingCab && ride.status !== "CANCELLED" && (
                  <button
                    type="button"
                    onClick={() => setEditingCab(true)}
                    className="min-h-9 rounded-xl bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--accent)] border border-[var(--border)]"
                  >
                    {privateDetails.cab_plate || privateDetails.payer_upi ? "Edit" : "+ Add plate & UPI"}
                  </button>
                )}
              </div>

              {editingCab && isCreator ? (
                <form onSubmit={handleSaveCabAndUpi} className="space-y-3">
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <input
                      type="text"
                      maxLength={20}
                      value={cabPlateInput}
                      onChange={(e) => setCabPlateInput(e.target.value.toUpperCase())}
                      placeholder="Plate (e.g. AP 31 TV 4821)"
                      className="h-11 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-base font-semibold uppercase outline-none focus:border-[var(--accent)] sm:text-sm"
                    />
                    <input
                      type="text"
                      maxLength={60}
                      value={cabModelInput}
                      onChange={(e) => setCabModelInput(e.target.value)}
                      placeholder="Car (e.g. White Swift Dzire)"
                      className="h-11 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-base outline-none focus:border-[var(--accent)] sm:text-sm"
                    />
                  </div>
                  <input
                    type="text"
                    maxLength={80}
                    value={payerUpiInput}
                    onChange={(e) => setPayerUpiInput(e.target.value)}
                    placeholder="Ride UPI ID override (optional — uses Profile UPI by default)"
                    className="h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-base outline-none focus:border-[var(--accent)] sm:text-sm"
                  />
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      disabled={actionBusy}
                      className="h-11 flex-1 rounded-xl bg-[var(--ink)] text-xs font-semibold text-white"
                    >
                      {busyAction === "cab" ? "Saving…" : "Save to ride & history"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingCab(false)}
                      className="h-11 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 text-xs font-semibold"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  {privateDetails.cab_plate || privateDetails.cab_model ? (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold tracking-wide text-[var(--ink)]">
                          🚕 {privateDetails.cab_plate ?? "Cab logged"}
                        </p>
                        {privateDetails.cab_model && (
                          <p className="truncate text-xs text-[var(--ink-muted)]">{privateDetails.cab_model}</p>
                        )}
                      </div>
                      <span className="shrink-0 rounded-full bg-[var(--success-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--success)]">
                        In history
                      </span>
                    </div>
                  ) : (
                    <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
                      {isCreator
                        ? "Log your cab number plate & UPI ID once booked. It stays saved in My Rides history for everyone."
                        : "The ride owner hasn't logged the cab plate yet."}
                    </p>
                  )}

                  {ride.status !== "CANCELLED" && (
                    <div className="space-y-1.5">
                      <button
                        type="button"
                        onClick={handleShareSafetyCard}
                        className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]"
                      >
                        <span>
                          {emergencyContact
                            ? `🛡️ Send Safety Card to ${emergencyContact.name}`
                            : "🛡️ Share Safety Card to Family (WhatsApp)"}
                        </span>
                      </button>
                      {!emergencyContact && (
                        <p className="text-center text-[11px] text-[var(--ink-muted)]">
                          <Link href="/profile" onClick={onClose} className="underline hover:text-[var(--accent)]">
                            Save a parent&apos;s WhatsApp in Profile
                          </Link>{" "}
                          for 1-tap sending.
                        </p>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Fare Split & 1-Tap UPI Settlement */}
            {ride.status !== "CANCELLED" && (
              <div className="space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-[var(--ink)]">Fare split &amp; UPI</h3>
                    <p className="text-xs text-[var(--ink-muted)]">
                      {rupees(ride.est_fare)} ÷ {displayMembersCount} ={" "}
                      <strong className="text-[var(--accent)]">~{rupees(perHeadNow)}/person</strong>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopySplit}
                    className="h-9 rounded-xl bg-[var(--surface-muted)] px-3 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--border)]"
                  >
                    {splitCopied ? "Copied!" : "Copy split"}
                  </button>
                </div>

                {/* Fare verification prompt for non-admin riders before paying */}
                {!isCreator && (
                  <div
                    role="note"
                    className="rounded-xl border border-[var(--warning)]/35 bg-[var(--warning-soft)] px-3.5 py-3 text-xs leading-relaxed text-[var(--ink)]"
                  >
                    <p className="font-bold text-[var(--warning)]">
                      Verify final fare directly with {ownerDisplayName}
                    </p>
                    <p className="mt-1">
                      {rupees(ride.est_fare)} is an estimate. Check the actual cab fare directly with{" "}
                      <span className="font-semibold">{ownerDisplayName}</span> before paying so you
                      don&apos;t end up paying more than your real share.
                    </p>
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveTab("chat")}
                        className="inline-flex h-8 items-center rounded-lg border border-[var(--warning)]/35 bg-[var(--surface)] px-3 text-[11px] font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]"
                      >
                        💬 Ask in chat
                      </button>
                      {creatorMember?.phone && (
                        <a
                          href={`tel:+91${creatorMember.phone}`}
                          className="inline-flex h-8 items-center rounded-lg border border-[var(--warning)]/35 bg-[var(--surface)] px-3 text-[11px] font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]"
                        >
                          📞 Call {ownerDisplayName.split(" ")[0]}
                        </a>
                      )}
                    </div>
                  </div>
                )}

                {/* Ride Admin's UPI Credentials (QR Code, UPI ID, UPI Number) */}
                <div className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-[var(--ink)]">
                      {isCreator ? "Your UPI payment details" : `${ownerDisplayName}'s UPI details`}
                    </p>
                    {isCreator && (
                      <Link
                        href="/profile"
                        onClick={onClose}
                        className="text-[11px] font-semibold text-[var(--accent)] hover:underline"
                      >
                        Edit in Profile →
                      </Link>
                    )}
                  </div>

                  {!privateDetailsLoaded ? (
                    <div className="space-y-2">
                      <div className="h-10 animate-pulse rounded-lg bg-[var(--surface-muted)]" />
                      <div className="h-10 animate-pulse rounded-lg bg-[var(--surface-muted)]" />
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {/* UPI QR Code */}
                      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
                        <p className="text-[11px] font-semibold text-[var(--ink-muted)]">UPI QR Code</p>
                        {privateDetails.payer_upi_qr ? (
                          <div className="mt-2 flex flex-col items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setQrExpanded((v) => !v)}
                              aria-label={qrExpanded ? "Shrink UPI QR code" : "Enlarge UPI QR code"}
                              className="rounded-xl border border-[var(--border)] bg-white p-2 transition hover:border-[var(--accent)]"
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={privateDetails.payer_upi_qr}
                                alt={`${ownerDisplayName}'s UPI QR code`}
                                className={`object-contain transition-all ${
                                  qrExpanded ? "h-60 w-60" : "h-36 w-36"
                                }`}
                              />
                            </button>
                            <p className="text-[11px] text-[var(--ink-muted)]">
                              {qrExpanded ? "Tap QR to shrink" : "Scan with any UPI app · Tap to enlarge"}
                            </p>
                          </div>
                        ) : (
                          <p className="mt-1 text-xs font-medium text-[var(--ink-muted)]">Not available</p>
                        )}
                      </div>

                      {/* UPI ID (copyable) */}
                      <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5">
                        <div className="min-w-0">
                          <p className="text-[11px] font-semibold text-[var(--ink-muted)]">UPI ID</p>
                          {privateDetails.payer_upi ? (
                            <p className="break-all text-xs font-bold text-[var(--ink)]">
                              {privateDetails.payer_upi}
                            </p>
                          ) : (
                            <p className="text-xs font-medium text-[var(--ink-muted)]">Not available</p>
                          )}
                        </div>
                        {privateDetails.payer_upi && (
                          <button
                            type="button"
                            onClick={handleCopyUpiId}
                            className="h-9 shrink-0 rounded-lg bg-[var(--surface-muted)] px-3 text-xs font-semibold text-[var(--ink)] transition hover:bg-[var(--border)]"
                          >
                            {upiIdCopied ? "Copied ✓" : "Copy"}
                          </button>
                        )}
                      </div>

                      {/* UPI Number (optional, copyable) */}
                      <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5">
                        <div className="min-w-0">
                          <p className="text-[11px] font-semibold text-[var(--ink-muted)]">UPI Number</p>
                          {privateDetails.payer_upi_number ? (
                            <p className="text-xs font-bold text-[var(--ink)]">
                              +91 {privateDetails.payer_upi_number}
                            </p>
                          ) : (
                            <p className="text-xs font-medium text-[var(--ink-muted)]">Not available</p>
                          )}
                        </div>
                        {privateDetails.payer_upi_number && (
                          <button
                            type="button"
                            onClick={handleCopyUpiNumber}
                            className="h-9 shrink-0 rounded-lg bg-[var(--surface-muted)] px-3 text-xs font-semibold text-[var(--ink)] transition hover:bg-[var(--border)]"
                          >
                            {upiNumberCopied ? "Copied ✓" : "Copy"}
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Co-rider 1-tap UPI & "I paid" */}
                {!isCreator && (
                  <div className="flex flex-col gap-2 sm:flex-row">
                    {privateDetails.payer_upi && (
                      <a
                        href={buildUpiLink({
                          upiId: privateDetails.payer_upi,
                          payeeName: ride.creator_name ?? "UniLoop Rider",
                          amount: perHeadNow,
                          note: `UniLoop ${fromShort} to ${toShort}`,
                        })}
                        className="flex h-11 flex-1 items-center justify-center rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-white transition hover:bg-[var(--accent-hover)]"
                      >
                        Pay {rupees(perHeadNow)} via UPI
                      </a>
                    )}
                    {myMemberRow && !myMemberRow.paid_at && !myMemberRow.paid_confirmed_at && (
                      <button
                        type="button"
                        disabled={pending}
                        onClick={handleMarkFarePaid}
                        className="flex h-11 flex-1 items-center justify-center rounded-xl bg-[var(--ink)] px-4 text-xs font-semibold text-white"
                      >
                        Mark as paid ✓
                      </button>
                    )}
                  </div>
                )}

                {!isCreator && myMemberRow && (myMemberRow.paid_at || myMemberRow.paid_confirmed_at) && (
                  <p className="rounded-xl bg-[var(--success-soft)] px-3.5 py-2.5 text-xs font-semibold text-[var(--success)]">
                    {myMemberRow.paid_confirmed_at
                      ? "Your split is settled & confirmed by the owner ✓"
                      : "Marked as paid — waiting for owner confirmation."}
                  </p>
                )}

                {/* Clean settlement status checklist */}
                {coRidersToSettle.length > 0 && (
                  <ul className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--bg)]">
                    {coRidersToSettle.map((m) => (
                      <li key={m.user_id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-[var(--ink)]">
                            {m.full_name}
                            {m.user_id === currentUserId ? " (you)" : ""}
                          </p>
                          <p className="text-[11px] text-[var(--ink-muted)]">
                            {m.paid_confirmed_at
                              ? "Settled ✓"
                              : m.paid_at
                                ? "Marked paid"
                                : "Pending"}
                          </p>
                        </div>

                        {isCreator && !m.paid_confirmed_at ? (
                          <button
                            type="button"
                            disabled={pending}
                            onClick={() => handleConfirmFareReceived(m.user_id)}
                            className="h-9 shrink-0 rounded-xl bg-[var(--success-soft)] px-3 text-xs font-semibold text-[var(--success)] hover:bg-[var(--success)] hover:text-white"
                          >
                            Confirm paid ✓
                          </button>
                        ) : (
                          <span
                            className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                              m.paid_confirmed_at
                                ? "bg-[var(--success-soft)] text-[var(--success)]"
                                : m.paid_at
                                  ? "bg-[var(--warning-soft)] text-[var(--warning)]"
                                  : "bg-[var(--surface-muted)] text-[var(--ink-muted)]"
                            }`}
                          >
                            {m.paid_confirmed_at ? "Paid ✓" : m.paid_at ? "Sent" : "Due"}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {/* Pre-filled Uber & Google Maps links */}
            <ExternalRideLinksBar
              fromPlace={ride.from_place}
              toPlace={ride.to_place}
              fromObj={placesById[ride.from_place]}
              toObj={placesById[ride.to_place]}
              estimate={routeEstimate}
            />
          </div>
        ) : (
          /* TAB 1: OVERVIEW (also the full clean view for non-members) */
          <div className="space-y-4">
            {/* HER Mode badge */}
            {ride.women_only && (
              <div className="flex items-center gap-2.5 rounded-2xl border border-[var(--her-border)] bg-[var(--her-soft)] px-4 py-3 text-[var(--her)]">
                <span className="rounded-full bg-[var(--her)] px-2 py-0.5 text-[10px] font-bold tracking-wider text-white">
                  HER
                </span>
                <p className="text-xs font-semibold">Women-only ride — verified female co-riders only.</p>
              </div>
            )}

            {/* Join success celebration */}
            <AnimatePresence>
              {justJoined && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.94 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                  className="flex items-center gap-3 rounded-2xl bg-[var(--success-soft)] px-4 py-3 text-[var(--success)]"
                >
                  <motion.span
                    initial={{ scale: 0.5, rotate: -20 }}
                    animate={{ scale: 1, rotate: 0 }}
                    transition={{ type: "spring", stiffness: 420, damping: 20 }}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--success)] text-sm font-bold text-white"
                  >
                    ✓
                  </motion.span>
                  <div>
                    <p className="text-sm font-bold">You&apos;re in!</p>
                    <p className="text-xs">Phone numbers, Cab &amp; Pay, and Group Chat are unlocked.</p>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Action-needed banners */}
            {isMember && isActive && needsTimeAccept && (
              <div className="rounded-2xl border border-[var(--warning)]/35 bg-[var(--warning-soft)] p-4">
                <p className="text-sm font-bold text-[var(--warning)]">Departure time changed</p>
                <p className="mt-1 text-xs text-[var(--ink)]">
                  Moved to <strong>{formatWhen(ride.depart_at)}</strong>. Accept to keep your seat.
                </p>
                <div className="mt-3 flex gap-2">
                  <motion.button
                    type="button"
                    disabled={pending}
                    whileTap={{ scale: 0.98 }}
                    onClick={handleAcceptTime}
                    className="h-11 flex-1 rounded-xl bg-[var(--ink)] text-xs font-semibold text-white"
                  >
                    Accept new time
                  </motion.button>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={handleLeave}
                    className="h-11 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 text-xs font-semibold"
                  >
                    Leave
                  </button>
                </div>
              </div>
            )}

            {isMember && isActive && !needsTimeAccept && needsConfirm && (
              <div className="rounded-2xl border border-[var(--accent)]/35 bg-[var(--accent-soft)] p-4">
                <p className="text-sm font-bold text-[var(--accent)]">Confirm your seat</p>
                <p className="mt-1 text-xs text-[var(--ink)]">
                  Leaving within 3 hours. Confirm now or your seat releases 2 hours before departure.
                </p>
                <motion.button
                  type="button"
                  disabled={pending}
                  whileTap={{ scale: 0.98 }}
                  onClick={handleConfirmSeat}
                  className="mt-3 h-11 w-full rounded-xl bg-[var(--accent)] text-xs font-semibold text-white hover:bg-[var(--accent-hover)]"
                >
                  Yes, I&apos;m still coming
                </motion.button>
              </div>
            )}

            {/* Final 45-min Pickup Gate Check-In */}
            {canCheckInPickup && (
              <div className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--success)]/35 bg-[var(--success-soft)] px-4 py-3">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[var(--success)]">
                    {iAmAtPickup ? "Checked in at pickup gate ✓" : "At the pickup gate?"}
                  </p>
                  <p className="text-[11px] text-[var(--ink-muted)]">
                    {iAmAtPickup ? "Co-riders can see you're ready." : "Tap once so everyone knows you're ready."}
                  </p>
                </div>
                {!iAmAtPickup && (
                  <motion.button
                    type="button"
                    disabled={pending}
                    whileTap={{ scale: 0.96 }}
                    onClick={handleMarkAtPickup}
                    className="h-10 shrink-0 rounded-xl bg-[var(--success)] px-4 text-xs font-semibold text-white"
                  >
                    I&apos;m here ✓
                  </motion.button>
                )}
              </div>
            )}

            {fareSaved && (
              <div className="rounded-2xl bg-[var(--success-soft)] px-4 py-3 text-xs font-semibold text-[var(--success)]">
                Fare updated! Co-riders have been notified of the new split.
              </div>
            )}

            {/* Boarding-Card Trip Pass Summary with connected ● Pickup → ■ Drop timeline */}
            <div className="overflow-hidden rounded-[24px] border border-[var(--border)] bg-[var(--bg)]">
              {/* Pass top strip: Departure time + Flight/Train # or status */}
              <div className="flex items-center justify-between gap-2 border-b border-[var(--border)]/80 bg-[var(--surface-muted)]/70 px-4 py-2.5">
                <div className="flex min-w-0 items-center gap-1.5 text-xs">
                  <span className="font-bold text-[var(--ink)]">
                    {formatDay(ride.depart_at)} · {formatTime(ride.depart_at)}
                  </span>
                  {isActive && (
                    <span className="truncate text-[11px] font-medium text-[var(--ink-muted)]">
                      ({relativeFromNow(ride.depart_at)})
                    </span>
                  )}
                </div>
                {ride.trip_code ? (
                  <span className="shrink-0 rounded-full bg-[var(--ink)] px-2.5 py-0.5 text-[11px] font-bold tracking-wide text-white">
                    {formatTripCode(ride.trip_code)}
                  </span>
                ) : (
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                      ride.status === "OPEN"
                        ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                        : ride.status === "CANCELLED"
                          ? "bg-[var(--danger-soft)] text-[var(--danger)]"
                          : "bg-[var(--surface)] text-[var(--ink-muted)]"
                    }`}
                  >
                    {ride.status}
                  </span>
                )}
              </div>

              {/* Connected vertical ● Pickup → ■ Drop route timeline */}
              <div className="px-4 py-4">
                <div className="grid grid-cols-[18px_1fr] gap-x-3">
                  {/* Pickup node + dashed line */}
                  <div className="flex flex-col items-center pt-1.5" aria-hidden="true">
                    <span className="h-3 w-3 shrink-0 rounded-full bg-[var(--accent)] ring-4 ring-[var(--accent-soft)]" />
                    <span className="my-1.5 w-0 flex-1 border-l-2 border-dashed border-[var(--border)]" />
                  </div>
                  <div className="min-w-0 pb-3">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                      Pickup
                    </p>
                    <p className="mt-0.5 text-sm font-bold leading-snug text-[var(--ink)]">
                      {fromName}
                    </p>
                    {routeEstimate && (
                      <div className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--ink-muted)]">
                        <span className="text-[var(--ink)]">{routeEstimate.distanceKm.toFixed(1)} km</span>
                        <span>·</span>
                        <span className="text-[var(--ink)]">{formatDurationMin(routeEstimate.durationMin)}</span>
                        <span>in traffic</span>
                      </div>
                    )}
                  </div>

                  {/* Drop node */}
                  <div className="flex flex-col items-center pt-1.5" aria-hidden="true">
                    <span className="h-3 w-3 shrink-0 rounded-[3px] bg-[var(--ink)] ring-4 ring-[var(--surface-muted)]" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                      Drop-off
                    </p>
                    <p className="mt-0.5 text-sm font-bold leading-snug text-[var(--ink)]">
                      {toName}
                    </p>
                  </div>
                </div>
              </div>

              {/* Perforated boarding-pass divider with side ticket notches */}
              <div className="relative flex items-center" aria-hidden="true">
                <span className="-ml-2.5 h-5 w-5 shrink-0 rounded-full border border-[var(--border)] bg-[var(--surface)]" />
                <div className="mx-1 h-px flex-1 border-t border-dashed border-[var(--border)]" />
                <span className="-mr-2.5 h-5 w-5 shrink-0 rounded-full border border-[var(--border)] bg-[var(--surface)]" />
              </div>

              {/* Boarding-pass fare, seats & luggage footer */}
              <div className="px-4 pb-4 pt-3">
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div>
                    <p className="text-[11px] text-[var(--ink-muted)]">Whole cab</p>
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
                      ~{rupees(isMember ? perHeadNow : ride.share_if_join)}
                    </p>
                  </div>
                </div>

                {/* Luggage fit + member bag adjustment */}
                <div className="mt-3 space-y-2.5 border-t border-[var(--border)]/80 pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-[var(--ink-muted)]">
                      🧳 <strong className="text-[var(--ink)]">{totalBagsNow}</strong> large bag{totalBagsNow === 1 ? "" : "s"}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        cabFit.needsSuv
                          ? "bg-[var(--warning-soft)] text-[var(--warning)]"
                          : "bg-[var(--success-soft)] text-[var(--success)]"
                      }`}
                    >
                      {cabFit.label}
                    </span>
                  </div>

                  {isMember && isActive && myMemberRow && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-[var(--ink-muted)]">Your bags:</span>
                      <div className="flex gap-1.5">
                        {BAG_OPTIONS.map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            disabled={pending}
                            onClick={() => handleUpdateMyBags(opt.value)}
                            className={`h-8 rounded-lg px-2.5 text-xs font-semibold transition ${
                              myMemberRow.bags === opt.value
                                ? "bg-[var(--ink)] text-white"
                                : "border border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)]"
                            }`}
                          >
                            {opt.short}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {routeEstimate && (
                    <p className="text-[11px] text-[var(--ink-muted)]">
                      Smart fare est. ~{rupees(routeEstimate.suggestedFare)} · Powered by Google Maps
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* Quick Saved Cab chip on Overview if logged (taps straight to Cab & Pay tab) */}
            {isMember && privateDetails.cab_plate && (
              <button
                type="button"
                onClick={() => setActiveTab("cab")}
                className="flex w-full items-center justify-between gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface-muted)] px-4 py-3 text-left text-xs transition hover:border-[var(--accent)]"
              >
                <span className="truncate font-bold text-[var(--ink)]">
                  🚕 {privateDetails.cab_plate}
                  {privateDetails.cab_model ? ` · ${privateDetails.cab_model}` : ""}
                </span>
                <span className="shrink-0 font-semibold text-[var(--accent)]">Safety &amp; UPI →</span>
              </button>
            )}

            {/* Note from creator */}
            {ride.note && (
              <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">Note</p>
                <p className="mt-1 text-sm leading-relaxed text-[var(--ink)]">{ride.note}</p>
              </div>
            )}

            {/* Non-members: collapsible Uber & Maps bar so Join CTA stays front & center */}
            {!isMember && (
              <div>
                <button
                  type="button"
                  aria-expanded={showLivePrices}
                  onClick={() => setShowLivePrices((v) => !v)}
                  className="flex h-10 w-full items-center justify-between rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-4 text-xs font-semibold text-[var(--ink)]"
                >
                  <span>Check live Uber price &amp; Google Maps route</span>
                  <span className="text-[var(--ink-muted)]">{showLivePrices ? "Hide ▲" : "Show ▼"}</span>
                </button>
                {showLivePrices && (
                  <div className="mt-2.5">
                    <ExternalRideLinksBar
                      fromPlace={ride.from_place}
                      toPlace={ride.to_place}
                      fromObj={placesById[ride.from_place]}
                      toObj={placesById[ride.to_place]}
                      estimate={routeEstimate}
                      label=""
                    />
                  </div>
                )}
              </div>
            )}

            {/* Co-riders section — clean, uncluttered mobile cards */}
            <div className="space-y-2.5">
              <h3 className="text-sm font-bold">Co-riders ({displayMembersCount})</h3>

              {!isMember ? (
                <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--bg)] p-4 text-center">
                  <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
                    Posted by <strong className="text-[var(--ink)]">{ride.creator_name ?? "Student"}</strong>. Join to unlock co-rider phone numbers, UPI split, and private group chat.
                  </p>
                </div>
              ) : loadingMembers ? (
                <div className="space-y-2">
                  <div className="h-16 animate-pulse rounded-2xl bg-[var(--surface-muted)]" />
                  <div className="h-16 animate-pulse rounded-2xl bg-[var(--surface-muted)]" />
                </div>
              ) : (
                <ul className="space-y-2.5">
                  {(members ?? []).map((m) => (
                    <li
                      key={m.user_id}
                      className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-sm font-bold text-[var(--ink)]">
                              {m.full_name}
                              {m.user_id === currentUserId ? " (you)" : ""}
                            </span>
                            {m.is_creator && (
                              <span className="rounded-full bg-[var(--surface-muted)] px-2 py-0.5 text-[10px] font-bold text-[var(--ink-muted)]">
                                Owner
                              </span>
                            )}
                            {m.at_pickup_at ? (
                              <span className="rounded-full bg-[var(--success)] px-2 py-0.5 text-[10px] font-bold text-white">
                                At gate ✓
                              </span>
                            ) : m.confirmed ? (
                              <span className="rounded-full bg-[var(--success-soft)] px-2 py-0.5 text-[10px] font-bold text-[var(--success)]">
                                Confirmed
                              </span>
                            ) : null}
                          </div>

                          <p className="mt-1 text-xs text-[var(--ink-muted)]">
                            🧳 {m.bags} bag{m.bags === 1 ? "" : "s"}
                            {m.completed_rides > 0 && m.no_show_count === 0
                              ? ` · ✓ ${m.completed_rides} trip${m.completed_rides === 1 ? "" : "s"}`
                              : ""}
                            {m.no_show_count > 0 ? ` · ⚠ ${m.no_show_count} no-show` : ""}
                          </p>
                        </div>

                        <span className="shrink-0 text-xs font-semibold text-[var(--ink-muted)]">
                          +91 {m.phone}
                        </span>
                      </div>

                      {m.user_id !== currentUserId && (
                        <div className="mt-3 flex items-center gap-2">
                          <a
                            href={`tel:+91${m.phone}`}
                            className="flex h-10 flex-1 items-center justify-center rounded-xl bg-[var(--accent-soft)] px-3 text-xs font-semibold text-[var(--accent)]"
                          >
                            Call
                          </a>
                          <a
                            href={`https://wa.me/91${m.phone}`}
                            target="_blank"
                            rel="noreferrer"
                            className="flex h-10 flex-1 items-center justify-center rounded-xl bg-[var(--surface-muted)] px-3 text-xs font-semibold text-[var(--ink)]"
                          >
                            WhatsApp
                          </a>
                          {onReportMember && (
                            <button
                              type="button"
                              onClick={() => onReportMember(ride.id, m)}
                              title={canReportNoShow ? "Report member" : "Report issue (no-show unlocks near departure)"}
                              className="h-10 rounded-xl border border-[var(--border)] px-3 text-xs font-semibold text-[var(--ink-muted)] hover:border-[var(--danger)] hover:text-[var(--danger)]"
                            >
                              Report
                            </button>
                          )}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Clean Calendar, Share & Invite row */}
            {isActive && (
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={handleAddToCalendar}
                  title="Adds T-3h confirmation & T-45m pickup alarms"
                  className="h-10 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-2 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]"
                >
                  {calendarSaved ? "Saved ✓" : "📅 Calendar"}
                </button>
                <button
                  type="button"
                  onClick={handleShareWhatsApp}
                  className="h-10 rounded-xl bg-[var(--success-soft)] px-2 text-xs font-semibold text-[var(--success)] transition hover:opacity-90"
                >
                  WhatsApp
                </button>
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="h-10 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-2 text-xs font-semibold text-[var(--ink)]"
                >
                  {copied ? "Copied ✓" : "Copy link"}
                </button>
              </div>
            )}

            {/* Owner: Change time inline form */}
            {isCreator && isActive && editingTime && (
              <form onSubmit={handleUpdateTime} className="space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-4">
                <p className="text-xs font-semibold text-[var(--ink)]">
                  Change departure time (co-riders will be asked to re-accept)
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  <input
                    type="date"
                    required
                    value={newDate}
                    onChange={(e) => setNewDate(e.target.value)}
                    className="h-11 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-base sm:text-sm"
                  />
                  <input
                    type="time"
                    required
                    value={newTime}
                    onChange={(e) => setNewTime(e.target.value)}
                    className="h-11 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-base sm:text-sm"
                  />
                </div>
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={actionBusy}
                    className="h-11 flex-1 rounded-xl bg-[var(--ink)] text-xs font-semibold text-white"
                  >
                    {busyAction === "time" ? "Updating…" : "Save new time"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingTime(false)}
                    className="h-11 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 text-xs font-semibold"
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
                  <p className="text-xs font-semibold text-[var(--ink)]">Update cab fare (₹)</p>
                  {routeEstimate && (
                    <button
                      type="button"
                      onClick={() => setNewFare(routeEstimate.suggestedFare)}
                      className="text-xs font-semibold text-[var(--accent)] hover:underline"
                    >
                      Use Maps est. ({rupees(routeEstimate.suggestedFare)})
                    </button>
                  )}
                </div>
                <input
                  type="number"
                  min={50}
                  max={10000}
                  step={10}
                  required
                  value={newFare}
                  onChange={(e) => setNewFare(Number(e.target.value))}
                  className="h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-base font-semibold sm:text-sm"
                />
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={actionBusy}
                    className="h-11 flex-1 rounded-xl bg-[var(--ink)] text-xs font-semibold text-white"
                  >
                    {busyAction === "fare" ? "Saving…" : `Save (~${rupees(shareFor(newFare || 0, displayMembersCount))}/head)`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingFare(false)}
                    className="h-11 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 text-xs font-semibold"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}

            {/* Primary CTA footer */}
            {isActive && (
              <div className="space-y-2.5 border-t border-[var(--border)] pt-3">
                {!isMember ? (
                  ride.status === "FULL" || ride.seats_left <= 0 ? (
                    <div className="space-y-2">
                      <motion.button
                        type="button"
                        disabled={actionBusy}
                        whileTap={{ scale: 0.98 }}
                        onClick={handleToggleWaitlist}
                        className={`flex h-12 w-full items-center justify-center rounded-2xl text-sm font-semibold transition disabled:opacity-50 ${
                          waitlisted
                            ? "border border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                            : "bg-[var(--ink)] text-white hover:opacity-90"
                        }`}
                      >
                        {busyAction === "waitlist"
                          ? "Updating waitlist…"
                          : waitlisted
                            ? "On waitlist ✓ — Tap to leave"
                            : "Ride full — Notify me if a seat opens"}
                      </motion.button>
                      <p className="text-center text-xs text-[var(--ink-muted)]">
                        Unconfirmed seats release 2h before departure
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
                              className={`h-8 rounded-lg px-2.5 text-xs font-bold transition ${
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
                        disabled={actionBusy}
                        whileTap={{ scale: 0.98 }}
                        onClick={handleJoin}
                        className="flex h-12 w-full items-center justify-center rounded-2xl bg-[var(--accent)] text-sm font-semibold text-white transition hover:bg-[var(--accent-hover)] disabled:opacity-50"
                      >
                        {busyAction === "join" ? "Joining…" : `Join ride (~${rupees(ride.share_if_join)}/head)`}
                      </motion.button>
                    </div>
                  )
                ) : (
                  <div className="space-y-2">
                    {isCreator && !editingTime && !editingFare && (
                      <>
                        <motion.button
                          type="button"
                          disabled={actionBusy}
                          whileTap={{ scale: 0.98 }}
                          onClick={handleComplete}
                          className="flex h-11 w-full items-center justify-center rounded-2xl bg-[var(--success)] text-xs font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
                        >
                          {busyAction === "complete" ? "Completing…" : "Mark ride completed ✓"}
                        </motion.button>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => setEditingTime(true)}
                            className="h-11 rounded-2xl border border-[var(--border)] bg-[var(--surface-muted)] text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]"
                          >
                            Change time
                          </button>
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => {
                              setNewFare(ride.est_fare);
                              setEditingFare(true);
                            }}
                            className="h-11 rounded-2xl border border-[var(--border)] bg-[var(--surface-muted)] text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]"
                          >
                            Update fare
                          </button>
                        </div>
                      </>
                    )}

                    <div className="flex gap-2">
                      <motion.button
                        type="button"
                        disabled={actionBusy}
                        whileTap={{ scale: 0.98 }}
                        onClick={handleLeave}
                        className="h-11 flex-1 rounded-2xl border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--danger)] hover:text-[var(--danger)]"
                      >
                        {busyAction === "leave"
                          ? "Leaving…"
                          : isCreator && displayMembersCount > 1
                            ? "Leave (hand over)"
                            : isCreator
                              ? "Leave & cancel"
                              : "Leave ride"}
                      </motion.button>

                      {isCreator && displayMembersCount > 1 && (
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={handleCancel}
                          className="h-11 rounded-2xl bg-[var(--danger-soft)] px-4 text-xs font-semibold text-[var(--danger)]"
                        >
                          {busyAction === "cancel" ? "Cancelling…" : "Cancel all"}
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </BottomSheet>
  );
}
