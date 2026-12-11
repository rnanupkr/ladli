import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ReasonDialog } from "../../components/forms";
import { ItemsTable } from "../../components/OrderSummary";
import { useToast } from "../../components/Toast";
import { EmptyState, ErrorBox, Field, KeyValue, Modal, PageHeader, Pagination, Spinner, StatusBadge } from "../../components/ui";
import { useDebounced, useFetch } from "../../hooks/useFetch";
import { get, parseError, post, put } from "../../services/api";
import { fmtDate, fmtDateTime, fmtTime, inr } from "../../utils/format";
import { ContactLinks, FilterBar, PaymentRow, RecordPaymentDialog } from "./shared";

export function OrderModal({ id, onClose, onChanged }: { id: string | null; onClose: () => void; onChanged: () => void }) {
  const { data: o, loading, error, reload } = useFetch<any>(() => (id ? get(`/admin/orders/${id}`) : Promise.resolve({ data: null })), [id]);
  const toast = useToast();
  const [dlg, setDlg] = useState<null | "reject" | "cancel" | "credit" | "schedule" | "pay" | "approveCancel" | "denyCancel">(null);
  const [auth, setAuth] = useState<"CREDIT" | "PAY_ON_DELIVERY">("CREDIT");
  const [sched, setSched] = useState({ date: "", time: "" });
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (o) setSched({ date: o.delivery_date, time: o.delivery_time }); }, [o?.id, o?.delivery_date, o?.delivery_time]);
  const done = () => { reload(); onChanged(); };
  async function run(fn: () => Promise<any>, msg: string) {
    setBusy(true);
    try { await fn(); toast.success(msg); done(); } catch (e) { toast.error(parseError(e).message); } finally { setBusy(false); }
  }
  const verified = o?.payment_status === "VERIFIED";
  return (
    <Modal open={!!id} onClose={onClose} title={o ? `Order ${o.order_ref}` : "Order"} wide>
      {error ? <ErrorBox message={error} /> : loading || !o ? <Spinner /> : (
        <div className="space-y-5">
          <div className="flex flex-wrap gap-2"><StatusBadge status={o.status} /><StatusBadge status={o.payment_status} label={`Payment: ${o.payment_status.toLowerCase().replace(/_/g, " ")}`} /><StatusBadge status={o.delivery_status} label={`Delivery: ${o.delivery_status.toLowerCase()}`} />{o.refund_due && <span className="rounded-full bg-purple-100 px-2.5 py-0.5 text-xs font-semibold text-purple-800">Refund due</span>}</div>
          <KeyValue items={[
            ["Customer", o.customer.name], ["Mobile", <ContactLinks key="c" mobile={o.customer.mobile} name={o.customer.name} />],
            ["Email", o.customer.email || "-"], ["Source", o.source === "GUEST" ? "Guest checkout" : "Registered customer"],
            ["Delivery address", o.address_text], ["Floor", o.address.floor],
            ["Delivery", `${fmtDate(o.delivery_date)} ${fmtTime(o.delivery_time)}`], ["Placed", fmtDateTime(o.created_at)],
            ["Instructions", o.instructions || "-"], ["Map", <a key="m" href={o.maps_link} target="_blank" rel="noreferrer" className="text-brand-700 underline">Open in Google Maps</a>],
          ]} />
          <ItemsTable items={o.items} total={o.total_amount} />
          {o.payment_authorization && <p className="rounded-xl bg-indigo-50 p-3 text-sm text-indigo-900">Approved without verified payment ({o.payment_authorization.type.replace(/_/g, " ").toLowerCase()}): <b>{o.payment_authorization.reason}</b> on {fmtDateTime(o.payment_authorization.at)}</p>}
          {o.rejection_reason && <p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">Rejected: {o.rejection_reason}</p>}
          {o.delivery && <p className="text-sm text-slate-600">Delivery: <StatusBadge status={o.delivery.delivery_status} /> {o.delivery.employee_name && `- ${o.delivery.employee_name}`}{o.delivery.delivered_at && ` - delivered ${fmtDateTime(o.delivery.delivered_at)}`}</p>}

          <div>
            <h3 className="mb-2 text-sm font-semibold">Payments</h3>
            {o.payments.length === 0 ? <p className="text-sm text-slate-500">No payment submitted yet.</p> : <div className="space-y-2">{o.payments.map((p: any) => <PaymentRow key={p.id} p={p} onChanged={done} />)}</div>}
          </div>

          {o.cancellation && (
            <div className="rounded-xl bg-amber-50 p-3 text-sm">
              <p className="font-semibold">Cancellation: {o.cancellation.status}</p>
              <p>Reason: {o.cancellation.reason || o.cancellation.final_reason} - requested {fmtDateTime(o.cancellation.requested_at)}</p>
              {o.cancellation.status === "REQUESTED" && <div className="mt-2 flex gap-2"><button className="btn-primary btn-sm" disabled={busy} onClick={() => run(() => post(`/admin/orders/${o.id}/cancellation`, { approve: true }), "Cancellation approved")}>Approve cancellation</button><button className="btn-secondary btn-sm" onClick={() => setDlg("denyCancel")}>Reject request</button></div>}
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">
            {o.customer_whatsapp_link && <a className="btn-secondary" target="_blank" rel="noreferrer" href={o.customer_whatsapp_link}>Contact customer</a>}
            {o.status === "PENDING_APPROVAL" && (
              <>
                <button className="btn-secondary text-rose-700" onClick={() => setDlg("reject")}>Reject</button>
                <button className="btn-secondary" onClick={() => setDlg("schedule")}>Modify schedule</button>
                {!verified && <button className="btn-secondary" onClick={() => setDlg("credit")}>Approve without payment</button>}
                <button className="btn-primary" disabled={busy || !verified} title={verified ? "" : "Verify the payment first, or approve without payment"} onClick={() => run(() => post(`/admin/orders/${o.id}/confirm`, {}), "Order confirmed")}>Confirm order</button>
              </>
            )}
            {o.status === "CONFIRMED" && o.delivery_status !== "DELIVERED" && (
              <>
                <button className="btn-secondary" onClick={() => setDlg("schedule")}>Modify schedule</button>
                {["PENDING", "FAILED", "CREDIT_APPROVED", "PAYMENT_SUBMITTED"].includes(o.payment_status) && <button className="btn-secondary" onClick={() => setDlg("pay")}>Record payment</button>}
                <button className="btn-secondary text-rose-700" onClick={() => setDlg("cancel")}>Cancel order</button>
              </>
            )}
          </div>
          {o.status === "PENDING_APPROVAL" && !verified && <p className="text-xs text-slate-500">An order can only be confirmed when the payment is verified, or when you explicitly approve it without payment (credit or pay on delivery) with a reason. It then stays unpaid in your records.</p>}

          <ReasonDialog open={dlg === "reject"} onClose={() => setDlg(null)} title="Reject order" confirmLabel="Reject order" danger onSubmit={async (reason) => { await post(`/admin/orders/${o.id}/reject`, { reason }); toast.success("Order rejected"); done(); }} />
          <ReasonDialog open={dlg === "cancel"} onClose={() => setDlg(null)} title="Cancel order" confirmLabel="Cancel order" danger onSubmit={async (reason) => { await post(`/admin/orders/${o.id}/cancel`, { reason }); toast.success("Order cancelled"); done(); }} />
          <ReasonDialog open={dlg === "denyCancel"} onClose={() => setDlg(null)} title="Reject cancellation request" label="Note to customer" confirmLabel="Reject request" onSubmit={async (note) => { await post(`/admin/orders/${o.id}/cancellation`, { approve: false, note }); toast.success("Request rejected"); done(); }} />
          <ReasonDialog open={dlg === "credit"} onClose={() => setDlg(null)} title="Approve without verified payment" label="Reason (recorded in the audit log)" confirmLabel="Approve order"
            onSubmit={async (reason) => { await post(`/admin/orders/${o.id}/confirm`, { authorization: auth, reason }); toast.success("Order approved - payment remains outstanding"); done(); }}>
            <Field label="Authorisation type">
              <select className="input" value={auth} onChange={(e) => setAuth(e.target.value as any)}><option value="CREDIT">Credit (customer pays later)</option><option value="PAY_ON_DELIVERY">Pay on delivery</option></select>
            </Field>
            <p className="text-sm text-slate-500">The order will NOT be marked as paid.</p>
          </ReasonDialog>
          <Modal open={dlg === "schedule"} onClose={() => setDlg(null)} title="Modify delivery schedule">
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3"><Field label="Date"><input type="date" className="input" value={sched.date} onChange={(e) => setSched({ ...sched, date: e.target.value })} /></Field><Field label="Time"><input type="time" className="input" value={sched.time} onChange={(e) => setSched({ ...sched, time: e.target.value })} /></Field></div>
              <p className="text-xs text-slate-500">Administrators may override the customer lead time and booking horizon.</p>
              <div className="flex justify-end gap-2"><button className="btn-secondary" onClick={() => setDlg(null)}>Cancel</button><button className="btn-primary" disabled={busy || !sched.date || !sched.time} onClick={() => run(() => put(`/admin/orders/${o.id}/schedule`, { delivery_date: sched.date, delivery_time: sched.time }), "Schedule updated").then(() => setDlg(null))}>Save</button></div>
            </div>
          </Modal>
          <RecordPaymentDialog open={dlg === "pay"} onClose={() => setDlg(null)} refType="ORDER" refId={o.id} amount={o.total_amount} label={o.order_ref} onDone={done} />
        </div>
      )}
    </Modal>
  );
}

function OrderCard({ o, onOpen }: { o: any; onOpen: () => void }) {
  return (
    <button onClick={onOpen} className="card w-full p-4 text-left hover:border-brand-200">
      <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-bold">{o.order_ref}</p><div className="flex gap-1.5"><StatusBadge status={o.payment_status} /></div></div>
      <p className="mt-1 text-sm font-medium">{o.customer.name} <span className="font-normal text-slate-500">- {o.customer.mobile}</span></p>
      <p className="text-xs text-slate-500">{o.address_text}</p>
      <p className="mt-1 text-sm">{o.items.map((i: any) => `${i.quantity} x ${i.name}`).join(", ")}</p>
      <div className="mt-2 flex justify-between text-sm"><span>{fmtDate(o.delivery_date)} {fmtTime(o.delivery_time)}</span><b>{inr(o.total_amount)}</b></div>
    </button>
  );
}

export function PendingApprovals() {
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const { data, meta, loading, error, reload } = useFetch<any[]>(() => get("/admin/orders", { status: "PENDING_APPROVAL", sort: "created_at", order: "asc", page }), [page]);
  const subs = useFetch<any[]>(() => get("/admin/subscriptions", { status: "PENDING_APPROVAL" }), []);
  return (
    <div>
      <PageHeader title="Pending approvals" subtitle="New one-time orders waiting for your decision." />
      {subs.data && subs.data.length > 0 && <p className="mb-4 rounded-xl bg-aqua-50 p-3 text-sm">{subs.data.length} subscription request(s) also need approval. <Link className="font-semibold text-brand-700 underline" to="/admin/subscriptions">Review subscriptions</Link></p>}
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner /> : !data?.length ? <div className="card"><EmptyState title="All caught up" hint="No orders are waiting for approval." /></div> : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{data.map((o) => <OrderCard key={o.id} o={o} onOpen={() => setOpen(o.id)} />)}</div>
      )}
      <Pagination meta={meta} onPage={setPage} />
      <OrderModal id={open} onClose={() => setOpen(null)} onChanged={reload} />
    </div>
  );
}

