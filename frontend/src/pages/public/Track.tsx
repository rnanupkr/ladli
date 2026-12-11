import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { PaymentPanel, ReasonDialog } from "../../components/forms";
import { OrderSummary, OrderTimeline } from "../../components/OrderSummary";
import { useToast } from "../../components/Toast";
import { ErrorBox, Field, PageHeader, Spinner } from "../../components/ui";
import { useFetch } from "../../hooks/useFetch";
import { get, post } from "../../services/api";

export default function Track() {
  const { token } = useParams();
  if (!token) return <TrackForm />;
  return <TrackOrder token={token} />;
}

function TrackForm() {
  const [value, setValue] = useState("");
  const [err, setErr] = useState("");
  const nav = useNavigate();
  function go(e: React.FormEvent) {
    e.preventDefault();
    // Accept either the full tracking URL or just the token.
    const m = value.trim().match(/track\/([A-Za-z0-9_\-]{20,})/);
    const token = m ? m[1] : value.trim();
    if (!/^[A-Za-z0-9_\-]{20,100}$/.test(token)) return setErr("Paste the full tracking link you received after placing your order.");
    nav(`/track/${token}`);
  }
  return (
    <div className="mx-auto max-w-xl px-3 py-5 sm:px-4 sm:py-10">
      <PageHeader title="Track your order" subtitle="Guest orders are tracked with the private link shown after you place an order." />
      <form onSubmit={go} className="card space-y-4 p-4 sm:p-6" noValidate>
        <Field label="Tracking link" required error={err} hint="Registered customers can log in to see all their orders.">
          <input className={`input ${err ? "input-error" : ""}`} value={value} onChange={(e) => setValue(e.target.value)} placeholder="Paste your tracking link" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
        </Field>
        <button className="btn-primary w-full">Track order</button>
      </form>
    </div>
  );
}

function TrackOrder({ token }: { token: string }) {
  const toast = useToast();
  const { data: order, loading, error, reload } = useFetch<any>(() => get(`/public/track/${token}`), [token]);
  const [cancelOpen, setCancelOpen] = useState(false);
  if (loading && !order) return <Spinner />;
  if (error || !order) return <div className="mx-auto max-w-xl px-3 py-5 sm:px-4 sm:py-10"><ErrorBox message="We could not find this order. Please check your tracking link." /></div>;
  const base = `/public/track/${token}`;
  return (
    <div className="mx-auto max-w-3xl space-y-4 px-3 py-4 sm:px-4 sm:py-8">
      <PageHeader title={`Order ${order.order_ref}`} subtitle="Status updates automatically when you refresh this page." actions={<button className="btn-secondary btn-sm" onClick={reload}>Refresh</button>} />
      <div className="card p-4 sm:p-5"><OrderTimeline order={order} /></div>
      {order.cancellation?.status === "REQUESTED" && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">Your cancellation request is awaiting approval from our team.</p>}
      {order.cancellation?.status === "REJECTED" && <p className="rounded-xl bg-slate-100 p-3 text-sm text-slate-700">Your cancellation request was not approved{order.cancellation.resolution_note ? `: ${order.cancellation.resolution_note}` : "."}</p>}
      {order.show_payment && order.payment && <PaymentPanel order={order} base={base} onChanged={reload} />}
      <div className="card p-4 sm:p-5"><OrderSummary order={order} masked /></div>
      {order.cancellable && (
        <div className="text-right"><button className="btn-secondary text-rose-700" onClick={() => setCancelOpen(true)}>{order.status === "CONFIRMED" ? "Request cancellation" : "Cancel order"}</button></div>
      )}
      <ReasonDialog open={cancelOpen} onClose={() => setCancelOpen(false)} title={order.status === "CONFIRMED" ? "Request cancellation" : "Cancel order"} confirmLabel="Submit" danger
        onSubmit={async (reason) => { const r = await post(`${base}/cancel`, { reason }); toast.success(r.data.outcome === "CANCELLED" ? "Order cancelled" : "Cancellation request sent for approval"); reload(); }}>
        {order.status === "CONFIRMED" && <p className="text-sm text-slate-600">Confirmed orders need approval from our team before they are cancelled.</p>}
      </ReasonDialog>
    </div>
  );
}
