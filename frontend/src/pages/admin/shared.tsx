import { zodResolver } from "@hookform/resolvers/zod";
import { ChevronDown, Eye, MessageCircle, Phone, SlidersHorizontal } from "lucide-react";
import { ReactNode, useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { useToast } from "../../components/Toast";
import { useIsDesktop } from "../../hooks/useMediaQuery";
import { Field, Modal, Spinner, StatusBadge } from "../../components/ui";
import { fetchBlobUrl, get, parseError, post } from "../../services/api";
import { inr, telLink } from "../../utils/format";

export function useEmployees(activeOnly = true) {
  const [list, setList] = useState<any[]>([]);
  useEffect(() => {
    get("/admin/employees", { per_page: 200 }).then((r) => setList(activeOnly ? r.data.filter((e: any) => e.active && e.employment_status === "ACTIVE") : r.data)).catch(() => {});
  }, [activeOnly]);
  return list;
}

export function ContactLinks({ mobile, name }: { mobile: string; name?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <a href={telLink(mobile)} className="tap text-brand-700 hover:underline" aria-label={`Call ${mobile}`}>{mobile}</a>
      <a href={`https://wa.me/91${mobile}?text=${encodeURIComponent(`Hello ${name || ""}, this is Laadli Enterprises.`)}`} target="_blank" rel="noreferrer" className="-mx-1.5 inline-flex h-11 w-11 items-center justify-center text-emerald-600 md:-my-2 md:h-8 md:w-8" aria-label="WhatsApp customer"><MessageCircle size={18} /></a>
    </span>
  );
}

export function AssignDialog({ open, ids, onClose, onDone }: { open: boolean; ids: string[]; onClose: () => void; onDone: () => void }) {
  const employees = useEmployees(true);
  const toast = useToast();
  const [emp, setEmp] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setEmp(""); }, [open]);
  async function submit() {
    if (!emp) return toast.error("Choose an employee");
    setBusy(true);
    try {
      const r = await post("/admin/deliveries/assign", { delivery_ids: ids, employee_id: emp });
      toast.success(`${r.data.assigned.length} delivery(ies) assigned`);
      if (r.data.failed.length) toast.error(`${r.data.failed.length} could not be assigned: ${r.data.failed[0].reason}`);
      onDone(); onClose();
    } catch (e) {
      toast.error(parseError(e).message);
    } finally { setBusy(false); }
  }
  return (
    <Modal open={open} onClose={onClose} title={`Assign ${ids.length} delivery(ies)`}>
      <div className="space-y-4">
        <Field label="Delivery employee" required>
          <select className="input" value={emp} onChange={(e) => setEmp(e.target.value)}>
            <option value="">Select employee...</option>
            {employees.map((e) => <option key={e.id} value={e.id}>{e.full_name} ({e.employee_code}) - {e.open_assignments} open</option>)}
          </select>
        </Field>
        <p className="text-xs text-slate-500">Deliveries that are already assigned will be moved to this employee.</p>
        <div className="flex justify-end gap-2"><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy} onClick={submit}>{busy ? "Assigning..." : "Assign"}</button></div>
      </div>
    </Modal>
  );
}

