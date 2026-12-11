import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useConfig } from "../context/ConfigContext";
import { useSchedule, slotError } from "../hooks/useSchedule";
import { get, parseError, post } from "../services/api";
import { addDays, fmtDate, fmtTime } from "../utils/format";
import { subscriptionSchema } from "../utils/schemas";
import { AddressFields, QuantityPicker } from "./forms";
import { useToast } from "./Toast";
import { ErrorBox, Field, Spinner, StickyCta } from "./ui";

export default function SubscriptionForm() {
  const { user, loading } = useAuth();
  const { products, settings } = useConfig();
  const { sched, error: schedError } = useSchedule();
  const toast = useToast();
  const nav = useNavigate();
  const [saved, setSaved] = useState<any[]>([]);
  const [serverError, setServerError] = useState<string | null>(null);
  const { register, handleSubmit, control, setValue, setError, formState: { errors, isSubmitting }, watch } = useForm<any>({
    resolver: zodResolver(subscriptionSchema) as any,
    defaultValues: { address: { house_no: "", colony: "", floor: "", building: "", landmark: "", pincode: "" }, quantities: {}, start_date: "", preferred_time: "07:00", instructions: "" },
  });

  useEffect(() => {
    // Default to the first day on which the preferred time is still after the minimum lead time.
    if (sched && !watch("start_date")) setValue("start_date", sched.default_time <= (watch("preferred_time") || "07:00") ? sched.min_date : addDays(sched.min_date, 1));
  }, [sched]); // eslint-disable-line
  useEffect(() => {
    if (user?.role === "customer") get("/customer/addresses").then((r) => setSaved(r.data)).catch(() => {});
  }, [user]);

  if (loading) return <Spinner />;
  if (!user || user.role !== "customer") {
    return (
      <div className="card p-4 sm:p-6 text-center">
        <h2 className="text-lg font-semibold">Log in to start a subscription</h2>
        <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">A monthly subscription is a recurring commitment, so we need a verified account to manage it. Registration takes less than a minute with your mobile number.</p>
        <div className="mt-4 flex justify-center gap-3">
          <Link className="btn-primary" to="/login?next=/order%3Ftype%3Dsubscription">Log in</Link>
          <Link className="btn-secondary" to="/register?next=/order%3Ftype%3Dsubscription">Register</Link>
        </div>
      </div>
    );
  }

  async function onSubmit(v: any) {
    setServerError(null);
    const bad = slotError(v.start_date, v.preferred_time, sched);
    if (bad) return setError("start_date", { message: bad });
    const clean = (o: any) => Object.fromEntries(Object.entries(o).map(([k, x]) => [k, x === "" ? null : x]));
    try {
      const { data } = await post("/customer/subscriptions", {
        address: clean(v.address),
        items: Object.entries(v.quantities).map(([product_id, quantity]) => ({ product_id, quantity: Number(quantity) })).filter((i) => i.quantity > 0),
        start_date: v.start_date,
        preferred_time: v.preferred_time,
        instructions: v.instructions || null,
      });
      toast.success("Subscription request sent. We will review and activate it shortly.");
      nav(`/account/subscriptions/${data.id}`);
    } catch (e) {
      const f = parseError(e);
      setServerError(f.message);
      f.details?.forEach((d) => d.field && setError(d.field as any, { message: d.message }));
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 pb-24 sm:space-y-6 md:pb-0" noValidate>
      <div className="card space-y-1 bg-aqua-50 p-4 text-sm text-slate-700">
        <p><b>How subscriptions work:</b> choose your daily quantity. After our team approves it, we deliver <b>every day</b> (including Sundays and holidays). Each delivery is billed separately at the price of that day. You can request cancellation at any time.</p>
      </div>
      {schedError && <ErrorBox message={schedError} />}
      <section className="card space-y-4 p-4 sm:p-5">
        <h2 className="font-semibold">Daily quantity</h2>
        <Controller control={control} name="quantities" render={({ field }) => (
          <QuantityPicker products={products} values={field.value || {}} onChange={field.onChange} max={settings.max_quantity_per_item} perDay error={(errors as any).quantities?.message as string} />
        )} />
      </section>
      <section className="card space-y-4 p-4 sm:p-5">
        <h2 className="font-semibold">Delivery address</h2>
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
      <section className="card grid grid-cols-2 gap-3 p-4 sm:gap-4 sm:p-5">
        <Field label="Start date" required error={(errors as any).start_date?.message} hint={sched ? `Earliest ${fmtDate(sched.min_date)}` : undefined}>
          <input type="date" className={`input ${(errors as any).start_date ? "input-error" : ""}`} min={sched?.min_date} max={sched?.max_date} {...register("start_date")} />
        </Field>
        <Field label="Preferred daily delivery time" required error={(errors as any).preferred_time?.message}>
          <input type="time" className={`input ${(errors as any).preferred_time ? "input-error" : ""}`} {...register("preferred_time")} />
        </Field>
        <div className="col-span-2">
          <Field label="Additional instructions" error={(errors as any).instructions?.message}>
            <textarea rows={2} className="input" {...register("instructions")} />
          </Field>
        </div>
        <p className="text-xs text-slate-500 col-span-2">Deliveries start from the chosen date at about {fmtTime(watch("preferred_time"))}.</p>
      </section>
      {serverError && <ErrorBox message={serverError} />}
      <StickyCta>
        <button className="btn-primary btn-lg w-full md:w-auto" disabled={isSubmitting}>{isSubmitting ? "Submitting..." : "Request subscription"}</button>
      </StickyCta>
    </form>
  );
}
