import { describe, expect, it } from "vitest";
import { emailAllowed, normalisePhone, shareFor } from "@/lib/fare";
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
