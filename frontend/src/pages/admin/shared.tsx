import { zodResolver } from "@hookform/resolvers/zod";
import { CheckCircle2, ChevronDown, Image, MessageCircle, Phone, SlidersHorizontal, UserCheck, XCircle } from "lucide-react";
import { ReactNode, useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { ReasonDialog } from "../../components/forms";
import { useToast } from "../../components/Toast";
import { useIsDesktop } from "../../hooks/useMediaQuery";
import { Field, Modal, Spinner, StatusBadge } from "../../components/ui";
import { useT } from "../../i18n";
import { fetchBlobUrl, get, parseError, post } from "../../services/api";
import { inr, telLink } from "../../utils/format";

export function useEmployees(activeOnly = true) {
  const [list, setList] = useState<any[]>([]);
  useEffect(() => {
    get("/admin/employees", { per_page: 200, brief: 1 }).then((r) => setList(activeOnly ? r.data.filter((e: any) => e.active && e.employment_status === "ACTIVE") : r.data)).catch(() => {});
  }, [activeOnly]);
  return list;
}

/** Plain names for payment methods (translated by t()). */
export const METHOD_LABELS: Record<string, string> = { CASH: "Cash", UPI: "UPI", BANK: "Bank", OTHER: "Other" };
export const methodLabel = (m?: string | null) => (m ? METHOD_LABELS[m] || m : "");

export function ContactLinks({ mobile, name }: { mobile: string; name?: string }) {
  const { t } = useT();
  return (
    <span className="inline-flex items-center gap-1.5">
      <a href={telLink(mobile)} className="tap text-brand-700 hover:underline" aria-label={t("Call {mobile}", { mobile })}>{mobile}</a>
      <a href={`https://wa.me/91${mobile}?text=${encodeURIComponent(t("Hello {name}, this is Laadli Enterprises.", { name: name || "" }))}`} target="_blank" rel="noreferrer" className="-mx-1.5 inline-flex h-11 w-11 items-center justify-center text-emerald-600 md:-my-2 md:h-8 md:w-8" aria-label={t("WhatsApp customer")}><MessageCircle size={18} /></a>
    </span>
  );
}

/**
 * "Who should deliver this?" dropdown.  Loads the server's ranking (order size vs vehicle, time vs duty hours,
 * what they already carry) and pre-selects the best person.  The admin can pick anyone else.
 */
export function useSuggestions(active: boolean, load: () => Promise<any>, key: string, allowNone: boolean) {
  const [info, setInfo] = useState<any>(null);
  const [value, setValue] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!active) return;
    let live = true;
    setInfo(null); setValue(""); setFailed(false);
    load().then((r) => { if (live) { setInfo(r.data); setValue(r.data.recommended_id || ""); } }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, key]);
  return { info, value, setValue, failed, allowNone };
}

export function EmployeePicker({ s, label = "Who will deliver?" }: { s: ReturnType<typeof useSuggestions>; label?: string }) {
  const { t } = useT();
  const { info, value, setValue, failed, allowNone } = s;
  const chosen = info?.employees.find((e: any) => e.id === value);
  const optionText = (e: any) => {
    const veh = e.vehicle ? `${t(e.vehicle)}${e.capacity ? ` ${e.capacity}` : ""}` : "";
    const tag = e.recommended ? t("BEST CHOICE") : !e.on_duty ? t("not on duty then") : !e.fits ? t("too big for the vehicle") : "";
    return [e.name, veh, tag].filter(Boolean).join(" - ");
  };
  return (
    <Field label={label} hint={allowNone ? "You can also choose later from the delivery list." : undefined}>
      {failed ? <p className="text-sm text-rose-600">{t("Could not load the list.")}</p> : !info ? <Spinner /> : (
        <>
          <select className="input" value={value} onChange={(e) => setValue(e.target.value)}>
            {allowNone && <option value="">{t("Choose later")}</option>}
            {!allowNone && !value && <option value="">{t("Choose delivery person...")}</option>}
            {info.employees.map((e: any) => <option key={e.id} value={e.id}>{optionText(e)}</option>)}
          </select>
          <p className="mt-1 text-sm text-slate-500">{t("This order: {n} cans.", { n: info.cans })} {info.recommended_id ? t("The best choice is already selected.") : t("Nobody is free for this order. Choose carefully.")}</p>
          {chosen && !chosen.on_duty && <p className="mt-1 rounded-lg bg-amber-50 p-2 text-sm text-amber-800">{t("{name} is not on duty at this time.", { name: chosen.name })}</p>}
          {chosen && chosen.on_duty && !chosen.fits && <p className="mt-1 rounded-lg bg-amber-50 p-2 text-sm text-amber-800">{t("{name} can carry only {n} more cans then.", { name: chosen.name, n: chosen.free ?? 0 })}</p>}
        </>
      )}
    </Field>
  );
}

