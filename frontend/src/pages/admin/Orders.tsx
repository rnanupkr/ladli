import { Banknote, CalendarClock, ChevronRight, MapPin, MessageCircle, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ReasonDialog } from "../../components/forms";
import { ItemsTable } from "../../components/OrderSummary";
import { useToast } from "../../components/Toast";
import { EmptyState, ErrorBox, Field, KeyValue, Modal, PageHeader, Pagination, Spinner, StatusBadge, statusLabel } from "../../components/ui";
import { useDebounced, useFetch } from "../../hooks/useFetch";
import { useT } from "../../i18n";
import { get, parseError, post, put } from "../../services/api";
import { fmtAddress, fmtDate, fmtDateTime, fmtTime, inr } from "../../utils/format";
import { BigChoice, ContactLinks, EmployeePicker, FilterBar, PaymentRow, RecordPaymentDialog, useSuggestions } from "./shared";

const AUTH_LABELS: Record<string, string> = { CREDIT: "Pay later", PAY_ON_DELIVERY: "Cash at delivery" };

/**
 * Approve / reject one order that is waiting for approval.
 * Approving needs a checked payment; without one the owner picks "pay later" or "cash at delivery" and gives a reason.
 */
function useApproval(o: any, onDone: () => void) {
  const { t } = useT();
  const toast = useToast();
  const [dlg, setDlg] = useState<null | "reject" | "credit" | "approve">(null);
  const [auth, setAuth] = useState<"CREDIT" | "PAY_ON_DELIVERY">("CREDIT");
  const [busy, setBusy] = useState(false);
  const verified = o?.payment_status === "VERIFIED";
  const pick = useSuggestions(!!o && (dlg === "approve" || dlg === "credit"), () => get(`/admin/orders/${o.id}/suggest-employees`), o?.id || "", true);
  const who = pick.value ? { employee_id: pick.value } : {};
  function approve() { setDlg(verified ? "approve" : "credit"); }
  async function approveNow() {
    setBusy(true);
    try { await post(`/admin/orders/${o.id}/confirm`, who); toast.success(pick.value ? "Order approved and given" : "Order approved"); setDlg(null); onDone(); } catch (e) { toast.error(parseError(e).message); } finally { setBusy(false); }
  }
  const dialogs = o && (
    <>
      <Modal open={dlg === "approve"} onClose={() => setDlg(null)} title="Approve this order?">
        <div className="space-y-4">
          <p className="rounded-xl bg-brand-50 p-3 text-base font-semibold text-brand-800">{t("Water will go on {date}.", { date: `${fmtDate(o.delivery_date)} ${fmtTime(o.delivery_time)}` })}</p>
          <EmployeePicker s={pick} />
          <div className="flex justify-end gap-2"><button className="btn-secondary" onClick={() => setDlg(null)}>{t("Cancel")}</button><button className="btn-primary" disabled={busy} onClick={approveNow}>{busy ? t("Please wait...") : t("Yes, approve")}</button></div>
        </div>
      </Modal>
      <ReasonDialog open={dlg === "reject"} onClose={() => setDlg(null)} title="Reject this order?" label="Why? (reason)" confirmLabel="Yes, reject" danger
        onSubmit={async (reason) => { await post(`/admin/orders/${o.id}/reject`, { reason }); toast.success("Order rejected"); onDone(); }}>
        <p className="text-sm text-slate-600">{o.customer?.name} - {inr(o.total_amount)}</p>
      </ReasonDialog>
      <ReasonDialog open={dlg === "credit"} onClose={() => setDlg(null)} title="Approve without money" label="Why? (reason)" confirmLabel="Yes, approve"
        onSubmit={async (reason) => { await post(`/admin/orders/${o.id}/confirm`, { authorization: auth, reason, ...who }); toast.success("Order approved - money is still due"); onDone(); }}>
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{t("Money for this order has not been received yet.")}</p>
        <Field label="How will the customer pay?">
          <select className="input" value={auth} onChange={(e) => setAuth(e.target.value as any)}>
            <option value="CREDIT">{t("Customer will pay later")}</option>
            <option value="PAY_ON_DELIVERY">{t("Customer pays cash at delivery")}</option>
          </select>
        </Field>
        <p className="text-sm text-slate-500">{t("The order will show as not paid until you get the money.")}</p>
        <EmployeePicker s={pick} />
      </ReasonDialog>
    </>
  );
  const buttons = <BigChoice yes="Approve order" no="Reject order" disabled={busy} onYes={approve} onNo={() => setDlg("reject")} />;
  return { buttons, dialogs };
}

