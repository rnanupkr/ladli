import { describe, expect, it } from "vitest";
import { mobileSchema, normalizeMobile, orderSchema, reasonSchema, staffLoginSchema, subscriptionSchema, upiSchema } from "./schemas";

const address = { house_no: "12", colony: "Malviya Nagar", floor: "2" };
const customer = { name: "Asha Sharma", mobile: "9876543210" };

describe("mobile numbers", () => {
  it("normalizes +91, 91 and 0 prefixes", () => {
    expect(normalizeMobile("+91 98765 43210")).toBe("9876543210");
    expect(normalizeMobile("919876543210")).toBe("9876543210");
    expect(normalizeMobile("09876543210")).toBe("9876543210");
  });
  it("accepts valid and rejects invalid numbers", () => {
    expect(mobileSchema.safeParse("+919876543210").success).toBe(true);
    expect(mobileSchema.safeParse("1234567890").success).toBe(false);
    expect(mobileSchema.safeParse("98765").success).toBe(false);
    expect(mobileSchema.safeParse("").success).toBe(false);
  });
});

describe("order form", () => {
  const base = { customer, address, quantities: { a: 2, b: 0 }, delivery_date: "2026-12-12", delivery_time: "10:00" };
  it("accepts a valid order", () => {
    expect(orderSchema.safeParse(base).success).toBe(true);
  });
  it("requires at least one can", () => {
    const r = orderSchema.safeParse({ ...base, quantities: { a: 0, b: 0 } });
    expect(r.success).toBe(false);
    expect(JSON.stringify(r.error?.issues)).toContain("Select at least one can");
  });
  it("requires the mandatory address fields", () => {
    const r = orderSchema.safeParse({ ...base, address: { ...address, floor: "" } });
    expect(r.success).toBe(false);
  });
  it("rejects a bad pincode and a malformed time", () => {
    expect(orderSchema.safeParse({ ...base, address: { ...address, pincode: "12" } }).success).toBe(false);
    expect(orderSchema.safeParse({ ...base, delivery_time: "25:00" }).success).toBe(false);
  });
  it("coerces string quantities from inputs", () => {
    const r = orderSchema.safeParse({ ...base, quantities: { a: "3" } });
    expect(r.success).toBe(true);
  });
});

describe("other schemas", () => {
  it("subscription needs a daily quantity", () => {
    const ok = { address, quantities: { a: 1 }, start_date: "2026-12-12", preferred_time: "07:00" };
    expect(subscriptionSchema.safeParse(ok).success).toBe(true);
    expect(subscriptionSchema.safeParse({ ...ok, quantities: { a: 0 } }).success).toBe(false);
  });
  it("mandatory reasons must be meaningful", () => {
    expect(reasonSchema.safeParse({ reason: "  " }).success).toBe(false);
    expect(reasonSchema.safeParse({ reason: "ok" }).success).toBe(false);
    expect(reasonSchema.safeParse({ reason: "Customer not at home" }).success).toBe(true);
  });
  it("validates UPI ids", () => {
    expect(upiSchema.safeParse("laadli@okbank").success).toBe(true);
    expect(upiSchema.safeParse("not-a-upi").success).toBe(false);
  });
  it("staff login needs both fields", () => {
    expect(staffLoginSchema.safeParse({ identifier: "EMP001", password: "" }).success).toBe(false);
    expect(staffLoginSchema.safeParse({ identifier: "EMP001", password: "x" }).success).toBe(true);
  });
});
