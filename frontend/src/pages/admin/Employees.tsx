import { zodResolver } from "@hookform/resolvers/zod";
import { Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { useToast } from "../../components/Toast";
import { EmptyState, ErrorBox, Field, KeyValue, Modal, PageHeader, Spinner, StatCard, StatusBadge } from "../../components/ui";
import { useDebounced, useFetch } from "../../hooks/useFetch";
import { get, parseError, post, put } from "../../services/api";
import { fmtDate, fmtDateTime, inr } from "../../utils/format";
import { employeeSchema, mobileSchema } from "../../utils/schemas";
import { FilterBar } from "./shared";

const editSchema = employeeSchema.omit({ password: true, employee_code: true }).extend({ employment_status: z.enum(["ACTIVE", "ON_LEAVE", "INACTIVE"]) });
const createSchema = employeeSchema.extend({ employment_status: z.enum(["ACTIVE", "ON_LEAVE", "INACTIVE"]) });

function EmployeeForm({ emp, open, onClose, onDone }: { emp?: any; open: boolean; onClose: () => void; onDone: () => void }) {
  return <Modal open={open} onClose={onClose} title={emp ? "Edit employee" : "Add employee"}><EmployeeFormBody emp={emp} onClose={onClose} onDone={onDone} /></Modal>;
}

// Mounted only while the dialog is open, so defaults are applied once and never wipe typed input.
function EmployeeFormBody({ emp, onClose, onDone }: { emp?: any; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<any>({
    resolver: zodResolver(emp ? editSchema : createSchema) as any,
    defaultValues: emp ? { full_name: emp.full_name, mobile: emp.mobile, address: emp.address || "", joining_date: emp.joining_date || "", employment_status: emp.employment_status } : { full_name: "", mobile: "", employee_code: "", password: "", address: "", joining_date: "", employment_status: "ACTIVE" },
  });
  async function submit(v: any) {
    const body = { ...v, address: v.address || null, joining_date: v.joining_date || null };
    try {
      if (emp) await put(`/admin/employees/${emp.id}`, body); else await post("/admin/employees", body);
      toast.success(emp ? "Employee updated" : "Employee created"); onDone(); onClose();
    } catch (e) { toast.error(parseError(e).message); }
  }
  const err = (k: string) => errors[k]?.message as string | undefined;
  return (
    <>
      <form className="space-y-3" onSubmit={handleSubmit(submit)} noValidate>
        <Field label="Full name" required error={err("full_name")}><input className="input" {...register("full_name")} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Mobile (login ID)" required error={err("mobile")}><input className="input" inputMode="numeric" {...register("mobile")} /></Field>
          {!emp && <Field label="Employee code" required error={err("employee_code")}><input className="input uppercase" {...register("employee_code")} /></Field>}
        </div>
        {!emp && <Field label="Initial password" required error={err("password")} hint="Share it securely; the employee can change it after login."><input type="password" autoComplete="new-password" className="input" {...register("password")} /></Field>}
        <Field label="Address" error={err("address")}><input className="input" {...register("address")} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Joining date"><input type="date" className="input" {...register("joining_date")} /></Field>
          <Field label="Status"><select className="input" {...register("employment_status")}><option value="ACTIVE">Active</option><option value="ON_LEAVE">On leave</option><option value="INACTIVE">Inactive</option></select></Field>
        </div>
        <div className="flex justify-end gap-2 pt-2"><button type="button" className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={isSubmitting}>{emp ? "Save" : "Create employee"}</button></div>
      </form>
    </>
  );
}

function ResetPassword({ emp, onClose }: { emp: any | null; onClose: () => void }) {
  const toast = useToast();
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<any>({ resolver: zodResolver(z.object({ new_password: z.string().min(8, "At least 8 characters") })) as any });
  useEffect(() => { if (!emp) reset({ new_password: "" }); }, [emp, reset]);
  return (
    <Modal open={!!emp} onClose={onClose} title={`Reset password - ${emp?.full_name || ""}`}>
      <form className="space-y-4" noValidate onSubmit={handleSubmit(async (v: any) => { try { await post(`/admin/employees/${emp.id}/reset-password`, v); toast.success("Password reset; the employee is signed out everywhere"); onClose(); } catch (e) { toast.error(parseError(e).message); } })}>
        <Field label="New password" required error={errors.new_password?.message as string}><input type="password" autoComplete="new-password" className="input" {...register("new_password")} /></Field>
        <div className="flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={isSubmitting}>Reset password</button></div>
      </form>
    </Modal>
  );
}

function EmployeeDetail({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { data, loading } = useFetch<any>(() => (id ? get(`/admin/employees/${id}`) : Promise.resolve({ data: null })), [id]);
  return (
    <Modal open={!!id} onClose={onClose} title={data ? data.employee.full_name : "Employee"} wide>
      {loading || !data ? <Spinner /> : (
        <div className="space-y-4">
          <KeyValue items={[["Code", data.employee.employee_code], ["Mobile", data.employee.mobile], ["Status", <StatusBadge key="s" status={data.employee.employment_status} />], ["Joined", data.employee.joining_date ? fmtDate(data.employee.joining_date) : "-"], ["Address", data.employee.address || "-"]]} />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <StatCard label="Open assignments" value={data.open_assignments} tone="amber" />
            <StatCard label="Cans today" value={data.workload_today.total_cans} tone="aqua" />
            <StatCard label="Delivered (all time)" value={data.completed.total_deliveries} tone="emerald" />
            <StatCard label="Rejections" value={data.rejections.length} tone="rose" />
          </div>
          <div><h3 className="mb-1 text-sm font-semibold">Recent completed</h3>
            {data.recent_completed.length === 0 ? <p className="text-sm text-slate-500">None yet.</p> : <ul className="space-y-1 text-sm">{data.recent_completed.map((d: any) => <li key={d.id} className="rounded-lg bg-slate-50 px-3 py-1.5">{d.display_ref} - {d.customer.name} - {d.total_cans} cans - {inr(d.total_amount)} <span className="text-slate-400">({fmtDateTime(d.delivered_at)})</span></li>)}</ul>}</div>
          <div><h3 className="mb-1 text-sm font-semibold">Rejections</h3>
            {data.rejections.length === 0 ? <p className="text-sm text-slate-500">None.</p> : <ul className="space-y-1 text-sm">{data.rejections.map((a: any) => <li key={a.id} className="rounded-lg bg-rose-50 px-3 py-1.5">{fmtDateTime(a.rejected_at)}: {a.rejection_reason}</li>)}</ul>}</div>
        </div>
      )}
    </Modal>
  );
}

export default function Employees() {
  const [q, setQ] = useState(""); const [status, setStatus] = useState("");
  const dq = useDebounced({ q, status }, 350);
  const { data, loading, error, reload } = useFetch<any[]>(() => get("/admin/employees", { ...dq, per_page: 200 }), [JSON.stringify(dq)]);
  const [form, setForm] = useState<{ open: boolean; emp?: any }>({ open: false });
  const [reset, setReset] = useState<any | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const toast = useToast();
  async function toggle(e: any) {
    try { await post(`/admin/employees/${e.id}/${e.active ? "deactivate" : "activate"}`, {}); toast.success(e.active ? "Employee deactivated" : "Employee activated"); reload(); } catch (er) { toast.error(parseError(er).message); }
  }
  return (
    <div>
      <PageHeader title="Employees" subtitle="Delivery staff accounts." actions={<button className="btn-primary btn-sm" onClick={() => setForm({ open: true })}><Plus size={14} /> Add employee</button>} />
      <FilterBar>
        <label><span className="label">Search</span><input className="input" placeholder="Name, mobile, code" value={q} onChange={(e) => setQ(e.target.value)} /></label>
        <label><span className="label">Status</span><select className="input" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All</option><option value="ACTIVE">Active</option><option value="ON_LEAVE">On leave</option><option value="INACTIVE">Inactive</option></select></label>
      </FilterBar>
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner /> : !data?.length ? <div className="card"><EmptyState title="No employees" hint="Add your delivery staff to start assigning deliveries." /></div> : (
        <div className="card overflow-x-auto">
          <table className="stack w-full min-w-[760px]"><thead><tr><th className="th">Code</th><th className="th">Name</th><th className="th">Mobile</th><th className="th">Status</th><th className="th text-center">Open</th><th className="th">Login</th><th className="th">Actions</th></tr></thead>
            <tbody className="divide-y divide-slate-50">{data.map((e) => (
              <tr key={e.id} className="hover:bg-slate-50">
                <td className="td font-semibold">{e.employee_code}</td><td className="td"><button className="text-brand-700 hover:underline" onClick={() => setDetail(e.id)}>{e.full_name}</button></td><td className="td">{e.mobile}</td>
                <td className="td"><StatusBadge status={e.employment_status} /></td><td className="td text-center">{e.open_assignments}</td><td className="td">{e.active ? <span className="text-emerald-700">Enabled</span> : <span className="text-rose-600">Disabled</span>}</td>
                <td className="td whitespace-nowrap"><button className="btn-ghost btn-sm" onClick={() => setForm({ open: true, emp: e })}>Edit</button><button className="btn-ghost btn-sm" onClick={() => setReset(e)}>Reset password</button><button className="btn-ghost btn-sm" onClick={() => toggle(e)}>{e.active ? "Deactivate" : "Activate"}</button></td>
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
