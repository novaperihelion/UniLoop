import { describe, expect, it } from "vitest";
import { emailAllowed, normalisePhone, shareFor } from "@/lib/fare";
import { buildExternalRideLinks, calculateSmartFare, formatDurationMin, getPlaceAddress } from "@/lib/routes";
import { formatDay, formatTime, istDate, istInputToISO, relativeFromNow } from "@/lib/time";

describe("time helpers (IST)", () => {
  it("converts IST input to UTC", () => {
    expect(istInputToISO("2026-12-24", "06:30")).toBe("2026-12-24T01:00:00.000Z");
    expect(istInputToISO("2026-12-24", "02:00")).toBe("2026-12-23T20:30:00.000Z");
  });

  it("shows UTC times in IST", () => {
    expect(formatTime("2026-12-24T01:00:00.000Z")).toBe("6:30 am");
    // 20:30 UTC on the 23rd is already the 24th in India.
    expect(istDate("2026-12-23T20:30:00.000Z")).toBe("2026-12-24");
  });

  it("labels today and tomorrow in IST, not UTC", () => {
    const now = new Date("2026-12-23T19:00:00.000Z"); // 00:30 IST on the 24th
    expect(formatDay("2026-12-24T10:00:00.000Z", now)).toBe("Today");
    expect(formatDay("2026-12-25T10:00:00.000Z", now)).toBe("Tomorrow");
  });

  it("relative time", () => {
    const now = new Date("2026-12-24T00:00:00.000Z");
    expect(relativeFromNow("2026-12-24T02:45:00.000Z", now)).toBe("in 2h 45m");
    expect(relativeFromNow("2026-12-24T00:20:00.000Z", now)).toBe("in 20 min");
  });

  it("rejects bad input", () => {
    expect(() => istInputToISO("24-12-2026", "6:30")).toThrow();
  });
});

describe("fare and validation helpers", () => {
  it("splits fare rounding up", () => {
    expect(shareFor(900, 4)).toBe(225);
    expect(shareFor(1000, 3)).toBe(334);
    expect(shareFor(500, 0)).toBe(500);
  });

  it("normalises Indian phone numbers", () => {
    expect(normalisePhone("+91 98765 43210")).toBe("9876543210");
    expect(normalisePhone("09876543210")).toBe("9876543210");
    expect(normalisePhone("12345")).toBeNull();
    expect(normalisePhone("5876543210")).toBeNull();
  });

  it("checks the email domain exactly", () => {
    expect(emailAllowed("a@iith.ac.in", "iith.ac.in")).toBe(true);
    expect(emailAllowed("a@fake-iith.ac.in", "iith.ac.in")).toBe(false);
    expect(emailAllowed("a@iith.ac.in.evil.com", "iith.ac.in")).toBe(false);
    expect(emailAllowed("not-an-email", "iith.ac.in")).toBe(false);
  });
});

describe("route smart fare and external deep links", () => {
  it("calculates smart cab fare rounded to ₹50 with airport fee", () => {
    const res = calculateSmartFare({ distanceKm: 60, durationMin: 70, isAirport: true });
    // 100 + 60*16 (960) + 70*1.5 (105) + 120 = 1285 -> rounds to 1300
    expect(res.totalFare).toBe(1300);
    expect(res.breakdown).toContain("airport/toll");
  });

  it("formats route duration minutes cleanly", () => {
    expect(formatDurationMin(42)).toBe("42 min");
    expect(formatDurationMin(60)).toBe("1h");
    expect(formatDurationMin(75)).toBe("1h 15m");
  });

  it("resolves Visakhapatnam presets and biases custom locations to Visakhapatnam", () => {
    expect(getPlaceAddress("campus")).toContain("GITAM");
    expect(getPlaceAddress("campus")).toContain("Rushikonda");
    expect(getPlaceAddress("NAD Junction")).toBe("NAD Junction, Visakhapatnam, Andhra Pradesh, India");
  });

  it("builds Uber, Rapido, and Google Maps deep links with coordinates when available", () => {
    const links = buildExternalRideLinks({
      fromPlace: "campus",
      toPlace: "vtz-airport",
      estimate: {
        distanceKm: 24.5,
        durationMin: 42,
        staticDurationMin: 38,
        suggestedFare: 650,
        fareBreakdown: "",
        startLocation: { latitude: 17.7815, longitude: 83.3772 },
        endLocation: { latitude: 17.7212, longitude: 83.2245 },
        source: "google_maps",
      },
    });
    expect(links.googleMapsUrl).toContain("google.com/maps/dir/");
    expect(links.googleMapsUrl).toContain("17.7815%2C83.3772");
    expect(links.uberUrl).toContain("m.uber.com/ul/");
    expect(links.uberUrl).toContain("17.7212");
    expect(links.rapidoUrl).toContain("rapido.bike");
  });
});
