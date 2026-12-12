import { zodResolver } from "@hookform/resolvers/zod";
import { Check, MapPin, Phone, X } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { z } from "zod";
import { ReasonDialog } from "../../components/forms";
import ReportTable from "../../components/ReportTable";
import { useToast } from "../../components/Toast";
import { EmptyState, ErrorBox, Field, KeyValue, Modal, openOnClick, PageHeader, Pagination, Spinner, StatCard, StatusBadge, statusLabel } from "../../components/ui";
import { useConfig } from "../../context/ConfigContext";
import { useAuth } from "../../context/AuthContext";
import { useDebounced, useFetch } from "../../hooks/useFetch";
import { useT } from "../../i18n";
import { get, parseError, post } from "../../services/api";
import { addDays, fmtAddress, fmtDate, fmtDateTime, fmtTime, inr, telLink, todayIST } from "../../utils/format";
import { FilterBar } from "../admin/shared";

function Items({ items }: { items: any[] }) {
  return <div className="flex flex-wrap gap-1.5">{items.map((i) => <span key={i.product_id} className="rounded-lg bg-brand-50 px-2.5 py-1.5 text-base font-bold text-brand-800">{i.quantity} x {i.name}</span>)}</div>;
}

export function DeliveryCard({ d, onChanged, detail }: { d: any; onChanged: () => void; detail?: boolean }) {
  const { t } = useT();
  const toast = useToast();
  const [reject, setReject] = useState(false);
  const [complete, setComplete] = useState(false);
  const [busy, setBusy] = useState(false);
  const nav = useNavigate();
  const open = ["ASSIGNED", "ACCEPTED"].includes(d.delivery_status);
  const overdue = d.delivery_date < todayIST() && open;
  const paid = d.payment_status === "VERIFIED";
  const a = d.address || {};
  async function act(path: string, msg: string) {
    setBusy(true);
    try { await post(`/employee/deliveries/${d.id}/${path}`, {}); toast.success(msg); onChanged(); } catch (e) { toast.error(parseError(e).message); } finally { setBusy(false); setComplete(false); }
  }
  return (
    <article className={`card space-y-3 p-4 ${overdue ? "border-rose-300" : ""} ${detail ? "" : "cursor-pointer hover:border-brand-300"}`} {...(detail ? {} : openOnClick(() => nav(`/employee/deliveries/${d.id}`)))}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-base font-semibold">{fmtDate(d.delivery_date)} - {fmtTime(d.delivery_time)}{overdue && <span className="ml-2 rounded bg-rose-100 px-1.5 text-rose-700">{t("Overdue")}</span>}</p>
        <StatusBadge status={d.delivery_status} />
      </div>
      <div>
        <p className="text-xl font-bold text-slate-900">{d.customer.name}</p>
        <p className="mt-1 text-lg leading-snug text-slate-800">{[a.house_no, a.building, a.colony].filter(Boolean).join(", ") || fmtAddress(d.address_text)}</p>
        {(a.floor || a.landmark) && <p className="text-base text-slate-600">{a.floor && (a.floor === "Ground" ? t("Ground floor") : t("Floor {f}", { f: a.floor }))}{a.floor && a.landmark && " - "}{a.landmark && t("Near {place}", { place: a.landmark })}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-lg bg-aqua-100 px-3 py-1.5 text-xl font-extrabold text-aqua-800">{t("{n} cans", { n: d.total_cans })}</span>
        <Items items={d.items} />
      </div>
      {d.instructions && <p className="rounded-lg bg-amber-50 px-3 py-2 text-base text-amber-900">{t("Note")}: {d.instructions}</p>}
      {paid ? (
        <p className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-base font-semibold text-emerald-800"><Check size={18} /> {t("Paid - do not take money")}</p>
      ) : (
        <div className="rounded-lg bg-slate-50 px-3 py-2">
          <p className="flex flex-wrap items-center gap-2 text-base">{t("Money to collect")} <b className="text-lg">{inr(d.total_amount)}</b> <StatusBadge status={d.payment_status} /></p>
          {d.payment_mode === "UPI_ON_DELIVERY" && <p className="mt-1 text-base font-semibold text-brand-800">{t("Customer pays by UPI at the door")}</p>}
          {d.payment_mode === "CASH_ON_DELIVERY" && <p className="mt-1 text-base font-semibold text-brand-800">{t("Take cash from the customer")}</p>}
          {open && <p className="mt-1 text-sm text-slate-600">{t("Ask the owner before taking money.")}</p>}
        </div>
      )}
      {/* big one-tap buttons - the delivery person is usually on a bike with one hand free */}
      <div className="grid grid-cols-2 gap-2">
        <a className="btn-secondary btn-lg" href={telLink(d.customer.mobile)} aria-label={t("Call {name}", { name: d.customer.name })}><Phone size={20} /> {t("Call")}</a>
        <a className="btn-secondary btn-lg" href={d.maps_link} target="_blank" rel="noreferrer"><MapPin size={20} /> {t("Navigate")}</a>
      </div>
      {d.delivery_status === "ASSIGNED" && (
        <div className="grid grid-cols-2 gap-2"><button className="btn-primary btn-lg" disabled={busy} onClick={() => act("accept", t("You took this delivery"))}><Check size={20} /> {t("Accept")}</button><button className="btn-secondary btn-lg text-rose-700" disabled={busy} onClick={() => setReject(true)}><X size={20} /> {t("Reject")}</button></div>
      )}
      {d.delivery_status === "ACCEPTED" && (
        <div className="grid grid-cols-2 gap-2"><button className="btn-primary btn-lg" disabled={busy} onClick={() => setComplete(true)}><Check size={20} /> {t("Mark delivered")}</button><button className="btn-secondary btn-lg text-rose-700" disabled={busy} onClick={() => setReject(true)}><X size={20} /> {t("Reject")}</button></div>
      )}
      {d.delivery_status === "DELIVERED" && <p className="text-base font-semibold text-emerald-700">{t("Delivered at {when}", { when: fmtDateTime(d.delivered_at) })}</p>}
      {detail && d.accepted_at && <p className="text-sm text-slate-500">{t("You took it at {when}", { when: fmtDateTime(d.accepted_at) })}</p>}
      <div className="flex justify-end"><Link to={`/employee/deliveries/${d.id}`} className="tap px-1 text-sm text-slate-500">{d.display_ref}</Link></div>
      <ReasonDialog open={reject} onClose={() => setReject(false)} title={t("Cannot deliver?")} confirmLabel="Reject delivery" danger label="Reason (required)" onSubmit={async (reason) => { await post(`/employee/deliveries/${d.id}/reject`, { reason }); toast.success("Sent. The owner will give it to someone else."); if (detail) nav("/employee/deliveries", { replace: true }); else onChanged(); }}>
        <p className="text-base text-slate-700">{t("Write why you cannot go. The owner will give this delivery to someone else.")}</p>
      </ReasonDialog>
      <Modal open={complete} onClose={() => setComplete(false)} title="Delivered?">
        <p className="mb-4 text-lg">{t("Did you give {n} cans to {name}?", { n: d.total_cans, name: d.customer.name })}</p>
        <div className="grid grid-cols-2 gap-2"><button className="btn-secondary btn-lg" onClick={() => setComplete(false)}>{t("Not yet")}</button><button className="btn-primary btn-lg" disabled={busy} onClick={() => act("complete", t("Marked as delivered"))}>{t("Yes, delivered")}</button></div>
      </Modal>
    </article>
  );
}

export function EmployeeDashboard() {
  const { t } = useT();
  const { user } = useAuth();
  const dash = useFetch<any>(() => get("/employee/dashboard"), []);
  const list = useFetch<any[]>(() => get("/employee/deliveries", { date: todayIST() }), []);
  const reload = () => { dash.reload(); list.reload(); };
  if (dash.loading && !dash.data) return <Spinner />;
  if (dash.error || !dash.data) return <ErrorBox message={dash.error || "Unable to load"} onRetry={dash.reload} />;
  const d = dash.data;
  const first = user?.name?.split(" ")[0];
  return (
    <div className="space-y-5">
      <PageHeader title={first ? t("Hello, {name}", { name: first }) : t("Hello")} subtitle={t("Today - {date}", { date: fmtDate(d.today) })} />
      <div className="grid grid-cols-2 gap-3">
        <StatCard label="Still to deliver" value={d.pending_today} tone="amber" hint={t("{n} cans", { n: d.pending_cans_today })} to="/employee/deliveries" />
        <StatCard label="Delivered today" value={d.completed_today} tone="emerald" to={`/employee/completed?on=${d.today}`} />
        <StatCard label="Total today" value={d.assigned_today} to="/employee/reports" />
        <StatCard label="Cans today" value={d.total_cans_today} tone="aqua" to="/employee/deliveries" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <StatCard label="Order value delivered today" value={inr(d.delivered_amount_today || 0)} tone="emerald" to="/employee/reports" />
        <StatCard label="Order value still to deliver today" value={inr(d.pending_amount_today || 0)} tone="amber" to="/employee/reports" />
      </div>
      {d.awaiting_acceptance > 0 && <p className="rounded-xl bg-sky-50 p-3 text-base font-semibold text-sky-900">{t("{n} new delivery(ies). Press Accept or Reject.", { n: d.awaiting_acceptance })}</p>}
      {d.overdue > 0 && <Link to="/employee/deliveries" className="block rounded-xl bg-rose-50 p-3 text-base font-semibold text-rose-800">{t("{n} old delivery(ies) not done yet - tap to see", { n: d.overdue })}</Link>}
      <section>
        <div className="mb-2 flex items-center justify-between"><h2 className="text-lg font-bold">{t("Today's deliveries")}</h2><Link to="/employee/deliveries" className="tap px-2 text-base font-semibold text-brand-700">{t("See all")}</Link></div>
        {list.loading && !list.data ? <Spinner /> : !list.data?.length ? <div className="card"><EmptyState title="No work left for today" hint="New deliveries will show here." /></div> : <div className="space-y-3">{list.data.map((x) => <DeliveryCard key={x.id} d={x} onChanged={reload} />)}</div>}
      </section>
    </div>
  );
}

export function MyDeliveries() {
  const { t } = useT();
  const [date, setDate] = useState("");
  const [page, setPage] = useState(1);
  const { data, meta, loading, error, reload } = useFetch<any[]>(() => get("/employee/deliveries", { date, page }), [date, page]);
  return (
    <div className="space-y-4">
      <PageHeader title="My deliveries" subtitle="Deliveries you still have to do." />
      <div className="card flex items-end gap-3 p-3"><label className="flex-1"><span className="label">{t("Date")}</span><input type="date" className="input" value={date} onChange={(e) => { setDate(e.target.value); setPage(1); }} /></label>{date && <button className="btn-secondary" onClick={() => { setDate(""); setPage(1); }}>{t("All days")}</button>}</div>
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner /> : !data?.length ? <div className="card"><EmptyState title="No deliveries left" /></div> : <div className="space-y-3">{data.map((d) => <DeliveryCard key={d.id} d={d} onChanged={reload} />)}</div>}
      {meta && <p className="text-sm text-slate-500">{t("{n} left", { n: meta.total })}</p>}
      {meta && meta.pages > 1 && <Pagination meta={meta} onPage={setPage} />}
    </div>
  );
}

