import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { useToast } from "../../components/Toast";
import { EmptyState, ErrorBox, Field, PageHeader, Pagination, Spinner } from "../../components/ui";
import { useConfig } from "../../context/ConfigContext";
import { useDebounced, useFetch } from "../../hooks/useFetch";
import { get, parseError, put } from "../../services/api";
import { fmtDateTime } from "../../utils/format";
import { upiSchema } from "../../utils/schemas";
import { FilterBar, Section } from "./shared";

const schema = z.object({
  business_name: z.string().trim().min(2, "Business name is required").max(100),
  business_address: z.string().max(300).optional(),
  contact_number: z.string().max(20).optional(),
  whatsapp_number: z.string().max(20).optional(),
  upi_id: z.union([z.literal(""), upiSchema]),
  upi_payee_name: z.string().max(80).optional(),
  payment_instructions: z.string().max(600).optional(),
  lead_time_minutes: z.coerce.number().int().min(0, "Cannot be negative").max(10080),
  booking_horizon_days: z.coerce.number().int().min(1, "At least 1 day").max(365),
  max_quantity_per_item: z.coerce.number().int().min(1).max(1000),
  customer_cancel_cutoff_minutes: z.coerce.number().int().min(0).max(10080),
  allow_customer_cancel_pending: z.boolean(),
  subscription_cancel_effective: z.enum(["IMMEDIATE", "NEXT_DAY"]),
});

export function SettingsPage() {
  const toast = useToast();
  const cfg = useConfig();
  const { data, loading, error, reload } = useFetch<any>(() => get("/admin/settings"), []);
  const { register, handleSubmit, reset, formState: { errors, isSubmitting, isDirty } } = useForm<any>({ resolver: zodResolver(schema) as any });
  useEffect(() => { if (data) reset(data); }, [data, reset]);
  if (loading && !data) return <Spinner />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  const err = (k: string) => errors[k]?.message as string | undefined;
  async function submit(v: any) {
    const body = Object.fromEntries(Object.entries(v).filter(([k]) => Object.keys(schema.shape).includes(k)));
    try { await put("/admin/settings", body); toast.success("Settings saved"); cfg.reload(); reload(); } catch (e) { toast.error(parseError(e).message); }
  }
  return (
    <div className="max-w-3xl">
      <PageHeader title="Settings" subtitle="Business details, payment and scheduling rules." />
      <form className="space-y-5" onSubmit={handleSubmit(submit)} noValidate>
        <section className="card space-y-3 p-4 sm:p-5">
          <h2 className="font-semibold">Business</h2>
          <Field label="Business name" required error={err("business_name")}><input className="input" {...register("business_name")} /></Field>
          <Field label="Address" error={err("business_address")}><input className="input" {...register("business_address")} /></Field>
          <div className="grid gap-3 sm:grid-cols-2"><Field label="Contact number" error={err("contact_number")}><input className="input" inputMode="tel" {...register("contact_number")} /></Field><Field label="WhatsApp number" hint="10-digit number customers should message" error={err("whatsapp_number")}><input className="input" inputMode="tel" {...register("whatsapp_number")} /></Field></div>
        </section>
        <section className="card space-y-3 p-4 sm:p-5">
          <h2 className="font-semibold">Payments (UPI)</h2>
          <div className="grid gap-3 sm:grid-cols-2"><Field label="UPI ID" hint="Customers pay to this ID; the QR is generated with the exact amount." error={err("upi_id")}><input className="input" placeholder="name@bank" {...register("upi_id")} /></Field><Field label="Payee name" error={err("upi_payee_name")}><input className="input" {...register("upi_payee_name")} /></Field></div>
          <Field label="Payment instructions shown to customers" error={err("payment_instructions")}><textarea className="input" rows={3} {...register("payment_instructions")} /></Field>
          <p className="text-xs text-slate-500">If no UPI ID is set, customers cannot see a payment QR and will be asked to contact you.</p>
        </section>
        <section className="card space-y-3 p-4 sm:p-5">
          <h2 className="font-semibold">Scheduling</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Default lead time (minutes)" hint="240 = 4 hours" error={err("lead_time_minutes")}><input className="input" inputMode="numeric" {...register("lead_time_minutes")} /></Field>
            <Field label="Booking horizon (days)" error={err("booking_horizon_days")}><input className="input" inputMode="numeric" {...register("booking_horizon_days")} /></Field>
            <Field label="Max cans per quality / order" error={err("max_quantity_per_item")}><input className="input" inputMode="numeric" {...register("max_quantity_per_item")} /></Field>
          </div>
          <p className="text-xs text-slate-500">Customers cannot book earlier than the lead time or later than the booking horizon. Administrators can override both for individual orders.</p>
        </section>
        <section className="card space-y-3 p-4 sm:p-5">
          <h2 className="font-semibold">Cancellations</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Customer cancellation cut-off (minutes before delivery)" error={err("customer_cancel_cutoff_minutes")}><input className="input" inputMode="numeric" {...register("customer_cancel_cutoff_minutes")} /></Field>
            <Field label="Subscription cancellation takes effect"><select className="input" {...register("subscription_cancel_effective")}><option value="NEXT_DAY">From the next day</option><option value="IMMEDIATE">Immediately</option></select></Field>
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" {...register("allow_customer_cancel_pending")} /> Customers may cancel orders that are still awaiting approval</label>
        </section>
        <div className="flex justify-end"><button className="btn-primary" disabled={isSubmitting || !isDirty}>Save settings</button></div>
      </form>
    </div>
  );
}

