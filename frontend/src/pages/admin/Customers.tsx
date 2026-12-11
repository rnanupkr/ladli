import { useState } from "react";
import { useToast } from "../../components/Toast";
import { EmptyState, ErrorBox, KeyValue, Modal, PageHeader, Pagination, Spinner, StatCard, StatusBadge } from "../../components/ui";
import { useDebounced, useFetch } from "../../hooks/useFetch";
import { get, parseError, post } from "../../services/api";
import { fmtDate, fmtDateTime, inr } from "../../utils/format";
import { ContactLinks, FilterBar } from "./shared";

function CustomerDetail({ target, onClose, onChanged }: { target: { id?: string; mobile?: string } | null; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const { data: d, loading, reload } = useFetch<any>(() => (target ? get(target.id ? `/admin/customers/${target.id}` : `/admin/customers/guest/${target.mobile}`) : Promise.resolve({ data: null })), [target?.id, target?.mobile]);
  async function toggle() {
    try { await post(`/admin/customers/${d.customer.id}/${d.customer.active ? "deactivate" : "activate"}`, {}); toast.success(d.customer.active ? "Account deactivated" : "Account activated"); reload(); onChanged(); } catch (e) { toast.error(parseError(e).message); }
  }
  return (
    <Modal open={!!target} onClose={onClose} title={d ? d.name : "Customer"} wide>
      {loading || !d ? <Spinner /> : (
        <div className="space-y-4">
          <KeyValue items={[["Mobile", <ContactLinks key="m" mobile={d.mobile} name={d.name} />], ["Type", d.customer ? "Registered" : "Guest (no account)"], ["Email", d.customer?.email || "-"], ["Joined", d.customer ? fmtDate(d.customer.created_at) : "-"], ["Account", d.customer ? (d.customer.active ? "Active" : "Deactivated") : "-"]]} />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3"><StatCard label="Orders" value={d.orders.length} /><StatCard label="Subscriptions" value={d.subscriptions.length} tone="aqua" /><StatCard label="Outstanding" value={inr(d.outstanding_amount)} tone={d.outstanding_amount ? "rose" : "emerald"} /></div>
          {d.outstanding_deliveries.length > 0 && <div className="rounded-xl bg-rose-50 p-3 text-sm"><b>Unpaid delivered:</b> {d.outstanding_deliveries.map((x: any) => `${x.display_ref} (${inr(x.total_amount)})`).join(", ")}</div>}
          <div><h3 className="mb-1 text-sm font-semibold">Orders</h3>
            {d.orders.length === 0 ? <p className="text-sm text-slate-500">None.</p> : <div className="max-h-56 overflow-auto rounded-xl border border-slate-100"><table className="w-full"><tbody className="divide-y divide-slate-50">{d.orders.map((o: any) => <tr key={o.id}><td className="td font-medium">{o.order_ref}</td><td className="td">{fmtDate(o.delivery_date)}</td><td className="td text-right">{inr(o.total_amount)}</td><td className="td"><StatusBadge status={o.status} /></td><td className="td"><StatusBadge status={o.payment_status} /></td></tr>)}</tbody></table></div>}</div>
          <div><h3 className="mb-1 text-sm font-semibold">Subscriptions</h3>
            {d.subscriptions.length === 0 ? <p className="text-sm text-slate-500">None.</p> : <ul className="space-y-1 text-sm">{d.subscriptions.map((s: any) => <li key={s.id} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-1.5"><span>{s.sub_ref} - {s.items.map((i: any) => `${i.quantity} x ${i.name}`).join(", ")}</span><StatusBadge status={s.status} /></li>)}</ul>}</div>
          <div><h3 className="mb-1 text-sm font-semibold">Payments</h3>
            {d.payments.length === 0 ? <p className="text-sm text-slate-500">None.</p> : <ul className="space-y-1 text-sm">{d.payments.slice(0, 15).map((p: any) => <li key={p.id} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-1.5"><span>{p.order_ref || p.display_ref} - {inr(p.expected_amount)} <span className="text-slate-400">{fmtDateTime(p.created_at)}</span></span><StatusBadge status={p.status} /></li>)}</ul>}</div>
          {d.customer && <div className="flex justify-end border-t border-slate-100 pt-3"><button className={d.customer.active ? "btn-secondary text-rose-700" : "btn-primary"} onClick={toggle}>{d.customer.active ? "Deactivate account" : "Activate account"}</button></div>}
        </div>
      )}
    </Modal>
  );
}

export default function Customers() {
  const [f, setF] = useState({ q: "", type: "", active: "" });
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<{ id?: string; mobile?: string } | null>(null);
  const dq = useDebounced(f, 400);
  const { data, meta, loading, error, reload } = useFetch<any[]>(() => get("/admin/customers", { ...dq, page }), [JSON.stringify(dq), page]);
  const set = (k: string, v: string) => { setF((s) => ({ ...s, [k]: v })); setPage(1); };
  const guest = f.type === "guest";
  return (
    <div>
      <PageHeader title="Customers" subtitle="Registered customers and guest customers who ordered without an account." />
      <FilterBar>
        <label><span className="label">Search</span><input className="input" placeholder="Name, mobile, email" value={f.q} onChange={(e) => set("q", e.target.value)} /></label>
        <label><span className="label">Type</span><select className="input" value={f.type} onChange={(e) => set("type", e.target.value)}><option value="">Registered</option><option value="guest">Guest</option></select></label>
        {!guest && <label><span className="label">Account</span><select className="input" value={f.active} onChange={(e) => set("active", e.target.value)}><option value="">All</option><option value="true">Active</option><option value="false">Deactivated</option></select></label>}
      </FilterBar>
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner /> : !data?.length ? <div className="card"><EmptyState title="No customers found" /></div> : (
        <div className="card overflow-x-auto">
          <table className="stack w-full min-w-[700px]"><thead><tr><th className="th">Name</th><th className="th">Mobile</th><th className="th text-center">Orders</th>{!guest && <><th className="th text-center">Active subs</th><th className="th text-right">Outstanding</th><th className="th">Account</th></>}{guest && <th className="th">Last order</th>}</tr></thead>
            <tbody className="divide-y divide-slate-50">{data.map((c) => (
              <tr key={c.id || c.mobile} className="cursor-pointer hover:bg-slate-50" onClick={() => setOpen(guest ? { mobile: c.mobile } : { id: c.id })}>
                <td className="td font-semibold">{c.name}</td><td className="td">{c.mobile}</td><td className="td text-center">{c.orders}</td>
                {!guest && <><td className="td text-center">{c.active_subscriptions}</td><td className={`td text-right ${c.outstanding_amount ? "font-semibold text-rose-700" : ""}`}>{inr(c.outstanding_amount)}</td><td className="td">{c.active ? <span className="text-emerald-700">Active</span> : <span className="text-rose-600">Deactivated</span>}</td></>}
                {guest && <td className="td">{fmtDateTime(c.last_order_at)}</td>}
              </tr>))}</tbody></table>
        </div>
      )}
      <Pagination meta={meta} onPage={setPage} />
      <CustomerDetail target={open} onClose={() => setOpen(null)} onChanged={reload} />
    </div>
  );
}
