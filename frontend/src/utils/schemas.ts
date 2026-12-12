import { z } from "zod";

export const MOBILE_RE = /^[6-9]\d{9}$/;

/** Accepts +91 / spaces; yields a clean 10 digit number. */
export function normalizeMobile(v: string): string {
  let d = (v || "").replace(/[\s\-()]/g, "");
  if (d.startsWith("+91")) d = d.slice(3);
  else if (d.startsWith("91") && d.length === 12) d = d.slice(2);
  else if (d.startsWith("0") && d.length === 11) d = d.slice(1);
  return d;
}

export const mobileSchema = z
  .string()
  .min(1, "Mobile number is required")
  .transform(normalizeMobile)
  .refine((v) => MOBILE_RE.test(v), "Enter a valid 10-digit mobile number");

const optionalText = (max: number) => z.string().max(max, `Maximum ${max} characters`).optional().or(z.literal(""));

export const emailSchema = z.string().email("Enter a valid email address").optional().or(z.literal(""));

export const addressSchema = z.object({
  house_no: z.string().trim().min(1, "House / plot number is required").max(50),
  colony: z.string().trim().min(2, "Street / colony is required").max(120),
  floor: z.string().trim().min(1, "Floor number is required").max(20),
  building: optionalText(120),
  landmark: optionalText(160),
  pincode: z.string().regex(/^\d{6}$/, "PIN code must be 6 digits").optional().or(z.literal("")),
  area_id: z.string().optional().nullable().or(z.literal("")),
});

export const customerSchema = z.object({
  name: z.string().trim().min(2, "Full name is required").max(100),
  mobile: mobileSchema,
  email: emailSchema,
});

export const orderSchema = z.object({
  customer: customerSchema,
  address: addressSchema,
  quantities: z.record(z.string(), z.coerce.number().int().min(0).max(500)),
  delivery_date: z.string().min(1, "Choose a delivery date"),
  delivery_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Choose a delivery time"),
  instructions: optionalText(500),
}).refine((v) => Object.values(v.quantities).some((q) => Number(q) > 0), {
  path: ["quantities"],
  message: "Select at least one can",
});

export const subscriptionSchema = z.object({
  address: addressSchema,
  quantities: z.record(z.string(), z.coerce.number().int().min(0).max(200)),
  start_date: z.string().min(1, "Choose a start date"),
  preferred_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Choose a time"),
  instructions: optionalText(500),
}).refine((v) => Object.values(v.quantities).some((q) => Number(q) > 0), {
  path: ["quantities"],
  message: "Select a daily quantity for at least one quality",
});

export const staffLoginSchema = z.object({
  identifier: z.string().trim().min(2, "Enter your mobile, username, email or employee code"),
  password: z.string().min(1, "Password is required"),
});

export const otpRequestSchema = z.object({ mobile: mobileSchema });
export const otpVerifySchema = z.object({ otp: z.string().regex(/^\d{6}$/, "Enter the 6-digit OTP") });
export const registerSchema = z.object({
  name: z.string().trim().min(2, "Full name is required").max(100),
  mobile: mobileSchema,
  email: emailSchema,
});

export const usernameSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z][A-Za-z0-9._-]{2,29}$/, "3-30 characters, start with a letter; letters, digits, . _ - only")
  .optional()
  .or(z.literal(""));
export const customerLoginSchema = z.object({
  identifier: z.string().trim().min(3, "Enter your mobile number or username"),
  password: z.string().min(1, "Password is required"),
});
/** Customer password rules; the minimum length is a server setting (default 8). */
const customerPassword = (min: number) => z.string().min(min, `At least ${min} character${min === 1 ? "" : "s"}`).max(128);
export const customerRegisterPasswordSchema = (min = 8) => z
  .object({ name: registerSchema.shape.name, mobile: mobileSchema, username: usernameSchema, email: emailSchema, password: customerPassword(min), confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "Passwords do not match" });
export const changePasswordSchema = (min = 8) => z
  .object({ current_password: z.string().min(1, "Enter your current password"), new_password: customerPassword(min), confirm: z.string() })
  .refine((v) => v.new_password === v.confirm, { path: ["confirm"], message: "Passwords do not match" });

export const reasonSchema = z.object({ reason: z.string().trim().min(3, "Please give a reason (at least 3 characters)").max(500) });

export const VEHICLES = ["Auto", "Scooty", "Bike", "Cycle", "Other"] as const;
const timeOrEmpty = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Choose a time").optional().or(z.literal(""));
const optionalMobile = z.string().optional().or(z.literal("")).transform((v) => (v ? normalizeMobile(v) : "")).refine((v) => !v || MOBILE_RE.test(v), "Enter a valid 10-digit mobile number");

/** Login IDs are small letters and digits; capitals and spaces typed by mistake are cleaned up. */
export const loginIdSchema = z.string().transform((v) => v.replace(/\s+/g, "").toLowerCase())
  .refine((v) => /^[a-z0-9_-]{2,20}$/.test(v), "Login ID: 2 to 20 letters or digits");

export const employeeSchema = z.object({
  full_name: z.string().trim().min(2, "Name is required"),
  employee_code: loginIdSchema,
  password: z.string().min(4, "At least 4 characters"),
  contact_number: optionalMobile,
  mobile: optionalMobile,
  duty_start: timeOrEmpty,
  duty_end: timeOrEmpty,
  vehicle: z.enum(VEHICLES).optional().or(z.literal("")),
  capacity: z.string().regex(/^[1-9]\d{0,2}$/, "Capacity: 1 to 500 cans").refine((v) => Number(v) <= 500, "Capacity: 1 to 500 cans").optional().or(z.literal("")),
  address: optionalText(300),
  joining_date: z.string().optional(),
  monthly_salary: z.string().regex(/^\d{1,8}(\.\d{1,2})?$/, "Salary: write only the amount in rupees").optional().or(z.literal("")),
  leaving_date: z.string().optional(),
});

export const productSchema = z.object({
  name: z.string().trim().min(2, "Name is required").max(80),
  description: optionalText(400),
  price: z.coerce.number().gt(0, "Price must be greater than 0"),
  display_order: z.coerce.number().int().min(0),
  available: z.boolean(),
});

export const upiSchema = z.string().regex(/^[A-Za-z0-9.\-_]{2,256}@[A-Za-z]{2,64}$/, "Enter a valid UPI ID, e.g. name@bank");
