import { Phone, RefreshCw } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { PaymentPanel, ReasonDialog } from "../../components/forms";
import { OrderSummary, OrderTimeline } from "../../components/OrderSummary";
import { useToast } from "../../components/Toast";
import { ErrorBox, Field, PageHeader, Spinner, StatusBadge } from "../../components/ui";
import { useConfig } from "../../context/ConfigContext";
import { useFetch } from "../../hooks/useFetch";
import { useT } from "../../i18n";
import { get, parseError, post } from "../../services/api";
import { fmtDate, inr } from "../../utils/format";
import { forgetOrders, getRecentOrders, RecentOrder } from "../../utils/recentOrders";

export default function Track() {
  const { token, ref } = useParams();
  if (ref) return <TrackByNumber orderRef={ref} />;
  if (!token) return <TrackForm />;
  return <TrackOrder key={token} token={token} />;
}

/** The private link has 20 or more letters/digits; order numbers are shorter. */
function linkToken(text: string): string | null {
  const m = text.trim().match(/track\/([A-Za-z0-9_\-]{20,100})/);
  const token = m ? m[1] : text.trim();
  return /^[A-Za-z0-9_\-]{20,100}$/.test(token) ? token : null;
}

function TrackForm() {
  const { t } = useT();
  const { settings } = useConfig();
  const [value, setValue] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<{ items: any[]; more: boolean } | null>(null);
  const nav = useNavigate();
  const [recent, setRecent] = useState<RecentOrder[]>(getRecentOrders);
  async function go(e: React.FormEvent) {
    e.preventDefault();
    setErr(""); setFound(null);
    const token = linkToken(value);
    if (token) return nav(`/track/${token}`);
    const digits = value.replace(/\D/g, "");
    // Many people write their mobile number here. Say clearly what is needed instead of "no order found".
    if (/^(?:\+?91)?[6-9]\d{9}$/.test(value.replace(/[\s-]/g, ""))) return setErr("That looks like a mobile number. Write the ORDER number (like 000123), or log in to see all your orders.");
    // An order made on this phone opens with its private link, so paying and cancelling work too.
    const mine = digits.length >= 3 ? recent.find((o) => o.ref.replace(/\D/g, "").endsWith(digits) || o.ref.toLowerCase() === value.trim().toLowerCase()) : undefined;
    if (mine) return nav(`/track/${mine.token}`);
    if (value.replace(/[^A-Za-z0-9]/g, "").length < 3) return setErr("Write at least 3 letters or digits of the order number");
    setBusy(true);
    try {
      const r = await get<any[]>("/public/orders/search", { q: value.trim() });
      if (r.data.length === 1) return nav(`/track/order/${r.data[0].order_ref}`);
      setFound({ items: r.data, more: !!(r.meta as any)?.more });
    } catch (ex) {
      setErr(parseError(ex).message);
    } finally { setBusy(false); }
  }
  return (
    <div className="mx-auto max-w-xl space-y-4 px-3 py-5 sm:px-4 sm:py-10">
      <PageHeader title="See my order" />
      {recent.length > 0 && (
        <div className="card space-y-2 p-4">
          <h2 className="text-lg font-bold">{t("Your orders on this phone")}</h2>
          <ul className="divide-y divide-slate-100">
            {recent.map((o) => (
              <li key={o.token}>
                <Link to={`/track/${o.token}`} className="flex min-h-[60px] items-center justify-between gap-3 py-2">
                  <span className="min-w-0">
                    <span data-raw className="block text-base font-bold text-brand-700">{o.ref}</span>
                    <span className="block text-sm text-slate-600">{fmtDate(o.date)} - {t("{n} cans", { n: o.cans })} - {inr(o.total)}</span>
                  </span>
                  <span className="btn-primary btn-sm shrink-0">{t("Open")}</span>
                </Link>
              </li>
            ))}
          </ul>
          <button type="button" className="btn-ghost btn-sm text-slate-500" onClick={() => { forgetOrders(); setRecent([]); }}>{t("Remove these from this phone")}</button>
        </div>
      )}
      <div className="card space-y-3 p-4">
        <p className="text-base">{t("If you have an account, log in to see all your orders.")}</p>
        <Link to="/login?next=/account/orders" className="btn-primary btn-lg w-full">{t("Log in")}</Link>
      </div>
      <form onSubmit={go} className="card space-y-4 p-4 sm:p-6" noValidate>
        <p className="text-base">{t("Write your order number (or a part of it), or paste the order link you got after ordering.")}</p>
        <Field label="Order number or link" required error={err} hint="For example: 000123">
          <input className={`input text-lg ${err ? "input-error" : ""}`} value={value} onChange={(e) => setValue(e.target.value)} placeholder={t("Order number or link")} autoCapitalize="characters" autoCorrect="off" spellCheck={false} enterKeyHint="search" />
        </Field>
        <button className="btn-secondary btn-lg w-full" disabled={busy}>{busy ? t("Please wait...") : t("See order")}</button>
      </form>
      {found && (
        <div className="card p-4" aria-live="polite">
          {found.items.length === 0 ? (
            <p className="text-base text-slate-700">{t("No order found with this number. Please check it, or call us.")}</p>
          ) : (
            <>
              <h2 className="text-lg font-bold">{t("{n} orders found. Tap the one you want.", { n: found.items.length })}</h2>
              <ul className="mt-2 divide-y divide-slate-100">
                {found.items.map((o) => (
                  <li key={o.id}>
                    <Link to={`/track/order/${o.order_ref}`} className="flex min-h-[60px] items-center justify-between gap-3 py-2">
                      <span className="min-w-0">
                        <span data-raw className="block text-base font-bold text-brand-700">{o.order_ref}</span>
                        <span className="block text-sm text-slate-600">{fmtDate(o.delivery_date)} - {t("{n} cans", { n: o.total_cans })}</span>
                      </span>
                      <StatusBadge status={o.delivery_status === "DELIVERED" ? o.delivery_status : o.status} />
                    </Link>
                  </li>
                ))}
              </ul>
              {found.more && <p className="mt-2 text-sm text-slate-500">{t("There are more orders. Write more of the number to find yours.")}</p>}
            </>
          )}
        </div>
      )}
      {settings.contact_number && (
        <p className="text-center text-base text-slate-600">
          {t("Lost the link? Call us")}: <a className="inline-flex min-h-[44px] items-center gap-1 font-bold text-brand-700" href={`tel:${settings.contact_number}`}><Phone size={16} /> {settings.contact_number}</a>
        </p>
      )}
    </div>
  );
}

