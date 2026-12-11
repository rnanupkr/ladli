import { useState } from "react";
import ReportTable from "../../components/ReportTable";
import { ErrorBox, PageHeader, Spinner } from "../../components/ui";
import { useConfig } from "../../context/ConfigContext";
import { useFetch } from "../../hooks/useFetch";
import { get } from "../../services/api";
import { useEmployees } from "./shared";

export default function Reports() {
  const { data, loading, error } = useFetch<{ key: string; title: string }[]>(() => get("/reports"), []);
  const { products } = useConfig();
  const employees = useEmployees(false);
  const [name, setName] = useState("daily_deliveries");
  const [f, setF] = useState({ customer: "", employee_id: "", product_id: "", type: "", payment_status: "", delivery_status: "" });
  const set = (k: string, v: string) => setF((s) => ({ ...s, [k]: v }));
  if (loading) return <Spinner />;
  if (error) return <ErrorBox message={error} />;
  return (
    <div>
      <PageHeader title="Reports" subtitle="Pick a report, choose the period and download as CSV." />
      <div className="snap-row mb-4 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0" role="tablist" aria-label="Reports">
        {data?.map((r) => <button key={r.key} role="tab" aria-selected={name === r.key} onClick={() => setName(r.key)} className={`inline-flex min-h-[44px] items-center whitespace-nowrap rounded-full px-4 py-1.5 text-sm font-medium sm:min-h-0 sm:px-3 ${name === r.key ? "bg-brand-600 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"}`}>{r.title}</button>)}
      </div>
      <ReportTable key={name} endpoint={`/reports/admin/${name}`} csvName={name} extraParams={f} extra={
        <>
          <label><span className="label">Customer</span><input className="input" placeholder="Name or mobile" value={f.customer} onChange={(e) => set("customer", e.target.value)} /></label>
          <label><span className="label">Employee</span><select className="input" value={f.employee_id} onChange={(e) => set("employee_id", e.target.value)}><option value="">All</option>{employees.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}</select></label>
          <label><span className="label">Quality</span><select className="input" value={f.product_id} onChange={(e) => set("product_id", e.target.value)}><option value="">All</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label><span className="label">Type</span><select className="input" value={f.type} onChange={(e) => set("type", e.target.value)}><option value="">All</option><option value="ONE_TIME">One-time</option><option value="SUBSCRIPTION">Subscription</option></select></label>
          <label><span className="label">Payment</span><select className="input" value={f.payment_status} onChange={(e) => set("payment_status", e.target.value)}><option value="">All</option>{["PENDING", "PAYMENT_SUBMITTED", "VERIFIED", "FAILED", "REFUNDED", "CREDIT_APPROVED"].map((s) => <option key={s}>{s}</option>)}</select></label>
          <label><span className="label">Delivery</span><select className="input" value={f.delivery_status} onChange={(e) => set("delivery_status", e.target.value)}><option value="">All (excl. cancelled)</option>{["PENDING", "ASSIGNED", "ACCEPTED", "REJECTED", "DELIVERED", "CANCELLED"].map((s) => <option key={s}>{s}</option>)}</select></label>
        </>
      } />
    </div>
  );
}
