import { Link } from "react-router-dom";
import { BarChart, ErrorBox, PageHeader, Spinner, StatCard } from "../../components/ui";
import { useFetch } from "../../hooks/useFetch";
import { get } from "../../services/api";
import { addDays, fmtDate, fmtDateTime, inr, todayIST } from "../../utils/format";
import { Section } from "./shared";

export default function Dashboard() {
  const { data: d, loading, error, reload } = useFetch<any>(() => get("/admin/dashboard"), []);
  const trend = useFetch<any>(() => get("/reports/admin/daily_deliveries", { start_date: addDays(todayIST(), -6), end_date: todayIST() }), []);
  const cancels = useFetch<any[]>(() => get("/admin/cancellation-requests"), []);
  if (loading && !d) return <Spinner />;
  if (error || !d) return <ErrorBox message={error || "Unable to load"} onRetry={reload} />;
  return (
    <div className="space-y-6">
      <PageHeader title="Dashboard" subtitle={`Overview for ${fmtDate(d.date)}`} actions={<Link className="btn-primary btn-sm" to="/admin/today">Open today's deliveries</Link>} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Deliveries today" value={d.deliveries_today} />
        <StatCard label="Unassigned" value={d.unassigned_today} tone={d.unassigned_today ? "rose" : "slate"} hint={`${d.rejected_awaiting_reassignment} rejected awaiting reassignment`} />
        <StatCard label="Assigned" value={d.assigned_today} tone="amber" />
        <StatCard label="Completed" value={d.completed_today} tone="emerald" />
        <StatCard label="Total cans today" value={d.total_cans_today} tone="aqua" />
        <StatCard label="Revenue today" value={inr(d.daily_revenue)} tone="emerald" hint="Verified payments" />
        <StatCard label="Outstanding" value={inr(d.outstanding_payments)} tone="rose" hint="Delivered but unpaid" />
        <StatCard label="Active subscriptions" value={d.active_subscriptions} />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Link to="/admin/approvals" className="card block p-4 hover:border-brand-200"><p className="text-sm text-slate-500">Orders awaiting approval</p><p className="text-3xl font-bold text-amber-600">{d.pending_order_approvals}</p></Link>
        <Link to="/admin/payments" className="card block p-4 hover:border-brand-200"><p className="text-sm text-slate-500">Payments to verify</p><p className="text-3xl font-bold text-amber-600">{d.pending_payment_verifications}</p></Link>
        <Link to="/admin/subscriptions" className="card block p-4 hover:border-brand-200"><p className="text-sm text-slate-500">Subscriptions awaiting approval</p><p className="text-3xl font-bold text-amber-600">{d.pending_subscription_approvals}</p></Link>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Today's cans by quality"><div className="p-4"><BarChart data={d.by_product.map((p: any) => ({ label: p.name, value: p.quantity }))} /></div></Section>
        <Section title="Cans per day (last 7 days)"><div className="p-4">{trend.loading ? <Spinner /> : <BarChart data={(trend.data?.rows || []).map((r: any) => ({ label: fmtDate(r.period), value: r.cans }))} />}</div></Section>
      </div>
      <Section title={`Cancellation requests (${cancels.data?.length ?? 0})`}>
        {!cancels.data?.length ? <p className="p-4 text-sm text-slate-500">No pending cancellation requests.</p> : (
          <ul className="divide-y divide-slate-50">{cancels.data.map((c) => (
            <li key={c.kind + c.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
              <span><b>{c.reference}</b> <span className="text-slate-500">({c.kind.toLowerCase()})</span> - {c.customer}: {c.reason}</span>
              <Link className="btn-secondary btn-sm" to={c.kind === "ORDER" ? "/admin/orders" : c.kind === "SUBSCRIPTION" ? "/admin/subscriptions" : "/admin/future"}>Review</Link>
            </li>))}</ul>
        )}
      </Section>
      <p className="text-xs text-slate-500">Delivery scheduler last ran: {d.scheduler.last_run_at ? fmtDateTime(d.scheduler.last_run_at) : "never - make sure the scheduler service is running"}.</p>
    </div>
  );
}
