import { useState } from "react";
import ReportTable from "../../components/ReportTable";
import { ErrorBox, PageHeader, Spinner, statusLabel } from "../../components/ui";
import { useConfig } from "../../context/ConfigContext";
import { useFetch } from "../../hooks/useFetch";
import { useT } from "../../i18n";
import { get } from "../../services/api";
import { useEmployees } from "./shared";

export default function Reports() {
  const { t } = useT();
  const { data, loading, error } = useFetch<{ key: string; title: string }[]>(() => get("/reports"), []);
  const { products } = useConfig();
  const employees = useEmployees(false);
  const [name, setName] = useState("daily_deliveries");
  const [f, setF] = useState({ customer: "", employee_id: "", product_id: "", type: "", payment_status: "", delivery_status: "" });
  const set = (k: string, v: string) => setF((s) => ({ ...s, [k]: v }));
  const opts = (codes: string[]) => codes.map((s) => <option key={s} value={s}>{t(statusLabel(s))}</option>);
  if (loading) return <Spinner />;
  if (error) return <ErrorBox message={error} />;
  return (
    <div>
      <PageHeader title="Accounts" subtitle="Choose what to see and the dates. You can also download it." />
      <div className="snap-row mb-4 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0" role="tablist" aria-label={t("Accounts")}>
        {data?.map((r) => <button key={r.key} role="tab" aria-selected={name === r.key} onClick={() => setName(r.key)} className={`inline-flex min-h-[44px] items-center whitespace-nowrap rounded-full px-4 py-1.5 text-sm font-medium sm:min-h-0 sm:px-3 ${name === r.key ? "bg-brand-600 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"}`}>{t(r.title)}</button>)}
      </div>
      <ReportTable key={name} endpoint={`/reports/admin/${name}`} csvName={name} extraParams={f} extra={
        <>
          <label><span className="label">{t("Customer")}</span><input className="input" placeholder={t("Name or mobile")} value={f.customer} onChange={(e) => set("customer", e.target.value)} /></label>
          <label><span className="label">{t("Delivery person")}</span><select className="input" value={f.employee_id} onChange={(e) => set("employee_id", e.target.value)}><option value="">{t("All")}</option>{employees.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}</select></label>
          <label><span className="label">{t("Water type")}</span><select className="input" value={f.product_id} onChange={(e) => set("product_id", e.target.value)}><option value="">{t("All")}</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label><span className="label">{t("Type")}</span><select className="input" value={f.type} onChange={(e) => set("type", e.target.value)}><option value="">{t("All")}</option><option value="ONE_TIME">{t("One-time")}</option><option value="SUBSCRIPTION">{t("Daily water")}</option></select></label>
          <label><span className="label">{t("Payment")}</span><select className="input" value={f.payment_status} onChange={(e) => set("payment_status", e.target.value)}><option value="">{t("All")}</option>{opts(["PENDING", "PAYMENT_SUBMITTED", "VERIFIED", "FAILED", "REFUNDED", "CREDIT_APPROVED"])}</select></label>
          <label><span className="label">{t("Delivery")}</span><select className="input" value={f.delivery_status} onChange={(e) => set("delivery_status", e.target.value)}><option value="">{t("All (not cancelled)")}</option>{opts(["PENDING", "ASSIGNED", "ACCEPTED", "REJECTED", "DELIVERED", "CANCELLED"])}</select></label>
        </>
      } />
    </div>
  );
}