export function EmployeeDeliveryDetails() {
  const { t } = useT();
  const { id } = useParams();
  const nav = useNavigate();
  const { data, loading, error, reload } = useFetch<any>(() => get(`/employee/deliveries/${id}`), [id]);
  if (loading && !data) return <Spinner />;
  if (error || !data) return <ErrorBox message={error || "Delivery not found"} />;
  return (
    <div className="space-y-4">
      <button className="btn-secondary" onClick={() => nav(-1)}>{t("Back")}</button>
      <DeliveryCard d={data} detail onChanged={reload} />
      <div className="card p-4"><KeyValue items={[["Customer", data.customer.name], ["Mobile", data.customer.mobile], ["Floor", data.address.floor], ["Colony", data.address.colony], ["Landmark", data.address.landmark || "-"], ["Type", t(statusLabel(data.type === "SUBSCRIPTION" ? "SUBSCRIPTION" : "ONE_TIME"))], ["Given to you", fmtDateTime(data.assigned_at)]]} /></div>
    </div>
  );
}

export function CompletedDeliveries() {
  const { t } = useT();
  const { products } = useConfig();
  const [params] = useSearchParams();
  const on = params.get("on") || "";
  const [f, setF] = useState({ date_from: on, date_to: on, customer: "", product_id: "" });
  const [page, setPage] = useState(1);
  const dq = useDebounced(f, 400);
  const { data, meta, loading, error, reload } = useFetch<any>(() => get("/employee/completed", { ...dq, page }), [JSON.stringify(dq), page]);
  const set = (k: string, v: string) => { setF((s) => ({ ...s, [k]: v })); setPage(1); };
  return (
    <div className="space-y-4">
      <PageHeader title="Finished deliveries" subtitle="Deliveries you have finished." actions={<Link className="btn-secondary btn-sm" to="/employee/rejected">{t("Ones I refused")}</Link>} />
      <FilterBar>
        <label><span className="label">{t("From date")}</span><input type="date" className="input" value={f.date_from} onChange={(e) => set("date_from", e.target.value)} /></label>
        <label><span className="label">{t("To date")}</span><input type="date" className="input" value={f.date_to} onChange={(e) => set("date_to", e.target.value)} /></label>
        <label><span className="label">{t("Customer name")}</span><input className="input" value={f.customer} onChange={(e) => set("customer", e.target.value)} /></label>
        <label><span className="label">{t("Water type")}</span><select className="input" value={f.product_id} onChange={(e) => set("product_id", e.target.value)}><option value="">{t("All")}</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      </FilterBar>
      {data?.summary && (
        <div className="grid grid-cols-3 gap-2 sm:gap-3"><StatCard label="Deliveries" value={data.summary.total_deliveries} /><StatCard label="Cans" value={data.summary.total_cans} tone="aqua" /><StatCard label="Orders worth" value={inr(data.summary.order_value)} tone="emerald" hint="Not your salary" /></div>
      )}
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner /> : !data?.deliveries.length ? <div className="card"><EmptyState title="Nothing delivered yet" /></div> : <div className="space-y-3">{data.deliveries.map((d: any) => <DeliveryCard key={d.id} d={d} onChanged={reload} />)}</div>}
      <Pagination meta={meta} onPage={setPage} />
    </div>
  );
}

