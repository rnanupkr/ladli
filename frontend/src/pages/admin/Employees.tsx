import { zodResolver } from "@hookform/resolvers/zod";
import { Camera, KeyRound, Lock, Pencil, Unlock, UserPlus } from "lucide-react";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { PhoneInput } from "../../components/PhoneInput";
import { useToast } from "../../components/Toast";
import { EmptyState, ErrorBox, Field, KeyValue, Modal, openOnClick, PageHeader, Spinner, StatCard, StatusBadge } from "../../components/ui";
import { useDebounced, useFetch } from "../../hooks/useFetch";
import { useT } from "../../i18n";
import { get, http, parseError, post, put } from "../../services/api";
import { fmtDate, fmtDateTime, fmtMonth, fmtTime, inr, spanParts } from "../../utils/format";
import { employeeSchema, mobileSchema, VEHICLES } from "../../utils/schemas";
import { DeliveryDetail } from "./DeliveryQueue";
import { ActionsTh, FilterBar } from "./shared";
import { Avatar, StaffTabs } from "./staff/shared";

const editSchema = employeeSchema.omit({ password: true, employee_code: true }).extend({ employment_status: z.enum(["ACTIVE", "ON_LEAVE", "INACTIVE"]) });
const createSchema = employeeSchema.extend({ employment_status: z.enum(["ACTIVE", "ON_LEAVE", "INACTIVE"]) });

const dutyText = (e: any) => (e.duty_start && e.duty_end ? `${fmtTime(e.duty_start)} - ${fmtTime(e.duty_end)}` : "-");

function StatusOptions() {
  const { t } = useT();
  return <><option value="ACTIVE">{t("Active")}</option><option value="ON_LEAVE">{t("On leave")}</option><option value="INACTIVE">{t("Inactive")}</option></>;
}

function EmployeeForm({ emp, open, onClose, onDone }: { emp?: any; open: boolean; onClose: () => void; onDone: () => void }) {
  return <Modal open={open} onClose={onClose} title={emp ? "Change details" : "Add delivery person"}>{emp ? <EditLoader emp={emp} onClose={onClose} onDone={onDone} /> : <EmployeeFormBody onClose={onClose} onDone={onDone} />}</Modal>;
}

// The salary is not in the staff list on purpose; the form asks the private (admin only) card for it.
function EditLoader({ emp, onClose, onDone }: { emp: any; onClose: () => void; onDone: () => void }) {
  const { data, error } = useFetch<any>(() => get(`/admin/hr/employees/${emp.id}`), [emp.id]);
  if (error) return <ErrorBox message={error} />;
  if (!data) return <Spinner />;
  // contact_number from the list falls back to the owner's number; the card has the person's own (maybe empty) one.
  return <EmployeeFormBody emp={{ ...emp, contact_number: data.contact_number, mobile: data.mobile, monthly_salary: data.monthly_salary, leaving_date: data.leaving_date, photo_file_id: data.photo_file_id }} onClose={onClose} onDone={onDone} />;
}

