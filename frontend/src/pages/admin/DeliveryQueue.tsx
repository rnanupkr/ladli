import { Download, LayoutGrid, Phone, Rows3, UserCheck } from "lucide-react";
import { useMemo, useState } from "react";
import { ReasonDialog } from "../../components/forms";
import { useToast } from "../../components/Toast";
import { EmptyState, ErrorBox, Modal, PageHeader, Pagination, Spinner, StatCard, StatusBadge, KeyValue } from "../../components/ui";
import { useConfig } from "../../context/ConfigContext";
import { useDebounced, useFetch } from "../../hooks/useFetch";
import { useIsDesktop } from "../../hooks/useMediaQuery";
import { get, post } from "../../services/api";
import { addDays, fmtDate, fmtDateTime, fmtTime, inr, todayIST } from "../../utils/format";
import { AssignDialog, ContactLinks, FilterBar, ProductQty, RecordPaymentDialog, useEmployees } from "./shared";

type Mode = "today" | "future" | "assignment";

export default function DeliveryQueue({ mode }: { mode: Mode }) {
  const { products } = useConfig();
  const employees = useEmployees(false);
  const toast = useToast();
  const today = todayIST();
  const [f, setF] = useState<Record<string, string>>({
    date: mode === "today" ? today : "",
    date_from: mode === "future" ? addDays(today, 1) : mode === "assignment" ? addDays(today, -7) : "",
    date_to: mode === "future" ? addDays(today, 30) : mode === "assignment" ? addDays(today, 30) : "",
    customer: "", mobile: "", employee_id: "", colony: "", product_id: "",
    assigned: mode === "assignment" ? "no" : "", status: "", type: "", payment_status: "",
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
  const { data, meta, loading, error, reload } = useFetch<any>(() => get("/admin/deliveries", { ...dq, page, per_page: 100, sort: "delivery_time", order: "asc" }), [JSON.stringify(dq), page]);
  const dash = useFetch<any>(() => (mode === "today" ? get("/admin/dashboard") : Promise.resolve({ data: null })), [mode]);
  const set = (k: string, v: string) => { setF((s) => ({ ...s, [k]: v })); setPage(1); setSelected(new Set()); };
  const rows: any[] = data?.deliveries || [];
  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const selectable = useMemo(() => rows.filter((r) => !["DELIVERED", "CANCELLED"].includes(r.delivery_status)), [rows]);

  const titles: Record<Mode, [string, string]> = {
    today: ["Today's deliveries", "Confirmed one-time orders and subscription deliveries for the selected day."],
    future: ["Future deliveries", "Upcoming confirmed deliveries - plan and pre-assign them."],
    assignment: ["Delivery assignment", "Assign unassigned and rejected deliveries to employees."],
  };

  const Card = ({ d }: { d: any }) => (
    <div className={`card space-y-2 p-4 ${selected.has(d.id) ? "ring-2 ring-brand-400" : ""}`}>
      <div className="flex items-start justify-between gap-2">
        <label className="flex min-h-[32px] items-center gap-3 font-bold">{!["DELIVERED", "CANCELLED"].includes(d.delivery_status) && <input type="checkbox" className="h-5 w-5" checked={selected.has(d.id)} onChange={() => toggle(d.id)} aria-label={`Select ${d.display_ref}`} />}{d.display_ref}</label>
        <StatusBadge status={d.delivery_status} />
      </div>
      <p className="text-sm font-medium">{d.customer.name} <ContactLinks mobile={d.customer.mobile} name={d.customer.name} /></p>
      <p className="text-xs text-slate-600">{d.address_text}</p>
      <div className="flex flex-wrap gap-1.5 text-xs">{products.map((p) => { const q = d.items.find((i: any) => String(i.product_id) === p.id)?.quantity; return q ? <span key={p.id} className="rounded bg-brand-50 px-1.5 py-0.5 text-brand-800">{p.name}: {q}</span> : null; })}</div>
      <div className="flex items-center justify-between text-sm"><span>{fmtDate(d.delivery_date)} {fmtTime(d.delivery_time)}</span><b>{inr(d.total_amount)}</b></div>
      <div className="flex items-center justify-between"><StatusBadge status={d.payment_status} /><span className="text-xs text-slate-500">{d.employee_name || "Unassigned"}</span></div>
      <div className="flex gap-2 pt-1"><button className="btn-secondary btn-sm flex-1" onClick={() => setAssignIds([d.id])} disabled={["DELIVERED", "CANCELLED"].includes(d.delivery_status)}>{d.employee_id ? "Reassign" : "Assign"}</button><button className="btn-ghost btn-sm" onClick={() => setDetail(d.id)}>Details</button></div>
    </div>
  );

  return (
    <div>
      <PageHeader title={titles[mode][0]} subtitle={titles[mode][1]} actions={
        <>
          <div className="hidden rounded-xl border border-slate-200 bg-white p-0.5 md:inline-flex" role="group" aria-label="View">
            <button className={`rounded-lg px-2.5 py-1.5 ${view === "table" ? "bg-brand-600 text-white" : "text-slate-600"}`} onClick={() => setView("table")} aria-label="Table view" aria-pressed={view === "table"}><Rows3 size={16} /></button>
            <button className={`rounded-lg px-2.5 py-1.5 ${view === "cards" ? "bg-brand-600 text-white" : "text-slate-600"}`} onClick={() => setView("cards")} aria-label="Card view" aria-pressed={view === "cards"}><LayoutGrid size={16} /></button>
          </div>
          <button className="btn-secondary btn-sm" onClick={reload}>Refresh</button>
        </>
      } />

      {mode === "today" && dash.data && (
        <div className="snap-row mb-4 md:mx-0 md:mb-5 md:grid md:grid-cols-4 md:overflow-visible md:px-0 xl:grid-cols-8 [&>*]:w-36 md:[&>*]:w-auto">
          <StatCard label="Deliveries today" value={dash.data.deliveries_today} />
          <StatCard label="Unassigned" value={dash.data.unassigned_today} tone={dash.data.unassigned_today ? "rose" : "slate"} />
          <StatCard label="Assigned" value={dash.data.assigned_today} tone="amber" />
          <StatCard label="Completed" value={dash.data.completed_today} tone="emerald" />
          <StatCard label="Total cans" value={dash.data.total_cans_today} tone="aqua" />
          <StatCard label="Pending approvals" value={dash.data.pending_order_approvals + dash.data.pending_subscription_approvals} tone="amber" />
          <StatCard label="Payments to verify" value={dash.data.pending_payment_verifications} tone="amber" />
          <StatCard label="Outstanding" value={inr(dash.data.outstanding_payments)} tone="rose" />
        </div>
      )}

      <FilterBar>
        {mode === "today" ? (
          <label><span className="label">Delivery date</span><input type="date" className="input" value={f.date} onChange={(e) => set("date", e.target.value)} /></label>
        ) : (
          <>
            <label><span className="label">From</span><input type="date" className="input" value={f.date_from} onChange={(e) => set("date_from", e.target.value)} /></label>
            <label><span className="label">To</span><input type="date" className="input" value={f.date_to} onChange={(e) => set("date_to", e.target.value)} /></label>
          </>
        )}
        <label><span className="label">Customer</span><input className="input" value={f.customer} onChange={(e) => set("customer", e.target.value)} placeholder="Name" /></label>
        <label><span className="label">Mobile</span><input className="input" value={f.mobile} onChange={(e) => set("mobile", e.target.value)} inputMode="numeric" /></label>
        <label><span className="label">Colony</span><input className="input" value={f.colony} onChange={(e) => set("colony", e.target.value)} /></label>
        <label><span className="label">Employee</span><select className="input" value={f.employee_id} onChange={(e) => set("employee_id", e.target.value)}><option value="">All</option>{employees.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}</select></label>
        <label><span className="label">Quality</span><select className="input" value={f.product_id} onChange={(e) => set("product_id", e.target.value)}><option value="">All</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label><span className="label">Assignment</span><select className="input" value={f.assigned} onChange={(e) => set("assigned", e.target.value)}><option value="">All</option><option value="yes">Assigned</option><option value="no">Unassigned</option></select></label>
        <label><span className="label">Delivery status</span><select className="input" value={f.status} onChange={(e) => set("status", e.target.value)}><option value="">Active (not cancelled)</option>{["PENDING", "ASSIGNED", "ACCEPTED", "REJECTED", "DELIVERED", "CANCELLED"].map((s) => <option key={s}>{s}</option>)}</select></label>
        <label><span className="label">Order type</span><select className="input" value={f.type} onChange={(e) => set("type", e.target.value)}><option value="">All</option><option value="ONE_TIME">One-time</option><option value="SUBSCRIPTION">Subscription</option></select></label>
        <label><span className="label">Payment</span><select className="input" value={f.payment_status} onChange={(e) => set("payment_status", e.target.value)}><option value="">All</option>{["PENDING", "PAYMENT_SUBMITTED", "VERIFIED", "FAILED", "REFUNDED", "CREDIT_APPROVED"].map((s) => <option key={s}>{s}</option>)}</select></label>
      </FilterBar>

      {data?.summary && (
        <div className="mb-4 grid gap-3 lg:grid-cols-2">
          <div className="card p-4">
            <h2 className="mb-2 text-sm font-semibold">Quantity by quality ({data.summary.total_deliveries} deliveries, {data.summary.total_cans} cans)</h2>
            <div className="flex flex-wrap gap-2">{data.summary.by_product.length ? data.summary.by_product.map((p: any) => <span key={p.product_id} className="rounded-lg bg-brand-50 px-3 py-1.5 text-sm"><b>{p.quantity}</b> x {p.name}</span>) : <span className="text-sm text-slate-500">-</span>}</div>
          </div>
          <div className="card p-4">
            <h2 className="mb-2 text-sm font-semibold">Employee-wise summary</h2>
            <div className="flex flex-wrap gap-2">{data.summary.by_employee.length ? data.summary.by_employee.map((e: any) => <span key={e.employee_name} className={`rounded-lg px-3 py-1.5 text-sm ${e.employee_id ? "bg-aqua-50" : "bg-rose-50 text-rose-800"}`}><b>{e.employee_name}</b>: {e.deliveries} deliveries, {e.cans} cans{e.employee_id ? ` (${e.completed} done)` : ""}</span>) : <span className="text-sm text-slate-500">-</span>}</div>
          </div>
        </div>
      )}

      {selected.size > 0 && (
        <div className="fixed inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 flex items-center gap-2 rounded-2xl bg-brand-700 px-4 py-2 text-white shadow-xl md:sticky md:inset-x-auto md:bottom-auto md:top-14 md:z-20 md:mb-3 md:gap-3 md:rounded-xl md:py-2.5">
          <span className="flex-1 text-sm font-semibold md:flex-none">{selected.size} selected</span>
          <button className="btn btn-sm bg-white text-brand-800 hover:bg-brand-50" onClick={() => setAssignIds([...selected])}><UserCheck size={14} /> Assign to employee</button>
          <button className="btn-ghost btn-sm text-white hover:bg-white/10" onClick={() => setSelected(new Set())}>Clear</button>
        </div>
      )}

      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner /> : rows.length === 0 ? (
        <div className="card"><EmptyState title="No deliveries found" hint={mode === "assignment" ? "Nothing waiting to be assigned." : "Confirmed orders and subscription deliveries for this period will appear here."} /></div>
      ) : view === "cards" ? (
        <div className={`grid gap-3 sm:grid-cols-2 xl:grid-cols-3 ${selected.size > 0 ? "pb-20 md:pb-0" : ""}`}>{rows.map((d) => <Card key={d.id} d={d} />)}</div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[1500px]">
            <thead><tr>
              <th className="th w-8"><input type="checkbox" aria-label="Select all" checked={allSelected && selectable.length > 0} onChange={() => setSelected(allSelected ? new Set() : new Set(selectable.map((r) => r.id)))} /></th>
              <th className="th">Order ID</th><th className="th">Type</th><th className="th">Customer</th><th className="th">Mobile</th><th className="th">Address</th><th className="th">Floor</th><th className="th">Colony</th>
              {mode !== "today" && <th className="th">Date</th>}<th className="th">Time</th>
              {products.map((p) => <th key={p.id} className="th text-center">{p.name}</th>)}
              <th className="th text-center">Cans</th><th className="th text-right">Value</th><th className="th">Payment</th><th className="th">Employee</th><th className="th">Status</th><th className="th">Actions</th>
            </tr></thead>
            <tbody className="divide-y divide-slate-50">
              {rows.map((d) => (
                <tr key={d.id} className={selected.has(d.id) ? "bg-brand-50/60" : "hover:bg-slate-50"}>
                  <td className="td">{!["DELIVERED", "CANCELLED"].includes(d.delivery_status) && <input type="checkbox" aria-label={`Select ${d.display_ref}`} checked={selected.has(d.id)} onChange={() => toggle(d.id)} />}</td>
                  <td className="td whitespace-nowrap font-semibold">{d.display_ref}</td>
                  <td className="td"><StatusBadge status={d.type} label={d.type === "ONE_TIME" ? "One-time" : "Subscription"} /></td>
                  <td className="td whitespace-nowrap">{d.customer.name}</td>
                  <td className="td whitespace-nowrap"><ContactLinks mobile={d.customer.mobile} name={d.customer.name} /></td>
                  <td className="td min-w-[200px]">{d.address.house_no}{d.address.building ? `, ${d.address.building}` : ""}{d.address.landmark ? ` (near ${d.address.landmark})` : ""}</td>
                  <td className="td">{d.address.floor}</td>
                  <td className="td">{d.address.colony}</td>
                  {mode !== "today" && <td className="td whitespace-nowrap">{fmtDate(d.delivery_date)}</td>}
                  <td className="td whitespace-nowrap">{fmtTime(d.delivery_time)}</td>
                  <ProductQty items={d.items} products={products} />
                  <td className="td text-center font-semibold">{d.total_cans}</td>
                  <td className="td text-right">{inr(d.total_amount)}</td>
                  <td className="td"><StatusBadge status={d.payment_status} /></td>
                  <td className="td whitespace-nowrap">{d.employee_name || <span className="text-rose-600">Unassigned</span>}{d.delivery_status === "REJECTED" && d.last_rejection && <p className="max-w-[160px] whitespace-normal text-xs text-rose-600" title={d.last_rejection.reason}>Rejected by {d.last_rejection.employee_name}: {d.last_rejection.reason}</p>}</td>
                  <td className="td"><StatusBadge status={d.delivery_status} /></td>
                  <td className="td whitespace-nowrap">
                    <button className="btn-secondary btn-sm" disabled={["DELIVERED", "CANCELLED"].includes(d.delivery_status)} onClick={() => setAssignIds([d.id])}>{d.employee_id ? "Reassign" : "Assign"}</button>{" "}
                    <button className="btn-ghost btn-sm" onClick={() => setDetail(d.id)}>Details</button>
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
  const { data: d, loading, reload } = useFetch<any>(() => (id ? get(`/admin/deliveries/${id}`) : Promise.resolve({ data: null })), [id]);
  const toast = useToast();
  const [cancel, setCancel] = useState(false);
  const [pay, setPay] = useState(false);
  const refresh = () => { reload(); onChanged(); };
  return (
    <Modal open={!!id} onClose={onClose} title={d ? `Delivery ${d.display_ref}` : "Delivery"} wide>
      {loading || !d ? <Spinner /> : (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2"><StatusBadge status={d.delivery_status} /><StatusBadge status={d.payment_status} /><StatusBadge status={d.type} label={d.type === "ONE_TIME" ? "One-time" : "Subscription"} /></div>
          <KeyValue items={[
            ["Customer", d.customer.name], ["Mobile", <ContactLinks key="m" mobile={d.customer.mobile} name={d.customer.name} />],
            ["Address", d.address_text], ["Date / time", `${fmtDate(d.delivery_date)} ${fmtTime(d.delivery_time)}`],
            ["Items", d.items.map((i: any) => `${i.quantity} x ${i.name} @ ${inr(i.unit_price)}`).join(", ")], ["Total", `${inr(d.total_amount)} (${d.total_cans} cans)`],
            ["Assigned to", d.employee_name || "Unassigned"], ["Delivered at", d.delivered_at ? fmtDateTime(d.delivered_at) : "-"],
            ["Instructions", d.instructions || "-"], ["Map", <a key="g" className="text-brand-700 underline" href={d.maps_link} target="_blank" rel="noreferrer">Open in Google Maps</a>],
          ]} />
          {d.cancellation?.status === "REQUESTED" && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 p-3 text-sm">
              <span className="flex-1">Customer requested to skip this delivery: {d.cancellation.reason}</span>
              <button className="btn-primary btn-sm" onClick={async () => { await post(`/admin/deliveries/${d.id}/cancellation`, { approve: true }); toast.success("Approved"); refresh(); }}>Approve</button>
              <button className="btn-secondary btn-sm" onClick={async () => { await post(`/admin/deliveries/${d.id}/cancellation`, { approve: false }); refresh(); }}>Reject</button>
            </div>
          )}
          <div>
            <h3 className="mb-1 text-sm font-semibold">Assignment history</h3>
            {d.assignments.length === 0 ? <p className="text-sm text-slate-500">Never assigned.</p> : (
              <ul className="space-y-1 text-sm">{d.assignments.map((a: any) => <li key={a.id} className="rounded-lg bg-slate-50 px-3 py-1.5"><b>{a.employee_name}</b> - <StatusBadge status={a.status} /> assigned {fmtDateTime(a.assigned_at)}{a.rejection_reason ? ` - rejected ${fmtDateTime(a.rejected_at)}: ${a.rejection_reason}` : ""}</li>)}</ul>
            )}
          </div>
          <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3">
            {["PENDING", "ASSIGNED", "REJECTED", "ACCEPTED"].includes(d.delivery_status) && <button className="btn-secondary text-rose-700" onClick={() => setCancel(true)}>Cancel delivery</button>}
            {["PENDING", "PAYMENT_SUBMITTED", "FAILED", "CREDIT_APPROVED"].includes(d.payment_status) && d.delivery_status !== "CANCELLED" && <button className="btn-primary" onClick={() => setPay(true)}>Record payment</button>}
          </div>
          <ReasonDialog open={cancel} onClose={() => setCancel(false)} title="Cancel this delivery" confirmLabel="Cancel delivery" danger onSubmit={async (reason) => { await post(`/admin/deliveries/${d.id}/cancel`, { reason }); toast.success("Delivery cancelled"); refresh(); }} />
          <RecordPaymentDialog open={pay} onClose={() => setPay(false)} refType="DELIVERY" refId={d.id} amount={d.total_amount} label={d.display_ref} onDone={refresh} />
        </div>
      )}
    </Modal>
  );
}
