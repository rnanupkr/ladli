import { zodResolver } from "@hookform/resolvers/zod";
import { Copy, ExternalLink } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { Link, useSearchParams } from "react-router-dom";
import { AddressFields, PaymentPanel, QuantityPicker } from "../../components/forms";
import { ItemsTable, OrderSummary, OrderTimeline } from "../../components/OrderSummary";
import SubscriptionForm from "../../components/SubscriptionForm";
import { useToast } from "../../components/Toast";
import { ErrorBox, Field, PageHeader, Spinner, StickyCta } from "../../components/ui";
import { useAuth } from "../../context/AuthContext";
import { useConfig } from "../../context/ConfigContext";
import { slotError, useSchedule } from "../../hooks/useSchedule";
import { get, http, parseError } from "../../services/api";
import { fmtDate, fmtTime, inr } from "../../utils/format";
import { orderSchema } from "../../utils/schemas";

const uuid = () => (crypto as any).randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}-${Math.random().toString(16).slice(2)}`;

export default function PlaceOrder() {
  const [params, setParams] = useSearchParams();
  const sub = params.get("type") === "subscription";
  return (
    <div className="mx-auto max-w-3xl px-3 py-4 sm:px-4 sm:py-8">
      <PageHeader title={sub ? "Monthly subscription" : "Place an order"} subtitle={sub ? "Daily delivery, billed per delivery." : "No account needed. Review everything before you confirm."} />
      <div className="mb-5 grid grid-cols-2 rounded-xl bg-slate-100 p-1 text-sm font-semibold" role="tablist">
        <button role="tab" aria-selected={!sub} className={`min-h-[44px] rounded-lg py-2 ${!sub ? "bg-white shadow text-brand-700" : "text-slate-500"}`} onClick={() => setParams({})}>One-time order</button>
        <button role="tab" aria-selected={sub} className={`min-h-[44px] rounded-lg py-2 ${sub ? "bg-white shadow text-brand-700" : "text-slate-500"}`} onClick={() => setParams({ type: "subscription" })}>Monthly subscription</button>
      </div>
      {sub ? <SubscriptionForm /> : <OneTimeOrder />}
    </div>
  );
}

function OneTimeOrder() {
  const { user } = useAuth();
  const { products, settings, ready } = useConfig();
  const { sched, error: schedError, refresh } = useSchedule();
  const toast = useToast();
  const [slotTouched, setSlotTouched] = useState(false);
  const [review, setReview] = useState<any | null>(null);
  const [placed, setPlaced] = useState<any | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [saved, setSaved] = useState<any[]>([]);
  const idemKey = useRef(uuid());
  const customer = user?.role === "customer" ? user : null;

  const { register, handleSubmit, control, setValue, setError, getValues, formState: { errors, isSubmitting } } = useForm<any>({
    resolver: zodResolver(orderSchema) as any,
    defaultValues: {
      customer: { name: "", mobile: "", email: "" },
      address: { house_no: "", colony: "", floor: "", building: "", landmark: "", pincode: "" },
      quantities: {}, delivery_date: "", delivery_time: "", instructions: "",
    },
  });

  const watched = useWatch({ control, name: "quantities" }) as Record<string, number> | undefined;
  const cartCans = Object.values(watched || {}).reduce((n, q) => n + (Number(q) || 0), 0);
  const cartTotal = products.reduce((t, p) => t + (Number(watched?.[p.id]) || 0) * p.price, 0);

  // Preselect the default delivery slot (exactly lead time from now) once the server has told us.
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

  /** Re-read server time: untouched default slots always become exactly "now + lead time". */
  async function currentSlot() {
    const s = await refresh();
    if (s && !slotTouched) {
      setValue("delivery_date", s.default_date);
      setValue("delivery_time", s.default_time);
    }
    return s;
  }

  async function onReview(values: any) {
    setServerError(null);
    const s = await currentSlot();
    const date = slotTouched ? values.delivery_date : s?.default_date || values.delivery_date;
    const time = slotTouched ? values.delivery_time : s?.default_time || values.delivery_time;
    const bad = slotError(date, time, s);
    if (bad) {
      setError("delivery_time", { message: bad });
      return;
    }
    setReview({ ...values, delivery_date: date, delivery_time: time });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function confirm() {
    setServerError(null);
    const s = await currentSlot();
    let { delivery_date: date, delivery_time: time } = review;
    if (!slotTouched && s) { date = s.default_date; time = s.default_time; }
    const bad = slotError(date, time, s);
    if (bad) { setReview(null); setError("delivery_time", { message: bad }); return; }
    const nullify = (o: any) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v === "" ? null : v]));
    const payload = {
      customer: nullify(review.customer),
      address: nullify(review.address),
      items: Object.entries(review.quantities).map(([product_id, quantity]) => ({ product_id, quantity: Number(quantity) })).filter((i) => i.quantity > 0),
      delivery_date: date, delivery_time: time,
      instructions: review.instructions || null,
    };
    try {
      const res = await http.post("/public/orders", payload, { headers: { "Idempotency-Key": idemKey.current } });
      setPlaced(res.data.data);
      idemKey.current = uuid();
      window.scrollTo({ top: 0 });
    } catch (e) {
      const f = parseError(e);
      setServerError(f.message);
      if (f.code === "INVALID_DELIVERY_SLOT") { setReview(null); setError("delivery_time", { message: f.message }); refresh(); }
      else if (f.status === 422) { f.details?.forEach((d) => d.field && setError(d.field as any, { message: d.message })); setReview(null); }
    }
  }

  if (placed) return <OrderPlaced order={placed} loggedIn={!!customer} />;
  if (!ready) return <Spinner />;

  if (review) {
    const lines = products.filter((p) => Number(review.quantities[p.id]) > 0).map((p) => ({ product_id: p.id, name: p.name, quantity: Number(review.quantities[p.id]), unit_price: p.price }));
    const total = lines.reduce((s, l) => s + l.quantity * l.unit_price, 0);
    return (
      <div className="space-y-4 pb-24 sm:space-y-5 md:pb-0">
        <div className="card space-y-4 p-4 sm:p-5">
          <h2 className="text-lg font-semibold">Review your order</h2>
          <ItemsTable items={lines} total={total} />
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div><dt className="text-slate-500">Name</dt><dd className="font-medium">{review.customer.name}</dd></div>
            <div><dt className="text-slate-500">Mobile</dt><dd className="font-medium">{review.customer.mobile}</dd></div>
            <div className="sm:col-span-2"><dt className="text-slate-500">Delivery address</dt><dd className="font-medium">{review.address.house_no}, {review.address.building && `${review.address.building}, `}{review.address.colony}, Floor {review.address.floor}{review.address.landmark && `, near ${review.address.landmark}`}, Jaipur</dd></div>
            <div><dt className="text-slate-500">Delivery date</dt><dd className="font-medium">{fmtDate(review.delivery_date)}</dd></div>
            <div><dt className="text-slate-500">Delivery time</dt><dd className="font-medium">{fmtTime(review.delivery_time)}</dd></div>
            {review.instructions && <div className="sm:col-span-2"><dt className="text-slate-500">Instructions</dt><dd>{review.instructions}</dd></div>}
          </dl>
          <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">The final amount is calculated by our server using current prices. Your order is confirmed after our team approves it.</p>
        </div>
        {serverError && <ErrorBox message={serverError} />}
        <StickyCta summary={<><p className="text-xs text-slate-500">Total</p><p className="text-lg font-extrabold text-brand-700">{inr(total)}</p></>}>
          <div className="flex flex-col-reverse gap-2 md:flex-row md:justify-between md:gap-3">
            <button className="btn-secondary" onClick={() => setReview(null)} disabled={isSubmitting}>Edit order</button>
            <button className="btn-primary btn-lg" onClick={confirm}>Confirm and place order</button>
          </div>
        </StickyCta>
      </div>
    );
  }

  const markTouched = () => setSlotTouched(true);
  return (
    <form onSubmit={handleSubmit(onReview)} className="space-y-4 pb-24 sm:space-y-6 md:pb-0" noValidate>
      {schedError && <ErrorBox message={schedError} />}
      <section className="card space-y-4 p-4 sm:p-5">
        <h2 className="font-semibold">1. Choose your water</h2>
        <Controller control={control} name="quantities" render={({ field }) => (
          <QuantityPicker products={products} values={field.value || {}} onChange={field.onChange} max={settings.max_quantity_per_item} error={(errors as any).quantities?.message as string} />
        )} />
      </section>

      <section className="card space-y-4 p-4 sm:p-5">
        <h2 className="font-semibold">2. Your details</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" required error={(errors as any).customer?.name?.message}>
            <input className={`input ${(errors as any).customer?.name ? "input-error" : ""}`} autoComplete="name" enterKeyHint="next" {...register("customer.name")} />
          </Field>
          <Field label="Mobile number" required error={(errors as any).customer?.mobile?.message} hint="10-digit Indian mobile number">
            <input className={`input ${(errors as any).customer?.mobile ? "input-error" : ""}`} type="tel" inputMode="numeric" pattern="[0-9]*" autoComplete="tel-national" enterKeyHint="next" {...register("customer.mobile")} />
          </Field>
          <Field label="Email (optional)" error={(errors as any).customer?.email?.message}>
            <input className="input" type="email" autoComplete="email" {...register("customer.email")} />
          </Field>
        </div>
      </section>

      <section className="card space-y-4 p-4 sm:p-5">
        <h2 className="font-semibold">3. Delivery address</h2>
        {saved.length > 0 && (
          <Field label="Use a saved address">
            <select className="input" defaultValue="" onChange={(e) => { const a = saved.find((s) => s.id === e.target.value); if (a) ["house_no", "colony", "floor", "building", "landmark", "pincode"].forEach((k) => setValue(`address.${k}`, a[k] || "")); }}>
              <option value="">Select...</option>
              {saved.map((a) => <option key={a.id} value={a.id}>{a.label} - {a.house_no}, {a.colony}</option>)}
            </select>
          </Field>
        )}
        <AddressFields register={register} errors={errors} />
      </section>

      <section className="card space-y-4 p-4 sm:p-5">
        <h2 className="font-semibold">4. Delivery date and time</h2>
        <div className="grid grid-cols-2 gap-3 sm:gap-4">
          <Field label="Date" required error={(errors as any).delivery_date?.message}>
            <input type="date" className={`input ${(errors as any).delivery_date ? "input-error" : ""}`} min={sched?.min_date} max={sched?.max_date} {...register("delivery_date", { onChange: markTouched })} />
          </Field>
          <Field label="Time" required error={(errors as any).delivery_time?.message}>
            <input type="time" className={`input ${(errors as any).delivery_time ? "input-error" : ""}`} {...register("delivery_time", { onChange: markTouched })} />
          </Field>
        </div>
        {sched && (
          <p className="text-xs text-slate-500">
            Earliest slot: {fmtDate(sched.default_date)} {fmtTime(sched.default_time)} ({sched.lead_time_minutes / 60} hours from now). Bookings open up to {sched.booking_horizon_days} days ahead.
            {slotTouched && <button type="button" className="ml-2 font-semibold text-brand-700 underline" onClick={async () => { const s = await refresh(); if (s) { setValue("delivery_date", s.default_date); setValue("delivery_time", s.default_time); setSlotTouched(false); } }}>Use earliest slot</button>}
          </p>
        )}
        <Field label="Additional delivery instructions (optional)" error={(errors as any).instructions?.message}>
          <textarea rows={2} className="input" {...register("instructions")} />
        </Field>
      </section>

      {serverError && <ErrorBox message={serverError} />}
      <StickyCta summary={cartCans > 0 ? <><p className="text-xs text-slate-500">{cartCans} can{cartCans > 1 ? "s" : ""}</p><p className="text-lg font-extrabold text-brand-700">{inr(cartTotal)}</p></> : undefined}>
        <button className="btn-primary btn-lg w-full" type="submit" disabled={isSubmitting}>Review order</button>
      </StickyCta>
    </form>
  );
}

function OrderPlaced({ order: initial, loggedIn }: { order: any; loggedIn: boolean }) {
  const [order, setOrder] = useState(initial);
  const toast = useToast();
  const base = loggedIn ? `/customer/orders/${order.id}` : `/public/track/${order.tracking_token}`;
  async function reload() {
    const r = await get(base);
    setOrder((o: any) => ({ ...o, payment_status: r.data.payment_status, payment_submission: r.data.payment_submission, status: r.data.status, delivery_status: r.data.delivery_status, payment: r.data.payment }));
  }
  const url = `${window.location.origin}/track/${order.tracking_token}`;
  return (
    <div className="space-y-5">
      <div className="card bg-gradient-to-r from-emerald-50 to-aqua-50 p-5">
        <p className="text-sm font-semibold text-emerald-700">Order received</p>
        <h2 className="text-2xl font-extrabold">{order.order_ref}</h2>
        <p className="mt-1 text-sm text-slate-600">Your order is awaiting approval. Please complete the payment below so we can confirm it quickly.</p>
        {order.tracking_token && (
          <div className="mt-3 rounded-xl bg-white p-3 text-sm">
            <p className="font-semibold">Save your tracking link</p>
            <p className="break-all text-slate-600">{url}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button className="btn-secondary btn-sm" onClick={() => { navigator.clipboard?.writeText(url); toast.success("Link copied"); }}><Copy size={14} /> Copy</button>
              <Link className="btn-secondary btn-sm" to={`/track/${order.tracking_token}`}><ExternalLink size={14} /> Open tracking</Link>
            </div>
            {!loggedIn && <p className="mt-2 text-xs text-slate-500">This private link is the only way to follow a guest order. Anyone with the link can see its status.</p>}
          </div>
        )}
      </div>
      <div className="card p-4 sm:p-5"><OrderTimeline order={order} /></div>
      {order.show_payment !== false && ["PENDING", "FAILED", "PAYMENT_SUBMITTED"].includes(order.payment_status) && order.payment && <PaymentPanel order={order} base={base} onChanged={reload} />}
      <div className="card p-4 sm:p-5"><h3 className="mb-3 font-semibold">Order details</h3><OrderSummary order={order} /></div>
      <div className="grid grid-cols-2 gap-3 sm:flex">
        <Link to="/" className="btn-secondary">Back to home</Link>
        {loggedIn && <Link to={`/account/orders/${order.id}`} className="btn-primary">View in my orders</Link>}
      </div>
    </div>
  );
}
