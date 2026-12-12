import { Plus } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ReasonDialog } from "../../components/forms";
import SubscriptionForm from "../../components/SubscriptionForm";
import { useToast } from "../../components/Toast";
import { EmptyState, ErrorBox, KeyValue, PageHeader, Pagination, Spinner, StatusBadge } from "../../components/ui";
import { useFetch } from "../../hooks/useFetch";
import { useT } from "../../i18n";
import { get, post } from "../../services/api";
import { fmtDate, fmtDateTime, fmtTime, inr } from "../../utils/format";

const itemsText = (items: any[]) => items.map((i: any) => `${i.quantity} x ${i.name}`).join(", ");

export function MySubscriptions() {
  const { t } = useT();
  const [page, setPage] = useState(1);
  const { data, meta, loading, error, reload } = useFetch<any[]>(() => get("/customer/subscriptions", { page }), [page]);
  return (
    <div>
      <PageHeader title="Daily water" subtitle="Water comes to your home every day. You pay only for the days it comes." actions={<Link className="btn-primary" to="/account/subscriptions/new"><Plus size={16} /> {t("Start daily water")}</Link>} />
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner /> : !data?.length ? <div className="card"><EmptyState title="No daily water yet" hint="Need water every day? Press Start daily water." /></div> : (
        <div className="space-y-3">
          {data.map((s) => (
            <Link key={s.id} to={`/account/subscriptions/${s.id}`} className="card block p-4 hover:border-brand-200">
              <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-base font-bold">{t("{items} every day", { items: itemsText(s.items) })}</p><div className="flex gap-1.5">{s.cancellation?.status === "REQUESTED" && <StatusBadge status="REQUESTED" label="Asked to stop" />}<StatusBadge status={s.status} /></div></div>
              <p className="mt-1 text-base">{t("From {date}, at {time}", { date: fmtDate(s.start_date), time: fmtTime(s.preferred_time) })}</p>
              <p className="text-xs text-slate-400">{s.sub_ref}</p>
            </Link>
          ))}
          <Pagination meta={meta} onPage={setPage} />
        </div>
      )}
    </div>
  );
}

export function NewSubscription() {
  return (
    <div className="max-w-2xl">
      <PageHeader title="Start daily water" subtitle="Choose the water and how many cans you need every day." />
      <SubscriptionForm />
    </div>
  );
}

