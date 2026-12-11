import { useEffect, useState } from "react";
import { ReasonDialog, QuantityPicker } from "../../components/forms";
import { useToast } from "../../components/Toast";
import { EmptyState, ErrorBox, Field, KeyValue, Modal, PageHeader, Pagination, Spinner, StatusBadge } from "../../components/ui";
import { useConfig } from "../../context/ConfigContext";
import { useDebounced, useFetch } from "../../hooks/useFetch";
import { get, parseError, post, put } from "../../services/api";
import { fmtDate, fmtDateTime, fmtTime, inr } from "../../utils/format";
import { ContactLinks, FilterBar } from "./shared";

function SubscriptionModal({ id, onClose, onChanged }: { id: string | null; onClose: () => void; onChanged: () => void }) {
  const { data: s, loading, error, reload } = useFetch<any>(() => (id ? get(`/admin/subscriptions/${id}`) : Promise.resolve({ data: null })), [id]);
  const { products, settings } = useConfig();
  const toast = useToast();
  const [dlg, setDlg] = useState<null | "reject" | "cancel" | "pause" | "approve" | "edit" | "denyCancel" | "approveCancel">(null);
  const [effective, setEffective] = useState<"IMMEDIATE" | "NEXT_DAY">("NEXT_DAY");
  const [startDate, setStartDate] = useState("");
  const [edit, setEdit] = useState<{ qty: Record<string, number>; time: string; end: string }>({ qty: {}, time: "", end: "" });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!s) return;
    setStartDate(s.start_date);
        setEdit({ qty: Object.fromEntries(s.items.map((i: any) => [String(i.product_id), i.quantity])), time: s.preferred_time, end: s.end_date || "" });
  }, [s?.id, s?.updated_at]); // eslint-disable-line
  const done = () => { reload(); onChanged(); };
  async function run(fn: () => Promise<any>, msg: string, close = true) {
    setBusy(true);
    try { await fn(); toast.success(msg); if (close) setDlg(null); done(); } catch (e) { toast.error(parseError(e).message); } finally { setBusy(false); }
  }
  const EffSelect = (
    <Field label="Effective">
      <select className="input" value={effective} onChange={(e) => setEffective(e.target.value as any)}><option value="NEXT_DAY">From the next day (today's delivery stays)</option><option value="IMMEDIATE">Immediately (cancel all open deliveries)</option></select>
    </Field>
  );
  return (
    <Modal open={!!id} onClose={onClose} title={s ? `Subscription ${s.sub_ref}` : "Subscription"} wide>
      {error ? <ErrorBox message={error} /> : loading || !s ? <Spinner /> : (
        <div className="space-y-5">
          <div className="flex flex-wrap gap-2"><StatusBadge status={s.status} />{s.cancellation?.status === "REQUESTED" && <StatusBadge status="REQUESTED" label="Cancellation requested" />}</div>
          <KeyValue items={[
            ["Customer", s.customer.name], ["Mobile", <ContactLinks key="m" mobile={s.customer.mobile} name={s.customer.name} />],
            ["Address", s.address_text], ["Daily time", fmtTime(s.preferred_time)],
            ["Daily quantity", s.items.map((i: any) => `${i.quantity} x ${i.name}`).join(", ")], ["Indicative / day", inr(s.indicative_daily_amount)],
            ["Start date", fmtDate(s.start_date)], ["End date", s.end_date ? fmtDate(s.end_date) : "Ongoing"],
            ["Delivered", s.stats.delivered], ["Open / cancelled", `${s.stats.open} / ${s.stats.cancelled}`],
            ["Requested", fmtDateTime(s.created_at)], ["Instructions", s.instructions || "-"],
          ]} />
          <p className="text-xs text-slate-500">Each day is billed at the product price in force when the delivery was generated.</p>
          {s.cancellation?.status === "REQUESTED" && (
            <div className="rounded-xl bg-amber-50 p-3 text-sm">
              <p className="font-semibold">Customer asked to cancel</p><p>Reason: {s.cancellation.reason}</p>
              <div className="mt-2 flex gap-2"><button className="btn-primary btn-sm" onClick={() => setDlg("approveCancel")}>Approve</button><button className="btn-secondary btn-sm" onClick={() => setDlg("denyCancel")}>Reject request</button></div>
            </div>
          )}
          {s.rejection_reason && <p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">Rejected: {s.rejection_reason}</p>}
          <div>
            <h3 className="mb-1 text-sm font-semibold">Recent daily deliveries</h3>
            {s.deliveries.length === 0 ? <p className="text-sm text-slate-500">None generated yet.</p> : (
              <div className="max-h-64 overflow-auto rounded-xl border border-slate-100">
                <table className="stack w-full"><thead><tr><th className="th">Date</th><th className="th">Employee</th><th className="th">Payment</th><th className="th">Delivery</th></tr></thead>
                  <tbody className="divide-y divide-slate-50">{s.deliveries.map((d: any) => <tr key={d.id}><td className="td">{fmtDate(d.delivery_date)}</td><td className="td">{d.employee_name || "-"}</td><td className="td"><StatusBadge status={d.payment_status} /></td><td className="td"><StatusBadge status={d.delivery_status} /></td></tr>)}</tbody></table>
              </div>
            )}
          </div>
          <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">
            {s.status === "PENDING_APPROVAL" && <><button className="btn-secondary text-rose-700" onClick={() => setDlg("reject")}>Reject</button><button className="btn-primary" onClick={() => setDlg("approve")}>Approve</button></>}
            {s.status === "ACTIVE" && <><button className="btn-secondary" onClick={() => setDlg("edit")}>Edit</button><button className="btn-secondary" onClick={() => setDlg("pause")}>Pause</button></>}
            {s.status === "PAUSED" && <button className="btn-primary" disabled={busy} onClick={() => run(() => post(`/admin/subscriptions/${s.id}/resume`, {}), "Subscription resumed", false)}>Resume</button>}
            {["ACTIVE", "PAUSED"].includes(s.status) && <button className="btn-secondary text-rose-700" onClick={() => setDlg("cancel")}>Cancel subscription</button>}
          </div>

          <Modal open={dlg === "approve"} onClose={() => setDlg(null)} title="Approve subscription">
            <div className="space-y-4">
              <Field label="Start date" hint="Defaults to the date the customer requested."><input type="date" className="input" value={startDate} onChange={(e) => setStartDate(e.target.value)} /></Field>
              <p className="text-sm text-slate-600">Daily deliveries are generated for the next 7 days and extended automatically each day.</p>
              <div className="flex justify-end gap-2"><button className="btn-secondary" onClick={() => setDlg(null)}>Cancel</button><button className="btn-primary" disabled={busy} onClick={() => run(() => post(`/admin/subscriptions/${s.id}/approve`, { start_date: startDate || null }), "Subscription approved")}>Approve</button></div>
            </div>
          </Modal>
          <ReasonDialog open={dlg === "reject"} onClose={() => setDlg(null)} title="Reject subscription" confirmLabel="Reject" danger onSubmit={async (reason) => { await post(`/admin/subscriptions/${s.id}/reject`, { reason }); toast.success("Rejected"); done(); }} />
          <ReasonDialog open={dlg === "pause"} onClose={() => setDlg(null)} title="Pause subscription" confirmLabel="Pause" onSubmit={async (reason) => { await post(`/admin/subscriptions/${s.id}/pause`, { reason }); toast.success("Paused - open deliveries cancelled"); done(); }}><p className="text-sm text-slate-600">Open (not yet delivered) deliveries are cancelled while paused. Resume to continue from today.</p></ReasonDialog>
          <ReasonDialog open={dlg === "cancel"} onClose={() => setDlg(null)} title="Cancel subscription" confirmLabel="Cancel subscription" danger onSubmit={async (reason) => { await post(`/admin/subscriptions/${s.id}/cancel`, { reason, effective }); toast.success("Subscription cancelled"); done(); }}>{EffSelect}</ReasonDialog>
          <ReasonDialog open={dlg === "approveCancel"} onClose={() => setDlg(null)} title="Approve cancellation" label="Note (optional context)" confirmLabel="Approve" onSubmit={async (note) => { await post(`/admin/subscriptions/${s.id}/cancellation`, { approve: true, note, effective }); toast.success("Cancellation approved"); done(); }}>{EffSelect}</ReasonDialog>
          <ReasonDialog open={dlg === "denyCancel"} onClose={() => setDlg(null)} title="Reject cancellation request" label="Note to customer" confirmLabel="Reject request" onSubmit={async (note) => { await post(`/admin/subscriptions/${s.id}/cancellation`, { approve: false, note }); toast.success("Request rejected"); done(); }} />
          <Modal open={dlg === "edit"} onClose={() => setDlg(null)} title="Edit subscription">
            <div className="space-y-4">
              <QuantityPicker products={products} values={edit.qty} onChange={(qty) => setEdit({ ...edit, qty })} max={settings?.max_quantity_per_item || 100} perDay />
              <div className="grid grid-cols-2 gap-3"><Field label="Daily time"><input type="time" className="input" value={edit.time} onChange={(e) => setEdit({ ...edit, time: e.target.value })} /></Field><Field label="End date (optional)"><input type="date" className="input" value={edit.end} onChange={(e) => setEdit({ ...edit, end: e.target.value })} /></Field></div>
              <p className="text-xs text-slate-500">Changes apply to deliveries that are not yet delivered; already-completed days keep their original quantity and price.</p>
              <div className="flex justify-end gap-2"><button className="btn-secondary" onClick={() => setDlg(null)}>Cancel</button>
                <button className="btn-primary" disabled={busy} onClick={() => run(() => put(`/admin/subscriptions/${s.id}`, { items: Object.entries(edit.qty).map(([product_id, quantity]) => ({ product_id, quantity })), preferred_time: edit.time, end_date: edit.end || null }), "Subscription updated")}>Save changes</button></div>
            </div>
          </Modal>
        </div>
      )}
    </Modal>
  );
}

export default function AdminSubscriptions() {
  const [f, setF] = useState({ q: "", status: "", cancellation: "" });
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const dq = useDebounced(f, 400);
  const { data, meta, loading, error, reload } = useFetch<any[]>(() => get("/admin/subscriptions", { ...dq, page }), [JSON.stringify(dq), page]);
  const [running, setRunning] = useState(false);
  const toast = useToast();
  const set = (k: string, v: string) => { setF((s) => ({ ...s, [k]: v })); setPage(1); };
  async function runScheduler() {
    setRunning(true);
    try { const r = await post("/admin/scheduler/run", {}); toast.success(`Scheduler ran: ${r.data.created ?? 0} new deliveries`); reload(); } catch (e) { toast.error(parseError(e).message); } finally { setRunning(false); }
  }
  return (
    <div>
      <PageHeader title="Subscriptions" subtitle="Monthly daily-delivery plans." actions={<button className="btn-secondary btn-sm" disabled={running} onClick={runScheduler} title="Safe to run any time - existing deliveries are never duplicated">{running ? "Running..." : "Generate deliveries now"}</button>} />
      <FilterBar>
        <label><span className="label">Search</span><input className="input" placeholder="Ref, name, mobile" value={f.q} onChange={(e) => set("q", e.target.value)} /></label>
        <label><span className="label">Status</span><select className="input" value={f.status} onChange={(e) => set("status", e.target.value)}><option value="">All</option>{["PENDING_APPROVAL", "ACTIVE", "PAUSED", "CANCELLED", "COMPLETED"].map((s) => <option key={s}>{s}</option>)}</select></label>
        <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" checked={f.cancellation === "requested"} onChange={(e) => set("cancellation", e.target.checked ? "requested" : "")} /> Cancellation requested</label>
      </FilterBar>
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner /> : !data?.length ? <div className="card"><EmptyState title="No subscriptions" /></div> : (
        <div className="card overflow-x-auto">
          <table className="stack w-full min-w-[800px]"><thead><tr><th className="th">Reference</th><th className="th">Customer</th><th className="th">Daily quantity</th><th className="th">Time</th><th className="th">Start</th><th className="th">Status</th></tr></thead>
            <tbody className="divide-y divide-slate-50">{data.map((s) => (
              <tr key={s.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setOpen(s.id)}>
                <td className="td font-semibold">{s.sub_ref}</td><td className="td"><div>{s.customer.name}<p className="text-xs text-slate-500">{s.customer.mobile}</p></div></td>
                <td className="td">{s.items.map((i: any) => `${i.quantity} x ${i.name}`).join(", ")}</td><td className="td">{fmtTime(s.preferred_time)}</td><td className="td">{fmtDate(s.start_date)}</td>
                <td className="td"><div><StatusBadge status={s.status} />{s.cancellation?.status === "REQUESTED" && <span className="ml-1 rounded bg-amber-100 px-1 text-xs text-amber-800">CANCEL REQ</span>}</div></td>
              </tr>))}</tbody></table>
        </div>
      )}
      <Pagination meta={meta} onPage={setPage} />
      <SubscriptionModal id={open} onClose={() => setOpen(null)} onChanged={reload} />
    </div>
  );
}