export function AssignDialog({ open, ids, onClose, onDone }: { open: boolean; ids: string[]; onClose: () => void; onDone: () => void }) {
  const { t } = useT();
  const toast = useToast();
  const s = useSuggestions(open && ids.length > 0, () => post("/admin/deliveries/suggest-employees", { delivery_ids: ids }), ids.join(","), false);
  const [busy, setBusy] = useState(false);
  async function submit() {
    if (!s.value) return toast.error("Choose a delivery person");
    setBusy(true);
    try {
      const r = await post("/admin/deliveries/assign", { delivery_ids: ids, employee_id: s.value });
      toast.success(t("{n} delivery(ies) given", { n: r.data.assigned.length }));
      if (r.data.failed.length) toast.error(t("{n} could not be given: {reason}", { n: r.data.failed.length, reason: t(r.data.failed[0].reason) }));
      onDone(); onClose();
    } catch (e) {
      // Nothing could be given: the server answers 409 with the reason per delivery.
      const failed = (e as any)?.response?.data?.data?.failed;
      toast.error(failed?.length ? t("{n} could not be given: {reason}", { n: failed.length, reason: t(failed[0].reason) }) : parseError(e).message);
    } finally { setBusy(false); }
  }
  return (
    <Modal open={open} onClose={onClose} title="Give to delivery person">
      <div className="space-y-4">
        <p className="rounded-xl bg-brand-50 p-3 text-base font-semibold text-brand-800">{t("Deliveries selected: {n}", { n: ids.length })}</p>
        <EmployeePicker s={s} label="Delivery person" />
        <p className="text-sm text-slate-500">{t("If someone else already has it, it will move to this person.")}</p>
        <div className="flex justify-end gap-2">
          <button className="btn-secondary" onClick={onClose}>{t("Cancel")}</button>
          <button className="btn-primary" disabled={busy || !s.value} onClick={submit}><UserCheck size={16} /> {busy ? t("Please wait...") : t("Give to this person")}</button>
        </div>
      </div>
    </Modal>
  );
}

export function ScreenshotButton({ fileId }: { fileId: string }) {
  const { t } = useT();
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
      <button className="btn-secondary btn-sm" onClick={show}><Image size={14} /> {t("See payment photo")}</button>
      <Modal open={open} title="Payment photo sent by customer" onClose={() => setOpen(false)} wide>
        <p className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{t("A photo can be fake. Check your bank or UPI app.")}</p>
        {err ? <p className="text-rose-600">{t("Could not open the photo.")}</p> : url ? <img src={url} alt={t("Payment photo")} className="mx-auto max-h-[70vh] rounded-lg" /> : <Spinner />}
      </Modal>
    </>
  );
}

export function ProductQty({ items, products }: { items: any[]; products: any[] }) {
  return <>{products.map((p) => <td key={p.id} className="td text-center">{items.find((i) => String(i.product_id) === p.id)?.quantity || "-"}</td>)}</>;
}

