import { useState } from "react";
import { ReasonDialog } from "../../components/forms";
import { useToast } from "../../components/Toast";
import { EmptyState, ErrorBox, PageHeader, Pagination, Spinner, StatusBadge } from "../../components/ui";
import { useDebounced, useFetch } from "../../hooks/useFetch";
import { get, post } from "../../services/api";
import { fmtDateTime, inr } from "../../utils/format";
import { ContactLinks, FilterBar, PaymentRow } from "./shared";

export default function Payments() {
  const [f, setF] = useState({ q: "", status: "SUBMITTED", method: "" });
  const [page, setPage] = useState(1);
  const [refund, setRefund] = useState<any | null>(null);
  const toast = useToast();
  const dq = useDebounced(f, 400);
  const { data, meta, loading, error, reload } = useFetch<any[]>(() => get("/admin/payments", { ...dq, page }), [JSON.stringify(dq), page]);
  const set = (k: string, v: string) => { setF((s) => ({ ...s, [k]: v })); setPage(1); };
  return (
    <div>
      <PageHeader title="Payments" subtitle="Verify customer payments against your bank / UPI statement." />
      <FilterBar>
        <label><span className="label">Search</span><input className="input" placeholder="Order, name, mobile, UTR" value={f.q} onChange={(e) => set("q", e.target.value)} /></label>
        <label><span className="label">Status</span><select className="input" value={f.status} onChange={(e) => set("status", e.target.value)}><option value="">All</option>{["SUBMITTED", "VERIFIED", "FAILED", "REFUNDED"].map((s) => <option key={s} value={s}>{s}</option>)}</select></label>
        <label><span className="label">Method</span><select className="input" value={f.method} onChange={(e) => set("method", e.target.value)}><option value="">All</option>{["UPI", "CASH", "BANK", "OTHER"].map((s) => <option key={s}>{s}</option>)}</select></label>
      </FilterBar>
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner /> : !data?.length ? <div className="card"><EmptyState title="No payments" hint="Nothing matches these filters." /></div> : (
        <div className="space-y-3">
          {data.map((p) => (
            <div key={p.id} className="card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div><p className="font-bold">{p.order_ref || p.display_ref}</p><p className="text-sm text-slate-600">{p.customer?.name} {p.customer?.mobile && <ContactLinks mobile={p.customer.mobile} name={p.customer.name} />}</p></div>
                <div className="text-right"><p className="text-lg font-bold">{inr(p.expected_amount)}</p><p className="text-xs text-slate-500">{p.method} - {fmtDateTime(p.submitted_at || p.created_at)}</p></div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3">
                <PaymentRow p={p} onChanged={reload} />
                {p.status === "VERIFIED" && <button className="btn-secondary btn-sm text-purple-700" onClick={() => setRefund(p)}>Mark refunded</button>}
                {p.status === "VERIFIED" && p.verified_at && <span className="text-xs text-slate-500">Verified {fmtDateTime(p.verified_at)}</span>}
                {p.failed_reason && <span className="text-xs text-rose-600">Rejected: {p.failed_reason}</span>}
              </div>
            </div>
          ))}
        </div>
      )}
      <Pagination meta={meta} onPage={setPage} />
      <ReasonDialog open={!!refund} onClose={() => setRefund(null)} title="Mark payment as refunded" confirmLabel="Mark refunded" danger onSubmit={async (reason) => { await post(`/admin/payments/${refund.id}/refund`, { reason }); toast.success("Marked as refunded. Remember to return the money outside the app."); reload(); }}>
        <p className="text-sm text-slate-600">This only records the refund; return the money to the customer via UPI/bank/cash yourself.</p>
      </ReasonDialog>
    </div>
  );
}
