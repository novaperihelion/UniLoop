// All date/time helpers. The database stores UTC; people in India think
// in IST (Asia/Kolkata, UTC+05:30, no daylight saving). Everything shown
// on screen goes through these functions.

export const TZ = "Asia/Kolkata";

const timeFmt = new Intl.DateTimeFormat("en-IN", { timeZone: TZ, hour: "numeric", minute: "2-digit", hour12: true });
const dayFmt = new Intl.DateTimeFormat("en-IN", { timeZone: TZ, weekday: "short", day: "numeric", month: "short" });
const ymdFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const hmFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false });

/** "6:45 pm" in IST. */
export function formatTime(iso: string | Date) {
  return timeFmt.format(new Date(iso)).replace(/\s?(am|pm)/i, (m) => " " + m.trim().toLowerCase());
}

/** "YYYY-MM-DD" of a moment, as seen in IST. */
export function istDate(d: Date | string = new Date()) {
  return ymdFmt.format(new Date(d));
}

/** "HH:mm" (24h) of a moment, as seen in IST. */
export function istTime(d: Date | string = new Date()) {
  return hmFmt.format(new Date(d));
}

/** "Today", "Tomorrow" or "Thu, 24 Dec" (IST). */
export function formatDay(iso: string | Date, now: Date = new Date()) {
  const day = istDate(iso);
  if (day === istDate(now)) return "Today";
  if (day === istDate(new Date(now.getTime() + 86_400_000))) return "Tomorrow";
  if (day === istDate(new Date(now.getTime() - 86_400_000))) return "Yesterday";
  return dayFmt.format(new Date(iso));
}

/** "Today · 6:45 pm" */
export function formatWhen(iso: string | Date, now: Date = new Date()) {
  return `${formatDay(iso, now)} · ${formatTime(iso)}`;
}

/** Converts a date + time typed by the user (in IST) to a UTC ISO string. */
export function istInputToISO(date: string, time: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) {
    throw new Error("Invalid date or time");
  }
  return new Date(`${date}T${time}:00+05:30`).toISOString();
}

/** "in 2h 45m", "in 20 min", "left 1h ago". */
export function relativeFromNow(iso: string | Date, now: Date = new Date()) {
  const diffMin = Math.round((new Date(iso).getTime() - now.getTime()) / 60_000);
  const abs = Math.abs(diffMin);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  const text = h >= 48 ? `${Math.round(h / 24)} days` : h > 0 ? `${h}h${m ? ` ${m}m` : ""}` : `${m} min`;
  return diffMin >= 0 ? `in ${text}` : `${text} ago`;
}

/** Next quarter-hour at least `minMinutes` from now, as IST date + time strings. */
export function suggestedDeparture(minMinutes = 60, now: Date = new Date()) {
  const t = new Date(now.getTime() + minMinutes * 60_000);
  const q = 15 * 60_000;
  const rounded = new Date(Math.ceil(t.getTime() / q) * q);
  return { date: istDate(rounded), time: istTime(rounded) };
}

/** Minutes until the moment (negative if in the past). */
export function minutesUntil(iso: string | Date, now: Date = new Date()) {
  return (new Date(iso).getTime() - now.getTime()) / 60_000;
}