// Mounted only while the dialog is open, so defaults are applied once and never wipe typed input.
function EmployeeFormBody({ emp, onClose, onDone }: { emp?: any; onClose: () => void; onDone: () => void }) {
  const { t } = useT();
  const toast = useToast();
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<any>({
    resolver: zodResolver(emp ? editSchema : createSchema) as any,
    defaultValues: emp
      ? { full_name: emp.full_name, contact_number: emp.contact_number || "", mobile: emp.mobile || "", duty_start: emp.duty_start || "", duty_end: emp.duty_end || "", vehicle: emp.vehicle || "", capacity: emp.capacity ? String(emp.capacity) : "", address: emp.address || "", joining_date: emp.joining_date || "", monthly_salary: emp.monthly_salary != null ? String(emp.monthly_salary) : "", leaving_date: emp.leaving_date || "", employment_status: emp.employment_status }
      : { full_name: "", employee_code: "", password: "", contact_number: "", mobile: "", duty_start: "", duty_end: "", vehicle: "Auto", capacity: "35", address: "", joining_date: "", monthly_salary: "", leaving_date: "", employment_status: "ACTIVE" },
  });
  const [photo, setPhoto] = useState<File | null>(null);
  async function submit(v: any) {
    const body = { ...v, address: v.address || null, joining_date: v.joining_date || null, contact_number: v.contact_number || null, mobile: v.mobile || null,
      duty_start: v.duty_start || null, duty_end: v.duty_end || null, vehicle: v.vehicle || null, capacity: v.capacity ? Number(v.capacity) : null,
      monthly_salary: v.monthly_salary === "" || v.monthly_salary == null ? null : Number(v.monthly_salary), leaving_date: v.leaving_date || null };
    try {
      const saved = emp ? await put(`/admin/employees/${emp.id}`, body) : await post("/admin/employees", body);
      if (photo) {
        const fd = new FormData(); fd.append("file", photo);
        try { await http.post(`/admin/employees/${saved.data.id}/photo`, fd); } catch (e) { toast.error(parseError(e).message); }
      }
      toast.success(emp ? "Details saved" : "Delivery person added"); onDone(); onClose();
    } catch (e) { toast.error(parseError(e).message); }
  }
  const err = (k: string) => errors[k]?.message as string | undefined;
  return (
    <form className="space-y-3" onSubmit={handleSubmit(submit)} noValidate>
      <Field label="Full name" required error={err("full_name")}><input className="input" {...register("full_name")} /></Field>
      {!emp && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Login ID" required error={err("employee_code")} hint="Small letters, like raju"><input className="input lowercase" autoCapitalize="none" autoCorrect="off" data-raw {...register("employee_code")} /></Field>
          <Field label="Password" required error={err("password")} hint="At least 4. They can change it later."><input type="password" autoComplete="new-password" className="input" {...register("password")} /></Field>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Vehicle" error={err("vehicle")}><select className="input" {...register("vehicle")}><option value="">{t("Not set")}</option>{VEHICLES.map((v) => <option key={v} value={v}>{t(v)}</option>)}</select></Field>
        <Field label="Can carry (cans)" error={err("capacity")} hint="Auto 35, Scooty 4"><input inputMode="numeric" className="input" {...register("capacity")} /></Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Duty starts" error={err("duty_start")}><input type="time" className="input" {...register("duty_start")} /></Field>
        <Field label="Duty ends" error={err("duty_end")}><input type="time" className="input" {...register("duty_end")} /></Field>
      </div>
      <Field label="Contact number shown to customers" error={err("contact_number")} hint="Leave empty to show the owner's number. The person's own number stays hidden."><PhoneInput {...register("contact_number")} /></Field>
      <Field label="Person's own mobile (only you see this)" error={err("mobile")}><PhoneInput {...register("mobile")} /></Field>
      <Field label="Address" error={err("address")}><input className="input" {...register("address")} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Joining date"><input type="date" className="input" {...register("joining_date")} /></Field>
        <Field label="Status"><select className="input" {...register("employment_status")}><StatusOptions /></select></Field>
      </div>
      <div className="space-y-3 rounded-xl border border-brand-100 bg-brand-50/40 p-3">
        <p className="text-sm font-semibold text-brand-800">{t("Only you see this part. It is never shown when giving deliveries.")}</p>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Monthly salary (Rs)" error={err("monthly_salary")} hint="The full amount for a month"><input inputMode="decimal" className="input" {...register("monthly_salary")} /></Field>
          <Field label="Last working day" hint="Only when the person has left"><input type="date" className="input" {...register("leaving_date")} /></Field>
        </div>
        <Field label="Photo" hint="Optional. A photo of the face."><input type="file" accept="image/jpeg,image/png,image/webp" capture="user" className="input !p-2" onChange={(e) => setPhoto(e.target.files?.[0] || null)} /></Field>
      </div>
      <div className="flex justify-end gap-2 pt-2"><button type="button" className="btn-secondary" onClick={onClose}>{t("Cancel")}</button><button className="btn-primary" disabled={isSubmitting}>{emp ? t("Save") : t("Add person")}</button></div>
    </form>
  );
}

function ResetPassword({ emp, onClose }: { emp: any | null; onClose: () => void }) {
  const { t } = useT();
  const toast = useToast();
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<any>({ resolver: zodResolver(z.object({ new_password: z.string().min(4, "At least 4 characters") })) as any });
  useEffect(() => { if (!emp) reset({ new_password: "" }); }, [emp, reset]);
  return (
    <Modal open={!!emp} onClose={onClose} title={t("New password - {name}", { name: emp?.full_name || "" })}>
      <form className="space-y-4" noValidate onSubmit={handleSubmit(async (v: any) => { try { await post(`/admin/employees/${emp.id}/reset-password`, v); toast.success("New password set. They must log in again."); onClose(); } catch (e) { toast.error(parseError(e).message); } })}>
        <Field label="New password" required error={errors.new_password?.message as string} hint="At least 4 letters or numbers. Tell it to the person."><input type="password" autoComplete="new-password" className="input" {...register("new_password")} /></Field>
        <div className="flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={onClose}>{t("Cancel")}</button><button className="btn-primary" disabled={isSubmitting}><KeyRound size={16} /> {t("Set new password")}</button></div>
      </form>
    </Modal>
  );
}

const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "center" });

