import { zodResolver } from "@hookform/resolvers/zod";
import { MapPin, Phone } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate, useParams } from "react-router-dom";
import { z } from "zod";
import { ReasonDialog } from "../../components/forms";
import ReportTable from "../../components/ReportTable";
import { useToast } from "../../components/Toast";
import { EmptyState, ErrorBox, Field, KeyValue, Modal, PageHeader, Pagination, Spinner, StatCard, StatusBadge } from "../../components/ui";
import { useConfig } from "../../context/ConfigContext";
import { useAuth } from "../../context/AuthContext";
import { useDebounced, useFetch } from "../../hooks/useFetch";
import { get, parseError, post } from "../../services/api";
import { fmtDate, fmtDateTime, fmtTime, inr, telLink, todayIST } from "../../utils/format";
import { FilterBar } from "../admin/shared";

function Items({ items }: { items: any[] }) {
  return <div className="flex flex-wrap gap-1.5">{items.map((i) => <span key={i.product_id} className="rounded-lg bg-brand-50 px-2.5 py-1.5 text-base font-bold text-brand-800">{i.quantity} x {i.name}</span>)}</div>;
}

export function DeliveryCard({ d, onChanged, detail }: { d: any; onChanged: () => void; detail?: boolean }) {
  const toast = useToast();
  const [reject, setReject] = useState(false);
  const [complete, setComplete] = useState(false);
  const [busy, setBusy] = useState(false);
  const overdue = d.delivery_date < todayIST() && ["ASSIGNED", "ACCEPTED"].includes(d.delivery_status);
  async function act(path: string, msg: string) {
    setBusy(true);
    try { await post(`/employee/deliveries/${d.id}/${path}`, {}); toast.success(msg); onChanged(); } catch (e) { toast.error(parseError(e).message); } finally { setBusy(false); setComplete(false); }
  }
  return (
    <article className={`card space-y-3 p-4 ${overdue ? "border-rose-300" : ""}`}>
      <div className="flex items-start justify-between gap-2">
        <div><Link to={`/employee/deliveries/${d.id}`} className="tap text-base font-bold text-brand-800">{d.display_ref}</Link><p className="text-sm font-semibold">{fmtDate(d.delivery_date)} - {fmtTime(d.delivery_time)}{overdue && <span className="ml-2 text-rose-600">Overdue</span>}</p></div>
        <StatusBadge status={d.delivery_status} />
      </div>
      <Items items={d.items} />
      <div className="text-sm">
        <p className="font-semibold">{d.customer.name}</p>
        <p className="text-slate-600">{d.address_text}</p>
        {d.instructions && <p className="mt-1 rounded-lg bg-amber-50 px-2 py-1 text-amber-800">Note: {d.instructions}</p>}
      </div>
      <p className="flex flex-wrap items-center gap-2 text-sm">Order value <b>{inr(d.total_amount)}</b> <StatusBadge status={d.payment_status} /></p>
      {/* big one-tap buttons - the delivery person is usually on a bike with one hand free */}
      <div className="grid grid-cols-2 gap-2">
        <a className="btn-secondary" href={telLink(d.customer.mobile)} aria-label={`Call ${d.customer.name}`}><Phone size={18} /> Call</a>
        <a className="btn-secondary" href={d.maps_link} target="_blank" rel="noreferrer"><MapPin size={18} /> Navigate</a>
      </div>
      {d.payment_status !== "VERIFIED" && ["ASSIGNED", "ACCEPTED"].includes(d.delivery_status) && <p className="rounded-lg bg-slate-50 px-2 py-1 text-xs text-slate-600">Payment not yet verified. Follow the administrator's instructions for collection.</p>}
      {d.delivery_status === "ASSIGNED" && (
        <div className="grid grid-cols-2 gap-2"><button className="btn-primary btn-lg" disabled={busy} onClick={() => act("accept", "Accepted")}>Accept</button><button className="btn-secondary btn-lg text-rose-700" disabled={busy} onClick={() => setReject(true)}>Reject</button></div>
      )}
      {d.delivery_status === "ACCEPTED" && (
        <div className="grid grid-cols-2 gap-2"><button className="btn-primary btn-lg" disabled={busy} onClick={() => setComplete(true)}>Mark delivered</button><button className="btn-secondary btn-lg text-rose-700" disabled={busy} onClick={() => setReject(true)}>Reject</button></div>
      )}
      {d.delivery_status === "DELIVERED" && <p className="text-sm text-emerald-700">Delivered {fmtDateTime(d.delivered_at)}</p>}
      {detail && d.accepted_at && <p className="text-xs text-slate-500">Accepted {fmtDateTime(d.accepted_at)}</p>}
      <ReasonDialog open={reject} onClose={() => setReject(false)} title={`Reject ${d.display_ref}`} confirmLabel="Reject delivery" danger label="Reason (required)" onSubmit={async (reason) => { await post(`/employee/deliveries/${d.id}/reject`, { reason }); toast.success("Rejected - the administrator will reassign it"); onChanged(); }}>
        <p className="text-sm text-slate-600">The administrator sees your reason and will reassign this delivery.</p>
      </ReasonDialog>
      <Modal open={complete} onClose={() => setComplete(false)} title="Confirm delivery">
        <p className="mb-4 text-sm">Mark <b>{d.display_ref}</b> ({d.total_cans} cans to {d.customer.name}) as delivered? This cannot be undone.</p>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end"><button className="btn-secondary" onClick={() => setComplete(false)}>Not yet</button><button className="btn-primary" disabled={busy} onClick={() => act("complete", "Marked as delivered")}>Yes, delivered</button></div>
      </Modal>
    </article>
  );
}

export function EmployeeDashboard() {
  const { user } = useAuth();
  const dash = useFetch<any>(() => get("/employee/dashboard"), []);
  const list = useFetch<any[]>(() => get("/employee/deliveries", { date: todayIST() }), []);
  const reload = () => { dash.reload(); list.reload(); };
  if (dash.loading && !dash.data) return <Spinner />;
  if (dash.error || !dash.data) return <ErrorBox message={dash.error || "Unable to load"} onRetry={dash.reload} />;
  const d = dash.data;
  return (
    <div className="space-y-5">
      <PageHeader title={`Hello, ${user?.name?.split(" ")[0] || ""}`} subtitle={`Today - ${fmtDate(d.today)}`} />
      <div className="grid grid-cols-2 gap-3">
        <StatCard label="Assigned today" value={d.assigned_today} />
        <StatCard label="Cans today" value={d.total_cans_today} tone="aqua" />
        <StatCard label="Pending" value={d.pending_today} tone="amber" hint={`${d.pending_cans_today} cans`} />
        <StatCard label="Completed" value={d.completed_today} tone="emerald" />
      </div>
      {d.awaiting_acceptance > 0 && <p className="rounded-xl bg-sky-50 p-3 text-sm text-sky-900">{d.awaiting_acceptance} delivery(ies) waiting for you to accept or reject.</p>}
      {d.overdue > 0 && <Link to="/employee/deliveries" className="block rounded-xl bg-rose-50 p-3 text-sm font-semibold text-rose-800">{d.overdue} older delivery(ies) still open - tap to view</Link>}
      <section>
        <div className="mb-2 flex items-center justify-between"><h2 className="font-semibold">Today's deliveries</h2><Link to="/employee/deliveries" className="tap px-2 text-sm font-semibold text-brand-700">All assigned</Link></div>
        {list.loading && !list.data ? <Spinner /> : !list.data?.length ? <div className="card"><EmptyState title="Nothing open for today" hint="New assignments will show up here." /></div> : <div className="space-y-3">{list.data.map((x) => <DeliveryCard key={x.id} d={x} onChanged={reload} />)}</div>}
      </section>
    </div>
  );
}

export function MyDeliveries() {
  const [date, setDate] = useState("");
  const { data, meta, loading, error, reload } = useFetch<any[]>(() => get("/employee/deliveries", { date }), [date]);
  return (
    <div className="space-y-4">
      <PageHeader title="My assigned deliveries" subtitle="Accept, reject or complete your open deliveries." />
      <div className="card flex items-end gap-3 p-3"><label className="flex-1"><span className="label">Date</span><input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} /></label>{date && <button className="btn-secondary" onClick={() => setDate("")}>All dates</button>}</div>
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner /> : !data?.length ? <div className="card"><EmptyState title="No open deliveries" /></div> : <div className="space-y-3">{data.map((d) => <DeliveryCard key={d.id} d={d} onChanged={reload} />)}</div>}
      {meta && <p className="text-xs text-slate-500">{meta.total} open</p>}
    </div>
  );
}

