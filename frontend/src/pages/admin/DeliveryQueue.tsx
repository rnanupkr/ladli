import { Banknote, Info, LayoutGrid, MapPin, RefreshCw, Rows3, UserCheck, XCircle } from "lucide-react";
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ReasonDialog } from "../../components/forms";
import { PhoneInput } from "../../components/PhoneInput";
import { useToast } from "../../components/Toast";
import { EmptyState, ErrorBox, Modal, openOnClick, PageHeader, Pagination, Spinner, StatCard, StatusBadge, KeyValue, statusLabel } from "../../components/ui";
import { useConfig } from "../../context/ConfigContext";
import { useDebounced, useFetch } from "../../hooks/useFetch";
import { useIsDesktop } from "../../hooks/useMediaQuery";
import { useT } from "../../i18n";
import { get, parseError, post } from "../../services/api";
import { addDays, fmtAddress, fmtDate, fmtDateTime, fmtTime, inr, todayIST } from "../../utils/format";
import { AssignDialog, ContactLinks, FilterBar, ProductQty, RecordPaymentDialog, useEmployees } from "./shared";

type Mode = "today" | "future" | "assignment";

const TITLES: Record<Mode, [string, string]> = {
  today: ["Today's deliveries", "Water to deliver today. Give each one to a delivery person."],
  future: ["Upcoming deliveries", "Deliveries for the coming days. You can give them to staff early."],
  assignment: ["Give deliveries to staff", "These have no delivery person yet. Tick them and tap Give."],
};
const typeLabel = (type: string) => (type === "ONE_TIME" ? "One-time" : "Daily water");
const closed = (d: any) => ["DELIVERED", "CANCELLED"].includes(d.delivery_status);

function DeliveryCard({ d, selected, onToggle, onAssign, onDetail }: { d: any; selected: boolean; onToggle: () => void; onAssign: () => void; onDetail: () => void }) {
  const { t } = useT();
  const { products } = useConfig();
  return (
    <div className={`card cursor-pointer space-y-2 p-4 hover:border-brand-300 ${selected ? "ring-2 ring-brand-400" : ""}`} {...openOnClick(onDetail)}>
      <div className="flex items-start justify-between gap-2">
        <label className="flex min-h-[32px] items-center gap-3 text-base font-bold">
          {!closed(d) && <input type="checkbox" className="h-6 w-6" checked={selected} onChange={onToggle} aria-label={t("Select {name}", { name: d.customer.name })} />}
          {d.customer.name}
        </label>
        <StatusBadge status={d.delivery_status} />
      </div>
      <ContactLinks mobile={d.customer.mobile} name={d.customer.name} />
      <p className="text-sm text-slate-600">{fmtAddress(d.address_text)}</p>
      <div className="flex flex-wrap gap-1.5 text-sm">{products.map((p) => { const q = d.items.find((i: any) => String(i.product_id) === p.id)?.quantity; return q ? <span key={p.id} className="rounded bg-brand-50 px-2 py-0.5 font-medium text-brand-800">{q} x {p.name}</span> : null; })}</div>
      <div className="flex items-center justify-between text-sm"><span>{fmtDate(d.delivery_date)} {fmtTime(d.delivery_time)}</span><b className="text-base">{inr(d.total_amount)}</b></div>
      <div className="flex items-center justify-between gap-2"><StatusBadge status={d.payment_status} /><span className={`text-sm ${d.employee_name ? "text-slate-600" : "font-semibold text-rose-600"}`}>{d.employee_name || t("Not given yet")}</span></div>
      {d.delivery_status === "REJECTED" && d.last_rejection && <p className="rounded-lg bg-rose-50 px-2 py-1 text-xs text-rose-700">{t("Sent back by {name}: {reason}", { name: d.last_rejection.employee_name, reason: d.last_rejection.reason })}</p>}
      <div className="flex gap-2 pt-1">
        <button className="btn-primary btn-sm flex-1" onClick={onAssign} disabled={closed(d)}><UserCheck size={14} /> {d.employee_id ? t("Change person") : t("Give to")}</button>
        <button className="btn-ghost btn-sm" onClick={onDetail}><Info size={14} /> {t("Details")}</button>
      </div>
    </div>
  );
}

