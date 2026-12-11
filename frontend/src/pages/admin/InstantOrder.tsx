import { CheckCircle2, Plus, Search, UserRound } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useToast } from "../../components/Toast";
import { ErrorBox, Field, Modal, PageHeader, Spinner } from "../../components/ui";
import { priceFor, useConfig } from "../../context/ConfigContext";
import { useDebounced, useFetch } from "../../hooks/useFetch";
import { useT } from "../../i18n";
import { get, parseError, post } from "../../services/api";
import { fmtDate, inr, todayIST } from "../../utils/format";
import { InstantCustomerForm } from "./InstantCustomers";
import { OrderModal } from "./Orders";
import { EmployeePicker, useSuggestions } from "./shared";

const nowIST = () => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());

type Pay = "CASH_ON_DELIVERY" | "UPI_ON_DELIVERY" | "PAID";
const PAY_OPTIONS: { id: Pay; label: string; hint: string }[] = [
  { id: "CASH_ON_DELIVERY", label: "Cash on delivery", hint: "Delivery person takes cash" },
  { id: "UPI_ON_DELIVERY", label: "UPI on delivery", hint: "Customer pays by UPI at the door" },
  { id: "PAID", label: "Already paid", hint: "Nothing to collect" },
];

function CustomerSearch({ onPick }: { onPick: (c: any) => void }) {
  const { t } = useT();
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const dq = useDebounced(q, 250);
  const { data, loading, error, reload } = useFetch<any[]>(() => get("/admin/instant-customers", { q: dq, active: "true", per_page: 8 }), [dq]);
  return (
    <div className="space-y-2">
      <div className="relative">
        <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden />
        <input className="input !pl-10 text-lg" autoFocus placeholder={t("Type the customer's name")} aria-label={t("Search customer")} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner /> : (
        <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200" role="listbox" aria-label={t("Matching customers")}>
          {(data || []).map((c) => (
            <li key={c.id}>
              <button type="button" role="option" aria-selected={false} className="flex w-full items-start gap-3 px-3 py-2.5 text-left hover:bg-brand-50" onClick={() => onPick(c)}>
                <UserRound size={20} className="mt-0.5 shrink-0 text-brand-600" aria-hidden />
                <span className="min-w-0 flex-1"><b className="block text-base" data-raw>{c.name}</b><span className="block text-sm text-slate-600" data-raw>{c.address_text}</span></span>
                <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700" data-raw>{c.area_name}</span>
              </button>
            </li>
          ))}
          {data && data.length === 0 && <li className="px-3 py-3 text-sm text-slate-500">{t("No customer found with this name.")}</li>}
        </ul>
      )}
      <button type="button" className="btn-secondary" onClick={() => setAdding(true)}><Plus size={16} /> {t("Add new customer")}</button>
      <Modal open={adding} onClose={() => setAdding(false)} title="Add customer">
        {adding && <InstantCustomerForm customer={null} onClose={() => setAdding(false)} onSaved={onPick} />}
      </Modal>
    </div>
  );
}