export function EmployeeDeliveryDetails() {
  const { id } = useParams();
  const nav = useNavigate();
  const { data, loading, error, reload } = useFetch<any>(() => get(`/employee/deliveries/${id}`), [id]);
  if (loading && !data) return <Spinner />;
  if (error || !data) return <ErrorBox message={error || "Delivery not found"} />;
  return (
    <div className="space-y-4">
      <button className="btn-ghost btn-sm" onClick={() => nav(-1)}>Back</button>
      <DeliveryCard d={data} detail onChanged={reload} />
      <div className="card p-4"><KeyValue items={[["Customer", data.customer.name], ["Mobile", data.customer.mobile], ["Floor", data.address.floor], ["Colony", data.address.colony], ["Landmark", data.address.landmark || "-"], ["Type", data.type === "SUBSCRIPTION" ? "Subscription" : "One-time"], ["Assigned", fmtDateTime(data.assigned_at)]]} /></div>
    </div>
  );
}

export function CompletedDeliveries() {
  const { products } = useConfig();
  const [f, setF] = useState({ date_from: "", date_to: "", customer: "", product_id: "" });
  const [page, setPage] = useState(1);
  const dq = useDebounced(f, 400);
  const { data, meta, loading, error, reload } = useFetch<any>(() => get("/employee/completed", { ...dq, page }), [JSON.stringify(dq), page]);
  const set = (k: string, v: string) => { setF((s) => ({ ...s, [k]: v })); setPage(1); };
  return (
    <div className="space-y-4">
      <PageHeader title="Completed deliveries" actions={<Link className="btn-secondary btn-sm" to="/employee/rejected">Rejected</Link>} />
      <FilterBar>
        <label><span className="label">From</span><input type="date" className="input" value={f.date_from} onChange={(e) => set("date_from", e.target.value)} /></label>
        <label><span className="label">To</span><input type="date" className="input" value={f.date_to} onChange={(e) => set("date_to", e.target.value)} /></label>
        <label><span className="label">Customer</span><input className="input" value={f.customer} onChange={(e) => set("customer", e.target.value)} /></label>
        <label><span className="label">Quality</span><select className="input" value={f.product_id} onChange={(e) => set("product_id", e.target.value)}><option value="">All</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      </FilterBar>
      {data?.summary && (
        <div className="grid grid-cols-3 gap-2 sm:gap-3"><StatCard label="Deliveries" value={data.summary.total_deliveries} /><StatCard label="Cans" value={data.summary.total_cans} tone="aqua" /><StatCard label="Order value" value={inr(data.summary.order_value)} tone="emerald" hint="Not salary / commission" /></div>
      )}
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner /> : !data?.deliveries.length ? <div className="card"><EmptyState title="No completed deliveries" /></div> : <div className="space-y-3">{data.deliveries.map((d: any) => <DeliveryCard key={d.id} d={d} onChanged={reload} />)}</div>}
      <Pagination meta={meta} onPage={setPage} />
    </div>
  );
}

