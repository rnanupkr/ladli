import { zodResolver } from "@hookform/resolvers/zod";
import { Ban, Clock, CreditCard, Save, Store } from "lucide-react";
import { ReactNode, useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { PhoneInput } from "../../components/PhoneInput";
import { useToast } from "../../components/Toast";
import { EmptyState, ErrorBox, Field, PageHeader, Pagination, Spinner } from "../../components/ui";
import { useConfig } from "../../context/ConfigContext";
import { useDebounced, useFetch } from "../../hooks/useFetch";
import { useT } from "../../i18n";
import { get, parseError, put } from "../../services/api";
import { fmtDateTime, titleCase } from "../../utils/format";
import { upiSchema } from "../../utils/schemas";
import { FilterBar, Section } from "./shared";

// The server keeps both times in minutes; the owner edits them in hours.
const schema = z.object({
  business_name: z.string().trim().min(2, "Write the business name").max(100),
  business_address: z.string().max(300).optional(),
  contact_number: z.string().max(20).optional(),
  whatsapp_number: z.string().max(20).optional(),
  upi_id: z.union([z.literal(""), upiSchema]),
  upi_payee_name: z.string().max(80).optional(),
  payment_instructions: z.string().max(600).optional(),
  lead_time_hours: z.coerce.number({ error: "Write a number" }).min(0, "Cannot be less than 0").max(168),
  booking_horizon_days: z.coerce.number({ error: "Write a number" }).int("Write a whole number").min(1, "At least 1 day").max(365),
  max_quantity_per_item: z.coerce.number({ error: "Write a number" }).int("Write a whole number").min(1).max(1000),
  cancel_cutoff_hours: z.coerce.number({ error: "Write a number" }).min(0, "Cannot be less than 0").max(168),
  allow_customer_cancel_pending: z.boolean(),
  subscription_cancel_effective: z.enum(["IMMEDIATE", "NEXT_DAY"]),
});
const toHours = (minutes: any) => Math.round((Number(minutes) || 0) / 6) / 10;

function SettingsGroup({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  const { t } = useT();
  return (
    <section className="card space-y-4 p-4 sm:p-5">
      <h2 className="flex items-center gap-2 text-lg font-bold"><span className="rounded-xl bg-brand-50 p-2 text-brand-700">{icon}</span>{t(title)}</h2>
      {children}
    </section>
  );
}

export function SettingsPage() {
  const { t } = useT();
  const toast = useToast();
  const cfg = useConfig();
  const { data, loading, error, reload } = useFetch<any>(() => get("/admin/settings"), []);
  const { register, handleSubmit, reset, formState: { errors, isSubmitting, isDirty } } = useForm<any>({ resolver: zodResolver(schema) as any });
  useEffect(() => {
    if (data) reset({ ...data, lead_time_hours: toHours(data.lead_time_minutes), cancel_cutoff_hours: toHours(data.customer_cancel_cutoff_minutes) });
  }, [data, reset]);
  if (loading && !data) return <Spinner />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  const err = (k: string) => errors[k]?.message as string | undefined;
  async function submit(v: any) {
    const { lead_time_hours, cancel_cutoff_hours, ...rest } = Object.fromEntries(Object.entries(v).filter(([k]) => Object.keys(schema.shape).includes(k))) as any;
    const body = { ...rest, lead_time_minutes: Math.round(lead_time_hours * 60), customer_cancel_cutoff_minutes: Math.round(cancel_cutoff_hours * 60) };
    try { await put("/admin/settings", body); toast.success("Settings saved"); cfg.reload(); reload(); } catch (e) { toast.error(parseError(e).message); }
  }
  return (
    <div className="max-w-3xl">
      <PageHeader title="Settings" subtitle="Your shop details, payment and delivery rules." />
      <form className="space-y-5 pb-4" onSubmit={handleSubmit(submit)} noValidate>
        <SettingsGroup icon={<Store size={20} />} title="Your business">
          <Field label="Business name" required error={err("business_name")} hint="Customers see this name."><input className="input" {...register("business_name")} /></Field>
          <Field label="Shop address" error={err("business_address")} hint="Shown to customers on the contact page."><input className="input" {...register("business_address")} /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Phone number for customers" error={err("contact_number")} hint="Customers call this number."><PhoneInput digits={13} {...register("contact_number")} /></Field>
            <Field label="WhatsApp number" error={err("whatsapp_number")} hint="10 digits. Customers send messages and payment photos here."><PhoneInput digits={13} {...register("whatsapp_number")} /></Field>
          </div>
        </SettingsGroup>
        <SettingsGroup icon={<CreditCard size={20} />} title="Getting paid (UPI)">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="UPI ID (for customer payments)" error={err("upi_id")} hint="Customers pay to this ID. The QR code has the exact amount."><input className="input" placeholder={t("Like name@bank")} {...register("upi_id")} /></Field>
            <Field label="Name shown when paying" error={err("upi_payee_name")} hint="Your name or shop name, as in the bank."><input className="input" {...register("upi_payee_name")} /></Field>
          </div>
          <Field label="Message for customers about paying" error={err("payment_instructions")} hint="Shown on the payment screen."><textarea className="input" rows={3} {...register("payment_instructions")} /></Field>
          <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{t("Without a UPI ID, customers will not see a QR code. They will be asked to contact you.")}</p>
        </SettingsGroup>
        <SettingsGroup icon={<Clock size={20} />} title="Delivery time rules">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Earliest delivery after ordering (hours)" error={err("lead_time_hours")} hint="Example: 4 means an order at 10 AM can come from 2 PM."><input className="input" inputMode="decimal" {...register("lead_time_hours")} /></Field>
            <Field label="How many days ahead customers can order" error={err("booking_horizon_days")} hint="Example: 30 = up to one month."><input className="input" inputMode="numeric" {...register("booking_horizon_days")} /></Field>
            <Field label="Most cans of one water type in one order" error={err("max_quantity_per_item")} hint="Stops mistakes like 500 cans."><input className="input" inputMode="numeric" {...register("max_quantity_per_item")} /></Field>
          </div>
          <p className="text-sm text-slate-500">{t("You can still choose any date and time for an order yourself.")}</p>
        </SettingsGroup>
        <SettingsGroup icon={<Ban size={20} />} title="Cancelling">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Customers can cancel until (hours before delivery)" error={err("cancel_cutoff_hours")} hint="Example: 2 means up to 2 hours before."><input className="input" inputMode="decimal" {...register("cancel_cutoff_hours")} /></Field>
            <Field label="When a customer stops daily water" hint="When the stop starts."><select className="input" {...register("subscription_cancel_effective")}><option value="NEXT_DAY">{t("From the next day")}</option><option value="IMMEDIATE">{t("Right away")}</option></select></Field>
          </div>
          <label className="flex min-h-[44px] items-center gap-3 text-base"><input type="checkbox" className="h-5 w-5 shrink-0" {...register("allow_customer_cancel_pending")} /> {t("Customers can cancel an order before you approve it")}</label>
        </SettingsGroup>
        <div className="flex justify-end"><button className="btn-primary btn-lg w-full sm:w-auto" disabled={isSubmitting || !isDirty}><Save size={18} /> {t("Save settings")}</button></div>
      </form>
    </div>
  );
}

/** Plain names for the change-history action codes (translated by t()). */
const ACTION_LABELS: Record<string, string> = {
  ORDER_CONFIRMED: "Order approved", ORDER_CONFIRMED_WITHOUT_PAYMENT: "Order approved without money", ORDER_REJECTED: "Order rejected",
  ORDER_CANCELLED: "Order cancelled", ORDER_SCHEDULE_CHANGED: "Order date / time changed", CANCELLATION_REJECTED: "Cancel request refused",
  PAYMENT_VERIFIED: "Money received", PAYMENT_REJECTED: "Money not received", PAYMENT_REFUNDED: "Money given back",
  DELIVERY_ASSIGNED: "Delivery given to staff", DELIVERY_CANCELLED: "Delivery cancelled", DELIVERY_COMPLETED: "Water delivered",
  DELIVERY_REJECTED_BY_EMPLOYEE: "Delivery sent back by staff", DELIVERY_CANCELLATION_APPROVED: "Skip request approved", DELIVERY_CANCELLATION_REJECTED: "Skip request refused",
  SUBSCRIPTION_APPROVED: "Daily water approved", SUBSCRIPTION_REJECTED: "Daily water rejected", SUBSCRIPTION_PAUSED: "Daily water paused",
  SUBSCRIPTION_RESUMED: "Daily water started again", SUBSCRIPTION_CANCELLED: "Daily water stopped", SUBSCRIPTION_UPDATED: "Daily water changed",
  SUBSCRIPTION_CANCELLATION_REJECTED: "Stop request refused",
  EMPLOYEE_CREATED: "Delivery person added", EMPLOYEE_UPDATED: "Delivery person changed", EMPLOYEE_ACTIVATED: "Staff login allowed",
  EMPLOYEE_DEACTIVATED: "Staff login stopped", EMPLOYEE_PASSWORD_RESET: "Staff password changed",
  CUSTOMER_ACTIVATED: "Customer account turned on", CUSTOMER_DEACTIVATED: "Customer account turned off",
  PRODUCT_CREATED: "Water type added", PRODUCT_UPDATED: "Water type or price changed", SETTINGS_UPDATED: "Settings changed",
  AREA_CREATED: "Area added", AREA_UPDATED: "Area or its prices changed",
  LOGIN_FAILED: "Wrong login try", PASSWORD_CHANGED: "Password changed",
  INSTANT_ORDER_CREATED: "Order taken by the owner", INSTANT_CUSTOMER_CREATED: "Regular customer saved", INSTANT_CUSTOMER_UPDATED: "Regular customer changed",
  EMPLOYEE_PHOTO_CHANGED: "Staff photo changed", SALARY_CHANGED: "Monthly salary changed", SALARY_PAID: "Salary marked as paid",
  SALARY_PAYMENT_REMOVED: "Salary payment removed", ATTENDANCE_PAST_CHANGED: "Past attendance changed",
  LEAVE_ADDED: "Leave written", LEAVE_CANCELLED: "Leave removed", HOLIDAY_ADDED: "Holiday added", HOLIDAY_REMOVED: "Holiday removed",
  HR_SETTINGS_UPDATED: "Weekly off or late grace changed",
};
const ENTITY_LABELS: Record<string, string> = {
  order: "Order", payment: "Payment", delivery: "Delivery", subscription: "Daily water", employee: "Delivery person",
  customer: "Customer", product: "Water type", settings: "Settings", user: "Login account", area: "Area",
  attendance: "Attendance", holiday: "Holiday", instant_customer: "Regular customer",
};
const ROLE_LABELS: Record<string, string> = { admin: "Administrator", employee: "Employee", customer: "Customer" };

export function AuditLogs() {
  const { t } = useT();
  const [f, setF] = useState({ action: "", entity_type: "", actor: "" });
  const [page, setPage] = useState(1);
  const dq = useDebounced(f, 400);
  const { data, meta, loading, error, reload } = useFetch<any[]>(() => get("/admin/audit-logs", { ...dq, page }), [JSON.stringify(dq), page]);
  const set = (k: string, v: string) => { setF((s) => ({ ...s, [k]: v })); setPage(1); };
  return (
    <div>
      <PageHeader title="Change history" subtitle="Who changed what, and when." />
      <FilterBar>
        <label><span className="label">{t("What was done")}</span><select className="input" value={f.action} onChange={(e) => set("action", e.target.value)}><option value="">{t("All")}</option>{Object.keys(ACTION_LABELS).map((a) => <option key={a} value={a}>{t(ACTION_LABELS[a])}</option>)}</select></label>
        <label><span className="label">{t("On what")}</span><select className="input" value={f.entity_type} onChange={(e) => set("entity_type", e.target.value)}><option value="">{t("All")}</option>{Object.keys(ENTITY_LABELS).map((s) => <option key={s} value={s}>{t(ENTITY_LABELS[s])}</option>)}</select></label>
        <label><span className="label">{t("Done by")}</span><input className="input" placeholder={t("Name")} value={f.actor} onChange={(e) => set("actor", e.target.value)} /></label>
      </FilterBar>
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner /> : !data?.length ? <div className="card"><EmptyState title="No changes found" /></div> : (
        <Section title={t("{n} changes", { n: meta?.total ?? data.length })}>
          <div className="overflow-x-auto"><table className="stack w-full min-w-[800px]"><thead><tr><th className="th">{t("What happened")}</th><th className="th">{t("When")}</th><th className="th">{t("Done by")}</th><th className="th">{t("On what")}</th><th className="th">{t("Details")}</th></tr></thead>
            <tbody className="divide-y divide-slate-50">{data.map((l) => (
              <tr key={l.id}>
                <td className="td font-semibold">{ACTION_LABELS[l.action] ? t(ACTION_LABELS[l.action]) : <span data-raw>{titleCase(l.action)}</span>}</td>
                <td className="td whitespace-nowrap">{fmtDateTime(l.created_at)}</td>
                <td className="td"><div>{l.actor_name || t("System")}{l.actor_role && <p className="text-xs text-slate-400">{t(ROLE_LABELS[l.actor_role] || l.actor_role)}</p>}</div></td>
                <td className="td text-xs"><div>{t(ENTITY_LABELS[l.entity_type] || l.entity_type)} <span className="text-slate-400" data-raw>{l.entity_id?.slice(-6)}</span></div></td>
                <td className="td max-w-[320px] truncate text-xs text-slate-400" data-raw title={JSON.stringify(l.details)}>{Object.entries(l.details || {}).map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : v}`).join(" | ")}</td>
              </tr>))}</tbody></table></div>
        </Section>
      )}
      <Pagination meta={meta} onPage={setPage} />
    </div>
  );
}
