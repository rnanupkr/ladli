import { zodResolver } from "@hookform/resolvers/zod";
import { Download, Droplets, ListOrdered, LogOut, Plus, Repeat, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { AddressFields, AreaPicker, PaymentPanel, ReasonDialog } from "../../components/forms";
import { OrderSummary, OrderTimeline } from "../../components/OrderSummary";
import { PasswordInput } from "../../components/PasswordInput";
import { useToast } from "../../components/Toast";
import { EmptyState, ErrorBox, Field, Modal, PageHeader, Pagination, Spinner, StatCard, StatusBadge, statusLabel } from "../../components/ui";
import { useAuth } from "../../context/AuthContext";
import { useConfig } from "../../context/ConfigContext";
import { useFetch } from "../../hooks/useFetch";
import { useT } from "../../i18n";
import { del, get, parseError, post, put, downloadCsv } from "../../services/api";
import { fmtDate, fmtDateTime, fmtTime, inr } from "../../utils/format";
import { addressSchema, changePasswordSchema, emailSchema } from "../../utils/schemas";
import { z } from "zod";
import { scrollToFirstError } from "../../utils/scroll";

const itemsText = (items: any[]) => items.map((i: any) => `${i.quantity} x ${i.name}`).join(", ");

export function CustomerDashboard() {
  const { t } = useT();
  const { user } = useAuth();
  const { data, loading, error, reload } = useFetch<any>(() => get("/customer/dashboard"), []);
  if (loading && !data) return <Spinner />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  const first = user?.name?.split(" ")[0];
  const tile = "card flex min-h-[88px] flex-col items-center justify-center gap-1.5 p-3 text-center text-base font-bold hover:border-brand-200";
  return (
    <div className="space-y-5">
      <PageHeader title={first ? t("Hello, {name}", { name: first }) : t("Hello")} subtitle="What do you need today?" />
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <Link to="/order" className={`${tile} !border-brand-600 !bg-brand-600 text-white`}><Droplets size={28} /> {t("Order water")}</Link>
        <Link to="/account/subscriptions" className={`${tile} text-aqua-800`}><Repeat size={28} /> {t("Daily water")}</Link>
        <Link to="/account/orders" className={`${tile} text-brand-800`}><ListOrdered size={28} /> {t("My orders")}</Link>
      </div>
      {data.outstanding_amount > 0 && <p className="rounded-xl bg-rose-50 p-3 text-base text-rose-800">{t("Money due")}: <b>{inr(data.outstanding_amount)}</b> <span className="text-sm">({t("water delivered, not paid yet")})</span></p>}
      <section className="card p-4 sm:p-5">
        <h2 className="mb-2 text-lg font-bold">{t("Coming orders")}</h2>
        {data.upcoming_orders.length === 0 ? <EmptyState title="No orders on the way" action={<Link to="/order" className="btn-primary">{t("Order water")}</Link>} /> : (
          <ul className="divide-y divide-slate-100">
            {data.upcoming_orders.map((o: any) => (
              <li key={o.id}><Link to={`/account/orders/${o.id}`} className="flex items-center justify-between gap-3 py-3">
                <div><p className="text-base font-bold">{fmtDate(o.delivery_date)} {fmtTime(o.delivery_time)}</p><p className="text-base">{t("{n} cans", { n: o.total_cans })} - {inr(o.total_amount)}</p><p className="text-xs text-slate-400">{o.order_ref}</p></div>
                <StatusBadge status={o.status} />
              </Link></li>
            ))}
          </ul>
        )}
      </section>
      {data.upcoming_subscription_deliveries.length > 0 && (
        <section className="card p-4 sm:p-5">
          <h2 className="mb-2 text-lg font-bold">{t("Next daily water")}</h2>
          <ul className="divide-y divide-slate-100">
            {data.upcoming_subscription_deliveries.map((d: any) => (
              <li key={d.id}><Link to={d.subscription_id ? `/account/subscriptions/${d.subscription_id}` : "/account/subscriptions"} className="flex items-center justify-between gap-2 py-2.5 text-base"><span>{fmtDate(d.delivery_date)} {fmtTime(d.delivery_time)} - {t("{n} cans", { n: d.total_cans })}</span><StatusBadge status={d.delivery_status} /></Link></li>
            ))}
          </ul>
        </section>
      )}
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <StatCard label="Waiting for approval" value={data.orders.PENDING_APPROVAL} tone="amber" to="/account/orders?status=PENDING_APPROVAL" />
        <StatCard label="Confirmed" value={data.orders.CONFIRMED} tone="emerald" to="/account/orders?status=CONFIRMED" />
        <StatCard label="Daily water on" value={data.active_subscriptions} tone="aqua" to="/account/subscriptions" />
      </div>
    </div>
  );
}

export function MyOrders() {
  const { t } = useT();
  const [page, setPage] = useState(1);
  const [params] = useSearchParams();
  const [status, setStatus] = useState(params.get("status") || "");
  const { data, meta, loading, error, reload } = useFetch<any[]>(() => get("/customer/orders", { page, status, per_page: 15 }), [page, status]);
  const toast = useToast();
  async function exportCsv() {
    try { await downloadCsv("/reports/customer/my-orders", {}, "my_orders.csv"); } catch (e) { toast.error(parseError(e).message); }
  }
  return (
    <div>
      <PageHeader title="My orders" actions={<Link to="/order" className="btn-primary">{t("Order water")}</Link>} />
      <div className="mb-3">
        <select className="input" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label={t("Show orders")}>
          <option value="">{t("All orders")}</option>
          {["PENDING_APPROVAL", "CONFIRMED", "REJECTED", "CANCELLED"].map((s) => <option key={s} value={s}>{t(statusLabel(s))}</option>)}
        </select>
      </div>
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner /> : !data?.length ? <div className="card"><EmptyState title="No orders yet" hint="Your orders will show here." action={<Link className="btn-primary" to="/order">{t("Order water")}</Link>} /></div> : (
        <div className="space-y-3">
          {data.map((o) => (
            <Link key={o.id} to={`/account/orders/${o.id}`} className="card block p-4 hover:border-brand-200">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-base font-bold">{fmtDate(o.delivery_date)} {fmtTime(o.delivery_time)}</p>
                <div className="flex flex-wrap gap-1.5"><StatusBadge prefix="Order" status={o.status} /><StatusBadge prefix="Payment" status={o.payment_status} /></div>
              </div>
              <p className="mt-1 text-base text-slate-700">{itemsText(o.items)}</p>
              <div className="mt-2 flex items-center justify-between"><span className="text-xs text-slate-400">{o.order_ref}</span><b className="text-base">{inr(o.total_amount)}</b></div>
            </Link>
          ))}
          <Pagination meta={meta} onPage={setPage} />
        </div>
      )}
      <div className="mt-6 text-center"><button className="btn-ghost btn-sm text-slate-500" onClick={exportCsv}><Download size={14} /> {t("Download list (CSV)")}</button></div>
    </div>
  );
}