export function OrderModal({ id, onClose, onChanged }: { id: string | null; onClose: () => void; onChanged: () => void }) {
  const { t } = useT();
  const { data: o, loading, error, reload } = useFetch<any>(() => (id ? get(`/admin/orders/${id}`) : Promise.resolve({ data: null })), [id]);
  const toast = useToast();
  const [dlg, setDlg] = useState<null | "cancel" | "schedule" | "pay" | "denyCancel">(null);
  const [sched, setSched] = useState({ date: "", time: "" });
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (o) setSched({ date: o.delivery_date, time: o.delivery_time }); }, [o?.id, o?.delivery_date, o?.delivery_time]);
  const done = () => { reload(); onChanged(); };
  const approval = useApproval(o, done);
  async function run(fn: () => Promise<any>, msg: string): Promise<boolean> {
    setBusy(true);
    try { await fn(); toast.success(msg); done(); return true; } catch (e) { toast.error(parseError(e).message); return false; } finally { setBusy(false); }
  }
  const pending = o?.status === "PENDING_APPROVAL";
  const paymentWaiting = o?.payments?.some((p: any) => p.status === "SUBMITTED");
  return (
    <Modal open={!!id} onClose={onClose} title={o ? t("Order {ref}", { ref: o.order_ref }) : "Order"} wide>
      {error ? <ErrorBox message={error} /> : loading || !o ? <Spinner /> : (
        <div className="space-y-5">
          <div className="flex flex-wrap gap-2">
            <StatusBadge status={o.status} />
            <StatusBadge status={o.payment_status} label={`${t("Payment")}: ${t(statusLabel(o.payment_status))}`} />
            <StatusBadge status={o.delivery_status} label={`${t("Delivery")}: ${t(statusLabel(o.delivery_status))}`} />
            {o.refund_due && <span className="rounded-full bg-purple-100 px-2.5 py-0.5 text-xs font-semibold text-purple-800">{t("Money to give back")}</span>}
          </div>

          <div className="flex flex-wrap items-end justify-between gap-3 rounded-2xl bg-brand-50 p-4">
            <div>
              <p className="text-lg font-bold">{o.customer.name}</p>
              <p className="text-sm text-slate-600">{fmtDate(o.delivery_date)} {fmtTime(o.delivery_time)} - {t("{n} cans", { n: o.total_cans ?? o.items.reduce((s: number, i: any) => s + i.quantity, 0) })}</p>
            </div>
            <p className="text-4xl font-extrabold text-brand-800">{inr(o.total_amount)}</p>
          </div>

          {pending && (
            <div className="space-y-2">
              {paymentWaiting && <p className="rounded-lg bg-amber-50 p-3 text-sm font-medium text-amber-800">{t("The customer says they paid. First check the money below.")}</p>}
              {approval.buttons}
            </div>
          )}

          <div>
            <h3 className="mb-2 text-sm font-semibold">{t("Payments")}</h3>
            {o.payments.length === 0 ? <p className="text-sm text-slate-500">{t("The customer has not sent any payment yet.")}</p> : <div className="space-y-3">{o.payments.map((p: any) => <div key={p.id} className="rounded-xl border border-slate-100 p-3"><PaymentRow p={p} onChanged={done} /></div>)}</div>}
          </div>

          {o.cancellation && o.cancellation.status !== "DIRECT" && (
            <div className="rounded-xl bg-amber-50 p-3 text-sm">
              <p className="font-semibold">{t("Customer wants to cancel")} <StatusBadge status={o.cancellation.status} /></p>
              <p>{t("Reason")}: {o.cancellation.reason || o.cancellation.final_reason} - {fmtDateTime(o.cancellation.requested_at)}</p>
              {o.cancellation.status === "REQUESTED" && (
                <div className="mt-2 flex flex-wrap gap-2">
                  <button className="btn-danger btn-sm" disabled={busy} onClick={() => window.confirm(t("Cancel this order as the customer asked?")) && run(() => post(`/admin/orders/${o.id}/cancellation`, { approve: true }), "Order cancelled")}>{t("Yes, cancel order")}</button>
                  <button className="btn-secondary btn-sm" onClick={() => setDlg("denyCancel")}>{t("No, keep order")}</button>
                </div>
              )}
            </div>
          )}

          <ItemsTable items={o.items} total={o.total_amount} />
          <KeyValue items={[
            ["Customer", o.customer.name], ["Mobile", <ContactLinks key="c" mobile={o.customer.mobile} name={o.customer.name} />],
            ["Address", fmtAddress(o.address_text)], ["Floor", o.address.floor],
            ["Delivery on", `${fmtDate(o.delivery_date)} ${fmtTime(o.delivery_time)}`], ["Ordered on", fmtDateTime(o.created_at)],
            ["Customer's note", o.instructions || "-"], ["Map", <a key="m" href={o.maps_link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-brand-700 underline"><MapPin size={14} /> {t("Open map")}</a>],
            ["Customer type", t(o.source === "GUEST" ? "Ordered without account" : o.source === "ADMIN_INSTANT" ? "Order taken by the owner" : "Has an account")],
            ...(o.customer.email ? [["Email", o.customer.email] as [string, string]] : []),
          ]} />
          {o.payment_authorization && <p className="rounded-xl bg-indigo-50 p-3 text-sm text-indigo-900">{t("Approved without money ({type})", { type: t(AUTH_LABELS[o.payment_authorization.type] || o.payment_authorization.type) })}: <b>{o.payment_authorization.reason}</b> - {fmtDateTime(o.payment_authorization.at)}</p>}
          {o.rejection_reason && <p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{t("Rejected")}: {o.rejection_reason}</p>}
          {o.delivery && <p className="flex flex-wrap items-center gap-1 text-sm text-slate-600">{t("Delivery")}: <StatusBadge status={o.delivery.delivery_status} /> {o.delivery.employee_name && `- ${o.delivery.employee_name}`}{o.delivery.delivered_at && ` - ${t("delivered {when}", { when: fmtDateTime(o.delivery.delivered_at) })}`}</p>}

          <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">
            {o.customer_whatsapp_link && <a className="btn-secondary" target="_blank" rel="noreferrer" href={o.customer_whatsapp_link}><MessageCircle size={16} /> {t("WhatsApp customer")}</a>}
            {(pending || (o.status === "CONFIRMED" && o.delivery_status !== "DELIVERED")) && <button className="btn-secondary" onClick={() => setDlg("schedule")}><CalendarClock size={16} /> {t("Change date / time")}</button>}
            {o.status === "CONFIRMED" && o.delivery_status !== "DELIVERED" && (
              <>
                {["PENDING", "FAILED", "CREDIT_APPROVED", "PAYMENT_SUBMITTED"].includes(o.payment_status) && <button className="btn-secondary" onClick={() => setDlg("pay")}><Banknote size={16} /> {t("Money received")}</button>}
                <button className="btn-secondary text-rose-700" onClick={() => setDlg("cancel")}><XCircle size={16} /> {t("Cancel order")}</button>
              </>
            )}
          </div>

          {approval.dialogs}
          <ReasonDialog open={dlg === "cancel"} onClose={() => setDlg(null)} title="Cancel this order?" label="Why? (reason)" confirmLabel="Yes, cancel order" danger onSubmit={async (reason) => { await post(`/admin/orders/${o.id}/cancel`, { reason }); toast.success("Order cancelled"); done(); }} />
          <ReasonDialog open={dlg === "denyCancel"} onClose={() => setDlg(null)} title="Keep the order?" label="Message for customer" confirmLabel="Yes, keep order" onSubmit={async (note) => { await post(`/admin/orders/${o.id}/cancellation`, { approve: false, note }); toast.success("Order kept"); done(); }} />
          <Modal open={dlg === "schedule"} onClose={() => setDlg(null)} title="Change date / time">
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3"><Field label="Date"><input type="date" className="input" value={sched.date} onChange={(e) => setSched({ ...sched, date: e.target.value })} /></Field><Field label="Time"><input type="time" className="input" value={sched.time} onChange={(e) => setSched({ ...sched, time: e.target.value })} /></Field></div>
              <p className="text-sm text-slate-500">{t("You can choose any date and time.")}</p>
              <div className="flex justify-end gap-2"><button className="btn-secondary" onClick={() => setDlg(null)}>{t("Cancel")}</button><button className="btn-primary" disabled={busy || !sched.date || !sched.time} onClick={() => run(() => put(`/admin/orders/${o.id}/schedule`, { delivery_date: sched.date, delivery_time: sched.time }), "Date and time changed").then((ok) => ok && setDlg(null))}>{t("Save")}</button></div>
            </div>
          </Modal>
          <RecordPaymentDialog open={dlg === "pay"} onClose={() => setDlg(null)} refType="ORDER" refId={o.id} amount={o.total_amount} label={o.order_ref} onDone={done} />
        </div>
      )}
    </Modal>
  );
}

function ApprovalCard({ o, onOpen, onDone }: { o: any; onOpen: () => void; onDone: () => void }) {
  const { t } = useT();
  const approval = useApproval(o, onDone);
  const submitted = o.payment_status === "PAYMENT_SUBMITTED";
  return (
    <div className="card space-y-3 p-4">
      <button onClick={onOpen} className="block w-full text-left">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-lg font-bold leading-snug">{o.customer.name}</p>
            <p className="text-sm text-slate-500">{o.customer.mobile}</p>
          </div>
          <p className="shrink-0 text-3xl font-extrabold text-brand-800">{inr(o.total_amount)}</p>
        </div>
        <p className="mt-2 text-base font-medium">{o.items.map((i: any) => `${i.quantity} x ${i.name}`).join(", ")}</p>
        <p className="text-sm text-slate-600">{fmtDate(o.delivery_date)} {fmtTime(o.delivery_time)}</p>
        <p className="text-sm text-slate-500">{fmtAddress(o.address_text)}</p>
        <div className="mt-2 flex flex-wrap items-center gap-2"><StatusBadge status={o.payment_status} /><span className="text-xs text-slate-400">{o.order_ref}</span></div>
      </button>
      {submitted ? (
        <button className="btn btn-lg min-h-[56px] w-full bg-amber-500 text-white hover:bg-amber-600" onClick={onOpen}>{t("Check money first")} <ChevronRight size={20} /></button>
      ) : approval.buttons}
      <button className="btn-ghost btn-sm w-full" onClick={onOpen}>{t("See full details")} <ChevronRight size={14} /></button>
      {approval.dialogs}
    </div>
  );
}

export function PendingApprovals() {
  const { t } = useT();
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const { data, meta, loading, error, reload } = useFetch<any[]>(() => get("/admin/orders", { status: "PENDING_APPROVAL", sort: "created_at", order: "asc", page }), [page]);
  const subs = useFetch<any[]>(() => get("/admin/subscriptions", { status: "PENDING_APPROVAL" }), []);
  return (
    <div>
      <PageHeader title="New orders to approve" subtitle="Look at each order and tap Approve or Reject." />
      {subs.data && subs.data.length > 0 && <p className="mb-4 rounded-xl bg-aqua-50 p-3 text-base">{t("{n} daily water request(s) also need approval.", { n: subs.meta?.total ?? subs.data.length })} <Link className="font-semibold text-brand-700 underline" to="/admin/subscriptions">{t("See them")}</Link></p>}
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner /> : !data?.length ? <div className="card"><EmptyState title="All done" hint="No new orders are waiting." /></div> : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{data.map((o) => <ApprovalCard key={o.id} o={o} onOpen={() => setOpen(o.id)} onDone={reload} />)}</div>
      )}
      <Pagination meta={meta} onPage={setPage} />
      <OrderModal id={open} onClose={() => setOpen(null)} onChanged={reload} />
    </div>
  );
}

