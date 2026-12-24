// Luggage boot-space calculator & flight/train code formatter.

export interface CabFit {
  cab: string;
  label: string;
  needsSuv: boolean;
}

/**
 * Estimates whether the group's suitcases will fit in a standard Indian cab
 * (Hatchback / Sedan) or require an SUV (Innova / Ertiga).
 */
export function cabFitFor(seatsTotal: number, totalBags: number): CabFit {
  if (seatsTotal >= 5 || totalBags >= 5) {
    return {
      cab: totalBags > 6 ? "SUV + carrier" : "SUV / Innova",
      label: totalBags > 6 ? "Heavy luggage · SUV + carrier" : "Needs SUV / Innova",
      needsSuv: true,
    };
  }
  if (totalBags >= 3) {
    return {
      cab: "Sedan",
      label: "Sedan boot fits",
      needsSuv: false,
    };
  }
  return {
    cab: "Hatchback / Sedan",
    label: "Compact / Sedan fits",
    needsSuv: false,
  };
}

export function normalizeTripCode(raw?: string | null): string {
  return (raw ?? "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** Formats a flight or train code with the right transport symbol. */
export function formatTripCode(raw: string): string {
  const clean = raw.trim().toUpperCase();
  // Indian train numbers are 4-5 digits (e.g. 12727, 12864, 20833)
  if (/^\d{4,5}$/.test(clean)) return `🚆 ${clean}`;
  return `✈ ${clean}`;
}

export const BAG_OPTIONS = [
  { value: 0, label: "Backpack only", short: "0 bags" },
  { value: 1, label: "1 large bag", short: "1 bag" },
  { value: 2, label: "2 large bags", short: "2 bags" },
  { value: 3, label: "3+ bags", short: "3 bags" },
] as const;
