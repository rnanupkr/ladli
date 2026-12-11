import { Plus, ShoppingCart } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { PhoneInput } from "../../components/PhoneInput";
import { useToast } from "../../components/Toast";
import { EmptyState, ErrorBox, Field, Modal, openOnClick, PageHeader, Pagination, Spinner, StatusBadge } from "../../components/ui";
import { useConfig } from "../../context/ConfigContext";
import { useDebounced, useFetch } from "../../hooks/useFetch";
import { useT } from "../../i18n";
import { get, parseError, post, put } from "../../services/api";
import { fmtDate, inr } from "../../utils/format";
import { OrderModal } from "./Orders";
import { FilterBar } from "./shared";

/** Add or change a saved customer (used here and on the instant order page). */
export function InstantCustomerForm({ customer, onClose, onSaved }: { customer: any | null; onClose: () => void; onSaved: (c: any) => void }) {
  const { t } = useT();
  const toast = useToast();
  const { areas } = useConfig();
  const [f, setF] = useState({
    name: customer?.name || "", mobile: customer?.mobile || "", area_id: customer?.area_id || (areas.length === 1 ? areas[0].id : ""),
    house_no: customer?.house_no || "", floor: customer?.floor || "", colony: customer?.colony || "", landmark: customer?.landmark || "",
    note: customer?.note || "", active: customer ? customer.active !== false : true,
  });
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: any) => { setF((s) => ({ ...s, [k]: v })); setErrs((e) => ({ ...e, [k]: "" })); };
  const recent = useFetch<any>(() => (customer ? get(`/admin/instant-customers/${customer.id}`) : Promise.resolve({ data: null })), [customer?.id]);
  const [order, setOrder] = useState<string | null>(null);

  async function save() {
    const e: Record<string, string> = {};
    if (f.name.trim().length < 2) e.name = "Write the name";
    if (!/^[6-9]\d{9}$/.test(f.mobile)) e.mobile = "Write a 10-digit mobile number";
    if (!f.area_id) e.area_id = "Choose the region";
    if (!f.house_no.trim()) e.house_no = "Write the address";
    setErrs(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    const body = { ...f, floor: f.floor.trim() || null, colony: f.colony.trim() || null, landmark: f.landmark.trim() || null, note: f.note.trim() || null };
    try {
      const r = customer ? await put(`/admin/instant-customers/${customer.id}`, body) : await post("/admin/instant-customers", { ...body, active: undefined });
      toast.success(customer ? "Customer saved" : "Customer added");
      onSaved(r.data); onClose();
    } catch (x) {
      const p = parseError(x);
      if (p.code === "DUPLICATE") setErrs({ name: p.message }); else toast.error(p.message);
    } finally { setBusy(false); }
  }

  return (
    <form className="space-y-3" noValidate onSubmit={(ev) => { ev.preventDefault(); save(); }}>
      <Field label="Customer name" required error={errs.name}><input className={`input text-lg ${errs.name ? "input-error" : ""}`} value={f.name} maxLength={100} onChange={(e) => set("name", e.target.value)} /></Field>
      <Field label="Mobile" required error={errs.mobile}><PhoneInput className={`input text-lg ${errs.mobile ? "input-error" : ""}`} value={f.mobile} onChange={(e) => set("mobile", e.target.value)} /></Field>
      <Field label="Region (decides the price)" required error={errs.area_id} hint="The price of this region is used for this customer's orders.">
        <select className={`input ${errs.area_id ? "input-error" : ""}`} value={f.area_id} onChange={(e) => set("area_id", e.target.value)}>
          <option value="">{t("Choose region...")}</option>
          {areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
      </Field>
      <Field label="Address: house, shop or building" required error={errs.house_no}><input className={`input ${errs.house_no ? "input-error" : ""}`} value={f.house_no} maxLength={80} onChange={(e) => set("house_no", e.target.value)} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Floor"><input className="input" value={f.floor} maxLength={20} onChange={(e) => set("floor", e.target.value)} /></Field>
        <Field label="Road or colony"><input className="input" value={f.colony} maxLength={120} onChange={(e) => set("colony", e.target.value)} /></Field>
      </div>
      <Field label="Landmark"><input className="input" value={f.landmark} maxLength={160} onChange={(e) => set("landmark", e.target.value)} /></Field>
      <Field label="Note for yourself"><input className="input" value={f.note} maxLength={300} onChange={(e) => set("note", e.target.value)} /></Field>
      {customer && (
        <label className="flex min-h-[44px] items-center gap-3 text-base"><input type="checkbox" className="h-5 w-5" checked={f.active} onChange={(e) => set("active", e.target.checked)} />{t("Show in instant order search")}</label>
      )}
      {customer && recent.data?.recent_orders?.length > 0 && (
        <div>
          <p className="label">{t("Recent orders")}</p>
          <ul className="space-y-1 text-sm">
            {recent.data.recent_orders.map((o: any) => (
              <li key={o.id} className="flex cursor-pointer items-center justify-between rounded-lg bg-slate-50 px-3 py-1.5 hover:bg-slate-100" {...openOnClick(() => setOrder(o.id))}>
                <span>{fmtDate(o.delivery_date)} - {t("{n} cans", { n: o.total_cans })} - {inr(o.total_amount)}</span><StatusBadge status={o.payment_status} />
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="grid grid-cols-2 gap-2 pt-2 sm:flex sm:justify-end">
        <button type="button" className="btn-secondary" onClick={onClose}>{t("Cancel")}</button>
        <button className="btn-primary" disabled={busy}>{busy ? t("Please wait...") : t("Save")}</button>
      </div>
      <OrderModal id={order} onClose={() => setOrder(null)} onChanged={recent.reload} />
    </form>
  );
}

export default function InstantCustomers() {
  const { t } = useT();
  const { areas } = useConfig();
  const [f, setF] = useState({ q: "", area_id: "", active: "" });
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<{ c: any | null } | null>(null);
  const dq = useDebounced(f, 350);
  const { data, meta, loading, error, reload } = useFetch<any[]>(() => get("/admin/instant-customers", { ...dq, page, per_page: 20 }), [JSON.stringify(dq), page]);
  const set = (k: string, v: string) => { setF((s) => ({ ...s, [k]: v })); setPage(1); };
  return (
    <div>
      <PageHeader
        title="Instant-order customers"
        subtitle="People you take orders from yourself, for example on the phone. They do not log in."
        actions={<><Link to="/admin/instant-order" className="btn-secondary"><ShoppingCart size={16} /> {t("Take an order")}</Link><button className="btn-primary" onClick={() => setEditing({ c: null })}><Plus size={16} /> {t("Add customer")}</button></>}
      />
      <FilterBar>
        <label><span className="label">{t("Search")}</span><input className="input" placeholder={t("Name, address or mobile")} value={f.q} onChange={(e) => set("q", e.target.value)} /></label>
        <label><span className="label">{t("Region")}</span><select className="input" value={f.area_id} onChange={(e) => set("area_id", e.target.value)}><option value="">{t("All")}</option>{areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        <label><span className="label">{t("Status")}</span><select className="input" value={f.active} onChange={(e) => set("active", e.target.value)}><option value="">{t("All")}</option><option value="true">{t("Active")}</option><option value="false">{t("Deactivated")}</option></select></label>
      </FilterBar>
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner /> : !data?.length ? (
        <div className="card"><EmptyState title="No customers found" hint="Add a customer to start taking instant orders." action={<button className="btn-primary" onClick={() => setEditing({ c: null })}><Plus size={16} /> {t("Add customer")}</button>} /></div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="stack w-full min-w-[700px]">
            <thead><tr><th className="th">{t("Name")}</th><th className="th">{t("Address")}</th><th className="th">{t("Region")}</th><th className="th">{t("Mobile")}</th><th className="th">{t("Status")}</th><th className="th" /></tr></thead>
            <tbody className="divide-y divide-slate-50">
              {data.map((c) => (
                <tr key={c.id} className="cursor-pointer hover:bg-slate-50" {...openOnClick(() => setEditing({ c }))}>
                  <td className="td font-semibold" data-raw>{c.name}</td><td className="td" data-raw>{c.address_text}</td><td className="td" data-raw>{c.area_name}</td><td className="td">{c.mobile}</td>
                  <td className="td">{c.active ? <span className="text-emerald-700">{t("Active")}</span> : <span className="text-rose-600">{t("Deactivated")}</span>}</td>
                  <td className="td"><Link className="btn-secondary btn-sm" to={`/admin/instant-order?customer=${c.id}`}>{t("Take an order")}</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination meta={meta} onPage={setPage} />
      <Modal open={!!editing} onClose={() => setEditing(null)} title={editing?.c ? "Change customer" : "Add customer"}>
        {editing && <InstantCustomerForm customer={editing.c} onClose={() => setEditing(null)} onSaved={reload} />}
      </Modal>
    </div>
  );
}