export function SubscriptionDetails() {
  const { t } = useT();
  const { id } = useParams();
  const toast = useToast();
  const { data: s, loading, error, reload } = useFetch<any>(() => get(`/customer/subscriptions/${id}`), [id]);
  const [cancel, setCancel] = useState(false);
  const [skip, setSkip] = useState<any | null>(null);
  if (loading && !s) return <Spinner />;
  if (error || !s) return <ErrorBox message={error || "Daily water not found"} />;
  const canCancel = ["PENDING_APPROVAL", "ACTIVE", "PAUSED"].includes(s.status) && s.cancellation?.status !== "REQUESTED";
  return (
    <div className="space-y-5">
      <PageHeader title={t("Daily water {ref}", { ref: s.sub_ref })} actions={<StatusBadge status={s.status} />} />
      <div className="card space-y-3 p-4 sm:p-5">
        <KeyValue items={[
          ["Cans every day", itemsText(s.items)],
          ["Cost per day (about)", inr(s.indicative_daily_amount)],
          ["Starts on", fmtDate(s.start_date)], ["Time every day", fmtTime(s.preferred_time)],
          ["Ends on", s.end_date ? fmtDate(s.end_date) : t("No end date")],
          ["Delivered so far", s.totals.delivered],
          ["Address", `${s.address.house_no}, ${s.address.colony}, ${s.address.floor === "Ground" ? t("Ground floor") : t("Floor {f}", { f: s.address.floor })}`],
        ]} />
        {s.status === "PENDING_APPROVAL" && <p className="rounded-lg bg-amber-50 p-3 text-base text-amber-800">{t("Waiting for approval. Water will start coming after we approve.")}</p>}
        {s.cancellation?.status === "REQUESTED" && <p className="rounded-lg bg-amber-50 p-3 text-base text-amber-800">{t("You asked to stop on {when}. Waiting for approval.", { when: fmtDateTime(s.cancellation.requested_at) })}</p>}
        {s.cancellation?.status === "REJECTED" && <p className="rounded-lg bg-slate-100 p-3 text-base">{t("Your request to stop was not accepted.")} {s.cancellation.resolution_note}</p>}
        {s.status === "CANCELLED" && <p className="rounded-lg bg-slate-100 p-3 text-base">{s.cancelled_from ? t("Daily water is stopped. No water from {date}.", { date: fmtDate(s.cancelled_from) }) : t("Daily water is stopped.")} {t("Old deliveries stay in your list.")}{s.rejection_reason && <><br />{t("Reason")}: <span data-raw>{s.rejection_reason}</span></>}</p>}
        {canCancel && <button className="btn-secondary text-rose-700" onClick={() => setCancel(true)}>{s.status === "PENDING_APPROVAL" ? t("Cancel daily water") : t("Stop daily water")}</button>}
      </div>
      <section className="card overflow-hidden">
        <h2 className="px-5 pt-4 text-lg font-bold">{t("Daily deliveries")}</h2>
        <p className="px-5 text-base text-slate-600">{t("Do not need water on some day? Press Skip a day.")}</p>
        {s.deliveries.length === 0 ? <EmptyState title="No deliveries planned yet" /> : (
          <div className="overflow-x-auto p-2">
            <table className="stack w-full min-w-[560px]"><thead><tr><th className="th">{t("Date")}</th><th className="th">{t("Cans")}</th><th className="th text-right">{t("Amount")}</th><th className="th">{t("Payment")}</th><th className="th">{t("Delivery")}</th><th className="th">{t("Skip")}</th></tr></thead>
              <tbody className="divide-y divide-slate-50">
                {s.deliveries.map((d: any) => (
                  <tr key={d.id}><td className="td">{fmtDate(d.delivery_date)} <span className="text-slate-400">{fmtTime(d.delivery_time)}</span></td><td className="td">{d.total_cans}</td><td className="td text-right">{inr(d.total_amount)}</td>
                    <td className="td"><StatusBadge status={d.payment_status} /></td><td className="td"><StatusBadge status={d.delivery_status} /></td>
                    <td className="td text-right">{["PENDING", "ASSIGNED", "ACCEPTED", "REJECTED"].includes(d.delivery_status) && d.cancellation?.status !== "REQUESTED" && <button className="btn-secondary btn-sm text-rose-700" onClick={() => setSkip(d)}>{t("Skip a day")}</button>}{d.cancellation?.status === "REQUESTED" && <span className="text-sm text-amber-700">{t("Asked to skip")}</span>}</td></tr>
                ))}
              </tbody></table>
          </div>
        )}
      </section>
      <ReasonDialog open={cancel} onClose={() => setCancel(false)} title="Stop daily water" confirmLabel="Submit" danger
        onSubmit={async (reason) => { const r = await post(`/customer/subscriptions/${s.id}/cancel`, { reason }); toast.success(r.data.outcome === "CANCELLED" ? "Daily water stopped" : "Request sent. Waiting for approval."); reload(); }}>
        <p className="text-base text-slate-600">{t("After this, water will not come every day. Old deliveries stay in your list.")}</p>
      </ReasonDialog>
      <ReasonDialog open={!!skip} onClose={() => setSkip(null)} title={skip ? t("No water on {date}?", { date: fmtDate(skip.delivery_date) }) : ""} confirmLabel="Skip this day"
        onSubmit={async (reason) => { await post(`/customer/deliveries/${skip.id}/cancel`, { reason }); toast.success("Request sent. Waiting for approval."); reload(); }}>
        <p className="text-base text-slate-600">{t("Only this one day is skipped. Daily water continues after that.")}</p>
      </ReasonDialog>
    </div>
  );
}
