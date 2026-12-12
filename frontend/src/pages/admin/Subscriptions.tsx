import { Pencil, PauseCircle, PlayCircle, RefreshCw, StopCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ReasonDialog, QuantityPicker } from "../../components/forms";
import { useToast } from "../../components/Toast";
import { EmptyState, ErrorBox, Field, KeyValue, Modal, PageHeader, Pagination, Spinner, StatusBadge, statusLabel } from "../../components/ui";
import { useConfig } from "../../context/ConfigContext";
import { useDebounced, useFetch } from "../../hooks/useFetch";
import { useT } from "../../i18n";
import { get, parseError, post, put } from "../../services/api";
import { fmtAddress, fmtDate, fmtDateTime, fmtTime, inr } from "../../utils/format";
import { BigChoice, ContactLinks, FilterBar } from "./shared";

export function SubscriptionModal({ id, onClose, onChanged }: { id: string | null; onClose: () => void; onChanged: () => void }) {
  const { t } = useT();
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
    <Field label="From when?">
      <select className="input" value={effective} onChange={(e) => setEffective(e.target.value as any)}><option value="NEXT_DAY">{t("From tomorrow (today's water still goes)")}</option><option value="IMMEDIATE">{t("Right now (cancel all coming deliveries)")}</option></select>
    </Field>
  );
  return (
    <Modal open={!!id} onClose={onClose} title={s ? t("Daily water {ref}", { ref: s.sub_ref }) : "Daily water"} wide>
      {error ? <ErrorBox message={error} /> : loading || !s ? <Spinner /> : (
        <div className="space-y-5">
          <div className="flex flex-wrap gap-2"><StatusBadge status={s.status} />{s.cancellation?.status === "REQUESTED" && <StatusBadge status="REQUESTED" label="Wants to stop" />}</div>
          <div className="flex flex-wrap items-end justify-between gap-3 rounded-2xl bg-brand-50 p-4">
            <div><p className="text-lg font-bold">{s.customer.name}</p><p className="text-base">{s.items.map((i: any) => `${i.quantity} x ${i.name}`).join(", ")}</p><p className="text-sm text-slate-600">{t("Every day at {time}", { time: fmtTime(s.preferred_time) })}</p></div>
            <div className="text-right"><p className="text-3xl font-extrabold text-brand-800">{inr(s.indicative_daily_amount)}</p><p className="text-xs text-slate-500">{t("per day (about)")}</p></div>
          </div>
          {s.status === "PENDING_APPROVAL" && <BigChoice yes="Approve daily water" no="Reject daily water" onYes={() => setDlg("approve")} onNo={() => setDlg("reject")} />}
          {s.cancellation?.status === "REQUESTED" && (
            <div className="rounded-xl bg-amber-50 p-3 text-sm">
              <p className="font-semibold">{t("Customer wants to stop daily water")}</p><p>{t("Reason")}: {s.cancellation.reason}</p>
              <div className="mt-2 flex flex-wrap gap-2"><button className="btn-danger btn-sm" onClick={() => setDlg("approveCancel")}>{t("Yes, stop it")}</button><button className="btn-secondary btn-sm" onClick={() => setDlg("denyCancel")}>{t("No, keep it")}</button></div>
            </div>
          )}
          <KeyValue items={[
            ["Customer", s.customer.name], ["Mobile", <ContactLinks key="m" mobile={s.customer.mobile} name={s.customer.name} />],
            ["Address", fmtAddress(s.address_text)], ["Time each day", fmtTime(s.preferred_time)],
            ["Water each day", s.items.map((i: any) => `${i.quantity} x ${i.name}`).join(", ")], ["Cost per day (about)", inr(s.indicative_daily_amount)],
            ["Start date", fmtDate(s.start_date)], ["End date", s.end_date ? fmtDate(s.end_date) : t("No end date")],
            ["Days delivered", s.stats.delivered], ["Days coming / cancelled", `${s.stats.open} / ${s.stats.cancelled}`],
            ["Asked on", fmtDateTime(s.created_at)], ["Customer's note", s.instructions || "-"],
          ]} />
          <p className="text-xs text-slate-500">{t("Each day is charged at that day's price.")}</p>
          {s.rejection_reason && <p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{t("Rejected")}: {s.rejection_reason}</p>}
          <div>
            <h3 className="mb-1 text-sm font-semibold">{t("Last few days")}</h3>
            {s.deliveries.length === 0 ? <p className="text-sm text-slate-500">{t("No deliveries made yet.")}</p> : (
              <div className="max-h-64 overflow-auto rounded-xl border border-slate-100">
                <table className="stack w-full"><thead><tr><th className="th">{t("Date")}</th><th className="th">{t("Delivery person")}</th><th className="th">{t("Payment")}</th><th className="th">{t("Delivery")}</th></tr></thead>
                  <tbody className="divide-y divide-slate-50">{s.deliveries.map((d: any) => <tr key={d.id}><td className="td">{fmtDate(d.delivery_date)}</td><td className="td">{d.employee_name || "-"}</td><td className="td"><StatusBadge status={d.payment_status} /></td><td className="td"><StatusBadge status={d.delivery_status} /></td></tr>)}</tbody></table>
              </div>
            )}
          </div>
          <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">
            {s.status === "ACTIVE" && <><button className="btn-secondary" onClick={() => setDlg("edit")}><Pencil size={16} /> {t("Edit")}</button><button className="btn-secondary" onClick={() => setDlg("pause")}><PauseCircle size={16} /> {t("Pause")}</button></>}
            {s.status === "PAUSED" && <button className="btn-primary" disabled={busy} onClick={() => run(() => post(`/admin/subscriptions/${s.id}/resume`, {}), "Daily water started again", false)}><PlayCircle size={16} /> {t("Start again")}</button>}
            {["ACTIVE", "PAUSED"].includes(s.status) && <button className="btn-secondary text-rose-700" onClick={() => setDlg("cancel")}><StopCircle size={16} /> {t("Stop daily water")}</button>}
          </div>

          <Modal open={dlg === "approve"} onClose={() => setDlg(null)} title="Approve daily water">
            <div className="space-y-4">
              <Field label="Start date" hint="The date the customer asked for. You can change it."><input type="date" className="input" value={startDate} onChange={(e) => setStartDate(e.target.value)} /></Field>
              <p className="text-sm text-slate-600">{t("Deliveries for the next 7 days are made now, and more are added every day.")}</p>
              <div className="flex justify-end gap-2"><button className="btn-secondary" onClick={() => setDlg(null)}>{t("Cancel")}</button><button className="btn bg-emerald-600 text-white hover:bg-emerald-700" disabled={busy} onClick={() => run(() => post(`/admin/subscriptions/${s.id}/approve`, { start_date: startDate || null }), "Daily water approved")}>{t("Yes, approve")}</button></div>
            </div>
          </Modal>
          <ReasonDialog open={dlg === "reject"} onClose={() => setDlg(null)} title="Reject daily water?" label="Why? (reason)" confirmLabel="Yes, reject" danger onSubmit={async (reason) => { await post(`/admin/subscriptions/${s.id}/reject`, { reason }); toast.success("Rejected"); done(); }} />
          <ReasonDialog open={dlg === "pause"} onClose={() => setDlg(null)} title="Pause daily water?" label="Why? (reason)" confirmLabel="Yes, pause" onSubmit={async (reason) => { await post(`/admin/subscriptions/${s.id}/pause`, { reason }); toast.success("Paused"); done(); }}><p className="text-sm text-slate-600">{t("Water will not go until you start it again. Coming deliveries are cancelled.")}</p></ReasonDialog>
          <ReasonDialog open={dlg === "cancel"} onClose={() => setDlg(null)} title="Stop daily water?" label="Why? (reason)" confirmLabel="Yes, stop" danger onSubmit={async (reason) => { await post(`/admin/subscriptions/${s.id}/cancel`, { reason, effective }); toast.success("Daily water stopped"); done(); }}>{EffSelect}</ReasonDialog>
          <ReasonDialog open={dlg === "approveCancel"} onClose={() => setDlg(null)} title="Stop daily water as the customer asked?" label="Note" confirmLabel="Yes, stop" danger onSubmit={async (note) => { await post(`/admin/subscriptions/${s.id}/cancellation`, { approve: true, note, effective }); toast.success("Daily water stopped"); done(); }}>{EffSelect}</ReasonDialog>
          <ReasonDialog open={dlg === "denyCancel"} onClose={() => setDlg(null)} title="Keep daily water going?" label="Message for customer" confirmLabel="Yes, keep it" onSubmit={async (note) => { await post(`/admin/subscriptions/${s.id}/cancellation`, { approve: false, note }); toast.success("Daily water kept"); done(); }} />
          <Modal open={dlg === "edit"} onClose={() => setDlg(null)} title="Change daily water">
            <div className="space-y-4">
              <QuantityPicker products={products} areaId={s.address?.area_id} values={edit.qty} onChange={(qty) => setEdit({ ...edit, qty })} max={settings?.max_quantity_per_item || 100} perDay />
              <div className="grid grid-cols-2 gap-3"><Field label="Time each day"><input type="time" className="input" value={edit.time} onChange={(e) => setEdit({ ...edit, time: e.target.value })} /></Field><Field label="End date" hint="Optional"><input type="date" className="input" value={edit.end} onChange={(e) => setEdit({ ...edit, end: e.target.value })} /></Field></div>
              <p className="text-sm text-slate-500">{t("Changes are for coming days only. Past days stay the same.")}</p>
              <div className="flex justify-end gap-2"><button className="btn-secondary" onClick={() => setDlg(null)}>{t("Cancel")}</button>
                <button className="btn-primary" disabled={busy} onClick={() => run(() => put(`/admin/subscriptions/${s.id}`, { items: Object.entries(edit.qty).map(([product_id, quantity]) => ({ product_id, quantity })), preferred_time: edit.time, end_date: edit.end || null }), "Changes saved")}>{t("Save changes")}</button></div>
            </div>
          </Modal>
        </div>
      )}
    </Modal>
  );
}

