import { normalisePhone } from "@/lib/fare";
import type { MyRide } from "@/lib/types";

export interface UserSavings {
  sharedTrips: number;
  totalSavedRs: number;
}

/**
 * Calculates a student's estimated fare savings from pooling cabs instead of
 * paying for a whole cab alone (only factual fare & seat counts from Postgres).
 */
export function computeUserSavings(rides: MyRide[]): UserSavings {
  let sharedTrips = 0;
  let totalSavedRs = 0;

  for (const r of rides) {
    if (r.status === "CANCELLED" || r.member_count < 2) continue;
    sharedTrips += 1;
    totalSavedRs += Math.max(0, r.est_fare - r.share_now);
  }

  return {
    sharedTrips,
    totalSavedRs: Math.round(totalSavedRs),
  };
}

function formatIcsUtc(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  );
}

function escapeIcs(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

/**
 * Builds an RFC 5545 .ics calendar file for a UniLoop cab pool with two built-in alarms:
 *  - 3 hours before departure: confirm your seat before T-2h auto-release
 *  - 45 minutes before departure: head to the pickup gate and check in
 */
export function buildRideIcs(input: {
  rideId: string;
  fromName: string;
  toName: string;
  departAtIso: string;
  durationMin?: number;
  estShareRs: number;
  tripCode?: string | null;
  cabPlate?: string | null;
  cabModel?: string | null;
  note?: string | null;
  rideUrl?: string;
}): string {
  const start = new Date(input.departAtIso);
  const durMin = Math.max(20, Math.round(input.durationMin ?? 45));
  const end = new Date(start.getTime() + durMin * 60_000);
  const stamp = formatIcsUtc(new Date());

  const summary = `UniLoop Cab: ${input.fromName} to ${input.toName}`;
  const descLines = [
    `Shared campus cab pool via UniLoop`,
    `Route: ${input.fromName} -> ${input.toName}`,
    `Estimated share: ~Rs.${input.estShareRs}/person`,
    input.tripCode ? `Flight/Train: ${input.tripCode}` : null,
    input.cabPlate
      ? `Cab: ${input.cabPlate}${input.cabModel ? ` (${input.cabModel})` : ""}`
      : null,
    input.note ? `Note: ${input.note}` : null,
    input.rideUrl ? `Open ride: ${input.rideUrl}` : null,
  ].filter(Boolean);

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//UniLoop//Campus Cab Pooling//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:uniloop-${input.rideId}@uniloop.app`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${formatIcsUtc(start)}`,
    `DTEND:${formatIcsUtc(end)}`,
    `SUMMARY:${escapeIcs(summary)}`,
    `LOCATION:${escapeIcs(input.fromName)}`,
    `DESCRIPTION:${escapeIcs(descLines.join("\n"))}`,
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    "TRIGGER:-PT3H",
    "DESCRIPTION:Confirm your UniLoop cab seat (unconfirmed seats release 2 hours before departure).",
    "END:VALARM",
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    "TRIGGER:-PT45M",
    "DESCRIPTION:Head to your pickup gate and tap I'm here on UniLoop.",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ];

  return `${lines.join("\r\n")}\r\n`;
}

export interface EmergencyContact {
  name: string;
  phone: string;
}

const EMERGENCY_STORAGE_KEY = "uniloop-emergency-contact";
const EMERGENCY_EVENT = "uniloop-emergency-contact-changed";

let cachedRaw: string | null | undefined;
let cachedParsed: EmergencyContact | null = null;

export function readEmergencyContact(): EmergencyContact | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(EMERGENCY_STORAGE_KEY);
    if (raw === cachedRaw) return cachedParsed;
    cachedRaw = raw;
    if (!raw) {
      cachedParsed = null;
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<EmergencyContact>;
    const cleanPhone = normalisePhone(parsed.phone ?? "");
    const cleanName = (parsed.name ?? "").trim();
    cachedParsed = cleanPhone ? { name: cleanName || "Family", phone: cleanPhone } : null;
    return cachedParsed;
  } catch {
    return null;
  }
}

export function subscribeEmergencyContact(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onChange = () => listener();
  window.addEventListener("storage", onChange);
  window.addEventListener(EMERGENCY_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(EMERGENCY_EVENT, onChange);
  };
}

export function saveEmergencyContact(name: string, phone: string): EmergencyContact | null {
  const cleanPhone = normalisePhone(phone);
  if (!cleanPhone) return null;
  const contact: EmergencyContact = {
    name: name.trim().slice(0, 40) || "Family",
    phone: cleanPhone,
  };
  if (typeof window !== "undefined") {
    try {
      const serialized = JSON.stringify(contact);
      localStorage.setItem(EMERGENCY_STORAGE_KEY, serialized);
      cachedRaw = serialized;
      cachedParsed = contact;
      window.dispatchEvent(new Event(EMERGENCY_EVENT));
    } catch {
      // Ignore storage quota / private-mode restrictions
    }
  }
  return contact;
}

export function clearEmergencyContact(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(EMERGENCY_STORAGE_KEY);
    cachedRaw = null;
    cachedParsed = null;
    window.dispatchEvent(new Event(EMERGENCY_EVENT));
  } catch {
    // Ignore
  }
}

/**
 * Builds a WhatsApp link for the Family Safety Card.
 * If a valid 10-digit Indian emergency contact is saved, opens their chat directly.
 */
export function buildSafetyWhatsAppUrl(message: string, phone?: string | null): string {
  const clean = phone ? normalisePhone(phone) : null;
  const encoded = encodeURIComponent(message);
  return clean ? `https://wa.me/91${clean}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}
