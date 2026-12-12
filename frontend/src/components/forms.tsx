import { zodResolver } from "@hookform/resolvers/zod";
import { Camera, CheckCircle2, MessageCircle, QrCode, Smartphone } from "lucide-react";
import { ReactNode, useEffect, useState } from "react";
import { useForm, UseFormRegister, FieldErrors } from "react-hook-form";
import { Area, priceFor, Product } from "../context/ConfigContext";
import { useIsDesktop } from "../hooks/useMediaQuery";
import { useT } from "../i18n";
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
  const { t } = useT();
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
        <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
          <button type="button" className="btn-secondary" onClick={onClose}>{t("Cancel")}</button>
          <button type="submit" className={danger ? "btn-danger" : "btn-primary"} disabled={isSubmitting}>
            {isSubmitting ? t("Please wait...") : t(confirmLabel)}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function AddressFields({ register, errors, prefix = "address" }: { register: UseFormRegister<any>; errors: FieldErrors<any>; prefix?: string }) {
  const { t } = useT();
  const e: any = (prefix ? (errors as any)[prefix] : errors) || {};
  const f = (name: string) => (prefix ? `${prefix}.${name}` : name);
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:gap-x-4">
      <div className="col-span-2">
        <Field label="House number" required error={e.house_no?.message} hint="No house number? Write the name of the house owner.">
          <input className={`input ${e.house_no ? "input-error" : ""}`} autoComplete="address-line1" enterKeyHint="next" {...register(f("house_no"))} />
        </Field>
      </div>
      <div className="col-span-2">
        <span className="label">{t("Floor")} <span className="text-rose-500">*</span></span>
        <div className="grid grid-cols-6 gap-1.5" role="radiogroup" aria-label={t("Floor")}>
          {FLOORS.map((fl) => (
            <label key={fl} className="relative">
              <input type="radio" value={fl} className="peer sr-only" {...register(f("floor"))} />
              <span className="flex min-h-[48px] cursor-pointer items-center justify-center rounded-xl border border-slate-300 bg-white px-1 text-center text-sm font-semibold leading-tight text-slate-700 peer-checked:border-brand-600 peer-checked:bg-brand-600 peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-brand-400">
                {fl === "Ground" ? t("Ground floor") : fl}
              </span>
            </label>
          ))}
        </div>
        {e.floor?.message && <p className="mt-1 text-sm font-medium text-rose-600" role="alert">{t(e.floor.message)}</p>}
      </div>
      <div className="col-span-2">
        <Field label="Street / colony / village" required error={e.colony?.message}>
          <input className={`input ${e.colony ? "input-error" : ""}`} autoComplete="address-line2" enterKeyHint="next" {...register(f("colony"))} />
        </Field>
      </div>
      <div className="col-span-2">
        <Field label="Near (landmark)" error={e.landmark?.message}>
          <input className="input" enterKeyHint="next" placeholder={t("e.g. near temple, school")} {...register(f("landmark"))} />
        </Field>
      </div>
      <details className="col-span-2 rounded-xl border border-slate-200 px-3 py-1">
        <summary className="flex min-h-[44px] cursor-pointer items-center text-base font-semibold text-brand-700">{t("More address details (optional)")}</summary>
        <div className="space-y-4 pb-3 pt-1">
          <Field label="Building name (if any)" error={e.building?.message}>
            <input className="input" enterKeyHint="next" {...register(f("building"))} />
          </Field>
          <Field label="PIN code (if known)" error={e.pincode?.message}>
            <input className={`input ${e.pincode ? "input-error" : ""}`} inputMode="numeric" pattern="[0-9]*" autoComplete="postal-code" enterKeyHint="next" maxLength={6} {...register(f("pincode"))} />
          </Field>
        </div>
      </details>
    </div>
  );
}

const FLOORS = ["Ground", "1", "2", "3", "4", "5+"];

/** Big buttons to choose the delivery area (the price of water depends on it). */
export function AreaPicker({ areas, value, onChange, error }: {
  areas: Area[]; value?: string | null; onChange: (id: string) => void; error?: string;
}) {
  const { t } = useT();
  return (
    <div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label={t("Your area")}>
        {areas.map((a) => (
          <label key={a.id} className="relative">
            <input type="radio" name="area-choice" value={a.id} className="peer sr-only" checked={value === a.id} onChange={() => onChange(a.id)} />
            <span data-raw className="flex min-h-[60px] cursor-pointer items-center rounded-xl border-2 border-slate-200 bg-white px-4 text-lg font-bold text-slate-800 peer-checked:border-brand-600 peer-checked:bg-brand-50 peer-checked:text-brand-800 peer-focus-visible:ring-2 peer-focus-visible:ring-brand-400">
              {a.name}
            </span>
          </label>
        ))}
      </div>
      {error && <p className="mt-2 text-sm font-medium text-rose-600" role="alert">{t(error)}</p>}
      <p className="mt-3 text-sm text-slate-500">{t("Price of water depends on your area.")}</p>
    </div>
  );
}