export function OrdersPage() {
  const [f, setF] = useState({ q: "", status: "", payment_status: "", delivery_status: "", date_from: "", date_to: "", cancellation: "" });
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const dq = useDebounced(f, 400);
  const { data, meta, loading, error, reload } = useFetch<any[]>(() => get("/admin/orders", { ...dq, page, per_page: 25 }), [JSON.stringify(dq), page]);
  const set = (k: string, v: string) => { setF((s) => ({ ...s, [k]: v })); setPage(1); };
  return (
    <div>
      <PageHeader title="Order management" subtitle="All one-time orders. Open an order to verify payment, approve, reschedule or cancel." />
      <FilterBar>
        <label><span className="label">Search</span><input className="input" placeholder="Order ref, name, mobile" value={f.q} onChange={(e) => set("q", e.target.value)} /></label>
        <label><span className="label">Order status</span><select className="input" value={f.status} onChange={(e) => set("status", e.target.value)}><option value="">All</option>{["PENDING_APPROVAL", "CONFIRMED", "REJECTED", "CANCELLED"].map((s) => <option key={s}>{s}</option>)}</select></label>
        <label><span className="label">Payment</span><select className="input" value={f.payment_status} onChange={(e) => set("payment_status", e.target.value)}><option value="">All</option>{["PENDING", "PAYMENT_SUBMITTED", "VERIFIED", "FAILED", "REFUNDED", "CREDIT_APPROVED"].map((s) => <option key={s}>{s}</option>)}</select></label>
        <label><span className="label">Delivery</span><select className="input" value={f.delivery_status} onChange={(e) => set("delivery_status", e.target.value)}><option value="">All</option>{["PENDING", "ASSIGNED", "ACCEPTED", "REJECTED", "DELIVERED", "CANCELLED"].map((s) => <option key={s}>{s}</option>)}</select></label>
        <label><span className="label">Delivery from</span><input type="date" className="input" value={f.date_from} onChange={(e) => set("date_from", e.target.value)} /></label>
        <label><span className="label">Delivery to</span><input type="date" className="input" value={f.date_to} onChange={(e) => set("date_to", e.target.value)} /></label>
        <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" checked={f.cancellation === "requested"} onChange={(e) => set("cancellation", e.target.checked ? "requested" : "")} /> Cancellation requested</label>
      </FilterBar>
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner /> : !data?.length ? <div className="card"><EmptyState title="No orders match" hint="Try changing the filters." /></div> : (
        <div className="card overflow-x-auto">
          <table className="stack w-full min-w-[900px]"><thead><tr><th className="th">Order</th><th className="th">Customer</th><th className="th">Delivery on</th><th className="th text-center">Cans</th><th className="th text-right">Amount</th><th className="th">Status</th><th className="th">Payment</th><th className="th">Delivery status</th></tr></thead>
            <tbody className="divide-y divide-slate-50">
              {data.map((o) => (
                <tr key={o.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setOpen(o.id)}>
                  <td className="td font-semibold">{o.order_ref}{o.cancellation?.status === "REQUESTED" && <span className="ml-1 rounded bg-amber-100 px-1 text-xs text-amber-800">CANCEL REQ</span>}<p className="text-xs font-normal text-slate-400">{fmtDateTime(o.created_at)}</p></td>
                  <td className="td"><div>{o.customer.name}<p className="text-xs text-slate-500">{o.customer.mobile}</p></div></td>
                  <td className="td whitespace-nowrap">{fmtDate(o.delivery_date)} {fmtTime(o.delivery_time)}</td>
                  <td className="td text-center">{o.total_cans}</td><td className="td text-right font-medium">{inr(o.total_amount)}</td>
                  <td className="td"><StatusBadge status={o.status} /></td><td className="td"><StatusBadge status={o.payment_status} /></td><td className="td"><StatusBadge status={o.delivery_status} /></td>
                </tr>
              ))}
            </tbody></table>
        </div>
      )}
      <Pagination meta={meta} onPage={setPage} />
      <OrderModal id={open} onClose={() => setOpen(null)} onChanged={reload} />
    </div>
  );
}