export default function InstantOrder() {
  const { t } = useT();
  const toast = useToast();
  const { products } = useConfig();
  const [params] = useSearchParams();
  const [customer, setCustomer] = useState<any | null>(null);
  const [qty, setQty] = useState<Record<string, string>>({});
  const [price, setPrice] = useState<Record<string, string>>({});
  const [date, setDate] = useState(todayIST());
  const [time, setTime] = useState(nowIST());
  const [pay, setPay] = useState<Pay>("CASH_ON_DELIVERY");
  const [paidBy, setPaidBy] = useState<"CASH" | "UPI">("CASH");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<any | null>(null);
  const [view, setView] = useState<string | null>(null);

  const list = useMemo(() => products.filter((p) => p.available), [products]);
  const pickCustomer = (c: any) => {
    setCustomer(c);
    setQty({});
    // start from the price of the customer's region; the owner may change it for this order
    setPrice(Object.fromEntries(products.map((p) => [p.id, String(priceFor(p, c.area_id))])));
  };
  // coming from the customers list: ?customer=<id>
  const pre = params.get("customer");
  useEffect(() => {
    if (pre && !customer && products.length) get(`/admin/instant-customers/${pre}`).then((r) => pickCustomer(r.data)).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pre, products.length]);

  const lines = list.map((p) => ({ p, q: Math.max(0, parseInt(qty[p.id] || "0", 10) || 0), price: Number(price[p.id]) }));
  const chosen = lines.filter((l) => l.q > 0);
  const cans = chosen.reduce((s, l) => s + l.q, 0);
  const total = chosen.reduce((s, l) => s + l.q * (Number.isFinite(l.price) ? l.price : 0), 0);
  const badPrice = chosen.some((l) => !Number.isFinite(l.price) || l.price < 0 || (price[l.p.id] ?? "") === "");

  const sug = useSuggestions(!!customer && cans > 0, () => post("/admin/suggest-employees", { delivery_date: date, delivery_time: time, cans }), `${date}|${time}|${cans}`, true);

  async function submit() {
    if (!customer) return toast.error("Choose a customer first");
    if (cans === 0) return toast.error("Write how many cans");
    if (badPrice) return toast.error("Write a correct price");
    if (!date || !time) return toast.error("Choose the day and time");
    setBusy(true);
    try {
      const body = {
        customer_id: customer.id,
        items: chosen.map((l) => ({ product_id: l.p.id, quantity: l.q, unit_price: l.price !== priceFor(l.p, customer.area_id) ? l.price : undefined })),
        delivery_date: date, delivery_time: time,
        payment_mode: pay === "PAID" ? `PAID_${paidBy}` : pay,
        employee_id: sug.value || undefined,
        instructions: note.trim() || undefined,
      };
      const r = await post("/admin/instant-orders", body);
      setDone(r.data);
    } catch (e) {
      toast.error(parseError(e).message);
    } finally { setBusy(false); }
  }

  function again() {
    setDone(null); setCustomer(null); setQty({}); setPrice({}); setNote(""); setPay("CASH_ON_DELIVERY"); setPaidBy("CASH"); setDate(todayIST()); setTime(nowIST());
  }

  if (done) {
    return (
      <div className="mx-auto max-w-xl space-y-4">
        <PageHeader title="Instant order" />
        <div className="card space-y-3 p-5 text-center">
          <CheckCircle2 size={48} className="mx-auto text-emerald-600" aria-hidden />
          <h2 className="text-xl font-bold">{t("Order taken")}</h2>
          <p className="text-lg"><b data-raw>{done.order_ref}</b></p>
          <p className="text-base text-slate-700"><span data-raw>{done.customer.name}</span> - {t("{n} cans", { n: done.total_cans })} - <b>{inr(done.total_amount)}</b></p>
          <p className="text-base text-slate-600">{fmtDate(done.delivery_date)} {done.delivery_time}</p>
          <p className="rounded-xl bg-emerald-50 p-3 text-base font-semibold text-emerald-800">{t(done.payment_status === "VERIFIED" ? "Already paid" : done.payment_mode === "UPI_ON_DELIVERY" ? "UPI on delivery" : "Cash on delivery")}</p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <button className="btn-primary" onClick={again}>{t("Take another order")}</button>
            <button className="btn-secondary" onClick={() => setView(done.id)}>{t("See this order")}</button>
            <Link className="btn-secondary" to="/admin/assignment">{t("Give deliveries to staff")}</Link>
          </div>
        </div>
        <OrderModal id={view} onClose={() => setView(null)} onChanged={() => {}} />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageHeader title="Instant order" subtitle="Take an order yourself. It is approved at once." />

      <section className="card space-y-3 p-4">
        <h2 className="text-lg font-bold">{t("1. Who is ordering?")}</h2>
        {customer ? (
          <div className="flex items-start gap-3 rounded-xl bg-brand-50 p-3">
            <UserRound size={22} className="mt-0.5 shrink-0 text-brand-700" aria-hidden />
            <div className="min-w-0 flex-1"><b className="block text-lg" data-raw>{customer.name}</b><span className="block text-sm text-slate-700" data-raw>{customer.address_text}</span><span className="mt-1 inline-block rounded-full bg-white px-2 py-0.5 text-xs font-semibold" data-raw>{customer.area_name}</span></div>
            <button type="button" className="btn-secondary btn-sm" onClick={() => setCustomer(null)}>{t("Change")}</button>
          </div>
        ) : <CustomerSearch onPick={pickCustomer} />}
      </section>

      {customer && (
        <>
          <section className="card space-y-3 p-4">
            <h2 className="text-lg font-bold">{t("2. Which water, how many?")}</h2>
            <p className="text-sm text-slate-500">{t("The price of {region} is filled in. You can change it for this order.", { region: customer.area_name })}</p>
            {list.length === 0 && <p className="text-sm text-slate-500">{t("No water is available now.")}</p>}
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
              {lines.map(({ p }) => (
                <div key={p.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                  <span className="min-w-[8rem] flex-1 text-base font-semibold" data-raw>{p.name}</span>
                  <label className="flex items-center gap-1.5 text-sm text-slate-600">{t("Price")} ₹
                    <input className="input !w-24 text-right text-lg font-bold" inputMode="decimal" aria-label={t("Price of {name}", { name: p.name })} value={price[p.id] ?? ""} onFocus={(e) => e.target.select()} onChange={(e) => setPrice({ ...price, [p.id]: e.target.value.replace(/[^\d.]/g, "") })} />
                  </label>
                  <label className="flex items-center gap-1.5 text-sm text-slate-600">{t("Cans")}
                    <input className="input !w-20 text-center text-lg font-bold" inputMode="numeric" aria-label={t("Cans of {name}", { name: p.name })} value={qty[p.id] ?? ""} placeholder="0" onFocus={(e) => e.target.select()} onChange={(e) => setQty({ ...qty, [p.id]: e.target.value.replace(/\D/g, "").slice(0, 3) })} />
                  </label>
                </div>
              ))}
            </div>
            <p className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-lg"><span>{t("{n} cans", { n: cans })}</span><b>{inr(total)}</b></p>
          </section>

          <section className="card space-y-3 p-4">
            <h2 className="text-lg font-bold">{t("3. Which day and time?")}</h2>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Day" required hint="Today is selected. Choose a later day for a future order."><input type="date" className="input" min={todayIST()} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
              <Field label="Time" required><input type="time" className="input" value={time} onChange={(e) => setTime(e.target.value)} /></Field>
            </div>
          </section>

          <section className="card space-y-3 p-4">
            <h2 className="text-lg font-bold">{t("4. How will the customer pay?")}</h2>
            <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label={t("How will the customer pay?")}>
              {PAY_OPTIONS.map((o) => (
                <button key={o.id} type="button" role="radio" aria-checked={pay === o.id} onClick={() => setPay(o.id)}
                  className={`rounded-xl border-2 px-3 py-2.5 text-left ${pay === o.id ? "border-brand-600 bg-brand-50" : "border-slate-200 bg-white"}`}>
                  <b className="block text-base">{t(o.label)}</b><span className="text-sm text-slate-600">{t(o.hint)}</span>
                </button>
              ))}
            </div>
            {pay === "PAID" && (
              <Field label="Paid by"><select className="input" value={paidBy} onChange={(e) => setPaidBy(e.target.value as any)}><option value="CASH">{t("Cash")}</option><option value="UPI">{t("UPI")}</option></select></Field>
            )}
          </section>

          <section className="card space-y-3 p-4">
            <h2 className="text-lg font-bold">{t("5. Who will deliver?")}</h2>
            {cans === 0 ? <p className="text-sm text-slate-500">{t("Write the cans first. Then the best person is shown here.")}</p> : <EmployeePicker s={sug} label="Delivery person" />}
            <Field label="Note for the delivery person (optional)"><textarea className="input min-h-[64px]" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          </section>

          <div className="sticky bottom-16 z-10 md:bottom-2">
            <button className="btn-primary btn-lg w-full shadow-lg" disabled={busy || cans === 0 || badPrice} onClick={submit}>
              {busy ? t("Please wait...") : t("Take order - {amount}", { amount: inr(total) })}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
