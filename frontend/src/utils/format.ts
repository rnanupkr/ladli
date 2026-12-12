import { currentLang } from "../i18n";

const TZ = "Asia/Kolkata";

export function inr(value: number | string | null | undefined): string {
  const n = Number(value ?? 0);
  // Whole rupees are shown without ".00" (₹100); paise only when there are some (₹100.50).
  const whole = Math.abs(n * 100 - Math.round(n) * 100) < 0.5;
  const digits = whole ? 0 : 2;
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);
}

/** Address line built by the server ("12, Colony, Floor 1, Near temple, Jaipur") in the chosen language. */
export function fmtAddress(text?: string | null, lang = currentLang()): string {
  if (!text) return "-";
  if (lang !== "hi") return text.replace(/\bFloor Ground\b/g, "Ground floor");
  return text
    .replace(/\bFloor Ground\b/g, "नीचे")
    .replace(/\bFloor ([^,]+)/g, "$1 मंज़िल")
    .replace(/\bNear (?:near )?([^,]+)/gi, "$1 के पास");
}

/** "2026-12-11" (business date) -> "11-12-2026"; ISO datetimes are converted to IST first. */
export function fmtDate(value?: string | null): string {
  if (!value) return "-";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split("-");
    return `${d}-${m}-${y}`;
  }
  const date = new Date(value);
  if (isNaN(date.getTime())) return "-";
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric" }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value;
  return `${get("day")}-${get("month")}-${get("year")}`;
}

/** Hindi clock words: "सुबह 7:30", "शाम 5:45". */
function hiTime(h: number, m: number) {
  const part = h >= 4 && h < 12 ? "सुबह" : h >= 12 && h < 16 ? "दोपहर" : h >= 16 && h < 20 ? "शाम" : "रात";
  return `${part} ${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")}`;
}

/** "07:30" -> "07:30 AM" (English) / "सुबह 7:30" (Hindi) */
export function fmtTime(value?: string | null): string {
  if (!value) return "-";
  const [h, m] = value.split(":").map(Number);
  if (currentLang() === "hi") return hiTime(h, m);
  const suffix = h >= 12 ? "PM" : "AM";
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${String(hh).padStart(2, "0")}:${String(m).padStart(2, "0")} ${suffix}`;
}

/** ISO UTC timestamp -> "11-12-2026 03:45 PM" in Asia/Kolkata */
export function fmtDateTime(value?: string | null): string {
  if (!value) return "-";
  const date = new Date(value);
  if (isNaN(date.getTime())) return "-";
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(date);
  const hh = parts.find((p) => p.type === "hour")?.value || "00", mm = parts.find((p) => p.type === "minute")?.value || "00";
  return `${fmtDate(value)} ${fmtTime(`${hh === "24" ? "00" : hh}:${mm}`)}`;
}

export function titleCase(s?: string | null): string {
  if (!s) return "";
  return s.toLowerCase().replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function todayIST(): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  return parts; // en-CA => YYYY-MM-DD
}

export function addDays(iso: string, days: number): string {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function telLink(mobile?: string) {
  return mobile ? `tel:+91${mobile}` : undefined;
}

export function waLink(mobile: string, text: string) {
  return `https://wa.me/91${mobile}?text=${encodeURIComponent(text)}`;
}

/** "2026-12" -> "December 2026" / "दिसंबर 2026" */
export function fmtMonth(ym?: string | null): string {
  if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return "-";
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(currentLang() === "hi" ? "hi-IN" : "en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
}

/** "2026-12-11" -> "Fri" / "शुक्र" */
export function fmtWeekday(iso?: string | null, long = false): string {
  if (!iso) return "";
  return new Date(iso + "T00:00:00Z").toLocaleDateString(currentLang() === "hi" ? "hi-IN" : "en-IN", { weekday: long ? "long" : "short", timeZone: "UTC" });
}

export function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

/** Current clock time in Jaipur as "HH:MM". */
export function nowIST(): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date()).replace("24:", "00:");
}

export const minutesOf = (hhmm: string) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };

/** A number of days split into years / months / days (the caller writes the words, so they can be translated). */
export function spanParts(days: number): { years: number; months: number; days: number } {
  const years = Math.floor(days / 365);
  const months = Math.floor((days - years * 365) / 30);
  return { years, months, days: days - years * 365 - months * 30 };
}
