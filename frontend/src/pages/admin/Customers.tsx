import { Lock, Unlock } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useToast } from "../../components/Toast";
import { EmptyState, ErrorBox, KeyValue, Modal, openOnClick, PageHeader, Pagination, Spinner, StatCard, StatusBadge } from "../../components/ui";
import { useDebounced, useFetch } from "../../hooks/useFetch";
import { useT } from "../../i18n";
import { get, parseError, post } from "../../services/api";
import { fmtDate, fmtDateTime, inr } from "../../utils/format";
import { DeliveryDetail } from "./DeliveryQueue";
import { OrderModal } from "./Orders";
import { SubscriptionModal } from "./Subscriptions";
import { ContactLinks, FilterBar } from "./shared";

const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "center" });

function CustomerDetail({ target, onClose, onChanged }: { target: { id?: string; mobile?: string } | null; onClose: () => void; onChanged: () => void }) {
  const { t } = useT();
  const toast = useToast();
  const [order, setOrder] = useState<string | null>(null);
  const [sub, setSub] = useState<string | null>(null);
  const [delivery, setDelivery] = useState<string | null>(null);
  const { data: d, loading, reload } = useFetch<any>(() => (target ? get(target.id ? `/admin/customers/${target.id}` : `/admin/customers/guest/${target.mobile}`) : Promise.resolve({ data: null })), [target?.id, target?.mobile]);
  async function toggle() {
    if (d.customer.active && !window.confirm(t("Turn off {name}'s account? They will not be able to log in.", { name: d.name }))) return;
    try { await post(`/admin/customers/${d.customer.id}/${d.customer.active ? "deactivate" : "activate"}`, {}); toast.success(d.customer.active ? "Account turned off" : "Account turned on"); reload(); onChanged(); } catch (e) { toast.error(parseError(e).message); }
  }
  return (
    <Modal open={!!target} onClose={onClose} title={d ? d.name : "Customer"} wide>
      {loading || !d ? <Spinner /> : (
        <div className="space-y-4">
          <KeyValue items={[["Mobile", <ContactLinks key="m" mobile={d.mobile} name={d.name} />], ["Type", t(d.customer ? "Has an account" : "No account")], ["Joined", d.customer ? fmtDate(d.customer.created_at) : "-"], ["Account", d.customer ? t(d.customer.active ? "Active" : "Deactivated") : "-"], ...(d.customer?.email ? [["Email", d.customer.email] as [string, string]] : [])]} />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3"><StatCard label="Orders" value={d.orders.length} onClick={() => jump("cust-orders")} /><StatCard label="Daily water" value={d.subscriptions.length} tone="aqua" onClick={() => jump("cust-subs")} /><StatCard label="Money due" value={inr(d.outstanding_amount)} tone={d.outstanding_amount ? "rose" : "emerald"} onClick={() => jump("cust-pay")} /></div>
          {d.outstanding_deliveries.length > 0 && <div className="rounded-xl bg-rose-50 p-3 text-sm"><b>{t("Delivered but not paid")}:</b> {d.outstanding_deliveries.map((x: any) => <button key={x.id} className="mr-2 rounded bg-white px-2 py-0.5 underline" onClick={() => setDelivery(x.id)}>{`${fmtDate(x.delivery_date)} (${inr(x.total_amount)})`}</button>)}</div>}
          <div id="cust-orders"><h3 className="mb-1 text-sm font-semibold">{t("Orders")}</h3>
            {d.orders.length === 0 ? <p className="text-sm text-slate-500">{t("None.")}</p> : <div className="max-h-56 overflow-auto rounded-xl border border-slate-100"><table className="w-full"><tbody className="divide-y divide-slate-50">{d.orders.map((o: any) => <tr key={o.id} className="cursor-pointer hover:bg-slate-50" {...openOnClick(() => setOrder(o.id))}><td className="td">{fmtDate(o.delivery_date)}<p className="text-xs text-slate-400">{o.order_ref}</p></td><td className="td text-right font-medium">{inr(o.total_amount)}</td><td className="td"><StatusBadge status={o.status} /></td><td className="td"><StatusBadge status={o.payment_status} /></td></tr>)}</tbody></table></div>}</div>
          <div id="cust-subs"><h3 className="mb-1 text-sm font-semibold">{t("Daily water")}</h3>
            {d.subscriptions.length === 0 ? <p className="text-sm text-slate-500">{t("None.")}</p> : <ul className="space-y-1 text-sm">{d.subscriptions.map((s: any) => <li key={s.id} className="flex cursor-pointer items-center justify-between rounded-lg bg-slate-50 px-3 py-1.5 hover:bg-slate-100" {...openOnClick(() => setSub(s.id))}><span>{s.items.map((i: any) => `${i.quantity} x ${i.name}`).join(", ")} <span className="text-xs text-slate-400">{s.sub_ref}</span></span><StatusBadge status={s.status} /></li>)}</ul>}</div>
          <div id="cust-pay"><h3 className="mb-1 text-sm font-semibold">{t("Payments")}</h3>
            {d.payments.length === 0 ? <p className="text-sm text-slate-500">{t("None.")}</p> : <ul className="space-y-1 text-sm">{d.payments.slice(0, 15).map((p: any) => <li key={p.id} className={`flex items-center justify-between rounded-lg bg-slate-50 px-3 py-1.5 ${p.order_id || p.delivery_id ? "cursor-pointer hover:bg-slate-100" : ""}`} {...openOnClick(() => (p.order_id ? setOrder(p.order_id) : p.delivery_id && setDelivery(p.delivery_id)))}><span>{inr(p.expected_amount)} <span className="text-slate-400">{fmtDateTime(p.created_at)}</span></span><StatusBadge status={p.status} /></li>)}</ul>}</div>
          {d.customer && <div className="flex justify-end border-t border-slate-100 pt-3"><button className={d.customer.active ? "btn-secondary text-rose-700" : "btn-primary"} onClick={toggle}>{d.customer.active ? <><Lock size={16} /> {t("Turn off account")}</> : <><Unlock size={16} /> {t("Turn on account")}</>}</button></div>}
          <OrderModal id={order} onClose={() => setOrder(null)} onChanged={reload} />
          <SubscriptionModal id={sub} onClose={() => setSub(null)} onChanged={reload} />
          <DeliveryDetail id={delivery} onClose={() => setDelivery(null)} onChanged={reload} />
        </div>
      )}
    </Modal>
  );
}

