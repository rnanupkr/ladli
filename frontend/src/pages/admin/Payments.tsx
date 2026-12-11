import { Undo2 } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ReasonDialog } from "../../components/forms";
import { useToast } from "../../components/Toast";
import { EmptyState, ErrorBox, openOnClick, PageHeader, Pagination, Spinner } from "../../components/ui";
import { useDebounced, useFetch } from "../../hooks/useFetch";
import { useT } from "../../i18n";
import { get, post } from "../../services/api";
import { fmtDateTime, inr } from "../../utils/format";
import { DeliveryDetail } from "./DeliveryQueue";
import { OrderModal } from "./Orders";
import { ContactLinks, FilterBar, METHOD_LABELS, methodLabel, PaymentRow } from "./shared";

const PAYMENT_FILTERS: Record<string, string> = { SUBMITTED: "Waiting for check", VERIFIED: "Money received", FAILED: "Money not received", REFUNDED: "Money given back" };

export default function Payments() {
  const { t } = useT();
  const [params] = useSearchParams();
  const [f, setF] = useState({ q: "", status: params.get("status") ?? "SUBMITTED", method: "" });
  const [page, setPage] = useState(1);
  const [refund, setRefund] = useState<any | null>(null);
  const [order, setOrder] = useState<string | null>(null);
  const [delivery, setDelivery] = useState<string | null>(null);
  const toast = useToast();
  const dq = useDebounced(f, 400);
  const { data, meta, loading, error, reload } = useFetch<any[]>(() => get("/admin/payments", { ...dq, page }), [JSON.stringify(dq), page]);
  const set = (k: string, v: string) => { setF((s) => ({ ...s, [k]: v })); setPage(1); };
  return (
    <div>
      <PageHeader title="Check payments" subtitle="Open your bank or UPI app. Did the money come?" />
      <FilterBar>
        <label><span className="label">{t("Search")}</span><input className="input" placeholder={t("Order no., name, mobile or UPI number")} value={f.q} onChange={(e) => set("q", e.target.value)} /></label>
        <label><span className="label">{t("Show")}</span><select className="input" value={f.status} onChange={(e) => set("status", e.target.value)}><option value="">{t("All")}</option>{Object.keys(PAYMENT_FILTERS).map((s) => <option key={s} value={s}>{t(PAYMENT_FILTERS[s])}</option>)}</select></label>
        <label><span className="label">{t("Paid by")}</span><select className="input" value={f.method} onChange={(e) => set("method", e.target.value)}><option value="">{t("All")}</option>{Object.keys(METHOD_LABELS).map((s) => <option key={s} value={s}>{t(METHOD_LABELS[s])}</option>)}</select></label>
      </FilterBar>
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner /> : !data?.length ? <div className="card"><EmptyState title="No payments here" hint={f.status === "SUBMITTED" ? "Nothing to check right now. When a customer pays, it shows here." : "Try changing the filters."} /></div> : (
        <div className="grid gap-3 lg:grid-cols-2">
          {data.map((p) => (
            <div key={p.id} className={`card p-4 ${p.order_id || p.delivery_id ? "cursor-pointer hover:border-brand-300" : ""}`} {...openOnClick(() => (p.order_id ? setOrder(p.order_id) : p.delivery_id && setDelivery(p.delivery_id)))}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-lg font-bold leading-snug">{p.customer?.name || p.order_ref || p.display_ref}</p>
                  {p.customer?.mobile && <ContactLinks mobile={p.customer.mobile} name={p.customer.name} />}
                  <p className="text-xs text-slate-400">{p.order_ref || p.display_ref}</p>
                </div>
                <div className="text-right">
                  <p className="text-3xl font-extrabold text-brand-800">{inr(p.expected_amount)}</p>
                  <p className="text-xs text-slate-500">{t(methodLabel(p.method))} - {fmtDateTime(p.submitted_at || p.created_at)}</p>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3">
                <PaymentRow p={p} onChanged={reload} />
                {p.status === "VERIFIED" && p.verified_at && <span className="text-xs text-slate-500">{t("Checked on {when}", { when: fmtDateTime(p.verified_at) })}</span>}
                {p.status === "VERIFIED" && <button className="btn-secondary btn-sm text-purple-700" onClick={() => setRefund(p)}><Undo2 size={14} /> {t("Money given back")}</button>}
                {p.failed_reason && <span className="text-sm text-rose-600">{t("Not received")}: {p.failed_reason}</span>}
              </div>
            </div>
          ))}
        </div>
      )}
      <Pagination meta={meta} onPage={setPage} />
      <OrderModal id={order} onClose={() => setOrder(null)} onChanged={reload} />
      <DeliveryDetail id={delivery} onClose={() => setDelivery(null)} onChanged={reload} />
      <ReasonDialog open={!!refund} onClose={() => setRefund(null)} title="Gave the money back to the customer?" confirmLabel="Yes, money given back" danger onSubmit={async (reason) => { await post(`/admin/payments/${refund.id}/refund`, { reason }); toast.success("Noted. Remember to give the money back yourself."); reload(); }}>
        {refund && <p className="text-center text-3xl font-extrabold text-purple-700">{inr(refund.verified_amount ?? refund.expected_amount)}</p>}
        <p className="text-sm text-slate-600">{t("This only notes it here. Give the money back yourself (UPI, bank or cash).")}</p>
      </ReasonDialog>
    </div>
  );
}