/** One row per water quality with +/- controls.  Prices are display-only; the server recalculates. */
export function QuantityPicker({ products, values, onChange, max, error, perDay, areaId }: {
  products: Product[]; values: Record<string, number>; onChange: (v: Record<string, number>) => void; max: number; error?: string; perDay?: boolean;
  /** Show the prices of this delivery area. */
  areaId?: string | null;
}) {
  const { t } = useT();
  max = Math.min(max || 100, perDay ? 200 : 500); // the server never accepts more per item
  const set = (id: string, q: number) => onChange({ ...values, [id]: Math.max(0, Math.min(max, q || 0)) });
  const total = products.reduce((s, p) => s + (values[p.id] || 0) * priceFor(p, areaId), 0);
  const cans = products.reduce((s, p) => s + (values[p.id] || 0), 0);
  if (products.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-sm text-slate-600" role="status">
        {t("No water is available to order right now. Please call us.")}
      </p>
    );
  }
  return (
    <div>
      <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
        {products.map((p) => (
          <div key={p.id} className={`flex items-center gap-3 p-3 ${p.available ? "" : "opacity-50"} ${(values[p.id] || 0) > 0 ? "bg-brand-50/40" : ""}`}>
            <div className="min-w-0 flex-1">
              <p className="text-base font-semibold leading-snug text-slate-800">{p.name}</p>
              <p className="text-base text-slate-600"><b className="text-brand-700">{inr(priceFor(p, areaId))}</b> <span className="text-sm">{t("per can")}</span>{!p.available && <span className="text-rose-600"> - {t("not available now")}</span>}</p>
            </div>
            <div className="flex items-center gap-1.5">
              <button type="button" className="btn-secondary !h-11 !w-11 !min-h-0 !rounded-full !p-0 text-xl" disabled={!p.available || !(values[p.id] > 0)} onClick={() => set(p.id, (values[p.id] || 0) - 1)} aria-label={t("Decrease {name}", { name: p.name })}>-</button>
              <input
                aria-label={t("{name} quantity", { name: p.name })}
                className="input !h-11 !min-h-0 !w-12 !px-1 text-center font-semibold"
                inputMode="numeric"
                pattern="[0-9]*"
                enterKeyHint="done"
                disabled={!p.available}
                value={values[p.id] ?? 0}
                onFocus={(e) => e.target.select()}
                onChange={(e) => set(p.id, parseInt(e.target.value.replace(/\D/g, ""), 10))}
              />
              <button type="button" className="btn-primary !h-11 !w-11 !min-h-0 !rounded-full !p-0 text-xl" disabled={!p.available} onClick={() => set(p.id, (values[p.id] || 0) + 1)} aria-label={t("Increase {name}", { name: p.name })}>+</button>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-2 flex items-center justify-between text-base">
        <span className="text-slate-600">{perDay ? t("{n} can(s) every day", { n: cans }) : t("{n} can(s)", { n: cans })}</span>
        <span className="font-bold text-brand-800">{inr(total)}{perDay ? ` ${t("per day")}` : ""}</span>
      </div>
      {error && <p className="mt-1 text-sm font-medium text-rose-600" role="alert">{t(error)}</p>}
    </div>
  );
}

/** Paying for an order: one big "pay with UPI app" button, then send the payment photo on WhatsApp. */
export function PaymentPanel({ order, base, onChanged }: { order: any; base: string; onChanged: () => void }) {
  const { t } = useT();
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
    if (!/^[A-Za-z0-9\-_/]{6,40}$/.test(ref.trim())) return toast.error("Enter the UPI number correctly (6 to 40 letters or digits)");
    setBusy(true);
    try { await post(`${base}/payment`, { transaction_ref: ref.trim() }); toast.success("Thank you. We will check your payment soon."); setRef(""); onChanged(); }
    catch (e) { toast.error(parseError(e).message); } finally { setBusy(false); }
  }
  async function uploadShot() {
    if (!file) return toast.error("First choose the payment photo");
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) return toast.error("Only a photo (JPG, PNG or WEBP) can be sent");
    if (file.size > 5 * 1024 * 1024) return toast.error("The photo is too big (more than 5 MB)");
    const fd = new FormData();
    fd.append("screenshot", file);
    if (ref.trim()) fd.append("transaction_ref", ref.trim());
    setBusy(true);
    try { await http.post(`${base}/payment/screenshot`, fd); toast.success("Photo sent. We will check your payment soon."); setFile(null); setRef(""); onChanged(); }
    catch (e) { toast.error(parseError(e).message); } finally { setBusy(false); }
  }

  return (
    <div className="card overflow-hidden">
      <div className="bg-gradient-to-r from-brand-700 to-aqua-600 px-5 py-4 text-white">
        <p className="text-base text-white/90">{t("Money to pay")}</p>
        <p className="text-4xl font-extrabold">{inr(pay.amount)}</p>
      </div>
      <div className="space-y-5 p-4 sm:p-5">
        {submitted && order.payment_submission && (
          <div className="flex items-start gap-2 rounded-xl bg-sky-50 p-3 text-base text-sky-900">
            <CheckCircle2 size={22} className="mt-0.5 shrink-0" />
            <span>{t("We got your payment details. We are checking it. You do not need to do anything.")}</span>
          </div>
        )}
        {order.payment_status === "FAILED" && <p className="rounded-xl bg-rose-50 p-3 text-base text-rose-800">{t("We could not find your last payment. Please pay again or call us.")}</p>}

        {!pay.upi_configured ? (
          <p className="rounded-xl bg-amber-50 p-3 text-base text-amber-900">{t("Online payment is not ready yet. Please talk to us on WhatsApp or pay cash at delivery.")}</p>
        ) : (
          <section className="space-y-3">
            <p className="text-lg font-bold"><span className="mr-2 inline-flex h-7 w-7 items-center justify-center rounded-full bg-brand-600 text-sm text-white">1</span>{t("Pay with any UPI app")}</p>
            {pay.upi_uri && (
              <a href={pay.upi_uri} className="btn-primary btn-lg w-full md:hidden"><Smartphone size={20} /> {t("Pay {amount} now", { amount: inr(pay.amount) })}</a>
            )}
            <p className="text-sm text-slate-500 md:hidden">{t("This opens Google Pay / PhonePe / Paytm with the amount filled in.")}</p>
            {qrVisible ? (
              <div className="flex flex-col items-center gap-2">
                {qr ? <img src={qr} alt={t("UPI QR code for {amount}", { amount: inr(pay.amount) })} className="h-56 w-56 rounded-xl border border-slate-100" /> : qrErr ? <p className="text-base text-rose-600">{t("Could not load the QR code.")}</p> : <Spinner label="" />}
                <p className="text-center text-sm text-slate-500">{t("Scan this with any UPI app. The amount is already filled in.")}</p>
              </div>
            ) : (
              <button type="button" className="btn-secondary w-full" onClick={() => setShowQr(true)}><QrCode size={18} /> {t("Show QR code (to pay from another phone)")}</button>
            )}
          </section>
        )}

        <section className="space-y-3">
          <p className="text-lg font-bold"><span className="mr-2 inline-flex h-7 w-7 items-center justify-center rounded-full bg-emerald-600 text-sm text-white">2</span>{t("After paying, send us the payment photo")}</p>
          {pay.whatsapp_link ? (
            <a href={pay.whatsapp_link} target="_blank" rel="noreferrer" className="btn-lg btn w-full bg-emerald-600 text-white hover:bg-emerald-700"><MessageCircle size={20} /> {t("Send photo on WhatsApp")}</a>
          ) : (
            <p className="text-base text-slate-500">{t("WhatsApp number is not set yet.")}</p>
          )}
          <details className="rounded-xl border border-slate-200 p-3">
            <summary className="flex min-h-[44px] cursor-pointer items-center text-base font-semibold text-brand-700">{t("Other ways to tell us you paid")}</summary>
            <div className="mt-3 space-y-4">
              <div className="space-y-2">
                <Field label="Payment photo from this phone" hint="JPG / PNG photo, up to 5 MB">
                  <input type="file" accept="image/jpeg,image/png,image/webp" className="input !p-2" onChange={(e) => setFile(e.target.files?.[0] || null)} />
                </Field>
                <button className="btn-secondary w-full" disabled={busy || !file} onClick={uploadShot}><Camera size={18} /> {t("Send photo")}</button>
              </div>
              <div className="space-y-2">
                <Field label="UPI number (12 digits, from the payment message)">
                  <input className="input" inputMode="numeric" value={ref} onChange={(e) => setRef(e.target.value)} placeholder={t("e.g. 412345678901")} />
                </Field>
                <button className="btn-secondary w-full" disabled={busy || !ref} onClick={submitRef}>{t("Send UPI number")}</button>
              </div>
            </div>
          </details>
        </section>
        {pay.instructions && <p className="rounded-lg bg-slate-50 p-3 text-base text-slate-700">{t(pay.instructions)}</p>}
        <p className="text-sm text-slate-500">{t("We check every payment ourselves. Your order is confirmed after that.")}</p>
      </div>
    </div>
  );
}