function hours(h?: number | null) {
  if (h == null) return "-";
  const whole = Math.floor(h), min = Math.round((h - whole) * 60);
  return `${whole}:${String(min).padStart(2, "0")}`;
}

/** Salary, hours, days with us and this month's attendance.  Only here, only for the admin. */
function PrivateCard({ c }: { c: any }) {
  const { t } = useT();
  const span = spanParts(c.days_with_us || 0);
  const m = c.this_month;
  const last = c.payments?.[0];
  return (
    <section className="rounded-2xl border border-brand-100 bg-brand-50/40 p-3">
      <div className="mb-3 flex items-center gap-3">
        <Avatar fileId={c.photo_file_id} name={c.full_name} size={64} />
        <div><p className="text-lg font-bold" data-raw>{c.full_name}</p>
          <p className="text-sm text-slate-600">{c.days_with_us != null ? t("With us: {years} year(s) {months} month(s) {days} day(s)", span) : ""}{c.days_with_us != null ? ` (${t("{n} day(s)", { n: c.days_with_us })})` : ""}</p></div>
      </div>
      <KeyValue items={[
        ["Monthly salary", c.monthly_salary != null ? inr(c.monthly_salary) : t("Not written")],
        ["Working hours", c.duty_start && c.duty_end ? `${fmtTime(c.duty_start)} - ${fmtTime(c.duty_end)} (${t("{h} hours", { h: hours(c.duty_hours) })})` : "-"],
        ["This month", `${fmtMonth(m.month)}: ${t("{n} full", { n: m.present })}, ${t("{n} half", { n: m.half_days })}, ${t("{n} absent", { n: m.absent })}`],
        ["Last salary paid", last ? `${fmtMonth(last.month)}: ${inr(last.amount)} (${fmtDate(last.paid_on)})` : "-"],
        ["Last working day", c.leaving_date ? fmtDate(c.leaving_date) : "-"],
      ]} />
    </section>
  );
}