export function AuditLogs() {
  const [f, setF] = useState({ action: "", entity_type: "", actor: "" });
  const [page, setPage] = useState(1);
  const dq = useDebounced(f, 400);
  const { data, meta, loading, error, reload } = useFetch<any[]>(() => get("/admin/audit-logs", { ...dq, page }), [JSON.stringify(dq), page]);
  const set = (k: string, v: string) => { setF((s) => ({ ...s, [k]: v })); setPage(1); };
  return (
    <div>
      <PageHeader title="Audit log" subtitle="Who did what, and when. Sensitive actions only." />
      <FilterBar>
        <label><span className="label">Action</span><input className="input" placeholder="e.g. PAYMENT_VERIFIED" value={f.action} onChange={(e) => set("action", e.target.value.toUpperCase())} /></label>
        <label><span className="label">Entity</span><select className="input" value={f.entity_type} onChange={(e) => set("entity_type", e.target.value)}><option value="">All</option>{["order", "payment", "delivery", "subscription", "employee", "customer", "product", "settings", "user"].map((s) => <option key={s}>{s}</option>)}</select></label>
        <label><span className="label">Actor</span><input className="input" value={f.actor} onChange={(e) => set("actor", e.target.value)} /></label>
      </FilterBar>
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner /> : !data?.length ? <div className="card"><EmptyState title="No log entries" /></div> : (
        <Section title={`${meta?.total ?? data.length} entries`}>
          <div className="overflow-x-auto"><table className="stack w-full min-w-[800px]"><thead><tr><th className="th">When</th><th className="th">Actor</th><th className="th">Action</th><th className="th">Entity</th><th className="th">Details</th></tr></thead>
            <tbody className="divide-y divide-slate-50">{data.map((l) => (
              <tr key={l.id}><td className="td whitespace-nowrap">{fmtDateTime(l.created_at)}</td><td className="td"><div>{l.actor_name || "System"}<p className="text-xs text-slate-400">{l.actor_role}</p></div></td><td className="td font-mono text-xs">{l.action}</td><td className="td text-xs"><div>{l.entity_type} <span className="text-slate-400">{l.entity_id?.slice(-6)}</span></div></td>
                <td className="td max-w-[320px] truncate text-xs text-slate-600" title={JSON.stringify(l.details)}>{Object.entries(l.details || {}).map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : v}`).join(" | ")}</td></tr>))}</tbody></table></div>
        </Section>
      )}
      <Pagination meta={meta} onPage={setPage} />
    </div>
  );
}
