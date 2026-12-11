const TZ = "Asia/Kolkata";

export function inr(value: number | string | null | undefined): string {
  const n = Number(value ?? 0);
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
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

/** "07:30" -> "07:30 AM" */
export function fmtTime(value?: string | null): string {
  if (!value) return "-";
  const [h, m] = value.split(":").map(Number);
  const suffix = h >= 12 ? "PM" : "AM";
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${String(hh).padStart(2, "0")}:${String(m).padStart(2, "0")} ${suffix}`;
}

/** ISO UTC timestamp -> "11-12-2026 03:45 PM" in Asia/Kolkata */
export function fmtDateTime(value?: string | null): string {
  if (!value) return "-";
  const date = new Date(value);
  if (isNaN(date.getTime())) return "-";
  const time = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: true }).format(date);
  return `${fmtDate(value)} ${time}`;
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