export function OrdersPage() {
  const { t } = useT();
  const [f, setF] = useState({ q: "", status: "", payment_status: "", delivery_status: "", date_from: "", date_to: "", cancellation: "" });
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const dq = useDebounced(f, 400);
  const { data, meta, loading, error, reload } = useFetch<any[]>(() => get("/admin/orders", { ...dq, page, per_page: 25 }), [JSON.stringify(dq), page]);
  const set = (k: string, v: string) => { setF((s) => ({ ...s, [k]: v })); setPage(1); };
  const opts = (codes: string[]) => codes.map((s) => <option key={s} value={s}>{t(statusLabel(s))}</option>);
  return (
    <div>
      <PageHeader title="All orders" subtitle="Tap an order to see it or change it." />
      <FilterBar>
        <label><span className="label">{t("Search")}</span><input className="input" placeholder={t("Order no., name or mobile")} value={f.q} onChange={(e) => set("q", e.target.value)} /></label>
        <label><span className="label">{t("Order status")}</span><select className="input" value={f.status} onChange={(e) => set("status", e.target.value)}><option value="">{t("All")}</option>{opts(["PENDING_APPROVAL", "CONFIRMED", "REJECTED", "CANCELLED"])}</select></label>
        <label><span className="label">{t("Payment")}</span><select className="input" value={f.payment_status} onChange={(e) => set("payment_status", e.target.value)}><option value="">{t("All")}</option>{opts(["PENDING", "PAYMENT_SUBMITTED", "VERIFIED", "FAILED", "REFUNDED", "CREDIT_APPROVED"])}</select></label>
        <label><span className="label">{t("Delivery")}</span><select className="input" value={f.delivery_status} onChange={(e) => set("delivery_status", e.target.value)}><option value="">{t("All")}</option>{opts(["PENDING", "ASSIGNED", "ACCEPTED", "REJECTED", "DELIVERED", "CANCELLED"])}</select></label>
        <label><span className="label">{t("Delivery from")}</span><input type="date" className="input" value={f.date_from} onChange={(e) => set("date_from", e.target.value)} /></label>
        <label><span className="label">{t("Delivery to")}</span><input type="date" className="input" value={f.date_to} onChange={(e) => set("date_to", e.target.value)} /></label>
        <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" className="h-5 w-5" checked={f.cancellation === "requested"} onChange={(e) => set("cancellation", e.target.checked ? "requested" : "")} /> {t("Customer wants to cancel")}</label>
      </FilterBar>
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner /> : !data?.length ? <div className="card"><EmptyState title="No orders found" hint="Try changing the filters." /></div> : (
        <div className="card overflow-x-auto">
          <table className="stack w-full min-w-[900px]"><thead><tr><th className="th">{t("Customer")}</th><th className="th">{t("Delivery on")}</th><th className="th text-center">{t("Cans")}</th><th className="th text-right">{t("Amount")}</th><th className="th">{t("Status")}</th><th className="th">{t("Payment")}</th><th className="th">{t("Delivery")}</th><th className="th">{t("Order no.")}</th></tr></thead>
            <tbody className="divide-y divide-slate-50">
              {data.map((o) => (
                <tr key={o.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setOpen(o.id)}>
                  <td className="td"><div><span className="font-semibold">{o.customer.name}</span>{o.cancellation?.status === "REQUESTED" && <span className="ml-1 rounded bg-amber-100 px-1 text-xs text-amber-800">{t("Wants to cancel")}</span>}<p className="text-xs text-slate-500">{o.customer.mobile}</p></div></td>
                  <td className="td whitespace-nowrap">{fmtDate(o.delivery_date)} {fmtTime(o.delivery_time)}</td>
                  <td className="td text-center">{o.total_cans}</td><td className="td text-right font-medium">{inr(o.total_amount)}</td>
                  <td className="td"><StatusBadge status={o.status} /></td><td className="td"><StatusBadge status={o.payment_status} /></td><td className="td"><StatusBadge status={o.delivery_status} /></td>
                  <td className="td text-xs text-slate-500"><div>{o.order_ref}<p className="text-xs text-slate-400">{fmtDateTime(o.created_at)}</p></div></td>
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
