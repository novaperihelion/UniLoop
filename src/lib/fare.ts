// Fare helpers. The app does not book cabs — fares are the creator's
// estimate, split equally between the people in the ride.

/** Rupees per person, rounded up so the group never falls short. */
export function shareFor(totalFare: number, people: number) {
  if (people <= 0) return totalFare;
  return Math.ceil(totalFare / people);
}

/** Rough default fare suggestions for Visakhapatnam routes (editable by the user). */
export function suggestedFare(fromKind?: string, toKind?: string) {
  if (fromKind === "AIRPORT" || toKind === "AIRPORT") return 650;
  if (fromKind === "RAILWAY" || toKind === "RAILWAY") return 400;
  return 350;
}

export function rupees(n: number) {
  return "₹" + n.toLocaleString("en-IN");
}

/** Validates an Indian mobile number (10 digits starting 6-9). Returns digits or null. */
export function normalisePhone(input: string) {
  let digits = input.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

/** Checks that an email belongs to the allowed domain (exact match, not a suffix trick). */
export function emailAllowed(email: string, domain: string) {
  const e = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return false;
  if (!domain) return true;
  return e.split("@")[1] === domain.toLowerCase();
}
