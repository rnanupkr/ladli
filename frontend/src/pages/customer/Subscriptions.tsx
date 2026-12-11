import { Plus } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ReasonDialog } from "../../components/forms";
import SubscriptionForm from "../../components/SubscriptionForm";
import { useToast } from "../../components/Toast";
import { EmptyState, ErrorBox, KeyValue, PageHeader, Pagination, Spinner, StatusBadge } from "../../components/ui";
import { useFetch } from "../../hooks/useFetch";
import { get, post } from "../../services/api";
import { fmtDate, fmtDateTime, fmtTime, inr } from "../../utils/format";

export function MySubscriptions() {
  const [page, setPage] = useState(1);
  const { data, meta, loading, error, reload } = useFetch<any[]>(() => get("/customer/subscriptions", { page }), [page]);
  return (
    <div>
      <PageHeader title="Monthly subscriptions" subtitle="Daily deliveries, billed per delivery." actions={<Link className="btn-primary btn-sm" to="/account/subscriptions/new"><Plus size={14} /> New subscription</Link>} />
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner /> : !data?.length ? <div className="card"><EmptyState title="No subscriptions" hint="Need water every day? Start a monthly subscription." /></div> : (
        <div className="space-y-3">
          {data.map((s) => (
            <Link key={s.id} to={`/account/subscriptions/${s.id}`} className="card block p-4 hover:border-brand-200">
              <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-bold">{s.sub_ref}</p><div className="flex gap-1.5">{s.cancellation?.status === "REQUESTED" && <StatusBadge status="REQUESTED" label="Cancellation requested" />}<StatusBadge status={s.status} /></div></div>
              <p className="mt-1 text-sm text-slate-500">{s.items.map((i: any) => `${i.quantity} x ${i.name}`).join(", ")} per day</p>
              <p className="mt-1 text-sm">From {fmtDate(s.start_date)} at {fmtTime(s.preferred_time)}</p>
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
      <PageHeader title="New monthly subscription" />
      <SubscriptionForm />
    </div>
  );
}

export function SubscriptionDetails() {
  const { id } = useParams();
  const toast = useToast();
  const { data: s, loading, error, reload } = useFetch<any>(() => get(`/customer/subscriptions/${id}`), [id]);
  const [cancel, setCancel] = useState(false);
  const [skip, setSkip] = useState<any | null>(null);
  if (loading && !s) return <Spinner />;
  if (error || !s) return <ErrorBox message={error || "Subscription not found"} />;
  const canCancel = ["PENDING_APPROVAL", "ACTIVE", "PAUSED"].includes(s.status) && s.cancellation?.status !== "REQUESTED";
  return (
    <div className="space-y-5">
      <PageHeader title={`Subscription ${s.sub_ref}`} actions={<StatusBadge status={s.status} />} />
      <div className="card space-y-3 p-4 sm:p-5">
        <KeyValue items={[
          ["Daily quantity", s.items.map((i: any) => `${i.quantity} x ${i.name}`).join(", ")],
          ["Estimated per day", inr(s.indicative_daily_amount)],
          ["Start date", fmtDate(s.start_date)], ["Daily time", fmtTime(s.preferred_time)],
          ["End date", s.end_date ? fmtDate(s.end_date) : "Ongoing"],
          ["Delivered so far", s.totals.delivered],
          ["Address", `${s.address.house_no}, ${s.address.colony}, Floor ${s.address.floor}`],
        ]} />
        {s.status === "PENDING_APPROVAL" && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">Waiting for approval. Daily deliveries are scheduled once we approve your subscription.</p>}
        {s.cancellation?.status === "REQUESTED" && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">Cancellation requested on {fmtDateTime(s.cancellation.requested_at)} - waiting for approval.</p>}
        {s.cancellation?.status === "REJECTED" && <p className="rounded-lg bg-slate-100 p-3 text-sm">Your cancellation request was not approved. {s.cancellation.resolution_note}</p>}
        {s.status === "CANCELLED" && <p className="rounded-lg bg-slate-100 p-3 text-sm">This subscription is cancelled{s.cancelled_from ? ` (no deliveries from ${fmtDate(s.cancelled_from)})` : ""}. Completed deliveries are kept in your history.</p>}
        {canCancel && <button className="btn-secondary text-rose-700" onClick={() => setCancel(true)}>{s.status === "PENDING_APPROVAL" ? "Cancel subscription" : "Request cancellation"}</button>}
      </div>
      <section className="card overflow-hidden">
        <h2 className="px-5 pt-4 font-semibold">Daily deliveries</h2>
        {s.deliveries.length === 0 ? <EmptyState title="No deliveries scheduled yet" /> : (
          <div className="overflow-x-auto p-2">
            <table className="stack w-full min-w-[560px]"><thead><tr><th className="th">Date</th><th className="th">Qty</th><th className="th text-right">Amount</th><th className="th">Payment</th><th className="th">Delivery</th><th className="th">Actions</th></tr></thead>
              <tbody className="divide-y divide-slate-50">
                {s.deliveries.map((d: any) => (
                  <tr key={d.id}><td className="td">{fmtDate(d.delivery_date)} <span className="text-slate-400">{fmtTime(d.delivery_time)}</span></td><td className="td">{d.total_cans}</td><td className="td text-right">{inr(d.total_amount)}</td>
                    <td className="td"><StatusBadge status={d.payment_status} /></td><td className="td"><StatusBadge status={d.delivery_status} /></td>
                    <td className="td text-right">{["PENDING", "ASSIGNED", "ACCEPTED", "REJECTED"].includes(d.delivery_status) && d.cancellation?.status !== "REQUESTED" && <button className="btn-ghost btn-sm text-rose-700" onClick={() => setSkip(d)}>Skip day</button>}{d.cancellation?.status === "REQUESTED" && <span className="text-xs text-amber-700">Skip requested</span>}</td></tr>
                ))}
              </tbody></table>
          </div>
        )}
      </section>
      <ReasonDialog open={cancel} onClose={() => setCancel(false)} title="Cancel subscription" confirmLabel="Submit" danger
        onSubmit={async (reason) => { const r = await post(`/customer/subscriptions/${s.id}/cancel`, { reason }); toast.success(r.data.outcome === "CANCELLED" ? "Subscription cancelled" : "Cancellation request sent"); reload(); }}>
        <p className="text-sm text-slate-600">Cancelling stops future deliveries. Deliveries already completed stay in your history.</p>
      </ReasonDialog>
      <ReasonDialog open={!!skip} onClose={() => setSkip(null)} title={`Skip delivery on ${skip ? fmtDate(skip.delivery_date) : ""}`} confirmLabel="Request skip"
        onSubmit={async (reason) => { await post(`/customer/deliveries/${skip.id}/cancel`, { reason }); toast.success("Skip request sent for approval"); reload(); }}>
        <p className="text-sm text-slate-600">This only affects this one day; your subscription continues.</p>
      </ReasonDialog>
    </div>
  );
}