export default function DeliveryQueue({ mode }: { mode: Mode }) {
  const { t } = useT();
  const { products } = useConfig();
  const employees = useEmployees(false);
  const today = todayIST();
  const [params] = useSearchParams();  // the number cards on the summary page link here with a filter
  const fromLink = (k: string) => params.get(k) || "";
  const [f, setF] = useState<Record<string, string>>({
    date: mode === "today" && !params.get("all") ? today : "",
    date_from: mode === "future" ? addDays(today, 1) : mode === "assignment" ? addDays(today, -7) : "",
    date_to: mode === "future" ? addDays(today, 30) : mode === "assignment" ? addDays(today, 30) : "",
    customer: "", mobile: "", employee_id: "", colony: "", product_id: "",
    assigned: mode === "assignment" ? "no" : fromLink("assigned"), status: fromLink("status"), type: "", payment_status: fromLink("payment_status"),
  });
  const desktop = useIsDesktop();
  const [chosenView, setView] = useState<"table" | "cards">("table");
  // Phones always get cards - a 20-column table is unusable on a 6-inch screen.
  const view = desktop ? chosenView : "cards";
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [assignIds, setAssignIds] = useState<string[] | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const dq = useDebounced(f, 400);
  // An empty date on the "today" screen means every day (e.g. "Money due"), not the server's default of today.
  const allDays = mode === "today" && !dq.date ? "1" : "";
  const { data, meta, loading, error, reload } = useFetch<any>(() => get("/admin/deliveries", { ...dq, all: allDays, page, per_page: 100, sort: "delivery_time", order: "asc" }), [JSON.stringify(dq), page]);
  const dash = useFetch<any>(() => (mode === "today" ? get("/admin/dashboard") : Promise.resolve({ data: null })), [mode]);
  const set = (k: string, v: string) => { setF((s) => ({ ...s, [k]: v })); setPage(1); setSelected(new Set()); };
  // The number cards above filter the list below.
  const quick = (patch: Record<string, string>) => { setF((s) => ({ ...s, date: today, assigned: "", status: "", payment_status: "", ...patch })); setPage(1); setSelected(new Set()); window.scrollTo({ top: document.getElementById("delivery-list")?.offsetTop ?? 0, behavior: "smooth" }); };
  const rows: any[] = data?.deliveries || [];
  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const selectable = useMemo(() => rows.filter((r) => !closed(r)), [rows]);
  const allSelected = selectable.length > 0 && selectable.every((r) => selected.has(r.id));
  const opts = (codes: string[]) => codes.map((s) => <option key={s} value={s}>{t(statusLabel(s))}</option>);

  return (
    <div>
      <PageHeader title={TITLES[mode][0]} subtitle={TITLES[mode][1]} actions={
        <>
          <div className="hidden rounded-xl border border-slate-200 bg-white p-0.5 md:inline-flex" role="group" aria-label={t("Show as")}>
            <button className={`rounded-lg px-2.5 py-1.5 ${view === "table" ? "bg-brand-600 text-white" : "text-slate-600"}`} onClick={() => setView("table")} aria-label={t("Table view")} aria-pressed={view === "table"}><Rows3 size={16} /></button>
            <button className={`rounded-lg px-2.5 py-1.5 ${view === "cards" ? "bg-brand-600 text-white" : "text-slate-600"}`} onClick={() => setView("cards")} aria-label={t("Card view")} aria-pressed={view === "cards"}><LayoutGrid size={16} /></button>
          </div>
          <button className="btn-secondary btn-sm" onClick={reload}><RefreshCw size={14} /> {t("Refresh")}</button>
        </>
      } />

      {mode === "today" && dash.data && (
        <div className="snap-row mb-4 md:mx-0 md:mb-5 md:grid md:grid-cols-4 md:overflow-visible md:px-0 xl:grid-cols-8 [&>*]:w-36 md:[&>*]:w-auto">
          <StatCard label="Deliveries today" value={dash.data.deliveries_today} onClick={() => quick({})} />
          <StatCard label="Not given yet" value={dash.data.unassigned_today} tone={dash.data.unassigned_today ? "rose" : "slate"} onClick={() => quick({ assigned: "no" })} />
          <StatCard label="Given to staff" value={dash.data.assigned_today} tone="amber" onClick={() => quick({ status: "ASSIGNED,ACCEPTED" })} />
          <StatCard label="Delivered" value={dash.data.completed_today} tone="emerald" onClick={() => quick({ status: "DELIVERED" })} />
          <StatCard label="Total cans" value={dash.data.total_cans_today} tone="aqua" onClick={() => quick({})} />
          <StatCard label="Waiting for approval" value={dash.data.pending_order_approvals + dash.data.pending_subscription_approvals} tone="amber" to="/admin/approvals" />
          <StatCard label="Payments to check" value={dash.data.pending_payment_verifications} tone="amber" to="/admin/payments" />
          <StatCard label="Money due" value={inr(dash.data.outstanding_payments)} tone="rose" onClick={() => quick({ date: "", status: "DELIVERED", payment_status: "UNPAID" })} />
        </div>
      )}

      <FilterBar>
        {mode === "today" ? (
          <label><span className="label">{t("Delivery date")}</span><input type="date" className="input" value={f.date} onChange={(e) => set("date", e.target.value)} /></label>
        ) : (
          <>
            <label><span className="label">{t("From")}</span><input type="date" className="input" value={f.date_from} onChange={(e) => set("date_from", e.target.value)} /></label>
            <label><span className="label">{t("To")}</span><input type="date" className="input" value={f.date_to} onChange={(e) => set("date_to", e.target.value)} /></label>
          </>
        )}
        <label><span className="label">{t("Customer")}</span><input className="input" value={f.customer} onChange={(e) => set("customer", e.target.value)} placeholder={t("Name")} /></label>
        <label><span className="label">{t("Mobile")}</span><PhoneInput value={f.mobile} onChange={(e) => set("mobile", e.target.value)} /></label>
        <label><span className="label">{t("Colony / area")}</span><input className="input" value={f.colony} onChange={(e) => set("colony", e.target.value)} /></label>
        <label><span className="label">{t("Delivery person")}</span><select className="input" value={f.employee_id} onChange={(e) => set("employee_id", e.target.value)}><option value="">{t("All")}</option>{employees.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}</select></label>
        <label><span className="label">{t("Water type")}</span><select className="input" value={f.product_id} onChange={(e) => set("product_id", e.target.value)}><option value="">{t("All")}</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label><span className="label">{t("Given to staff?")}</span><select className="input" value={f.assigned} onChange={(e) => set("assigned", e.target.value)}><option value="">{t("All")}</option><option value="yes">{t("Given")}</option><option value="no">{t("Not given yet")}</option></select></label>
        <label><span className="label">{t("Delivery status")}</span><select className="input" value={f.status} onChange={(e) => set("status", e.target.value)}><option value="">{t("All (not cancelled)")}</option><option value="ASSIGNED,ACCEPTED">{t("With staff, not delivered")}</option>{opts(["PENDING", "ASSIGNED", "ACCEPTED", "REJECTED", "DELIVERED", "CANCELLED"])}</select></label>
        <label><span className="label">{t("Order type")}</span><select className="input" value={f.type} onChange={(e) => set("type", e.target.value)}><option value="">{t("All")}</option><option value="ONE_TIME">{t("One-time")}</option><option value="SUBSCRIPTION">{t("Daily water")}</option></select></label>
        <label><span className="label">{t("Payment")}</span><select className="input" value={f.payment_status} onChange={(e) => set("payment_status", e.target.value)}><option value="">{t("All")}</option><option value="UNPAID">{t("Money not received")}</option>{opts(["PENDING", "PAYMENT_SUBMITTED", "VERIFIED", "FAILED", "REFUNDED", "CREDIT_APPROVED"])}</select></label>
      </FilterBar>

      {data?.summary && (
        <div className="mb-4 grid gap-3 lg:grid-cols-2">
          <div className="card p-4">
            <h2 className="mb-2 text-sm font-semibold">{t("Cans by water type ({d} deliveries, {c} cans)", { d: data.summary.total_deliveries, c: data.summary.total_cans })}</h2>
            <div className="flex flex-wrap gap-2">{data.summary.by_product.length ? data.summary.by_product.map((p: any) => <span key={p.product_id} className="rounded-lg bg-brand-50 px-3 py-1.5 text-sm"><b>{p.quantity}</b> x {p.name}</span>) : <span className="text-sm text-slate-500">-</span>}</div>
          </div>
          <div className="card p-4">
            <h2 className="mb-2 text-sm font-semibold">{t("Work per delivery person")}</h2>
            <div className="flex flex-wrap gap-2">{data.summary.by_employee.length ? data.summary.by_employee.map((e: any) => <span key={e.employee_name} className={`rounded-lg px-3 py-1.5 text-sm ${e.employee_id ? "bg-aqua-50" : "bg-rose-50 text-rose-800"}`}><b>{e.employee_id ? e.employee_name : t("Not given yet")}</b>: {t("{d} deliveries, {c} cans", { d: e.deliveries, c: e.cans })}{e.employee_id ? ` ${t("({n} done)", { n: e.completed })}` : ""}</span>) : <span className="text-sm text-slate-500">-</span>}</div>
          </div>
        </div>
      )}

      {selected.size > 0 && (
        <div className="fixed inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 flex items-center gap-2 rounded-2xl bg-brand-700 px-4 py-2 text-white shadow-xl md:sticky md:inset-x-auto md:bottom-auto md:top-14 md:z-20 md:mb-3 md:gap-3 md:rounded-xl md:py-2.5">
          <span className="flex-1 text-sm font-semibold md:flex-none">{t("{n} selected", { n: selected.size })}</span>
          <button className="btn btn-sm bg-white text-brand-800 hover:bg-brand-50" onClick={() => setAssignIds([...selected])}><UserCheck size={14} /> {t("Give to delivery person")}</button>
          <button className="btn-ghost btn-sm text-white hover:bg-white/10" onClick={() => setSelected(new Set())}>{t("Clear")}</button>
        </div>
      )}

      <div id="delivery-list" />
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner /> : rows.length === 0 ? (
        <div className="card"><EmptyState title="No deliveries found" hint={mode === "assignment" ? "Nothing is waiting to be given." : "Approved orders and daily water for these days will show here."} /></div>
      ) : view === "cards" ? (
        <div className={`grid gap-3 sm:grid-cols-2 xl:grid-cols-3 ${selected.size > 0 ? "pb-20 md:pb-0" : ""}`}>{rows.map((d) => <DeliveryCard key={d.id} d={d} selected={selected.has(d.id)} onToggle={() => toggle(d.id)} onAssign={() => setAssignIds([d.id])} onDetail={() => setDetail(d.id)} />)}</div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[1500px]">
            <thead><tr>
              <th className="th w-8"><input type="checkbox" aria-label={t("Select all")} checked={allSelected && selectable.length > 0} onChange={() => setSelected(allSelected ? new Set() : new Set(selectable.map((r) => r.id)))} /></th>
              <th className="th">{t("Customer")}</th><th className="th">{t("Mobile")}</th><th className="th">{t("Address")}</th><th className="th">{t("Floor")}</th><th className="th">{t("Colony / area")}</th>
              {mode !== "today" && <th className="th">{t("Date")}</th>}<th className="th">{t("Time")}</th>
              {products.map((p) => <th key={p.id} className="th text-center">{p.name}</th>)}
              <th className="th text-center">{t("Cans")}</th><th className="th text-right">{t("Amount")}</th><th className="th">{t("Payment")}</th><th className="th">{t("Delivery person")}</th><th className="th">{t("Status")}</th><th className="th">{t("Type")}</th><th className="th">{t("Order no.")}</th><th className="th" data-actions>{t("Actions")}</th>
            </tr></thead>
            <tbody className="divide-y divide-slate-50">
              {rows.map((d) => (
                <tr key={d.id} className={`cursor-pointer ${selected.has(d.id) ? "bg-brand-50/60" : "hover:bg-slate-50"}`} {...openOnClick(() => setDetail(d.id))}>
                  <td className="td">{!closed(d) && <input type="checkbox" aria-label={t("Select {name}", { name: d.customer.name })} checked={selected.has(d.id)} onChange={() => toggle(d.id)} />}</td>
                  <td className="td whitespace-nowrap font-semibold">{d.customer.name}</td>
                  <td className="td whitespace-nowrap"><ContactLinks mobile={d.customer.mobile} name={d.customer.name} /></td>
                  <td className="td min-w-[200px]">{d.address.house_no}{d.address.building ? `, ${d.address.building}` : ""}{d.address.landmark ? ` (${t("near {place}", { place: d.address.landmark })})` : ""}</td>
                  <td className="td">{d.address.floor}</td>
                  <td className="td">{d.address.colony}</td>
                  {mode !== "today" && <td className="td whitespace-nowrap">{fmtDate(d.delivery_date)}</td>}
                  <td className="td whitespace-nowrap">{fmtTime(d.delivery_time)}</td>
                  <ProductQty items={d.items} products={products} />
                  <td className="td text-center font-semibold">{d.total_cans}</td>
                  <td className="td text-right">{inr(d.total_amount)}</td>
                  <td className="td"><StatusBadge status={d.payment_status} /></td>
                  <td className="td whitespace-nowrap">{d.employee_name || <span className="text-rose-600">{t("Not given yet")}</span>}{d.delivery_status === "REJECTED" && d.last_rejection && <p className="max-w-[160px] whitespace-normal text-xs text-rose-600" title={d.last_rejection.reason}>{t("Sent back by {name}: {reason}", { name: d.last_rejection.employee_name, reason: d.last_rejection.reason })}</p>}</td>
                  <td className="td"><StatusBadge status={d.delivery_status} /></td>
                  <td className="td"><StatusBadge status={d.type} label={typeLabel(d.type)} /></td>
                  <td className="td whitespace-nowrap text-xs text-slate-500">{d.display_ref}</td>
                  <td className="td whitespace-nowrap">
                    <button className="btn-primary btn-sm" disabled={closed(d)} onClick={() => setAssignIds([d.id])}><UserCheck size={14} /> {d.employee_id ? t("Change person") : t("Give to")}</button>{" "}
                    <button className="btn-ghost btn-sm" onClick={() => setDetail(d.id)}>{t("Details")}</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination meta={meta} onPage={setPage} />
      <AssignDialog open={!!assignIds} ids={assignIds || []} onClose={() => setAssignIds(null)} onDone={() => { setSelected(new Set()); reload(); }} />
      <DeliveryDetail id={detail} onClose={() => setDetail(null)} onChanged={reload} />
    </div>
  );
}

export function DeliveryDetail({ id, onClose, onChanged }: { id: string | null; onClose: () => void; onChanged: () => void }) {
  const { t } = useT();
  const { data: d, loading, reload } = useFetch<any>(() => (id ? get(`/admin/deliveries/${id}`) : Promise.resolve({ data: null })), [id]);
  const toast = useToast();
  const [cancel, setCancel] = useState(false);
  const [pay, setPay] = useState(false);
  const refresh = () => { reload(); onChanged(); };
  return (
    <Modal open={!!id} onClose={onClose} title={d ? t("Delivery {ref}", { ref: d.display_ref }) : "Delivery"} wide>
      {loading || !d ? <Spinner /> : (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2"><StatusBadge status={d.delivery_status} /><StatusBadge status={d.payment_status} /><StatusBadge status={d.type} label={typeLabel(d.type)} /></div>
          <div className="flex flex-wrap items-end justify-between gap-3 rounded-2xl bg-brand-50 p-4">
            <div><p className="text-lg font-bold">{d.customer.name}</p><p className="text-sm text-slate-600">{fmtDate(d.delivery_date)} {fmtTime(d.delivery_time)} - {t("{n} cans", { n: d.total_cans })}</p></div>
            <p className="text-3xl font-extrabold text-brand-800">{inr(d.total_amount)}</p>
          </div>
          <KeyValue items={[
            ["Customer", d.customer.name], ["Mobile", <ContactLinks key="m" mobile={d.customer.mobile} name={d.customer.name} />],
            ["Address", fmtAddress(d.address_text)], ["Date / time", `${fmtDate(d.delivery_date)} ${fmtTime(d.delivery_time)}`],
            ["Water", d.items.map((i: any) => `${i.quantity} x ${i.name} @ ${inr(i.unit_price)}`).join(", ")], ["Total", `${inr(d.total_amount)} (${t("{n} cans", { n: d.total_cans })})`],
            ["Given to", d.employee_name || t("Not given yet")], ["Delivered at", d.delivered_at ? fmtDateTime(d.delivered_at) : "-"],
            ["Customer's note", d.instructions || "-"], ["Map", <a key="g" className="inline-flex items-center gap-1 text-brand-700 underline" href={d.maps_link} target="_blank" rel="noreferrer"><MapPin size={14} /> {t("Open map")}</a>],
          ]} />
          {d.cancellation?.status === "REQUESTED" && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 p-3 text-sm">
              <span className="flex-1">{t("Customer asked to skip this delivery")}: {d.cancellation.reason}</span>
              <button className="btn-danger btn-sm" onClick={async () => { try { await post(`/admin/deliveries/${d.id}/cancellation`, { approve: true }); toast.success("Delivery skipped"); } catch (e) { toast.error(parseError(e).message); } refresh(); }}>{t("Yes, skip it")}</button>
              <button className="btn-secondary btn-sm" onClick={async () => { try { await post(`/admin/deliveries/${d.id}/cancellation`, { approve: false }); } catch (e) { toast.error(parseError(e).message); } refresh(); }}>{t("No, deliver it")}</button>
            </div>
          )}
          <div>
            <h3 className="mb-1 text-sm font-semibold">{t("Who got this delivery")}</h3>
            {d.assignments.length === 0 ? <p className="text-sm text-slate-500">{t("Not given to anyone yet.")}</p> : (
              <ul className="space-y-1 text-sm">{d.assignments.map((a: any) => <li key={a.id} className="rounded-lg bg-slate-50 px-3 py-1.5"><b>{a.employee_name}</b> - <StatusBadge status={a.status} /> {t("given {when}", { when: fmtDateTime(a.assigned_at) })}{a.rejection_reason ? ` - ${t("sent back {when}", { when: fmtDateTime(a.rejected_at) })}: ${a.rejection_reason}` : ""}</li>)}</ul>
            )}
          </div>
          <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3">
            {["PENDING", "ASSIGNED", "REJECTED", "ACCEPTED"].includes(d.delivery_status) && <button className="btn-secondary text-rose-700" onClick={() => setCancel(true)}><XCircle size={16} /> {t("Cancel delivery")}</button>}
            {["PENDING", "PAYMENT_SUBMITTED", "FAILED", "CREDIT_APPROVED"].includes(d.payment_status) && d.delivery_status !== "CANCELLED" && <button className="btn bg-emerald-600 text-white hover:bg-emerald-700" onClick={() => setPay(true)}><Banknote size={16} /> {t("Money received")}</button>}
          </div>
          <ReasonDialog open={cancel} onClose={() => setCancel(false)} title="Cancel this delivery?" label="Why? (reason)" confirmLabel="Yes, cancel delivery" danger onSubmit={async (reason) => { await post(`/admin/deliveries/${d.id}/cancel`, { reason }); toast.success("Delivery cancelled"); refresh(); }} />
          <RecordPaymentDialog open={pay} onClose={() => setPay(false)} refType="DELIVERY" refId={d.id} amount={d.total_amount} label={d.display_ref} onDone={refresh} />
        </div>
      )}
    </Modal>
  );
}