export function OrderDetails() {
  const { t } = useT();
  const { id } = useParams();
  const toast = useToast();
  const { data: order, loading, error, reload } = useFetch<any>(() => get(`/customer/orders/${id}`), [id]);
  const [cancelOpen, setCancelOpen] = useState(false);
  if (loading && (!order || order.id !== id)) return <Spinner />;
  if (error || !order) return <ErrorBox message={error || "Order not found"} />;
  return (
    <div className="space-y-5">
      <PageHeader title={t("Order {ref}", { ref: order.order_ref })} subtitle={t("Ordered on {when}", { when: fmtDateTime(order.created_at) })} actions={<Link className="btn-secondary btn-sm" to="/account/orders">{t("All orders")}</Link>} />
      <div className="card p-4 sm:p-5"><OrderTimeline order={order} /></div>
      {order.cancellation?.status === "REQUESTED" && <p className="rounded-xl bg-amber-50 p-3 text-base text-amber-800">{t("You asked to cancel on {when}. Waiting for approval.", { when: fmtDateTime(order.cancellation.requested_at) })}</p>}
      {order.cancellation?.status === "REJECTED" && <p className="rounded-xl bg-slate-100 p-3 text-base">{t("Your request to cancel was not accepted.")} {order.cancellation.resolution_note}</p>}
      {order.show_payment && <PaymentPanel order={order} base={`/customer/orders/${order.id}`} onChanged={reload} />}
      <div className="card p-4 sm:p-5"><OrderSummary order={order} /></div>
      {order.cancellable && <div className="text-right"><button className="btn-secondary text-rose-700" onClick={() => setCancelOpen(true)}>{order.status === "CONFIRMED" ? t("Ask to cancel") : t("Cancel order")}</button></div>}
      <ReasonDialog open={cancelOpen} onClose={() => setCancelOpen(false)} title="Cancel order" confirmLabel="Submit" danger
        onSubmit={async (reason) => { const r = await post(`/customer/orders/${order.id}/cancel`, { reason }); toast.success(r.data.outcome === "CANCELLED" ? "Order cancelled" : "Request sent. Waiting for approval."); reload(); }}>
        <p className="text-base text-slate-600">{t("Tell us why you want to cancel.")}</p>
      </ReasonDialog>
    </div>
  );
}