export function RejectedAssignments() {
  const { t } = useT();
  const [page, setPage] = useState(1);
  const { data, meta, loading, error, reload } = useFetch<any[]>(() => get("/employee/rejected", { page }), [page]);
  return (
    <div className="space-y-4">
      <PageHeader title="Deliveries I refused" />
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner /> : !data?.length ? <div className="card"><EmptyState title="You have not refused any delivery" /></div> : (
        <div className="space-y-3">{data.map((r) => (
          <div key={r.id} className="card p-4 text-base">
            {r.delivery && <p className="font-bold">{r.delivery.customer_name}</p>}
            {r.delivery && <p>{fmtDate(r.delivery.delivery_date)} - {t("{n} cans", { n: r.delivery.total_cans })}</p>}
            <p className="mt-1 text-rose-700">{t("Reason")}: {r.reason}</p>
            <p className="text-sm text-slate-500">{t("Refused at {when}", { when: fmtDateTime(r.rejected_at) })} - {r.delivery?.display_ref}</p>
          </div>
        ))}</div>
      )}
      <Pagination meta={meta} onPage={setPage} />
    </div>
  );
}

const PERIODS = [
  { key: "today", label: "Today", days: 0 },
  { key: "week", label: "Last 7 days", days: 6 },
  { key: "month", label: "Last 30 days", days: 29 },
];

