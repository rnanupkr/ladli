import { describe, expect, it } from "vitest";
import { addDays, fmtDate, fmtDateTime, fmtTime, inr, titleCase } from "./format";

describe("formatting", () => {
  it("formats rupees with Indian grouping", () => {
    expect(inr(1234567.5)).toBe("₹12,34,567.50");
    expect(inr(0)).toBe("₹0");
    expect(inr(100)).toBe("₹100"); // no ".00" on whole rupees
    expect(inr("40.00")).toBe("₹40");
    expect(inr(null)).toBe("₹0");
  });
  it("formats business dates as DD-MM-YYYY", () => {
    expect(fmtDate("2026-12-11")).toBe("11-12-2026");
    expect(fmtDate(null)).toBe("-");
  });
  it("formats 12-hour times", () => {
    expect(fmtTime("00:05")).toBe("12:05 AM");
    expect(fmtTime("12:00")).toBe("12:00 PM");
    expect(fmtTime("17:30")).toBe("05:30 PM");
  });
  it("converts UTC timestamps to Asia/Kolkata", () => {
    // 20:00 UTC on the 10th is 01:30 AM IST on the 11th.
    expect(fmtDateTime("2026-12-10T20:00:00Z")).toBe("11-12-2026 01:30 AM");
  });
  it("adds days across month boundaries", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });
  it("title-cases status codes", () => {
    expect(titleCase("PAYMENT_SUBMITTED")).toBe("Payment Submitted");
  });
});