const savedSchema = addressSchema.extend({ label: z.string().trim().min(1, "Give this address a name").max(40), is_default: z.boolean().optional() });

export function MyAddresses() {
  const { t, lang } = useT();
  const toast = useToast();
  const { data, loading, error, reload } = useFetch<any[]>(() => get("/customer/addresses"), []);
  const { areas } = useConfig();
  const [editing, setEditing] = useState<any | null>(null);
  const { register, handleSubmit, reset, setValue, watch, formState: { errors, isSubmitting } } = useForm<any>({ resolver: zodResolver(savedSchema) as any });
  useEffect(() => {
    if (!editing) return;
    const area_id = areas.some((x) => x.id === editing.area_id) ? editing.area_id : areas.length === 1 ? areas[0].id : "";
    reset(editing.id ? { ...editing, building: editing.building || "", landmark: editing.landmark || "", pincode: editing.pincode || "", area_id } : { label: lang === "hi" ? "घर" : "Home", house_no: "", colony: "", floor: "Ground", building: "", landmark: "", pincode: "", area_id, is_default: false });
  }, [editing, reset]); // eslint-disable-line react-hooks/exhaustive-deps
  async function save(v: any) {
    const body = Object.fromEntries(Object.entries({ ...v, city: "Jaipur" }).map(([k, x]) => [k, x === "" ? null : x]));
    delete (body as any).id; delete (body as any).customer_id; delete (body as any).created_at;
    try {
      if (editing.id) await put(`/customer/addresses/${editing.id}`, body); else await post("/customer/addresses", body);
      toast.success("Address saved"); setEditing(null); reload();
    } catch (e) { toast.error(parseError(e).message); }
  }
  async function remove(id: string) {
    if (!window.confirm(t("Delete this address?"))) return;
    try { await del(`/customer/addresses/${id}`); reload(); } catch (e) { toast.error(parseError(e).message); }
  }
  return (
    <div>
      <PageHeader title="My addresses" actions={<button className="btn-primary" onClick={() => setEditing({})}><Plus size={16} /> {t("Add address")}</button>} />
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner /> : !data?.length ? <div className="card"><EmptyState title="No saved address" hint="Save your address so you do not have to write it every time." /></div> : (
        <div className="grid gap-3 sm:grid-cols-2">
          {data.map((a) => (
            <div key={a.id} className="card p-4">
              <div className="flex items-start justify-between"><p className="text-base font-bold">{a.label} {a.is_default && <span className="ml-1 rounded-full bg-aqua-100 px-2 py-0.5 text-xs text-aqua-800">{t("Main address")}</span>}</p>
                <div className="flex gap-1"><button className="btn-secondary btn-sm" onClick={() => setEditing(a)}>{t("Edit")}</button><button className="btn-ghost btn-sm text-rose-600" aria-label={t("Delete address")} onClick={() => remove(a.id)}><Trash2 size={16} /></button></div></div>
              <p className="mt-1 text-base text-slate-700">{a.house_no}, {a.building && `${a.building}, `}{a.colony}, {a.floor === "Ground" ? t("Ground floor") : t("Floor {f}", { f: a.floor })}{a.landmark && `, ${t("Near {place}", { place: a.landmark })}`}, {a.city}</p>
              {a.area_name && <p className="mt-1 text-sm text-slate-500">{t("Area")}: <span data-raw>{a.area_name}</span></p>}
            </div>
          ))}
        </div>
      )}
      <Modal open={!!editing} title={editing?.id ? "Change address" : "Add address"} onClose={() => setEditing(null)}>
        <form className="space-y-4" onSubmit={handleSubmit(save, scrollToFirstError)} noValidate>
          <Field label="Name for this address" hint="For example: Home, Shop" required error={(errors as any).label?.message}><input className="input" {...register("label")} /></Field>
          {areas.length > 1 && (
            <div>
              <p className="label">{t("Your area")}</p>
              <AreaPicker areas={areas} value={watch("area_id")} onChange={(id) => setValue("area_id", id)} />
            </div>
          )}
          <AddressFields register={register} errors={errors} prefix="" />
          <label className="tap flex items-center gap-3 text-base"><input type="checkbox" className="h-5 w-5" {...register("is_default")} /> {t("Make this my main address")}</label>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end"><button type="button" className="btn-secondary" onClick={() => setEditing(null)}>{t("Cancel")}</button><button className="btn-primary" disabled={isSubmitting}>{t("Save")}</button></div>
        </form>
      </Modal>
    </div>
  );
}

