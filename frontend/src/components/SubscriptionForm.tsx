import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useConfig } from "../context/ConfigContext";
import { useSchedule, slotError } from "../hooks/useSchedule";
import { get, parseError, post } from "../services/api";
import { addDays, fmtDate, fmtTime } from "../utils/format";
import { useT } from "../i18n";
import { subscriptionSchema } from "../utils/schemas";
import { scrollToFirstError } from "../utils/scroll";
import { AddressFields, AreaPicker, QuantityPicker } from "./forms";
import { useToast } from "./Toast";
import { ErrorBox, Field, Spinner, StickyCta } from "./ui";

export default function SubscriptionForm() {
  const { t } = useT();
  const { user, loading } = useAuth();
  const { products, areas, settings } = useConfig();
  const { sched, error: schedError } = useSchedule();
  const toast = useToast();
  const nav = useNavigate();
  const [saved, setSaved] = useState<any[]>([]);
  const [serverError, setServerError] = useState<string | null>(null);
  const { register, handleSubmit, control, setValue, setError, formState: { errors, isSubmitting }, watch, getValues } = useForm<any>({
    resolver: zodResolver(subscriptionSchema) as any,
    defaultValues: { address: { house_no: "", colony: "", floor: "Ground", building: "", landmark: "", pincode: "", area_id: "" }, quantities: {}, start_date: "", preferred_time: "07:00", instructions: "" },
  });

  useEffect(() => {
    // Default to the first day on which the preferred time is still after the minimum lead time.
    if (sched && !watch("start_date")) setValue("start_date", sched.default_time <= (watch("preferred_time") || "07:00") ? sched.min_date : addDays(sched.min_date, 1));
  }, [sched]); // eslint-disable-line
  useEffect(() => {
    if (areas.length === 1) setValue("address.area_id", areas[0].id);
  }, [areas]); // eslint-disable-line
  useEffect(() => {
    if (user?.role === "customer") get("/customer/addresses").then((r) => {
      setSaved(r.data);
      // The main saved address is already filled in: nothing to type for a returning customer.
      const main = r.data[0];
      if (main && !getValues("address.house_no")) {
        ["house_no", "colony", "floor", "building", "landmark", "pincode"].forEach((k) => setValue(`address.${k}`, main[k] || (k === "floor" ? "Ground" : "")));
        if (main.area_id && areas.some((x) => x.id === main.area_id)) setValue("address.area_id", main.area_id);
      }
    }).catch(() => {});
  }, [user]); // eslint-disable-line

  const areaId = (watch("address.area_id") as string) || null;
  if (loading) return <Spinner />;
  if (!user || user.role !== "customer") {
    return (
      <div className="card p-4 sm:p-6 text-center">
        <h2 className="text-xl font-bold">{t("For daily water, first make your account")}</h2>
        <p className="mx-auto mt-2 max-w-md text-base text-slate-600">{t("It takes one minute. You only need your mobile number.")}</p>
        <div className="mt-5 grid grid-cols-2 gap-3">
          <Link className="btn-primary btn-lg" to="/register?next=/order%3Ftype%3Dsubscription">{t("Make account")}</Link>
          <Link className="btn-secondary btn-lg" to="/login?next=/order%3Ftype%3Dsubscription">{t("I have an account")}</Link>
        </div>
      </div>
    );
  }

  async function onSubmit(v: any) {
    setServerError(null);
    if (areas.length > 1 && !v.address.area_id) {
      setError("address.area_id", { message: "Choose your area" });
      scrollToFirstError();
      return;
    }
    const bad = slotError(v.start_date, v.preferred_time, sched);
    if (bad) { setError("start_date", { message: bad }); scrollToFirstError(); return; }
    const clean = (o: any) => Object.fromEntries(Object.entries(o).map(([k, x]) => [k, x === "" ? null : x]));
    try {
      const { data } = await post("/customer/subscriptions", {
        address: clean(v.address),
        items: Object.entries(v.quantities).map(([product_id, quantity]) => ({ product_id, quantity: Number(quantity) })).filter((i) => i.quantity > 0),
        start_date: v.start_date,
        preferred_time: v.preferred_time,
        instructions: v.instructions || null,
      });
      toast.success("Request sent. We will check it and start your daily water.");
      nav(`/account/subscriptions/${data.id}`);
    } catch (e) {
      const f = parseError(e);
      setServerError(f.message);
      f.details?.forEach((d) => d.field && setError(d.field as any, { message: d.message }));
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit, scrollToFirstError)} className="space-y-4 pb-24 sm:space-y-6 md:pb-0" noValidate>
      <div className="card space-y-1 bg-aqua-50 p-4 text-sm text-slate-700">
        <p className="text-base">{t("We bring water to your door every day, Sundays too. You pay for each day's water. You can stop it any time.")}</p>
      </div>
      {schedError && <ErrorBox message={schedError} />}
      {areas.length > 1 && (
        <section className="card space-y-4 p-4 sm:p-5">
          <h2 className="text-lg font-bold">{t("Which area do you live in?")}</h2>
          <AreaPicker areas={areas} value={areaId} onChange={(id) => setValue("address.area_id", id, { shouldValidate: true })} error={(errors as any).address?.area_id?.message} />
        </section>
      )}
      <section className="card space-y-4 p-4 sm:p-5">
        <h2 className="text-lg font-bold">{t("1. How many cans every day?")}</h2>
        <Controller control={control} name="quantities" render={({ field }) => (
          <QuantityPicker products={products} areaId={areaId} values={field.value || {}} onChange={field.onChange} max={settings.max_quantity_per_item} perDay error={(errors as any).quantities?.message as string} />
        )} />
      </section>
      <section className="card space-y-4 p-4 sm:p-5">
        <h2 className="text-lg font-bold">{t("2. Where should we bring the water?")}</h2>
        {saved.length > 0 && (
          <div>
            <p className="label">{t("Use a saved address")}</p>
            <div className="space-y-2">
              {saved.map((a) => (
                <button key={a.id} type="button" className="btn-secondary w-full justify-start text-left" onClick={() => { ["house_no", "colony", "floor", "building", "landmark", "pincode"].forEach((k) => setValue(`address.${k}`, a[k] || "", { shouldValidate: true })); if (a.area_id && areas.some((x) => x.id === a.area_id)) setValue("address.area_id", a.area_id); }}>
                  {a.label} - {a.house_no}, {a.colony}
                </button>
              ))}
            </div>
          </div>
        )}
        <AddressFields register={register} errors={errors} />
      </section>
      <section className="card grid grid-cols-2 gap-3 p-4 sm:gap-4 sm:p-5">
        <h2 className="col-span-2 text-lg font-bold">{t("3. From which day, at what time?")}</h2>
        <Field label="Start from" required error={(errors as any).start_date?.message} hint={sched ? t("Earliest {date}", { date: fmtDate(sched.min_date) }) : undefined}>
          <input type="date" className={`input ${(errors as any).start_date ? "input-error" : ""}`} min={sched?.min_date} max={sched?.max_date} {...register("start_date")} />
        </Field>
        <Field label="Time every day" required error={(errors as any).preferred_time?.message}>
          <input type="time" className={`input ${(errors as any).preferred_time ? "input-error" : ""}`} {...register("preferred_time")} />
        </Field>
        <div className="col-span-2">
          <Field label="Any message for the delivery person? (optional)" error={(errors as any).instructions?.message}>
            <textarea rows={2} className="input" {...register("instructions")} />
          </Field>
        </div>
        <p className="col-span-2 text-sm text-slate-600">{t("Water will come every day at about {time}.", { time: fmtTime(watch("preferred_time")) })}</p>
      </section>
      {serverError && <ErrorBox message={serverError} />}
      <StickyCta>
        <button className="btn-primary btn-lg w-full md:w-auto" disabled={isSubmitting}>{isSubmitting ? t("Please wait...") : t("Start daily water")}</button>
      </StickyCta>
    </form>
  );
}