/** Opened from the order number: shows the status only. Paying and cancelling need the private link or a login. */
function TrackByNumber({ orderRef }: { orderRef: string }) {
  const { t } = useT();
  const { data: order, loading, error, reload } = useFetch<any>(() => get(`/public/orders/by-number/${orderRef}`), [orderRef]);
  if (loading && !order) return <Spinner />;
  if (error || !order) return <div className="mx-auto max-w-xl px-3 py-5 sm:px-4 sm:py-10"><ErrorBox message="We could not find this order. Please check the link or call us." /></div>;
  return (
    <div className="mx-auto max-w-3xl space-y-4 px-3 py-4 sm:px-4 sm:py-8">
      <PageHeader title={t("Order {ref}", { ref: order.order_ref })} actions={<button className="btn-secondary btn-sm" onClick={reload}><RefreshCw size={16} /> {t("Refresh")}</button>} />
      <div className="card p-4 sm:p-5"><OrderTimeline order={order} /></div>
      <div className="card p-4 sm:p-5"><OrderSummary order={order} masked /></div>
      <div className="card space-y-3 bg-amber-50 p-4">
        <p className="text-base text-amber-900">{t("This page is only to see the order. To pay or cancel, open the link you got when you ordered, or log in.")}</p>
        <div className="grid grid-cols-2 gap-2"><Link to="/login?next=/account/orders" className="btn-primary">{t("Log in")}</Link><Link to="/track" className="btn-secondary">{t("Search again")}</Link></div>
      </div>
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