export function RejectedAssignments() {
  const { data, loading, error, reload } = useFetch<any[]>(() => get("/employee/rejected"), []);
  return (
    <div className="space-y-4">
      <PageHeader title="Rejected assignments" />
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner /> : !data?.length ? <div className="card"><EmptyState title="You have not rejected any deliveries" /></div> : (
        <div className="space-y-3">{data.map((r) => <div key={r.id} className="card p-4 text-sm"><p className="font-bold">{r.delivery?.display_ref}</p><p>{r.delivery && `${fmtDate(r.delivery.delivery_date)} - ${r.delivery.total_cans} cans - ${r.delivery.customer_name}`}</p><p className="mt-1 text-rose-700">Reason: {r.reason}</p><p className="text-xs text-slate-500">Rejected {fmtDateTime(r.rejected_at)}</p></div>)}</div>
      )}
    </div>
  );
}

export function EmployeeReports() {
  return (
    <div>
      <PageHeader title="My reports" subtitle="Your deliveries over a period. Order value is not salary." />
      <ReportTable endpoint="/reports/employee/my-deliveries" csvName="my_deliveries" />
    </div>
  );
}

const pwSchema = z.object({ current_password: z.string().min(1, "Enter your current password"), new_password: z.string().min(8, "At least 8 characters"), confirm: z.string() }).refine((v) => v.new_password === v.confirm, { path: ["confirm"], message: "Passwords do not match" });

export function ChangePassword() {
  const toast = useToast();
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<any>({ resolver: zodResolver(pwSchema) as any });
  return (
    <form className="card space-y-3 p-4 sm:p-5" noValidate onSubmit={handleSubmit(async (v: any) => { try { await post("/auth/change-password", { current_password: v.current_password, new_password: v.new_password }); toast.success("Password changed"); reset(); } catch (e) { toast.error(parseError(e).message); } })}>
      <h2 className="font-semibold">Change password</h2>
      <Field label="Current password" error={errors.current_password?.message as string}><input type="password" autoComplete="current-password" className="input" {...register("current_password")} /></Field>
      <Field label="New password" error={errors.new_password?.message as string}><input type="password" autoComplete="new-password" className="input" {...register("new_password")} /></Field>
      <Field label="Confirm new password" error={errors.confirm?.message as string}><input type="password" autoComplete="new-password" className="input" {...register("confirm")} /></Field>
      <button className="btn-primary" disabled={isSubmitting}>Change password</button>
    </form>
  );
}

export function EmployeeProfile() {
  const { data, loading, error } = useFetch<any>(() => get("/employee/profile"), []);
  if (loading) return <Spinner />;
  if (error || !data) return <ErrorBox message={error || "Unable to load"} />;
  return (
    <div className="space-y-4">
      <PageHeader title="My profile" />
      <div className="card p-4 sm:p-5"><KeyValue items={[["Name", data.full_name], ["Employee code", data.employee_code], ["Mobile", data.mobile], ["Status", <StatusBadge key="s" status={data.employment_status} />], ["Joined", data.joining_date ? fmtDate(data.joining_date) : "-"], ["Address", data.address || "-"]]} /></div>
      <ChangePassword />
    </div>
  );
}
