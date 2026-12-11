import { Truck } from "lucide-react";
import { Link } from "react-router-dom";
import { BarChart, ErrorBox, PageHeader, Spinner, StatCard } from "../../components/ui";
import { useFetch } from "../../hooks/useFetch";
import { useT } from "../../i18n";
import { get } from "../../services/api";
import { addDays, fmtDate, fmtDateTime, inr, todayIST } from "../../utils/format";
import { Section } from "./shared";

const KIND_LABELS: Record<string, string> = { ORDER: "Order", SUBSCRIPTION: "Daily water", DELIVERY: "Delivery" };

export default function Dashboard() {
  const { t } = useT();
  const { data: d, loading, error, reload } = useFetch<any>(() => get("/admin/dashboard"), []);
  const trend = useFetch<any>(() => get("/reports/admin/daily_deliveries", { start_date: addDays(todayIST(), -6), end_date: todayIST() }), []);
  const cancels = useFetch<any[]>(() => get("/admin/cancellation-requests"), []);
  if (loading && !d) return <Spinner />;
  if (error || !d) return <ErrorBox message={error || "Unable to load"} onRetry={reload} />;
  return (
    <div className="space-y-6">
      <PageHeader title="Full summary" subtitle={t("All of today's numbers - {date}", { date: fmtDate(d.date) })} actions={<Link className="btn-primary btn-sm" to="/admin/today"><Truck size={16} /> {t("Today's deliveries")}</Link>} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Deliveries today" value={d.deliveries_today} to="/admin/today" />
        <StatCard label="Not given to anyone" value={d.unassigned_today} tone={d.unassigned_today ? "rose" : "slate"} hint={t("{n} sent back by staff", { n: d.rejected_awaiting_reassignment })} to="/admin/today?assigned=no" />
        <StatCard label="Given to staff" value={d.assigned_today} tone="amber" to="/admin/today?status=ASSIGNED,ACCEPTED" />
        <StatCard label="Delivered" value={d.completed_today} tone="emerald" to="/admin/today?status=DELIVERED" />
        <StatCard label="Cans today" value={d.total_cans_today} tone="aqua" to="/admin/today" />
        <StatCard label="Money received today" value={inr(d.daily_revenue)} tone="emerald" hint="Checked payments only" to="/admin/payments?status=VERIFIED" />
        <StatCard label="Money due" value={inr(d.outstanding_payments)} tone="rose" hint="Delivered but not paid" to="/admin/today?all=1&status=DELIVERED&payment_status=UNPAID" />
        <StatCard label="Daily water customers" value={d.active_subscriptions} to="/admin/subscriptions?status=ACTIVE" />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Link to="/admin/approvals" className="card block p-4 hover:border-brand-200"><p className="text-sm text-slate-500">{t("Orders waiting for approval")}</p><p className="text-3xl font-bold text-amber-600">{d.pending_order_approvals}</p></Link>
        <Link to="/admin/payments" className="card block p-4 hover:border-brand-200"><p className="text-sm text-slate-500">{t("Payments to check")}</p><p className="text-3xl font-bold text-amber-600">{d.pending_payment_verifications}</p></Link>
        <Link to="/admin/subscriptions" className="card block p-4 hover:border-brand-200"><p className="text-sm text-slate-500">{t("Daily water requests waiting")}</p><p className="text-3xl font-bold text-amber-600">{d.pending_subscription_approvals}</p></Link>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Today's cans by water type"><div className="p-4"><BarChart data={d.by_product.map((p: any) => ({ label: p.name, value: p.quantity }))} /></div></Section>
        <Section title="Cans per day (last 7 days)"><div className="p-4">{trend.loading ? <Spinner /> : <BarChart data={(trend.data?.rows || []).map((r: any) => ({ label: fmtDate(r.period), value: r.cans }))} />}</div></Section>
      </div>
      <Section title={t("Cancel requests ({n})", { n: cancels.data?.length ?? 0 })}>
        {!cancels.data?.length ? <p className="p-4 text-sm text-slate-500">{t("No cancel requests.")}</p> : (
          <ul className="divide-y divide-slate-50">{cancels.data.map((c) => (
            <li key={c.kind + c.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
              <span><b>{c.customer}</b> <span className="text-slate-500">({t(KIND_LABELS[c.kind] || c.kind)} {c.reference})</span>: {c.reason}</span>
              <Link className="btn-secondary btn-sm" to={c.kind === "ORDER" ? "/admin/orders" : c.kind === "SUBSCRIPTION" ? "/admin/subscriptions" : "/admin/future"}>{t("Open")}</Link>
            </li>))}</ul>
        )}
      </Section>
      <p className="text-xs text-slate-500">{t("Daily water deliveries were last made: {when}", { when: d.scheduler.last_run_at ? fmtDateTime(d.scheduler.last_run_at) : t("never - the daily scheduler is not running. Tell your technical helper.") })}</p>
    </div>
  );
}
