import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { PaymentPanel, ReasonDialog } from "../../components/forms";
import { OrderSummary, OrderTimeline } from "../../components/OrderSummary";
import { useToast } from "../../components/Toast";
import { ErrorBox, Field, PageHeader, Spinner } from "../../components/ui";
import { useConfig } from "../../context/ConfigContext";
import { useFetch } from "../../hooks/useFetch";
import { useT } from "../../i18n";
import { get, post } from "../../services/api";

export default function Track() {
  const { token } = useParams();
  if (!token) return <TrackForm />;
  return <TrackOrder token={token} />;
}

function TrackForm() {
  const { t } = useT();
  const { settings } = useConfig();
  const [value, setValue] = useState("");
  const [err, setErr] = useState("");
  const nav = useNavigate();
  function go(e: React.FormEvent) {
    e.preventDefault();
    // Accept either the full tracking URL or just the token.
    const m = value.trim().match(/track\/([A-Za-z0-9_\-]{20,})/);
    const token = m ? m[1] : value.trim();
    if (!/^[A-Za-z0-9_\-]{20,100}$/.test(token)) return setErr("Paste the full link you got after ordering.");
    nav(`/track/${token}`);
  }
  return (
    <div className="mx-auto max-w-xl space-y-4 px-3 py-5 sm:px-4 sm:py-10">
      <PageHeader title="See my order" />
      <div className="card space-y-3 p-4">
        <p className="text-base">{t("If you have an account, log in to see all your orders.")}</p>
        <Link to="/login?next=/account/orders" className="btn-primary btn-lg w-full">{t("Log in")}</Link>
      </div>
      <form onSubmit={go} className="card space-y-4 p-4 sm:p-6" noValidate>
        <p className="text-base">{t("Ordered without an account? Paste the order link you got after ordering.")}</p>
        <Field label="Order link" required error={err}>
          <input className={`input ${err ? "input-error" : ""}`} value={value} onChange={(e) => setValue(e.target.value)} placeholder={t("Paste the link here")} inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
        </Field>
        <button className="btn-secondary btn-lg w-full">{t("See order")}</button>
      </form>
      {settings.contact_number && (
        <p className="text-center text-base text-slate-600">
          {t("Lost the link? Call us")}: <a className="font-bold text-brand-700" href={`tel:${settings.contact_number}`}>{settings.contact_number}</a>
        </p>
      )}
    </div>
  );
}

function TrackOrder({ token }: { token: string }) {
  const { t } = useT();
  const toast = useToast();
  const { data: order, loading, error, reload } = useFetch<any>(() => get(`/public/track/${token}`), [token]);
  const [cancelOpen, setCancelOpen] = useState(false);
  if (loading && !order) return <Spinner />;
  if (error || !order) return <div className="mx-auto max-w-xl px-3 py-5 sm:px-4 sm:py-10"><ErrorBox message="We could not find this order. Please check the link or call us." /></div>;
  const base = `/public/track/${token}`;
  const cancelTitle = order.status === "CONFIRMED" ? "Ask to cancel" : "Cancel order";
  return (
    <div className="mx-auto max-w-3xl space-y-4 px-3 py-4 sm:px-4 sm:py-8">
      <PageHeader title={t("Order {ref}", { ref: order.order_ref })} actions={<button className="btn-secondary btn-sm" onClick={reload}><RefreshCw size={16} /> {t("Refresh")}</button>} />
      <div className="card p-4 sm:p-5"><OrderTimeline order={order} /></div>
      {order.cancellation?.status === "REQUESTED" && <p className="rounded-xl bg-amber-50 p-3 text-base text-amber-800">{t("You asked to cancel. We will reply soon.")}</p>}
      {order.cancellation?.status === "REJECTED" && <p className="rounded-xl bg-slate-100 p-3 text-base text-slate-700">{t("Your cancel request was not accepted.")}{order.cancellation.resolution_note ? ` ${order.cancellation.resolution_note}` : ""}</p>}
      {order.show_payment && order.payment && <PaymentPanel order={order} base={base} onChanged={reload} />}
      <div className="card p-4 sm:p-5"><OrderSummary order={order} masked /></div>
      {order.cancellable && (
        <div className="text-right"><button className="btn-secondary text-rose-700" onClick={() => setCancelOpen(true)}>{t(cancelTitle)}</button></div>
      )}
      <ReasonDialog open={cancelOpen} onClose={() => setCancelOpen(false)} title={cancelTitle} confirmLabel="Send" danger
        onSubmit={async (reason) => { const r = await post(`${base}/cancel`, { reason }); toast.success(r.data.outcome === "CANCELLED" ? "Order cancelled" : "Cancel request sent. We will reply soon."); reload(); }}>
        {order.status === "CONFIRMED" && <p className="text-base text-slate-600">{t("This order is already approved, so we will check before cancelling.")}</p>}
      </ReasonDialog>
    </div>
  );
}
