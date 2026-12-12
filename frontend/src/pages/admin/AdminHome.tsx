import clsx from "clsx";
import { BarChart3, CalendarCheck, CalendarClock, ClipboardCheck, IndianRupee, CreditCard, Droplets, LayoutDashboard, LucideIcon, Repeat, Settings, ShoppingBag, Truck, User, UserCheck, Users, Zap } from "lucide-react";
import { Link } from "react-router-dom";
import { ErrorBox } from "../../components/ui";
import { useAuth } from "../../context/AuthContext";
import { useFetch } from "../../hooks/useFetch";
import { useT } from "../../i18n";
import { get } from "../../services/api";
import { fmtDate, todayIST } from "../../utils/format";

type Tile = { to: string; label: string; icon: LucideIcon; count?: number; note?: string; alert?: "amber" | "rose" };

const ALERT_STYLES = {
  amber: { box: "border-2 border-amber-300 bg-amber-50", icon: "bg-amber-100 text-amber-700", note: "text-amber-800" },
  rose: { box: "border-2 border-rose-300 bg-rose-50", icon: "bg-rose-100 text-rose-700", note: "text-rose-800" },
};

function HomeTile({ tile }: { tile: Tile }) {
  const { t } = useT();
  const Icon = tile.icon;
  const alert = tile.alert ? ALERT_STYLES[tile.alert] : null;
  return (
    <Link to={tile.to} className={clsx("card flex min-h-[110px] flex-col justify-between gap-2 rounded-2xl p-4 transition active:scale-[.98]", alert ? alert.box : "hover:border-brand-200")}>
      <div className="flex items-start justify-between gap-2">
        <span className={clsx("rounded-xl p-2", alert ? alert.icon : "bg-brand-50 text-brand-700")}><Icon size={26} /></span>
        {tile.count !== undefined && <span className="text-3xl font-extrabold leading-none text-slate-800">{tile.count}</span>}
      </div>
      <div>
        <p className="text-base font-bold leading-snug text-slate-800 sm:text-lg">{t(tile.label)}</p>
        {tile.note && <p className={clsx("text-sm font-semibold", alert ? alert.note : "text-slate-500")}>{tile.note}</p>}
      </div>
    </Link>
  );
}

export default function AdminHome() {
  const { t } = useT();
  const { user } = useAuth();
  const { data: d, error, reload } = useFetch<any>(() => get("/admin/dashboard"), []);
  const n = (v: any) => (typeof v === "number" ? v : undefined);
  const orders = n(d?.pending_order_approvals);
  const subs = n(d?.pending_subscription_approvals) || 0;
  const payments = n(d?.pending_payment_verifications);
  const unassigned = n(d?.unassigned_today);

  const tiles: Tile[] = [
    { to: "/admin/instant-order", label: "Instant order", icon: Zap, note: t("Take an order yourself") },
    {
      to: "/admin/approvals", label: "New orders to approve", icon: ClipboardCheck, count: orders,
      alert: (orders || 0) + subs > 0 ? "amber" : undefined,
      note: [orders ? t("{n} waiting", { n: orders }) : "", subs ? t("+ {n} daily water", { n: subs }) : ""].filter(Boolean).join(" ") || undefined,
    },
    { to: "/admin/payments", label: "Check payments", icon: CreditCard, count: payments, alert: payments ? "amber" : undefined, note: payments ? t("{n} waiting", { n: payments }) : undefined },
    { to: "/admin/today", label: "Today's deliveries", icon: Truck, count: n(d?.deliveries_today), note: d ? t("{n} delivered", { n: d.completed_today }) : undefined },
    { to: "/admin/assignment", label: "Give deliveries to staff", icon: UserCheck, count: unassigned, alert: unassigned ? "rose" : undefined, note: unassigned ? t("{n} not given yet", { n: unassigned }) : undefined },
    { to: "/admin/subscriptions", label: "Daily water customers", icon: Repeat, count: n(d?.active_subscriptions) },
    { to: "/admin/orders", label: "All orders", icon: ShoppingBag },
    { to: "/admin/future", label: "Upcoming deliveries", icon: CalendarClock },
    { to: "/admin/customers", label: "Customers", icon: User },
    { to: "/admin/employees", label: "Delivery staff", icon: Users },
    { to: "/admin/attendance", label: "Staff attendance", icon: CalendarCheck, note: t("Mark who came today") },
    { to: "/admin/salary", label: "Staff salary", icon: IndianRupee, note: t("Who to pay, how much") },
    { to: "/admin/products", label: "Water and prices", icon: Droplets },
    { to: "/admin/reports", label: "Accounts", icon: BarChart3 },
    { to: "/admin/settings", label: "Settings", icon: Settings },
    { to: "/admin/dashboard", label: "Full summary", icon: LayoutDashboard },
  ];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">{t("Namaste, {name}", { name: user?.name || "" })}</h1>
        <p className="mt-0.5 text-base text-slate-600">{t("Today")}: {fmtDate(todayIST())}</p>
      </div>
      {error && <ErrorBox message="Could not load today's numbers." onRetry={reload} />}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {tiles.map((tile) => <HomeTile key={tile.to} tile={tile} />)}
      </div>
    </div>
  );
}