export default function Customers() {
  const { t } = useT();
  const [f, setF] = useState({ q: "", type: "", active: "" });
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<{ id?: string; mobile?: string } | null>(null);
  const dq = useDebounced(f, 400);
  const { data, meta, loading, error, reload } = useFetch<any[]>(() => get("/admin/customers", { ...dq, page }), [JSON.stringify(dq), page]);
  const set = (k: string, v: string) => { setF((s) => ({ ...s, [k]: v })); setPage(1); };
  const guest = f.type === "guest";
  return (
    <div>
      <PageHeader title="Customers" subtitle="Everyone who has ordered water. Tap a name to see more." actions={<Link to="/admin/instant-customers" className="btn-secondary">{t("Instant-order customers")}</Link>} />
      <FilterBar>
        <label><span className="label">{t("Search")}</span><input className="input" placeholder={t("Name, mobile or email")} value={f.q} onChange={(e) => set("q", e.target.value)} /></label>
        <label><span className="label">{t("Type")}</span><select className="input" value={f.type} onChange={(e) => set("type", e.target.value)}><option value="">{t("With account")}</option><option value="guest">{t("Without account")}</option></select></label>
        {!guest && <label><span className="label">{t("Account")}</span><select className="input" value={f.active} onChange={(e) => set("active", e.target.value)}><option value="">{t("All")}</option><option value="true">{t("Active")}</option><option value="false">{t("Deactivated")}</option></select></label>}
      </FilterBar>
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner /> : !data?.length ? <div className="card"><EmptyState title="No customers found" hint="Try changing the filters." /></div> : (
        <div className="card overflow-x-auto">
          <table className="stack w-full min-w-[700px]"><thead><tr><th className="th">{t("Name")}</th><th className="th">{t("Mobile")}</th><th className="th text-center">{t("Orders")}</th>{!guest && <><th className="th text-center">{t("Daily water")}</th><th className="th text-right">{t("Money due")}</th><th className="th">{t("Account")}</th></>}{guest && <th className="th">{t("Last order")}</th>}</tr></thead>
            <tbody className="divide-y divide-slate-50">{data.map((c) => (
              <tr key={c.id || c.mobile} className="cursor-pointer hover:bg-slate-50" onClick={() => setOpen(guest ? { mobile: c.mobile } : { id: c.id })}>
                <td className="td font-semibold">{c.name}</td><td className="td">{c.mobile}</td><td className="td text-center">{c.orders}</td>
                {!guest && <><td className="td text-center">{c.active_subscriptions}</td><td className={`td text-right ${c.outstanding_amount ? "font-semibold text-rose-700" : ""}`}>{inr(c.outstanding_amount)}</td><td className="td">{c.active ? <span className="text-emerald-700">{t("Active")}</span> : <span className="text-rose-600">{t("Deactivated")}</span>}</td></>}
                {guest && <td className="td">{fmtDateTime(c.last_order_at)}</td>}
              </tr>))}</tbody></table>
        </div>
      )}
      <Pagination meta={meta} onPage={setPage} />
      <CustomerDetail target={open} onClose={() => setOpen(null)} onChanged={reload} />
    </div>
  );
}
