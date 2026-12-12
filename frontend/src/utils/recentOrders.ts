/**
 * Orders placed without an account are remembered on this phone, so "My order" can open them again
 * (with the private link, so paying and cancelling still work) even if the customer lost the link or forgot the number.
 */
export interface RecentOrder { ref: string; token: string; date: string; cans: number; total: number; placed_at: number }
const KEY = "le_recent_orders";
const MAX = 5;
const MAX_AGE_MS = 60 * 24 * 3600 * 1000;

export function getRecentOrders(): RecentOrder[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || "[]") as RecentOrder[];
    const now = Date.now();
    return Array.isArray(list) ? list.filter((o) => o && o.token && o.ref && now - (o.placed_at || 0) < MAX_AGE_MS).slice(0, MAX) : [];
  } catch { return []; }
}

export function rememberOrder(o: Omit<RecentOrder, "placed_at">) {
  try {
    const rest = getRecentOrders().filter((x) => x.token !== o.token);
    localStorage.setItem(KEY, JSON.stringify([{ ...o, placed_at: Date.now() }, ...rest].slice(0, MAX)));
  } catch { /* private mode: nothing to remember */ }
}

export function forgetOrders() {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}