function EmployeeDetail({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { t } = useT();
  const { data, loading, reload } = useFetch<any>(() => (id ? get(`/admin/employees/${id}`) : Promise.resolve({ data: null })), [id]);
  const [delivery, setDelivery] = useState<string | null>(null);
  const card = useFetch<any>(() => (id ? get(`/admin/hr/employees/${id}`) : Promise.resolve({ data: null })), [id]);
  const row = "cursor-pointer rounded-lg px-3 py-1.5 hover:brightness-95";
  return (
    <Modal open={!!id} onClose={onClose} title={data ? data.employee.full_name : "Delivery person"} wide>
      {loading || !data ? <Spinner /> : (
        <div className="space-y-4">
          {card.data && <PrivateCard c={card.data} />}
          <KeyValue items={[["Login ID", data.employee.employee_code], ["Vehicle", data.employee.vehicle ? `${data.employee.vehicle}${data.employee.capacity ? ` - ${data.employee.capacity}` : ""}` : "-"], ["Duty time", dutyText(data.employee)], ["Contact shown", data.employee.contact_number || "-"], ["Own mobile", data.employee.mobile || "-"], ["Status", <StatusBadge key="s" status={data.employee.employment_status} />], ["Joined", data.employee.joining_date ? fmtDate(data.employee.joining_date) : "-"], ["Address", data.employee.address || "-"]]} />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <StatCard label="Deliveries in hand" value={data.open_assignments} tone="amber" onClick={() => jump("emp-hand")} />
            <StatCard label="Cans today" value={data.workload_today.total_cans} tone="aqua" onClick={() => jump("emp-hand")} />
            <StatCard label="Delivered (all time)" value={data.completed.total_deliveries} tone="emerald" onClick={() => jump("emp-done")} />
            <StatCard label="Sent back" value={data.rejections.length} tone="rose" onClick={() => jump("emp-back")} />
          </div>
          <div id="emp-hand"><h3 className="mb-1 text-sm font-semibold">{t("Deliveries in hand")}</h3>
            {data.open_deliveries.length === 0 ? <p className="text-sm text-slate-500">{t("None.")}</p> : <ul className="space-y-1 text-sm">{data.open_deliveries.map((d: any) => <li key={d.id} className={`${row} flex items-center justify-between gap-2 bg-amber-50`} {...openOnClick(() => setDelivery(d.id))}><span>{d.customer.name} - {fmtDate(d.delivery_date)} {fmtTime(d.delivery_time)} - {t("{n} cans", { n: d.total_cans })} - {inr(d.total_amount)} <span className="text-slate-400">({d.display_ref})</span></span><StatusBadge status={d.delivery_status} /></li>)}</ul>}</div>
          <div id="emp-done"><h3 className="mb-1 text-sm font-semibold">{t("Recently delivered")}</h3>
            {data.recent_completed.length === 0 ? <p className="text-sm text-slate-500">{t("None yet.")}</p> : <ul className="space-y-1 text-sm">{data.recent_completed.map((d: any) => <li key={d.id} className={`${row} bg-slate-50`} {...openOnClick(() => setDelivery(d.id))}>{d.customer.name} - {t("{n} cans", { n: d.total_cans })} - {inr(d.total_amount)} <span className="text-slate-400">({fmtDateTime(d.delivered_at)}, {d.display_ref})</span></li>)}</ul>}</div>
          <div id="emp-back"><h3 className="mb-1 text-sm font-semibold">{t("Sent back")}</h3>
            {data.rejections.length === 0 ? <p className="text-sm text-slate-500">{t("None.")}</p> : <ul className="space-y-1 text-sm">{data.rejections.map((a: any) => <li key={a.id} className={`${row} bg-rose-50`} {...openOnClick(() => a.delivery_id && setDelivery(a.delivery_id))}>{fmtDateTime(a.rejected_at)}: {a.rejection_reason}</li>)}</ul>}</div>
          <DeliveryDetail id={delivery} onClose={() => setDelivery(null)} onChanged={reload} />
        </div>
      )}
    </Modal>
  );
}

export default function Employees() {
  const { t } = useT();
  const [q, setQ] = useState(""); const [status, setStatus] = useState("");
  const dq = useDebounced({ q, status }, 350);
  const { data, loading, error, reload } = useFetch<any[]>(() => get("/admin/employees", { ...dq, per_page: 200 }), [JSON.stringify(dq)]);
  const [form, setForm] = useState<{ open: boolean; emp?: any }>({ open: false });
  const [reset, setReset] = useState<any | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const toast = useToast();
  async function toggle(e: any) {
    if (e.active && !window.confirm(t("Stop {name} from logging in?", { name: e.full_name }))) return;
    try { await post(`/admin/employees/${e.id}/${e.active ? "deactivate" : "activate"}`, {}); toast.success(e.active ? "Login stopped" : "Login allowed"); reload(); } catch (er) { toast.error(parseError(er).message); }
  }
  return (
    <div>
      <StaffTabs />
      <PageHeader title="Delivery staff" subtitle="People who deliver water. Add them or change their details here." actions={<button className="btn-primary btn-sm" onClick={() => setForm({ open: true })}><UserPlus size={14} /> {t("Add person")}</button>} />
      <FilterBar>
        <label><span className="label">{t("Search")}</span><input className="input" placeholder={t("Name or login ID")} value={q} onChange={(e) => setQ(e.target.value)} /></label>
        <label><span className="label">{t("Status")}</span><select className="input" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">{t("All")}</option><StatusOptions /></select></label>
      </FilterBar>
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner /> : !data?.length ? <div className="card"><EmptyState title="No delivery staff yet" hint="Add the people who deliver water." /></div> : (
        <div className="card overflow-x-auto">
          <table className="stack w-full min-w-[900px]"><thead><tr><th className="th">{t("Name")}</th><th className="th">{t("Vehicle")}</th><th className="th">{t("Duty time")}</th><th className="th">{t("With us")}</th><th className="th">{t("Status")}</th><th className="th text-center">{t("In hand")}</th><th className="th">{t("Can log in?")}</th><th className="th">{t("Login ID")}</th><ActionsTh /></tr></thead>
            <tbody className="divide-y divide-slate-50">{data.map((e) => (
              <tr key={e.id} className="cursor-pointer hover:bg-slate-50" {...openOnClick(() => setDetail(e.id))}>
                <td className="td"><button className="text-left font-semibold text-brand-700 hover:underline" onClick={() => setDetail(e.id)}>{e.full_name}</button></td><td className="td">{e.vehicle ? `${t(e.vehicle)}${e.capacity ? ` · ${e.capacity}` : ""}` : "-"}</td><td className="td whitespace-nowrap">{dutyText(e)}</td><td className="td whitespace-nowrap">{e.days_with_us != null ? t("{n} day(s)", { n: e.days_with_us }) : "-"}</td>
                <td className="td"><StatusBadge status={e.employment_status} /></td><td className="td text-center"><button className={`min-w-[2.5rem] rounded-lg px-2 py-1 font-bold underline ${e.open_assignments ? "bg-amber-100 text-amber-800" : "text-slate-500"}`} onClick={() => setDetail(e.id)} aria-label={t("Deliveries in hand")}>{e.open_assignments}</button></td><td className="td">{e.active ? <span className="text-emerald-700">{t("Yes")}</span> : <span className="text-rose-600">{t("No")}</span>}</td>
                <td className="td text-xs text-slate-500">{e.employee_code}</td>
                <td className="td whitespace-nowrap">
                  <button className="btn-secondary btn-sm" onClick={() => setForm({ open: true, emp: e })}><Pencil size={14} /> {t("Edit")}</button>
                  <button className="btn-ghost btn-sm" onClick={() => setReset(e)}><KeyRound size={14} /> {t("New password")}</button>
                  <button className={`btn-ghost btn-sm ${e.active ? "text-rose-700" : "text-emerald-700"}`} onClick={() => toggle(e)}>{e.active ? <><Lock size={14} /> {t("Stop login")}</> : <><Unlock size={14} /> {t("Allow login")}</>}</button>
                </td>
              </tr>))}</tbody></table>
        </div>
      )}
      <EmployeeForm open={form.open} emp={form.emp} onClose={() => setForm({ open: false })} onDone={reload} />
      <ResetPassword emp={reset} onClose={() => setReset(null)} />
      <EmployeeDetail id={detail} onClose={() => setDetail(null)} />
    </div>
  );
}
export { mobileSchema };