export function ScreenshotButton({ fileId }: { fileId: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState(false);
  async function show() {
    setOpen(true);
    if (!url) {
      try { setUrl(await fetchBlobUrl(`/admin/files/${fileId}`)); } catch { setErr(true); }
    }
  }
  return (
    <>
      <button className="btn-secondary btn-sm" onClick={show}><Eye size={14} /> Screenshot</button>
      <Modal open={open} title="Payment screenshot (customer supplied - not proof of payment)" onClose={() => setOpen(false)} wide>
        {err ? <p className="text-rose-600">Could not load the image.</p> : url ? <img src={url} alt="Payment screenshot" className="mx-auto max-h-[70vh] rounded-lg" /> : <Spinner />}
      </Modal>
    </>
  );
}

export function ProductQty({ items, products }: { items: any[]; products: any[] }) {
  return <>{products.map((p) => <td key={p.id} className="td text-center">{items.find((i) => String(i.product_id) === p.id)?.quantity || "-"}</td>)}</>;
}

export function Section({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="card overflow-hidden">
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3"><h2 className="font-semibold">{title}</h2>{right}</div>
      <div>{children}</div>
    </section>
  );
}

/** Filters: always visible on larger screens, behind a "Filters" toggle on phones so the list stays in view. */
export function FilterBar({ children }: { children: ReactNode }) {
  const desktop = useIsDesktop();
  const [open, setOpen] = useState(false);
  return (
    <div className="card mb-4 p-3">
      <button type="button" className="btn-secondary w-full justify-between md:hidden" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="inline-flex items-center gap-2"><SlidersHorizontal size={16} /> Filters</span>
        <ChevronDown size={18} className={`transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {(desktop || open) && <div className={`grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6 ${open ? "mt-3" : ""} md:mt-0`}>{children}</div>}
    </div>
  );
}

export function PaymentRow({ p, onChanged }: { p: any; onChanged: () => void }) {
  const toast = useToast();
  const [verify, setVerify] = useState(false);
  const [reject, setReject] = useState(false);
  const schema = z.object({ verified_amount: z.coerce.number().gt(0, "Enter the amount received"), transaction_ref: z.string().max(40).optional(), note: z.string().max(300).optional() });
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<any>({ resolver: zodResolver(schema) as any });
  // Reset while closed so typing right after opening is never wiped.
  useEffect(() => { if (!verify) reset({ verified_amount: p.expected_amount, transaction_ref: p.utr || "", note: "" }); }, [verify, p.expected_amount, p.utr]); // eslint-disable-line
  async function doVerify(v: any) {
    try {
      await post(`/admin/payments/${p.id}/verify`, { verified_amount: v.verified_amount, transaction_ref: v.transaction_ref || null, note: v.note || null });
      toast.success("Payment verified"); setVerify(false); onChanged();
    } catch (e) { toast.error(parseError(e).message); }
  }
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <StatusBadge status={p.status} />
        <span>Expected {inr(p.expected_amount)}</span>
        {p.utr && <span>UTR <b>{p.utr}</b></span>}
        {p.verified_amount != null && <span>Verified {inr(p.verified_amount)}</span>}
        {p.screenshot_file_id && <ScreenshotButton fileId={p.screenshot_file_id} />}
        {p.status === "SUBMITTED" && (
          <>
            <button className="btn-primary btn-sm" onClick={() => setVerify(true)}>Verify</button>
            <button className="btn-secondary btn-sm text-rose-700" onClick={() => setReject(true)}>Reject</button>
          </>
        )}
      </div>
      <Modal open={verify} title="Verify payment" onClose={() => setVerify(false)}>
        <form className="space-y-4" onSubmit={handleSubmit(doVerify)} noValidate>
          <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">Check your bank / UPI app for a credit of the exact amount before verifying. Screenshots can be faked.</p>
          <Field label="Amount received (INR)" required error={(errors as any).verified_amount?.message}><input className="input" inputMode="decimal" {...register("verified_amount")} /></Field>
          <Field label="Transaction reference"><input className="input" {...register("transaction_ref")} /></Field>
          <Field label="Note"><input className="input" {...register("note")} /></Field>
          <div className="flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={() => setVerify(false)}>Cancel</button><button className="btn-primary" disabled={isSubmitting}>Mark verified</button></div>
        </form>
      </Modal>
      <RejectPayment open={reject} onClose={() => setReject(false)} id={p.id} onDone={onChanged} />
    </>
  );
}

import { ReasonDialog } from "../../components/forms";
function RejectPayment({ open, onClose, id, onDone }: { open: boolean; onClose: () => void; id: string; onDone: () => void }) {
  const toast = useToast();
  return <ReasonDialog open={open} onClose={onClose} title="Reject payment" confirmLabel="Reject payment" danger label="Reason (shown to staff only)" onSubmit={async (reason) => { await post(`/admin/payments/${id}/reject`, { reason }); toast.success("Payment rejected - customer can resubmit"); onDone(); }} />;
}
export { Phone };

export function RecordPaymentDialog({ open, onClose, refType, refId, amount, label, onDone }: { open: boolean; onClose: () => void; refType: "ORDER" | "DELIVERY"; refId: string; amount: number; label: string; onDone: () => void }) {
  const toast = useToast();
  const [method, setMethod] = useState("CASH");
  const [ref, setRef] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit() {
    setBusy(true);
    try {
      await post("/admin/payments/record", { ref_type: refType, ref_id: refId, amount, method, transaction_ref: ref.trim() || null, note: note.trim() || null });
      toast.success("Payment recorded as verified"); onDone(); onClose();
    } catch (e) { toast.error(parseError(e).message); } finally { setBusy(false); }
  }
  return (
    <Modal open={open} onClose={onClose} title={`Record payment - ${label}`}>
      <div className="space-y-4">
        <p className="rounded-lg bg-slate-50 p-3 text-sm">Amount to record: <b>{inr(amount)}</b> (must match the payable amount)</p>
        <Field label="Method"><select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>{["CASH", "UPI", "BANK", "OTHER"].map((m) => <option key={m}>{m}</option>)}</select></Field>
        <Field label="Transaction reference (optional)"><input className="input" value={ref} onChange={(e) => setRef(e.target.value)} /></Field>
        <Field label="Note (optional)"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <div className="flex justify-end gap-2"><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy} onClick={submit}>Mark as paid</button></div>
      </div>
    </Modal>
  );
}
