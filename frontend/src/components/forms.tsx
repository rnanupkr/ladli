import { useIsDesktop } from "../hooks/useMediaQuery";
import { zodResolver } from "@hookform/resolvers/zod";
import { Camera, CheckCircle2, MessageCircle, Smartphone } from "lucide-react";
import { ReactNode, useEffect, useState } from "react";
import { useForm, UseFormRegister, FieldErrors } from "react-hook-form";
import { useConfig, Product } from "../context/ConfigContext";
import { fetchBlobUrl, parseError, post, http } from "../services/api";
import { inr } from "../utils/format";
import { reasonSchema } from "../utils/schemas";
import { useToast } from "./Toast";
import { Field, Modal, Spinner } from "./ui";

/** Modal that asks for a mandatory reason and calls onSubmit(reason). */
export function ReasonDialog({
  open, title, label = "Reason", confirmLabel = "Confirm", danger, onClose, onSubmit, children,
}: {
  open: boolean; title: string; label?: string; confirmLabel?: string; danger?: boolean;
  onClose: () => void; onSubmit: (reason: string) => Promise<void>; children?: ReactNode;
}) {
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm({ resolver: zodResolver(reasonSchema) as any });
  const toast = useToast();
  // Clear on close (not on open) so typing right after the dialog appears is never wiped.
  useEffect(() => { if (!open) reset({ reason: "" }); }, [open, reset]);
  return (
    <Modal open={open} title={title} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={handleSubmit(async (v: any) => {
          try {
            await onSubmit(v.reason);
            onClose();
          } catch (e) {
            toast.error(parseError(e).message);
          }
        })}
      >
        {children}
        <Field label={label} required error={(errors as any).reason?.message}>
          <textarea className={`input ${(errors as any).reason ? "input-error" : ""}`} rows={3} {...register("reason")} />
        </Field>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className={danger ? "btn-danger" : "btn-primary"} disabled={isSubmitting}>
            {isSubmitting ? "Please wait..." : confirmLabel}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function AddressFields({ register, errors, prefix = "address" }: { register: UseFormRegister<any>; errors: FieldErrors<any>; prefix?: string }) {
  const e: any = (prefix ? (errors as any)[prefix] : errors) || {};
  const f = (name: string) => (prefix ? `${prefix}.${name}` : name);
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:gap-x-4">
      <Field label="House / plot no." required error={e.house_no?.message}>
        <input className={`input ${e.house_no ? "input-error" : ""}`} autoComplete="address-line1" enterKeyHint="next" {...register(f("house_no"))} />
      </Field>
      <Field label="Floor" required error={e.floor?.message} hint="Ground, 1, 2...">
        <input className={`input ${e.floor ? "input-error" : ""}`} enterKeyHint="next" {...register(f("floor"))} />
      </Field>
      <div className="col-span-2">
        <Field label="Street / colony" required error={e.colony?.message}>
          <input className={`input ${e.colony ? "input-error" : ""}`} autoComplete="address-line2" enterKeyHint="next" {...register(f("colony"))} />
        </Field>
      </div>
      <div className="col-span-2 sm:col-span-1">
        <Field label="Apartment / building name" error={e.building?.message}>
          <input className="input" enterKeyHint="next" {...register(f("building"))} />
        </Field>
      </div>
      <div className="col-span-2 sm:col-span-1">
        <Field label="Landmark" error={e.landmark?.message}>
          <input className="input" enterKeyHint="next" {...register(f("landmark"))} />
        </Field>
      </div>
      <div className="col-span-2 sm:col-span-1">
        <Field label="PIN code" error={e.pincode?.message}>
          <input className={`input ${e.pincode ? "input-error" : ""}`} inputMode="numeric" pattern="[0-9]*" autoComplete="postal-code" enterKeyHint="next" maxLength={6} {...register(f("pincode"))} />
        </Field>
      </div>
    </div>
  );
}

/** One row per water quality with +/- controls.  Prices are display-only; the server recalculates. */
export function QuantityPicker({ products, values, onChange, max, error, perDay }: {
  products: Product[]; values: Record<string, number>; onChange: (v: Record<string, number>) => void; max: number; error?: string; perDay?: boolean;
}) {
  const set = (id: string, q: number) => onChange({ ...values, [id]: Math.max(0, Math.min(max, q || 0)) });
  const total = products.reduce((s, p) => s + (values[p.id] || 0) * p.price, 0);
  const cans = products.reduce((s, p) => s + (values[p.id] || 0), 0);
  if (products.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-sm text-slate-600" role="status">
        No water products are available to order right now. Please check back soon or contact us.
      </p>
    );
  }
  return (
    <div>
      <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
        {products.map((p) => (
          <div key={p.id} className={`flex items-center gap-3 p-3 ${p.available ? "" : "opacity-50"} ${(values[p.id] || 0) > 0 ? "bg-brand-50/40" : ""}`}>
            <div className="min-w-0 flex-1">
              <p className="font-semibold leading-snug text-slate-800">{p.name}</p>
              <p className="text-sm text-slate-500">{inr(p.price)} <span className="text-xs">per {p.unit}</span>{!p.available && " - currently unavailable"}</p>
            </div>
            <div className="flex items-center gap-1.5">
              <button type="button" className="btn-secondary !h-11 !w-11 !min-h-0 !rounded-full !p-0 text-xl" disabled={!p.available || !(values[p.id] > 0)} onClick={() => set(p.id, (values[p.id] || 0) - 1)} aria-label={`Decrease ${p.name}`}>-</button>
              <input
                aria-label={`${p.name} quantity`}
                className="input !h-11 !min-h-0 !w-12 !px-1 text-center font-semibold"
                inputMode="numeric"
                pattern="[0-9]*"
                enterKeyHint="done"
                disabled={!p.available}
                value={values[p.id] ?? 0}
                onFocus={(e) => e.target.select()}
                onChange={(e) => set(p.id, parseInt(e.target.value.replace(/\D/g, ""), 10))}
              />
              <button type="button" className="btn-primary !h-11 !w-11 !min-h-0 !rounded-full !p-0 text-xl" disabled={!p.available} onClick={() => set(p.id, (values[p.id] || 0) + 1)} aria-label={`Increase ${p.name}`}>+</button>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-2 flex items-center justify-between text-sm">
        <span className="text-slate-500">{cans} can(s){perDay ? " per day" : ""}</span>
        <span className="font-bold text-brand-800">{inr(total)}{perDay ? " / day (estimate)" : " (estimate)"}</span>
      </div>
      {error && <p className="mt-1 text-xs font-medium text-rose-600" role="alert">{error}</p>}
    </div>
  );
}

/** UPI QR + WhatsApp sharing + screenshot upload for an order awaiting payment. */
export function PaymentPanel({ order, base, onChanged }: { order: any; base: string; onChanged: () => void }) {
  const toast = useToast();
  const [qr, setQr] = useState<string | null>(null);
  const [qrErr, setQrErr] = useState(false);
  const [ref, setRef] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const pay = order.payment;
  const submitted = order.payment_status === "PAYMENT_SUBMITTED";
  const desktop = useIsDesktop();
  const [showQr, setShowQr] = useState(false);
  const qrVisible = desktop || showQr;

  useEffect(() => {
    let url: string | null = null;
    if (qrVisible && pay?.upi_configured && ["PENDING", "FAILED", "PAYMENT_SUBMITTED"].includes(order.payment_status)) {
      fetchBlobUrl(`${base}/qr.png`).then((u) => { url = u; setQr(u); }).catch(() => setQrErr(true));
    }
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [base, order.payment_status, pay?.upi_configured, pay?.amount, qrVisible]);

  async function submitRef() {
    if (!/^[A-Za-z0-9\-_/]{6,40}$/.test(ref.trim())) return toast.error("Enter a valid transaction reference (6-40 letters or digits)");
    setBusy(true);
    try { await post(`${base}/payment`, { transaction_ref: ref.trim() }); toast.success("Payment reference submitted. We will verify it shortly."); setRef(""); onChanged(); }
    catch (e) { toast.error(parseError(e).message); } finally { setBusy(false); }
  }
  async function uploadShot() {
    if (!file) return toast.error("Choose a screenshot image first");
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) return toast.error("Only JPEG, PNG or WEBP images are allowed");
    if (file.size > 5 * 1024 * 1024) return toast.error("Image must be smaller than 5 MB");
    const fd = new FormData();
    fd.append("screenshot", file);
    if (ref.trim()) fd.append("transaction_ref", ref.trim());
    setBusy(true);
    try { await http.post(`${base}/payment/screenshot`, fd); toast.success("Screenshot uploaded for review."); setFile(null); setRef(""); onChanged(); }
    catch (e) { toast.error(parseError(e).message); } finally { setBusy(false); }
  }

  return (
    <div className="card overflow-hidden">
      <div className="bg-gradient-to-r from-brand-700 to-aqua-600 px-5 py-3 text-white">
        <p className="text-xs uppercase tracking-wider text-white/80">Amount to pay</p>
        <p className="text-3xl font-extrabold">{inr(pay.amount)}</p>
      </div>
      <div className="grid gap-5 p-4 md:grid-cols-[220px_1fr] md:p-5">
        <div className="flex flex-col items-center gap-3">
          {pay.upi_configured && pay.upi_uri && (
            /* On a phone the UPI app is on the same device - one tap opens GPay / PhonePe / Paytm with the amount filled in */
            <a href={pay.upi_uri} className="btn-primary btn-lg w-full md:hidden"><Smartphone size={18} /> Pay {inr(pay.amount)} with UPI app</a>
          )}
          {!pay.upi_configured ? (
            <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">Online payment is not set up yet. Please contact us on WhatsApp to pay.</p>
          ) : qrVisible ? (
            <>
              {qr ? <img src={qr} alt={`UPI QR for ${inr(pay.amount)}`} className="h-52 w-52 rounded-xl border border-slate-100" /> : qrErr ? <p className="text-sm text-rose-600">Could not load the QR code.</p> : <Spinner label="" />}
              <p className="text-center text-xs text-slate-500">Exact amount is built into the QR. Order ref <b>{order.order_ref}</b> is added as the payment note.</p>
            </>
          ) : (
            <button type="button" className="btn-secondary w-full" onClick={() => setShowQr(true)}>Show QR code (to pay from another phone)</button>
          )}
        </div>
        <div className="space-y-4">
          <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-600">
            <li>Scan the QR with any UPI app (GPay, PhonePe, Paytm...).</li>
            <li>Pay the exact amount shown.</li>
            <li>Send the payment screenshot to us on WhatsApp.</li>
            <li>Optionally enter the UPI transaction reference below.</li>
          </ol>
          {pay.instructions && <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">{pay.instructions}</p>}
          {pay.whatsapp_link ? (
            <a href={pay.whatsapp_link} target="_blank" rel="noreferrer" className="btn-aqua w-full sm:w-auto"><MessageCircle size={16} /> Share payment screenshot on WhatsApp</a>
          ) : (
            <p className="text-sm text-slate-500">WhatsApp number is not configured yet.</p>
          )}
          {submitted && order.payment_submission && (
            <div className="flex items-start gap-2 rounded-xl bg-sky-50 p-3 text-sm text-sky-800">
              <CheckCircle2 size={18} className="mt-0.5 shrink-0" />
              <span>Payment submitted{order.payment_submission.transaction_ref ? ` (ref ${order.payment_submission.transaction_ref})` : ""}{order.payment_submission.has_screenshot ? " with screenshot" : ""}. Waiting for admin verification.</span>
            </div>
          )}
          {order.payment_status === "FAILED" && <p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">Your last payment could not be verified. Please pay again or contact us.</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="UPI transaction reference (optional)">
              <input className="input" value={ref} onChange={(e) => setRef(e.target.value)} placeholder="e.g. 412345678901" />
            </Field>
            <div className="flex items-end"><button className="btn-secondary w-full" disabled={busy || !ref} onClick={submitRef}>Submit reference</button></div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Upload screenshot (optional)" hint="JPEG, PNG or WEBP up to 5 MB">
              <input type="file" accept="image/jpeg,image/png,image/webp" className="input !p-2" onChange={(e) => setFile(e.target.files?.[0] || null)} />
            </Field>
            <div className="flex items-end"><button className="btn-secondary w-full" disabled={busy || !file} onClick={uploadShot}><Camera size={16} /> Upload</button></div>
          </div>
          <p className="text-xs text-slate-500">Payments are verified manually by our team. Uploading a screenshot does not confirm your payment.</p>
        </div>
      </div>
    </div>
  );
}
