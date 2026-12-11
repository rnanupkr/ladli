import { zodResolver } from "@hookform/resolvers/zod";
import { CheckCircle2, ChevronLeft, ChevronRight, Copy, MessageCircle, PackageSearch } from "lucide-react";
import { ReactNode, useEffect, useRef, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { Link, useSearchParams } from "react-router-dom";
import { AddressFields, AreaPicker, PaymentPanel, QuantityPicker } from "../../components/forms";
import { ItemsTable, OrderSummary, OrderTimeline } from "../../components/OrderSummary";
import SubscriptionForm from "../../components/SubscriptionForm";
import { useToast } from "../../components/Toast";
import { ErrorBox, Field, Spinner, StickyCta } from "../../components/ui";
import { useAuth } from "../../context/AuthContext";
import { priceFor, useConfig } from "../../context/ConfigContext";
import { slotError, useSchedule } from "../../hooks/useSchedule";
import { useT } from "../../i18n";
import { get, http, parseError } from "../../services/api";
import { addDays, fmtDate, fmtTime, inr } from "../../utils/format";
import { orderSchema } from "../../utils/schemas";

const uuid = () => (crypto as any).randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}-${Math.random().toString(16).slice(2)}`;

export default function PlaceOrder() {
  const { t } = useT();
  const [params, setParams] = useSearchParams();
  const sub = params.get("type") === "subscription";
  return (
    <div className="mx-auto max-w-3xl px-3 py-4 sm:px-4 sm:py-8">
      <div className="mb-4 grid grid-cols-2 gap-1 rounded-2xl bg-slate-100 p-1 text-base font-semibold" role="tablist">
        <button role="tab" aria-selected={!sub} className={`min-h-[52px] rounded-xl px-2 py-2 ${!sub ? "bg-white text-brand-700 shadow" : "text-slate-500"}`} onClick={() => setParams({})}>{t("Order once")}</button>
        <button role="tab" aria-selected={sub} className={`min-h-[52px] rounded-xl px-2 py-2 ${sub ? "bg-white text-brand-700 shadow" : "text-slate-500"}`} onClick={() => setParams({ type: "subscription" })}>{t("Water every day")}</button>
      </div>
      {sub ? <SubscriptionForm /> : <OneTimeOrder />}
    </div>
  );
}

type StepKey = "area" | "water" | "contact" | "address" | "time" | "review";
const STEP_TITLES: Record<StepKey, string> = {
  area: "Which area do you live in?",
  water: "How much water do you want?",
  contact: "Your name and mobile number",
  address: "Where should we bring the water?",
  time: "When should we bring it?",
  review: "Check and confirm",
};
const ADDRESS_FIELDS = ["house_no", "colony", "floor", "building", "landmark", "pincode"];

function Progress({ steps, step }: { steps: StepKey[]; step: number }) {
  const { t } = useT();
  return (
    <div className="mb-4">
      <p className="text-sm font-semibold text-slate-500">{t("Step {n} of {total}", { n: step + 1, total: steps.length })}</p>
      <div className="mt-1.5 grid gap-1.5" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }} aria-hidden>
        {steps.map((_, i) => <span key={i} className={`h-2 rounded-full ${i <= step ? "bg-brand-600" : "bg-slate-200"}`} />)}
      </div>
      <h1 className="mt-3 text-2xl font-extrabold leading-tight">{t(STEP_TITLES[steps[step]])}</h1>
    </div>
  );
}

function ReviewRow({ label, children, onChange }: { label: string; children: ReactNode; onChange: () => void }) {
  const { t } = useT();
  return (
    <div className="flex items-start justify-between gap-3 border-b border-slate-100 py-3 last:border-0">
      <div className="min-w-0">
        <p className="text-sm text-slate-500">{t(label)}</p>
        <div className="text-base font-semibold">{children}</div>
      </div>
      <button type="button" className="btn-secondary btn-sm shrink-0" onClick={onChange}>{t("Change")}</button>
    </div>
  );
}

function OneTimeOrder() {
  const { t } = useT();
  const { user } = useAuth();
  const { products, areas, settings, ready } = useConfig();
  const { sched, error: schedError, refresh } = useSchedule();
  const [step, setStep] = useState(0);
  const [slotTouched, setSlotTouched] = useState(false);
  const [placed, setPlaced] = useState<any | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [saved, setSaved] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const idemKey = useRef(uuid());
  const customer = user?.role === "customer" ? user : null;

  const { register, control, setValue, setError, clearErrors, getValues, trigger, formState: { errors } } = useForm<any>({
    resolver: zodResolver(orderSchema) as any,
    defaultValues: {
      customer: { name: "", mobile: "", email: "" },
      address: { house_no: "", colony: "", floor: "", building: "", landmark: "", pincode: "", area_id: "" },
      quantities: {}, delivery_date: "", delivery_time: "", instructions: "",
    },
  });
  const err: any = errors;

  const askArea = areas.length > 1;
  const steps: StepKey[] = askArea ? ["area", "water", "contact", "address", "time", "review"] : ["water", "contact", "address", "time", "review"];
  const cur = steps[step] || steps[0];
  const at = (k: StepKey) => Math.max(0, steps.indexOf(k));

  const watched = useWatch({ control, name: "quantities" }) as Record<string, number> | undefined;
  const areaId = (useWatch({ control, name: "address.area_id" }) as string | undefined) || null;
  const area = areas.find((x) => x.id === areaId);
  const cartCans = Object.values(watched || {}).reduce((n, q) => n + (Number(q) || 0), 0);
  const cartTotal = products.reduce((s, p) => s + (Number(watched?.[p.id]) || 0) * priceFor(p, areaId), 0);

  useEffect(() => {
    if (areas.length === 1) setValue("address.area_id", areas[0].id);
  }, [areas]); // eslint-disable-line

  useEffect(() => {
    if (sched && !slotTouched) {
      setValue("delivery_date", sched.default_date);
      setValue("delivery_time", sched.default_time);
    }
  }, [sched]); // eslint-disable-line
  useEffect(() => {
    if (customer) {
      setValue("customer.name", customer.name || "");
      setValue("customer.mobile", customer.mobile || "");
      setValue("customer.email", customer.email || "");
      get("/customer/addresses").then((r) => setSaved(r.data)).catch(() => {});
    }
  }, [customer?.id]); // eslint-disable-line

  function go(n: number) {
    setStep(n);
    window.scrollTo({ top: 0 });
  }

  /** Re-read server time: untouched default slots always become exactly "now + lead time". */
  async function checkedSlot(): Promise<{ date: string; time: string } | null> {
    const s = await refresh();
    let date = getValues("delivery_date"), time = getValues("delivery_time");
    if (s && !slotTouched) {
      date = s.default_date; time = s.default_time;
      setValue("delivery_date", date);
      setValue("delivery_time", time);
    }
    const bad = slotError(date, time, s);
    if (bad) {
      setSlotTouched(true);
      setError("delivery_time", { message: bad });
      return null;
    }
    return { date, time };
  }

  async function next() {
    setServerError(null);
    if (cur === "area") {
      if (!areaId) { setError("address.area_id", { message: "Choose your area" }); return; }
      clearErrors("address.area_id");
    } else if (cur === "water") {
      if (cartCans === 0) { setError("quantities", { message: "Select at least one can" }); return; }
      clearErrors("quantities");
    } else if (cur === "contact") {
      if (!(await trigger(["customer.name", "customer.mobile", "customer.email"]))) return;
    } else if (cur === "address") {
      if (!(await trigger(ADDRESS_FIELDS.map((k) => `address.${k}`)))) return;
    } else if (cur === "time") {
      if (!(await trigger(["delivery_date", "delivery_time", "instructions"]))) return;
      if (!(await checkedSlot())) return;
    }
    go(step + 1);
  }

  async function confirm() {
    setServerError(null);
    setBusy(true);
    try {
      const slot = await checkedSlot();
      if (!slot) { go(at("time")); return; }
      const v = getValues();
      const nullify = (o: any) => Object.fromEntries(Object.entries(o).map(([k, val]) => [k, val === "" ? null : val]));
      const payload = {
        customer: nullify(v.customer),
        address: nullify(v.address),
        items: Object.entries(v.quantities).map(([product_id, quantity]) => ({ product_id, quantity: Number(quantity) })).filter((i) => i.quantity > 0),
        delivery_date: slot.date, delivery_time: slot.time,
        instructions: v.instructions || null,
      };
      const res = await http.post("/public/orders", payload, { headers: { "Idempotency-Key": idemKey.current } });
      setPlaced(res.data.data);
      idemKey.current = uuid();
      window.scrollTo({ top: 0 });
    } catch (e) {
      const f = parseError(e);
      setServerError(f.message);
      if (f.code === "INVALID_DELIVERY_SLOT") { setError("delivery_time", { message: f.message }); refresh(); go(at("time")); }
      else if (f.status === 422 && f.details?.length) {
        f.details.forEach((d) => d.field && setError(d.field as any, { message: d.message }));
        const field = f.details[0].field || "";
        go(at(field === "address.area_id" ? (askArea ? "area" : "address") : field.startsWith("customer") ? "contact" : field.startsWith("address") ? "address" : field.startsWith("delivery") ? "time" : "water"));
      }
    } finally {
      setBusy(false);
    }
  }

  if (placed) return <OrderPlaced order={placed} loggedIn={!!customer} />;
  if (!ready) return <Spinner />;

  const day = (d: string) => (sched && d === sched.min_date ? t("Today") : sched && d === addDays(sched.min_date, 1) ? t("Tomorrow") : fmtDate(d));
  const v = getValues();
  const lines = products.filter((p) => Number(v.quantities?.[p.id]) > 0).map((p) => ({ product_id: p.id, name: p.name, quantity: Number(v.quantities[p.id]), unit_price: priceFor(p, areaId) }));
  const a = v.address || {};

  return (
    <div className="pb-28 md:pb-0">
      <Progress steps={steps} step={step} />
      {schedError && <ErrorBox message={schedError} />}

      <div className="card space-y-4 p-4 sm:p-5">
        {cur === "area" && (
          <AreaPicker areas={areas} value={areaId} onChange={(id) => { setValue("address.area_id", id); clearErrors("address.area_id"); }} error={err.address?.area_id?.message} />
        )}

        {cur === "water" && (
          <Controller control={control} name="quantities" render={({ field }) => (
            <QuantityPicker products={products} areaId={areaId} values={field.value || {}} onChange={(q) => { field.onChange(q); clearErrors("quantities"); }} max={settings.max_quantity_per_item} error={err.quantities?.message as string} />
          )} />
        )}

        {cur === "contact" && (
          <>
            <Field label="Your name" required error={err.customer?.name?.message}>
              <input className={`input ${err.customer?.name ? "input-error" : ""}`} autoComplete="name" enterKeyHint="next" {...register("customer.name")} />
            </Field>
            <Field label="Mobile number" required error={err.customer?.mobile?.message} hint="10 digits. We will call on this number.">
              <input className={`input text-lg tracking-wider ${err.customer?.mobile ? "input-error" : ""}`} type="tel" inputMode="numeric" pattern="[0-9]*" autoComplete="tel-national" enterKeyHint="next" {...register("customer.mobile")} />
            </Field>
          </>
        )}

        {cur === "address" && (
          <>
            {saved.length > 0 && (
              <div>
                <p className="label">{t("Use a saved address")}</p>
                <div className="space-y-2">
                  {saved.map((s) => (
                    <button key={s.id} type="button" className="btn-secondary w-full justify-start text-left" onClick={() => { ADDRESS_FIELDS.forEach((k) => setValue(`address.${k}`, s[k] || "", { shouldValidate: true })); if (s.area_id && areas.some((x) => x.id === s.area_id)) setValue("address.area_id", s.area_id); }}>
                      {s.label} - {s.house_no}, {s.colony}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <AddressFields register={register} errors={errors} />
          </>
        )}

        {cur === "time" && (
          <>
            <div className="space-y-2" role="radiogroup" aria-label={t("Delivery time")}>
              <label className={`flex min-h-[64px] cursor-pointer items-center gap-3 rounded-xl border-2 p-3 ${!slotTouched ? "border-brand-600 bg-brand-50" : "border-slate-200"}`}>
                <input type="radio" name="slot-choice" className="h-5 w-5 accent-brand-600" checked={!slotTouched} onChange={async () => { const s = await refresh(); if (s) { setValue("delivery_date", s.default_date); setValue("delivery_time", s.default_time); } clearErrors(["delivery_date", "delivery_time"]); setSlotTouched(false); }} />
                <span>
                  <span className="block text-base font-bold">{t("As early as possible")}</span>
                  {sched && <span className="block text-base text-slate-700">{day(sched.default_date)}, {fmtTime(sched.default_time)}</span>}
                </span>
              </label>
              <label className={`flex min-h-[64px] cursor-pointer items-center gap-3 rounded-xl border-2 p-3 ${slotTouched ? "border-brand-600 bg-brand-50" : "border-slate-200"}`}>
                <input type="radio" name="slot-choice" className="h-5 w-5 accent-brand-600" checked={slotTouched} onChange={() => setSlotTouched(true)} />
                <span className="block text-base font-bold">{t("Choose another day and time")}</span>
              </label>
            </div>
            {slotTouched && (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Date" required error={err.delivery_date?.message}>
                  <input type="date" className={`input ${err.delivery_date ? "input-error" : ""}`} min={sched?.min_date} max={sched?.max_date} {...register("delivery_date")} />
                </Field>
                <Field label="Time" required error={err.delivery_time?.message}>
                  <input type="time" className={`input ${err.delivery_time ? "input-error" : ""}`} {...register("delivery_time")} />
                </Field>
              </div>
            )}
            {!slotTouched && err.delivery_time?.message && <p className="text-sm font-medium text-rose-600" role="alert">{t(err.delivery_time.message)}</p>}
            <Field label="Any message for the delivery person? (optional)" error={err.instructions?.message}>
              <textarea rows={2} className="input" placeholder={t("e.g. call before coming")} {...register("instructions")} />
            </Field>
          </>
        )}

        {cur === "review" && (
          <>
            <ItemsTable items={lines} total={cartTotal} />
            <button type="button" className="btn-secondary btn-sm" onClick={() => go(at("water"))}>{t("Change water")}</button>
            <div>
              {askArea && <ReviewRow label="Area" onChange={() => go(at("area"))}><span data-raw>{area?.name}</span></ReviewRow>}
              <ReviewRow label="Name and mobile" onChange={() => go(at("contact"))}>{v.customer?.name}, {v.customer?.mobile}</ReviewRow>
              <ReviewRow label="Address" onChange={() => go(at("address"))}>
                {a.house_no}, {a.building && `${a.building}, `}{a.colony}, {a.floor === "Ground" ? t("Ground floor") : t("Floor {n}", { n: a.floor })}{a.landmark && `, ${t("near {place}", { place: a.landmark })}`}
              </ReviewRow>
              <ReviewRow label="When" onChange={() => go(at("time"))}>{day(v.delivery_date)}, {fmtTime(v.delivery_time)}</ReviewRow>
              {v.instructions && <ReviewRow label="Message" onChange={() => go(at("time"))}>{v.instructions}</ReviewRow>}
            </div>
            <p className="rounded-xl bg-amber-50 p-3 text-base text-amber-900">{t("After you confirm, we will check your order. Then you can pay by UPI.")}</p>
          </>
        )}
      </div>

      {serverError && <div className="mt-4"><ErrorBox message={serverError} /></div>}

      <StickyCta summary={cartCans > 0 ? <><p className="text-xs text-slate-500">{t("{n} can(s)", { n: cartCans })}</p><p className="text-lg font-extrabold text-brand-700">{inr(cartTotal)}</p></> : undefined}>
        <div className="mt-0 flex gap-2 md:mt-5">
          {step > 0 && (
            <button type="button" className="btn-secondary btn-lg px-3" onClick={() => go(step - 1)} disabled={busy}>
              <ChevronLeft size={20} /> {t("Back")}
            </button>
          )}
          {step < steps.length - 1 ? (
            <button type="button" className="btn-primary btn-lg flex-1" onClick={next}>
              {t("Next")} <ChevronRight size={20} />
            </button>
          ) : (
            <button type="button" className="btn-primary btn-lg flex-1" onClick={confirm} disabled={busy}>
              <CheckCircle2 size={20} /> {busy ? t("Please wait...") : t("Confirm order")}
            </button>
          )}
        </div>
      </StickyCta>
    </div>
  );
}

function OrderPlaced({ order: initial, loggedIn }: { order: any; loggedIn: boolean }) {
  const { t } = useT();
  const [order, setOrder] = useState(initial);
  const toast = useToast();
  const base = loggedIn ? `/customer/orders/${order.id}` : `/public/track/${order.tracking_token}`;
  async function reload() {
    const r = await get(base);
    setOrder((o: any) => ({ ...o, payment_status: r.data.payment_status, payment_submission: r.data.payment_submission, status: r.data.status, delivery_status: r.data.delivery_status, payment: r.data.payment }));
  }
  const url = `${window.location.origin}/track/${order.tracking_token}`;
  const share = `https://wa.me/?text=${encodeURIComponent(t("My water order {ref}. See it here: {url}", { ref: order.order_ref, url }))}`;
  return (
    <div className="space-y-4">
      <div className="card bg-gradient-to-br from-emerald-50 to-aqua-50 p-5 text-center">
        <CheckCircle2 size={56} className="mx-auto text-emerald-600" aria-hidden />
        <h1 className="mt-2 text-2xl font-extrabold">{t("Your order has reached us")}</h1>
        <p className="mt-1 text-base text-slate-600">{t("Order number")}: <b className="text-slate-900">{order.order_ref}</b></p>
        <p className="mt-2 text-base text-slate-700">{t("We will check it soon. Please pay below.")}</p>
      </div>

      {order.tracking_token && (
        <div className="card space-y-3 p-4">
          <p className="text-base font-semibold">{t("Keep this link to see your order later")}</p>
          <a href={share} target="_blank" rel="noreferrer" className="btn-lg flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 font-semibold text-white"><MessageCircle size={20} /> {t("Send link to my WhatsApp")}</a>
          <div className="grid grid-cols-2 gap-2">
            <button className="btn-secondary" onClick={() => { navigator.clipboard?.writeText(url); toast.success("Link copied"); }}><Copy size={16} /> {t("Copy link")}</button>
            <Link className="btn-secondary" to={`/track/${order.tracking_token}`}><PackageSearch size={16} /> {t("See my order")}</Link>
          </div>
        </div>
      )}

      {order.show_payment !== false && ["PENDING", "FAILED", "PAYMENT_SUBMITTED"].includes(order.payment_status) && order.payment && <PaymentPanel order={order} base={base} onChanged={reload} />}
      <div className="card p-4 sm:p-5"><OrderTimeline order={order} /></div>
      <div className="card p-4 sm:p-5"><h2 className="mb-3 text-lg font-semibold">{t("Order details")}</h2><OrderSummary order={order} /></div>
      <div className="grid grid-cols-2 gap-3 sm:flex">
        <Link to="/" className="btn-secondary">{t("Back to home")}</Link>
        {loggedIn && <Link to={`/account/orders/${order.id}`} className="btn-primary">{t("My orders")}</Link>}
      </div>
    </div>
  );
}