export default function AdminSubscriptions() {
  const { t } = useT();
  const [params] = useSearchParams();
  const [f, setF] = useState({ q: "", status: params.get("status") ?? "", cancellation: "" });
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const dq = useDebounced(f, 400);
  const { data, meta, loading, error, reload } = useFetch<any[]>(() => get("/admin/subscriptions", { ...dq, page }), [JSON.stringify(dq), page]);
  const pending = useFetch<any[]>(() => get("/admin/subscriptions", { status: "PENDING_APPROVAL" }), []);
  const [running, setRunning] = useState(false);
  const toast = useToast();
  const set = (k: string, v: string) => { setF((s) => ({ ...s, [k]: v })); setPage(1); };
  async function runScheduler() {
    setRunning(true);
    try {
      const r = await post("/admin/scheduler/run", {});
      if (r.data.skipped) toast.error("It is already running. Try again in a minute.");
      else toast.success(t("{n} new deliveries made", { n: r.data.created ?? 0 }));
      reload();
    } catch (e) { toast.error(parseError(e).message); } finally { setRunning(false); }
  }
  const pendingCount = pending.meta?.total ?? pending.data?.length ?? 0;
  return (
    <div>
      <PageHeader title="Daily water customers" subtitle="Customers who get water every day. Tap one to see or change it." actions={<button className="btn-secondary btn-sm" disabled={running} onClick={runScheduler} title={t("Safe to use any time - nothing is made twice")}><RefreshCw size={14} /> {running ? t("Please wait...") : t("Make deliveries now")}</button>} />
      {pendingCount > 0 && f.status !== "PENDING_APPROVAL" && (
        <button className="mb-4 flex w-full items-center justify-between gap-2 rounded-xl border-2 border-amber-300 bg-amber-50 p-3 text-left text-base font-semibold text-amber-900" onClick={() => set("status", "PENDING_APPROVAL")}>
          {t("{n} new request(s) waiting for approval", { n: pendingCount })} <span className="btn-sm btn bg-amber-500 text-white">{t("Show")}</span>
        </button>
      )}
      <FilterBar>
        <label><span className="label">{t("Search")}</span><input className="input" placeholder={t("Name, mobile or number")} value={f.q} onChange={(e) => set("q", e.target.value)} /></label>
        <label><span className="label">{t("Status")}</span><select className="input" value={f.status} onChange={(e) => set("status", e.target.value)}><option value="">{t("All")}</option>{["PENDING_APPROVAL", "ACTIVE", "PAUSED", "CANCELLED"].map((s) => <option key={s} value={s}>{t(statusLabel(s))}</option>)}</select></label>
        <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" className="h-5 w-5" checked={f.cancellation === "requested"} onChange={(e) => set("cancellation", e.target.checked ? "requested" : "")} /> {t("Customer wants to stop")}</label>
      </FilterBar>
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner /> : !data?.length ? <div className="card"><EmptyState title="No daily water customers" hint="Try changing the filters." /></div> : (
        <div className="card overflow-x-auto">
          <table className="stack w-full min-w-[800px]"><thead><tr><th className="th">{t("Customer")}</th><th className="th">{t("Water each day")}</th><th className="th">{t("Time")}</th><th className="th">{t("Start date")}</th><th className="th">{t("Status")}</th><th className="th">{t("Number")}</th></tr></thead>
            <tbody className="divide-y divide-slate-50">{data.map((s) => (
              <tr key={s.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setOpen(s.id)}>
                <td className="td"><div><span className="font-semibold">{s.customer.name}</span><p className="text-xs text-slate-500">{s.customer.mobile}</p></div></td>
                <td className="td">{s.items.map((i: any) => `${i.quantity} x ${i.name}`).join(", ")}</td><td className="td">{fmtTime(s.preferred_time)}</td><td className="td">{fmtDate(s.start_date)}</td>
                <td className="td"><div><StatusBadge status={s.status} />{s.cancellation?.status === "REQUESTED" && <span className="ml-1 rounded bg-amber-100 px-1 text-xs text-amber-800">{t("Wants to stop")}</span>}</div></td>
                <td className="td text-xs text-slate-500">{s.sub_ref}</td>
              </tr>))}</tbody></table>
        </div>
      )}
      <Pagination meta={meta} onPage={setPage} />
      <SubscriptionModal id={open} onClose={() => setOpen(null)} onChanged={() => { reload(); pending.reload(); }} />
    </div>
  );
}