/** Money value of the orders on one day: what is delivered, what is still pending, and the list behind it. */
function DayMoney() {
  const { t } = useT();
  const today = todayIST();
  const [date, setDate] = useState(today);
  const { data, loading, error, reload } = useFetch<any>(() => get("/employee/amounts", { date }), [date]);
  return (
    <section className="card space-y-3 p-4 sm:p-5">
      <h2 className="font-semibold">{date === today ? t("Today's money") : t("Money on {date}", { date: fmtDate(date) })}</h2>
      <div className="grid grid-cols-[auto_1fr_auto] items-end gap-2">
        <button className="btn-secondary btn-lg" aria-label={t("Day before")} onClick={() => setDate(addDays(date, -1))}>&lt;</button>
        <Field label="Choose a day"><input type="date" className="input" value={date} max={addDays(today, 30)} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
        <button className="btn-secondary btn-lg" aria-label={t("Day after")} onClick={() => setDate(addDays(date, 1))}>&gt;</button>
      </div>
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner /> : data && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <StatCard label="Delivered" value={inr(data.delivered.amount)} tone="emerald" onClick={() => document.getElementById("day-list")?.scrollIntoView({ behavior: "smooth" })} hint={t("{n} deliveries, {c} cans", { n: data.delivered.count, c: data.delivered.cans })} />
            <StatCard label="Still to deliver" value={inr(data.pending.amount)} tone="amber" onClick={() => document.getElementById("day-list")?.scrollIntoView({ behavior: "smooth" })} hint={t("{n} deliveries, {c} cans", { n: data.pending.count, c: data.pending.cans })} />
          </div>
          {data.deliveries.length === 0 ? <p className="text-base text-slate-500">{t("No deliveries on this day.")}</p> : (
            <ul id="day-list" className="divide-y divide-slate-100">
              {data.deliveries.map((d: any) => (
                <li key={d.id}>
                  <Link to={`/employee/deliveries/${d.id}`} className="tap flex items-center justify-between gap-2 py-2">
                    <span className="min-w-0"><b className="block truncate text-base">{d.customer.name}</b><span className="text-sm text-slate-500">{fmtTime(d.delivery_time)} - {t("{n} cans", { n: d.total_cans })} - {inr(d.total_amount)}</span></span>
                    <StatusBadge status={d.delivery_status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <p className="text-sm text-slate-500">{t("Delivered so far: {n} deliveries, {amount}.", { n: data.total_so_far.count, amount: inr(data.total_so_far.amount) })} {t(data.note)}</p>
        </>
      )}
    </section>
  );
}

export function EmployeeReports() {
  const { t } = useT();
  const [period, setPeriod] = useState(PERIODS[0]);
  const today = todayIST();
  const range = { date_from: addDays(today, -period.days), date_to: today, per_page: 1 };
  const { data, loading, error, reload } = useFetch<any>(() => get("/employee/completed", range), [period.key, today]);
  const s = data?.summary;
  return (
    <div className="space-y-4">
      <PageHeader title="My work" subtitle="How much water you delivered." />
      <DayMoney />
      <div className="grid grid-cols-3 gap-2" role="group" aria-label={t("Choose days")}>
        {PERIODS.map((p) => <button key={p.key} className={p.key === period.key ? "btn-primary" : "btn-secondary"} aria-pressed={p.key === period.key} onClick={() => setPeriod(p)}>{t(p.label)}</button>)}
      </div>
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner /> : s && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <StatCard label="Deliveries done" value={s.total_deliveries} tone="emerald" to="/employee/completed" />
            <StatCard label="Cans delivered" value={s.total_cans} tone="aqua" to="/employee/completed" />
          </div>
          {s.by_product?.length > 0 && (
            <div className="card p-4">
              <h2 className="mb-2 font-semibold">{t("Cans by water type")}</h2>
              <ul className="divide-y divide-slate-100 text-base">{s.by_product.map((p: any) => <li key={p.product_id} className="flex justify-between py-2"><span>{p.name}</span><b>{t("{n} cans", { n: p.quantity })}</b></li>)}</ul>
            </div>
          )}
          <p className="text-sm text-slate-500">{t("Orders worth {amount}. This is not your salary.", { amount: inr(s.order_value) })}</p>
        </>
      )}
      <details className="card p-4">
        <summary className="tap cursor-pointer font-semibold text-slate-700">{t("Full report (table)")}</summary>
        <div className="mt-3"><ReportTable endpoint="/reports/employee/my-deliveries" csvName="my_deliveries" /></div>
      </details>
    </div>
  );
}

const pwSchema = z.object({ current_password: z.string().min(1, "Enter your current password"), new_password: z.string().min(4, "At least 4 characters"), confirm: z.string() }).refine((v) => v.new_password === v.confirm, { path: ["confirm"], message: "Passwords do not match" });

export function ChangePassword() {
  const { t } = useT();
  const toast = useToast();
  const { completeSession } = useAuth();
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<any>({ resolver: zodResolver(pwSchema) as any });
  async function save(v: any) {
    try {
      const r = await post("/auth/change-password", { current_password: v.current_password, new_password: v.new_password });
      if (r.data?.access_token) completeSession(r.data);
      toast.success("Password changed"); reset();
    } catch (e) { toast.error(parseError(e).message); }
  }
  return (
    <form className="card space-y-3 p-4 sm:p-5" noValidate onSubmit={handleSubmit(save)}>
      <h2 className="font-semibold">{t("Change password")}</h2>
      <Field label="Old password" error={errors.current_password?.message as string}><input type="password" autoComplete="current-password" className="input" {...register("current_password")} /></Field>
      <Field label="New password" hint="At least 4 letters or numbers. Do not tell anyone." error={errors.new_password?.message as string}><input type="password" autoComplete="new-password" className="input" {...register("new_password")} /></Field>
      <Field label="New password again" error={errors.confirm?.message as string}><input type="password" autoComplete="new-password" className="input" {...register("confirm")} /></Field>
      <button className="btn-primary" disabled={isSubmitting}>{t("Change password")}</button>
    </form>
  );
}

export function EmployeeProfile() {
  const { t } = useT();
  const { data, loading, error } = useFetch<any>(() => get("/employee/profile"), []);
  if (loading) return <Spinner />;
  if (error || !data) return <ErrorBox message={error || "Unable to load"} />;
  return (
    <div className="space-y-4">
      <PageHeader title="My details" />
      <div className="card p-4 sm:p-5"><KeyValue items={[["Name", data.full_name], ["Login ID", data.employee_code], ["Vehicle", data.vehicle ? `${t(data.vehicle)}${data.capacity ? ` - ${t("{n} cans", { n: data.capacity })}` : ""}` : "-"], ["Duty time", data.duty_start && data.duty_end ? `${fmtTime(data.duty_start)} - ${fmtTime(data.duty_end)}` : "-"], ["Contact number", data.contact_number || "-"], ["Status", <StatusBadge key="s" status={data.employment_status} />], ["Working since", data.joining_date ? fmtDate(data.joining_date) : "-"], ["Address", data.address || "-"]]} /></div>
      <ChangePassword />
    </div>
  );
}