export function Section({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  const { t } = useT();
  return (
    <section className="card overflow-hidden">
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3"><h2 className="font-semibold">{t(title)}</h2>{right}</div>
      <div>{children}</div>
    </section>
  );
}

/** Filters: always visible on larger screens, behind a "Filters" toggle on phones so the list stays in view. */
export function FilterBar({ children }: { children: ReactNode }) {
  const { t } = useT();
  const desktop = useIsDesktop();
  const [open, setOpen] = useState(false);
  return (
    <div className="card mb-4 p-3">
      <button type="button" className="btn-secondary w-full justify-between md:hidden" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="inline-flex items-center gap-2"><SlidersHorizontal size={16} /> {t("Filters")}</span>
        <ChevronDown size={18} className={`transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {(desktop || open) && <div className={`grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6 ${open ? "mt-3" : ""} md:mt-0`}>{children}</div>}
    </div>
  );
}

/** <th> for a column of buttons; data-actions lets the phone card layout (useStackTables) lay those cells out as a button row. */
export function ActionsTh() {
  const { t } = useT();
  return <th className="th" data-actions>{t("Actions")}</th>;
}

/** Big green / red pair for the main decision on a screen. */
export function BigChoice({ yes, no, onYes, onNo, disabled }: { yes: string; no: string; onYes: () => void; onNo: () => void; disabled?: boolean }) {
  const { t } = useT();
  return (
    <div className="grid grid-cols-2 gap-3">
      <button type="button" className="btn btn-lg min-h-[56px] w-full bg-emerald-600 text-white hover:bg-emerald-700" disabled={disabled} onClick={onYes}><CheckCircle2 size={22} /> {t(yes)}</button>
      <button type="button" className="btn btn-lg min-h-[56px] w-full bg-rose-600 text-white hover:bg-rose-700" disabled={disabled} onClick={onNo}><XCircle size={22} /> {t(no)}</button>
    </div>
  );
}

export function PaymentRow({ p, onChanged }: { p: any; onChanged: () => void }) {
  const { t } = useT();
  const toast = useToast();
  const [verify, setVerify] = useState(false);
  const [reject, setReject] = useState(false);
  const schema = z.object({ verified_amount: z.coerce.number().gt(0, "Write the amount you received"), transaction_ref: z.string().max(40).optional(), note: z.string().max(300).optional() });
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<any>({ resolver: zodResolver(schema) as any });
  // Reset while closed so typing right after opening is never wiped.
  useEffect(() => { if (!verify) reset({ verified_amount: p.expected_amount, transaction_ref: p.utr || "", note: "" }); }, [verify, p.expected_amount, p.utr]); // eslint-disable-line
  async function doVerify(v: any) {
    try {
      await post(`/admin/payments/${p.id}/verify`, { verified_amount: v.verified_amount, transaction_ref: v.transaction_ref || null, note: v.note || null });
      toast.success("Marked: money received"); setVerify(false); onChanged();
    } catch (e) { toast.error(parseError(e).message); }
  }
  const waiting = p.status === "SUBMITTED";
  return (
    <>
      <div className="w-full space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <StatusBadge status={p.status} label={waiting ? "Waiting for check" : undefined} />
          <span>{t("Amount")}: <b>{inr(p.expected_amount)}</b></span>
          {p.verified_amount != null && <span>{t("Received")}: <b>{inr(p.verified_amount)}</b></span>}
          {p.screenshot_file_id && <ScreenshotButton fileId={p.screenshot_file_id} />}
        </div>
        {p.utr && <p className="text-sm">{t("UPI number (from payment message)")}: <b className="break-all">{p.utr}</b></p>}
        {waiting && <BigChoice yes="Money received" no="Money not received" onYes={() => setVerify(true)} onNo={() => setReject(true)} />}
      </div>
      <Modal open={verify} title="Money received?" onClose={() => setVerify(false)}>
        <form className="space-y-4" onSubmit={handleSubmit(doVerify)} noValidate>
          <div className="rounded-xl bg-emerald-50 p-4 text-center">
            <p className="text-sm text-emerald-800">{t("Amount")}</p>
            <p className="text-4xl font-extrabold text-emerald-800">{inr(p.expected_amount)}</p>
          </div>
          <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{t("Open your bank or UPI app and check that this money has come. A photo can be fake.")}</p>
          <Field label="Money received (Rs)" required error={(errors as any).verified_amount?.message}><input className="input" inputMode="decimal" {...register("verified_amount")} /></Field>
          <Field label="UPI number (from payment message)" hint="Optional"><input className="input" {...register("transaction_ref")} /></Field>
          <Field label="Note" hint="Optional"><input className="input" {...register("note")} /></Field>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => setVerify(false)}>{t("Cancel")}</button>
            <button className="btn bg-emerald-600 text-white hover:bg-emerald-700" disabled={isSubmitting}><CheckCircle2 size={18} /> {t("Yes, money received")}</button>
          </div>
        </form>
      </Modal>
      <RejectPayment open={reject} onClose={() => setReject(false)} id={p.id} amount={p.expected_amount} onDone={onChanged} />
    </>
  );
}

function RejectPayment({ open, onClose, id, amount, onDone }: { open: boolean; onClose: () => void; id: string; amount: number; onDone: () => void }) {
  const { t } = useT();
  const toast = useToast();
  return (
    <ReasonDialog open={open} onClose={onClose} title="Money not received?" confirmLabel="Yes, money not received" danger label="What happened? (only staff see this)"
      onSubmit={async (reason) => { await post(`/admin/payments/${id}/reject`, { reason }); toast.success("Marked: money not received. The customer can pay again."); onDone(); }}>
      <p className="text-center text-3xl font-extrabold text-rose-700">{inr(amount)}</p>
      <p className="text-sm text-slate-600">{t("The customer will be asked to pay again.")}</p>
    </ReasonDialog>
  );
}
export { Phone };

export function RecordPaymentDialog({ open, onClose, refType, refId, amount, label, onDone }: { open: boolean; onClose: () => void; refType: "ORDER" | "DELIVERY"; refId: string; amount: number; label: string; onDone: () => void }) {
  const { t } = useT();
  const toast = useToast();
  const [method, setMethod] = useState("CASH");
  const [ref, setRef] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setMethod("CASH"); setRef(""); setNote(""); } }, [open, refId]);
  async function submit() {
    setBusy(true);
    try {
      await post("/admin/payments/record", { ref_type: refType, ref_id: refId, amount, method, transaction_ref: method !== "CASH" ? ref.trim() || null : null, note: note.trim() || null });
      toast.success("Saved: money received"); onDone(); onClose();
    } catch (e) { toast.error(parseError(e).message); } finally { setBusy(false); }
  }
  return (
    <Modal open={open} onClose={onClose} title="Money received">
      <div className="space-y-4">
        <div className="rounded-xl bg-emerald-50 p-4 text-center">
          <p className="text-sm text-emerald-800">{label}</p>
          <p className="text-4xl font-extrabold text-emerald-800">{inr(amount)}</p>
          <p className="mt-1 text-xs text-emerald-700">{t("Only the full amount can be saved.")}</p>
        </div>
        <Field label="How was it paid?"><select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>{Object.keys(METHOD_LABELS).map((m) => <option key={m} value={m}>{t(METHOD_LABELS[m])}</option>)}</select></Field>
        {method !== "CASH" && <Field label="UPI number (from payment message)" hint="Optional"><input className="input" value={ref} onChange={(e) => setRef(e.target.value)} /></Field>}
        <Field label="Note" hint="Optional"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <div className="flex justify-end gap-2">
          <button className="btn-secondary" onClick={onClose}>{t("Cancel")}</button>
          <button className="btn bg-emerald-600 text-white hover:bg-emerald-700" disabled={busy} onClick={submit}><CheckCircle2 size={18} /> {t("Yes, money received")}</button>
        </div>
      </div>
    </Modal>
  );
}
