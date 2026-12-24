import { describe, expect, it } from "vitest";
import { buildUpiLink, computeDemandClusters, findEnRouteMatches } from "@/lib/corridor";
import { emailAllowed, normalisePhone, shareFor } from "@/lib/fare";
import { cabFitFor, formatTripCode } from "@/lib/luggage";
import { findSimilarOpenRides, matchesPlace } from "@/lib/places-match";
import { buildExternalRideLinks, calculateSmartFare, formatDurationMin, getPlaceAddress } from "@/lib/routes";
import { formatDay, formatTime, istDate, istInputToISO, relativeFromNow } from "@/lib/time";
import { buildRideIcs, buildSafetyWhatsAppUrl, computeUserImpact } from "@/lib/travel-utils";
import type { MyRide, Place, Ride } from "@/lib/types";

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

describe("smart place matching and duplicate ride detection", () => {
  const placesById: Record<string, Place> = {
    campus: { id: "campus", name: "GITAM Campus, Rushikonda", short_name: "GITAM Rushikonda", kind: "CAMPUS", sort_order: 1 },
    "vtz-airport": { id: "vtz-airport", name: "Visakhapatnam Intl Airport (VTZ)", short_name: "Airport (VTZ)", kind: "AIRPORT", sort_order: 2 },
  };

  it("matches Google Places predictions against preset campus & airport hubs", () => {
    expect(matchesPlace("GITAM, Gandhi Nagar, Rushikonda", "campus", placesById)).toBe(true);
    expect(matchesPlace("Visakhapatnam International Airport", "vtz-airport", placesById)).toBe(true);
    expect(matchesPlace("NAD Flyover", "NAD Junction", placesById)).toBe(true);
    expect(matchesPlace("MVP Colony", "vtz-airport", placesById)).toBe(false);
  });

  it("finds similar OPEN rides within 60 minutes to prevent duplicate posts", () => {
    const baseMs = new Date("2026-12-25T10:00:00.000Z").getTime();
    const makeRide = (id: string, offsetMin: number, status: Ride["status"] = "OPEN"): Ride => ({
      id,
      from_place: "GITAM, Gandhi Nagar, Rushikonda",
      to_place: "vtz-airport",
      depart_at: new Date(baseMs + offsetMin * 60_000).toISOString(),
      seats_total: 4,
      member_count: status === "FULL" ? 4 : 2,
      seats_left: status === "FULL" ? 0 : 2,
      est_fare: 650,
      share_now: 325,
      share_if_join: 217,
      status,
      note: null,
      trip_code: null,
      creator_id: "u1",
      creator_name: "Rohan",
      creator_no_shows: 0,
      creator_completed_rides: 2,
      time_version: 1,
      created_at: new Date(baseMs).toISOString(),
      women_only: false,
      all_members_female: false,
      i_am_member: false,
      i_am_waitlisted: false,
      waitlist_count: 0,
      total_bags: 2,
    });

    const matches = findSimilarOpenRides(
      [makeRide("close", 25), makeRide("far", 120), makeRide("full", 10, "FULL")],
      {
        fromPlace: "campus",
        toPlace: "Visakhapatnam International Airport",
        departAtIso: new Date(baseMs).toISOString(),
        placesById,
      },
    );
    expect(matches.map((m) => m.id)).toEqual(["close"]);
  });

  it("calculates cab boot fit and formats flight vs train codes", () => {
    expect(cabFitFor(4, 2).needsSuv).toBe(false);
    expect(cabFitFor(4, 5).needsSuv).toBe(true);
    expect(cabFitFor(6, 2).needsSuv).toBe(true);
    expect(formatTripCode("6e-512")).toBe("✈ 6E-512");
    expect(formatTripCode("12727")).toBe("🚆 12727");
  });

  it("matches Visakhapatnam corridor en-route rides, demand clusters, and UPI deep links", () => {
    const baseMs = new Date("2026-12-25T10:00:00.000Z").getTime();
    const airportRide: Ride = {
      id: "r-airport",
      from_place: "campus",
      to_place: "vtz-airport",
      depart_at: new Date(baseMs).toISOString(),
      seats_total: 4,
      member_count: 2,
      seats_left: 2,
      est_fare: 650,
      share_now: 325,
      share_if_join: 217,
      status: "OPEN",
      note: null,
      trip_code: "6E-512",
      creator_id: "u1",
      creator_name: "Rohan",
      creator_no_shows: 0,
      creator_completed_rides: 2,
      time_version: 1,
      created_at: new Date(baseMs).toISOString(),
      women_only: false,
      all_members_female: false,
      i_am_member: false,
      i_am_waitlisted: false,
      waitlist_count: 0,
      total_bags: 2,
    };

    // Searching GITAM -> NAD Junction finds the GITAM -> Airport cab passing NAD on the way!
    const enRoute = findEnRouteMatches([airportRide], {
      fromFilter: "campus",
      toFilter: "NAD Junction",
      alreadyMatchedIds: new Set(),
      herMode: false,
      placesById,
    });
    expect(enRoute).toHaveLength(1);
    expect(enRoute[0].ride.id).toBe("r-airport");

    // Reverse search (Airport -> GITAM) should NOT match outbound cab
    const wrongDir = findEnRouteMatches([airportRide], {
      fromFilter: "vtz-airport",
      toFilter: "campus",
      alreadyMatchedIds: new Set(),
      herMode: false,
      placesById,
    });
    expect(wrongDir).toHaveLength(0);

    const clusters = computeDemandClusters([airportRide], new Date(baseMs));
    expect(clusters).toHaveLength(1);
    expect(clusters[0].rideCount).toBe(1);

    const upi = buildUpiLink({ upiId: "rohan@okaxis", payeeName: "Rohan", amount: 163, note: "UniLoop Cab" });
    expect(upi).toContain("upi://pay?");
    expect(upi).toContain("pa=rohan%40okaxis");
    expect(upi).toContain("am=163");
  });

  it("computes fare savings and CO2 avoided, exports .ics with alarms, and targets saved family WhatsApp", () => {
    const sharedRide: MyRide = {
      id: "r-impact-1",
      from_place: "campus",
      to_place: "vtz-airport",
      depart_at: "2026-12-25T10:00:00.000Z",
      seats_total: 4,
      member_count: 3,
      seats_left: 1,
      est_fare: 600,
      share_now: 200,
      share_if_join: 150,
      status: "COMPLETED",
      note: "Meet at GITAM Main Gate",
      trip_code: "6E-512",
      creator_id: "u1",
      creator_name: "Asha",
      creator_no_shows: 0,
      creator_completed_rides: 3,
      time_version: 1,
      created_at: "2026-12-24T10:00:00.000Z",
      women_only: false,
      all_members_female: false,
      i_am_member: true,
      i_am_waitlisted: false,
      waitlist_count: 0,
      total_bags: 3,
      joined_at: "2026-12-24T10:00:00.000Z",
      confirmed_at: "2026-12-25T07:00:00.000Z",
      accepted_version: 1,
      my_bags: 1,
      my_at_pickup_at: null,
      my_paid_at: null,
      my_paid_confirmed_at: null,
      cab_plate: "AP 31 TV 4821",
      cab_model: "White Swift Dzire",
      payer_upi: "asha@okaxis",
      needs_time_accept: false,
      needs_confirm: false,
    };

    const cancelledRide: MyRide = { ...sharedRide, id: "r-cancelled", status: "CANCELLED" };

    const impact = computeUserImpact([sharedRide, cancelledRide], placesById, {
      "campus->vtz-airport": {
        distanceKm: 24,
        durationMin: 40,
        staticDurationMin: 36,
        suggestedFare: 600,
        fareBreakdown: "",
        source: "google_maps",
      },
    });
    // Saved: 600 - 200 = 400; CO2: (2/3) * 24 * 0.15 = 2.4 kg
    expect(impact.sharedTrips).toBe(1);
    expect(impact.totalSavedRs).toBe(400);
    expect(impact.co2SavedKg).toBe(2.4);

    const ics = buildRideIcs({
      rideId: sharedRide.id,
      fromName: "GITAM Campus, Rushikonda",
      toName: "Visakhapatnam Intl Airport",
      departAtIso: sharedRide.depart_at,
      durationMin: 40,
      estShareRs: 200,
      tripCode: "6E-512",
      cabPlate: "AP 31 TV 4821",
    });
    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain("TRIGGER:-PT3H");
    expect(ics).toContain("TRIGGER:-PT45M");
    expect(ics).toContain("AP 31 TV 4821");
    expect(ics).toContain("GITAM Campus\\, Rushikonda");

    expect(buildSafetyWhatsAppUrl("Safe trip!", "9876543210")).toBe(
      "https://wa.me/919876543210?text=Safe%20trip!",
    );
    expect(buildSafetyWhatsAppUrl("Safe trip!", null)).toBe(
      "https://wa.me/?text=Safe%20trip!",
    );
  });
});
