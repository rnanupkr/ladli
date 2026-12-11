import { zodResolver } from "@hookform/resolvers/zod";
import { Download, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useParams } from "react-router-dom";
import { AddressFields, PaymentPanel, ReasonDialog } from "../../components/forms";
import { OrderSummary, OrderTimeline } from "../../components/OrderSummary";
import { useToast } from "../../components/Toast";
import { EmptyState, ErrorBox, Field, Modal, PageHeader, Pagination, Spinner, StatCard, StatusBadge } from "../../components/ui";
import { useAuth } from "../../context/AuthContext";
import { useConfig } from "../../context/ConfigContext";
import { useFetch } from "../../hooks/useFetch";
import { del, get, parseError, post, put, downloadCsv } from "../../services/api";
import { fmtDate, fmtDateTime, fmtTime, inr } from "../../utils/format";
import { addressSchema, changePasswordSchema, emailSchema } from "../../utils/schemas";
import { z } from "zod";

export function CustomerDashboard() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useFetch<any>(() => get("/customer/dashboard"), []);
  if (loading && !data) return <Spinner />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  return (
    <div className="space-y-6">
      <PageHeader title={`Hello, ${user?.name?.split(" ")[0] || "there"}`} subtitle="Your orders and subscriptions at a glance." actions={<Link to="/order" className="btn-primary">New order</Link>} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Awaiting approval" value={data.orders.PENDING_APPROVAL} tone="amber" />
        <StatCard label="Confirmed orders" value={data.orders.CONFIRMED} tone="emerald" />
        <StatCard label="Active subscriptions" value={data.active_subscriptions} tone="aqua" />
        <StatCard label="Outstanding" value={inr(data.outstanding_amount)} tone={data.outstanding_amount ? "rose" : "slate"} hint="Delivered, not yet paid" />
      </div>
      <section className="card p-4 sm:p-5">
        <h2 className="mb-3 font-semibold">Upcoming orders</h2>
        {data.upcoming_orders.length === 0 ? <EmptyState title="No upcoming orders" action={<Link to="/order" className="btn-primary btn-sm">Order water</Link>} /> : (
          <ul className="divide-y divide-slate-100">
            {data.upcoming_orders.map((o: any) => (
              <li key={o.id}><Link to={`/account/orders/${o.id}`} className="flex items-center justify-between gap-3 py-3">
                <div><p className="font-semibold">{o.order_ref}</p><p className="text-sm text-slate-500">{fmtDate(o.delivery_date)} {fmtTime(o.delivery_time)} - {o.total_cans} cans</p></div>
                <div className="text-right"><StatusBadge status={o.status} /><p className="mt-1 text-sm font-semibold">{inr(o.total_amount)}</p></div>
              </Link></li>
            ))}
          </ul>
        )}
      </section>
      {data.upcoming_subscription_deliveries.length > 0 && (
        <section className="card p-4 sm:p-5">
          <h2 className="mb-3 font-semibold">Next subscription deliveries</h2>
          <ul className="divide-y divide-slate-100">
            {data.upcoming_subscription_deliveries.map((d: any) => (
              <li key={d.id} className="flex items-center justify-between py-2 text-sm"><span>{fmtDate(d.delivery_date)} {fmtTime(d.delivery_time)} - {d.total_cans} cans</span><StatusBadge status={d.delivery_status} /></li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export function MyOrders() {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const { data, meta, loading, error, reload } = useFetch<any[]>(() => get("/customer/orders", { page, status, per_page: 15 }), [page, status]);
  const toast = useToast();
  async function exportCsv() {
    try { await downloadCsv("/reports/customer/my-orders", {}, "my_orders.csv"); } catch (e) { toast.error(parseError(e).message); }
  }
  return (
    <div>
      <PageHeader title="My orders" actions={<><button className="btn-secondary btn-sm" onClick={exportCsv}><Download size={14} /> Export CSV</button><Link to="/order" className="btn-primary btn-sm">New order</Link></>} />
      <div className="mb-3 flex gap-2">
        <select className="input !w-auto" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Filter by status">
          <option value="">All statuses</option>
          {["PENDING_APPROVAL", "CONFIRMED", "REJECTED", "CANCELLED"].map((s) => <option key={s} value={s}>{s.replace("_", " ").toLowerCase()}</option>)}
        </select>
      </div>
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner /> : !data?.length ? <div className="card"><EmptyState title="No orders yet" hint="Orders you place while logged in appear here." action={<Link className="btn-primary btn-sm" to="/order">Place your first order</Link>} /></div> : (
        <div className="space-y-3">
          {data.map((o) => (
            <Link key={o.id} to={`/account/orders/${o.id}`} className="card block p-4 hover:border-brand-200">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-bold">{o.order_ref}</p>
                <div className="flex gap-1.5"><StatusBadge status={o.status} /><StatusBadge status={o.payment_status} /></div>
              </div>
              <p className="mt-1 text-sm text-slate-500">{o.items.map((i: any) => `${i.quantity} x ${i.name}`).join(", ")}</p>
              <div className="mt-2 flex justify-between text-sm"><span>{fmtDate(o.delivery_date)} {fmtTime(o.delivery_time)}</span><b>{inr(o.total_amount)}</b></div>
            </Link>
          ))}
          <Pagination meta={meta} onPage={setPage} />
        </div>
      )}
    </div>
  );
}

export function OrderDetails() {
  const { id } = useParams();
  const toast = useToast();
  const { data: order, loading, error, reload } = useFetch<any>(() => get(`/customer/orders/${id}`), [id]);
  const [cancelOpen, setCancelOpen] = useState(false);
  if (loading && !order) return <Spinner />;
  if (error || !order) return <ErrorBox message={error || "Order not found"} />;
  return (
    <div className="space-y-5">
      <PageHeader title={`Order ${order.order_ref}`} subtitle={`Placed ${fmtDateTime(order.created_at)}`} actions={<Link className="btn-secondary btn-sm" to="/account/orders">All orders</Link>} />
      <div className="card p-4 sm:p-5"><OrderTimeline order={order} /></div>
      {order.cancellation?.status === "REQUESTED" && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">Cancellation requested on {fmtDateTime(order.cancellation.requested_at)} - awaiting approval.</p>}
      {order.cancellation?.status === "REJECTED" && <p className="rounded-xl bg-slate-100 p-3 text-sm">Your cancellation request was not approved. {order.cancellation.resolution_note}</p>}
      {order.show_payment && <PaymentPanel order={order} base={`/customer/orders/${order.id}`} onChanged={reload} />}
      <div className="card p-4 sm:p-5"><OrderSummary order={order} /></div>
      {order.cancellable && <div className="text-right"><button className="btn-secondary text-rose-700" onClick={() => setCancelOpen(true)}>{order.status === "CONFIRMED" ? "Request cancellation" : "Cancel order"}</button></div>}
      <ReasonDialog open={cancelOpen} onClose={() => setCancelOpen(false)} title="Cancel order" confirmLabel="Submit" danger
        onSubmit={async (reason) => { const r = await post(`/customer/orders/${order.id}/cancel`, { reason }); toast.success(r.data.outcome === "CANCELLED" ? "Order cancelled" : "Cancellation request sent"); reload(); }} />
    </div>
  );
}

const savedSchema = addressSchema.extend({ label: z.string().trim().min(1, "Give this address a name").max(40), is_default: z.boolean().optional() });

export function MyAddresses() {
  const toast = useToast();
  const { data, loading, error, reload } = useFetch<any[]>(() => get("/customer/addresses"), []);
  const [editing, setEditing] = useState<any | null>(null);
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<any>({ resolver: zodResolver(savedSchema) as any });
  useEffect(() => { if (editing) reset(editing.id ? { ...editing, building: editing.building || "", landmark: editing.landmark || "", pincode: editing.pincode || "" } : { label: "Home", house_no: "", colony: "", floor: "", building: "", landmark: "", pincode: "", is_default: false }); }, [editing, reset]);
  async function save(v: any) {
    const body = Object.fromEntries(Object.entries({ ...v, city: "Jaipur" }).map(([k, x]) => [k, x === "" ? null : x]));
    delete (body as any).id; delete (body as any).customer_id; delete (body as any).created_at;
    try {
      if (editing.id) await put(`/customer/addresses/${editing.id}`, body); else await post("/customer/addresses", body);
      toast.success("Address saved"); setEditing(null); reload();
    } catch (e) { toast.error(parseError(e).message); }
  }
  async function remove(id: string) {
    if (!window.confirm("Delete this address?")) return;
    try { await del(`/customer/addresses/${id}`); reload(); } catch (e) { toast.error(parseError(e).message); }
  }
  return (
    <div>
      <PageHeader title="My addresses" actions={<button className="btn-primary btn-sm" onClick={() => setEditing({})}><Plus size={14} /> Add address</button>} />
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner /> : !data?.length ? <div className="card"><EmptyState title="No saved addresses" hint="Save an address to fill your orders faster." /></div> : (
        <div className="grid gap-3 sm:grid-cols-2">
          {data.map((a) => (
            <div key={a.id} className="card p-4">
              <div className="flex items-start justify-between"><p className="font-semibold">{a.label} {a.is_default && <span className="ml-1 rounded-full bg-aqua-100 px-2 py-0.5 text-xs text-aqua-800">Default</span>}</p>
                <div className="flex gap-1"><button className="btn-ghost btn-sm" onClick={() => setEditing(a)}>Edit</button><button className="btn-ghost btn-sm text-rose-600" aria-label="Delete address" onClick={() => remove(a.id)}><Trash2 size={14} /></button></div></div>
              <p className="mt-1 text-sm text-slate-600">{a.house_no}, {a.building && `${a.building}, `}{a.colony}, Floor {a.floor}{a.landmark && `, near ${a.landmark}`}, {a.city}</p>
            </div>
          ))}
        </div>
      )}
      <Modal open={!!editing} title={editing?.id ? "Edit address" : "Add address"} onClose={() => setEditing(null)}>
        <form className="space-y-4" onSubmit={handleSubmit(save)} noValidate>
          <Field label="Label" required error={(errors as any).label?.message}><input className="input" {...register("label")} /></Field>
          <AddressFields register={register} errors={errors} prefix="" />
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" {...register("is_default")} /> Make this my default address</label>
          <div className="flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={() => setEditing(null)}>Cancel</button><button className="btn-primary" disabled={isSubmitting}>Save</button></div>
        </form>
      </Modal>
    </div>
  );
}

function CustomerChangePassword() {
  const toast = useToast();
  const { settings } = useConfig();
  const minLen = settings.customer_password_min_length ?? 8;
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<any>({ resolver: zodResolver(changePasswordSchema(minLen)) as any });
  async function save(v: any) {
    try { await post("/auth/change-password", { current_password: v.current_password, new_password: v.new_password }); toast.success("Password changed"); reset(); } catch (e) { toast.error(parseError(e).message); }
  }
  return (
    <form className="card space-y-3 p-4 sm:p-5" noValidate onSubmit={handleSubmit(save)}>
      <h2 className="font-semibold">Change password</h2>
      <Field label="Current password" error={(errors as any).current_password?.message}><input type="password" autoComplete="current-password" className="input" {...register("current_password")} /></Field>
      <Field label="New password" hint={`At least ${minLen} character${minLen === 1 ? "" : "s"}`} error={(errors as any).new_password?.message}><input type="password" autoComplete="new-password" className="input" {...register("new_password")} /></Field>
      <Field label="Confirm new password" error={(errors as any).confirm?.message}><input type="password" autoComplete="new-password" className="input" {...register("confirm")} /></Field>
      <button className="btn-primary" disabled={isSubmitting}>Change password</button>
    </form>
  );
}

export function MyProfile() {
  const { user, completeSession } = useAuth();
  const toast = useToast();
  const [linked, setLinked] = useState<number | null>(null);
  const schema = z.object({ name: z.string().trim().min(2, "Name is required").max(100), email: emailSchema });
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<any>({ resolver: zodResolver(schema) as any, defaultValues: { name: user?.name, email: user?.email || "" } });
  async function save(v: any) {
    try { await put("/customer/profile", { name: v.name, email: v.email || null }); toast.success("Profile updated"); } catch (e) { toast.error(parseError(e).message); }
  }
  async function link() {
    try { const r = await post("/customer/link-guest-orders"); setLinked(r.data.linked); toast.success(`${r.data.linked} guest order(s) linked to your account`); } catch (e) { toast.error(parseError(e).message); }
  }
  return (
    <div className="max-w-xl space-y-5">
      <PageHeader title="My profile" />
      <form onSubmit={handleSubmit(save)} className="card space-y-4 p-4 sm:p-5" noValidate>
        <Field label="Mobile number" hint={user?.mobile_verified === false ? "Cannot be changed here." : "Verified by OTP; cannot be changed here."}><input className="input" disabled value={user?.mobile || ""} /></Field>
        <Field label="Full name" required error={(errors as any).name?.message}><input className="input" {...register("name")} /></Field>
        <Field label="Email" error={(errors as any).email?.message}><input className="input" type="email" {...register("email")} /></Field>
        <button className="btn-primary" disabled={isSubmitting}>Save changes</button>
      </form>
      {user?.mobile_verified === false ? <CustomerChangePassword /> : (
        <div className="card space-y-2 p-4 sm:p-5">
          <h2 className="font-semibold">Guest orders</h2>
          <p className="text-sm text-slate-500">Placed orders as a guest with this mobile number? Link them to your account so they appear in My orders.</p>
          <button className="btn-secondary" onClick={link}>Link my guest orders</button>
          {linked !== null && <p className="text-sm text-emerald-700">{linked} order(s) linked.</p>}
        </div>
      )}
    </div>
  );
}