function CustomerChangePassword() {
  const { t } = useT();
  const toast = useToast();
  const { settings } = useConfig();
  const { completeSession } = useAuth();
  const minLen = settings.customer_password_min_length ?? 8;
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<any>({ resolver: zodResolver(changePasswordSchema(minLen)) as any });
  async function save(v: any) {
    try {
      const r = await post("/auth/change-password", { current_password: v.current_password, new_password: v.new_password });
      if (r.data?.access_token) completeSession(r.data);
      toast.success("Password changed"); reset();
    } catch (e) { toast.error(parseError(e).message); }
  }
  return (
    <form className="card space-y-3 p-4 sm:p-5" noValidate onSubmit={handleSubmit(save)}>
      <h2 className="font-semibold">{t("Change password")}</h2>
      <Field label="Old password" error={(errors as any).current_password?.message}><PasswordInput autoComplete="current-password" {...register("current_password")} /></Field>
      <Field label="New password" hint={t("At least {n} characters", { n: minLen })} error={(errors as any).new_password?.message}><PasswordInput autoComplete="new-password" {...register("new_password")} /></Field>
      <Field label="New password again" error={(errors as any).confirm?.message}><PasswordInput autoComplete="new-password" {...register("confirm")} /></Field>
      <button className="btn-primary" disabled={isSubmitting}>{t("Change password")}</button>
    </form>
  );
}

export function MyProfile() {
  const { t } = useT();
  const { user, logout, updateUser } = useAuth();
  const nav = useNavigate();
  const toast = useToast();
  const [linked, setLinked] = useState<number | null>(null);
  const schema = z.object({ name: z.string().trim().min(2, "Name is required").max(100), email: emailSchema });
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<any>({ resolver: zodResolver(schema) as any, defaultValues: { name: user?.name, email: user?.email || "" } });
  async function save(v: any) {
    try {
      await put("/customer/profile", { name: v.name, email: v.email || null });
      updateUser({ name: v.name.trim(), email: v.email || undefined });
      toast.success("Saved");
    } catch (e) { toast.error(parseError(e).message); }
  }
  async function link() {
    try { const r = await post("/customer/link-guest-orders"); setLinked(r.data.linked); toast.success(t("{n} old order(s) added to your account", { n: r.data.linked })); } catch (e) { toast.error(parseError(e).message); }
  }
  return (
    <div className="max-w-xl space-y-5">
      <PageHeader title="My details" />
      <form onSubmit={handleSubmit(save)} className="card space-y-4 p-4 sm:p-5" noValidate>
        <Field label="Mobile number" hint="This cannot be changed."><input className="input" disabled value={user?.mobile || ""} /></Field>
        <Field label="Your name" required error={(errors as any).name?.message}><input className="input" {...register("name")} /></Field>
        <Field label="Email (optional)" error={(errors as any).email?.message}><input className="input" type="email" {...register("email")} /></Field>
        <button className="btn-primary" disabled={isSubmitting}>{t("Save")}</button>
      </form>
      {user?.mobile_verified === false ? <CustomerChangePassword /> : (
        <div className="card space-y-2 p-4 sm:p-5">
          <h2 className="font-semibold">{t("Old orders")}</h2>
          <p className="text-base text-slate-600">{t("Ordered before without logging in? Press the button to see those orders here.")}</p>
          <button className="btn-secondary" onClick={link}>{t("Bring my old orders here")}</button>
          {linked !== null && <p className="text-base text-emerald-700">{t("{n} order(s) added.", { n: linked })}</p>}
        </div>
      )}
      <button className="btn-secondary btn-lg w-full text-rose-700" onClick={async () => { await logout(); nav("/login"); }}><LogOut size={20} /> {t("Log out")}</button>
    </div>
  );
}
