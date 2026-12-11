import { CalendarCheck, Droplets, QrCode, ShieldCheck, Truck } from "lucide-react";
import { Link } from "react-router-dom";
import ProductCard from "../../components/ProductCard";
import { useConfig } from "../../context/ConfigContext";
import { inr } from "../../utils/format";

export default function Home() {
  const { products, settings } = useConfig();
  const lead = settings.lead_time_minutes / 60;
  return (
    <div>
      <section className="relative overflow-hidden bg-gradient-to-br from-brand-700 via-brand-600 to-aqua-500 text-white">
        <div className="absolute -right-24 -top-24 h-72 w-72 rounded-full bg-white/10" aria-hidden />
        <div className="absolute -bottom-32 left-10 h-72 w-72 rounded-full bg-aqua-300/20" aria-hidden />
        <div className="relative mx-auto grid max-w-6xl items-center gap-8 px-4 py-14 sm:py-20 md:grid-cols-2">
          <div>
            <p className="mb-3 inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold"><Droplets size={14} /> Jaipur's trusted water can delivery</p>
            <h1 className="text-4xl font-extrabold leading-tight text-white sm:text-5xl">Pure drinking water, delivered to your door.</h1>
            <p className="mt-4 max-w-lg text-lg text-white/90">Order 20 litre cans in three water qualities. One-time or daily monthly delivery. Pay securely by UPI.</p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link to="/order" className="btn-lg btn bg-white text-brand-800 hover:bg-brand-50">Order now</Link>
              <Link to="/order?type=subscription" className="btn-lg btn border border-white/60 text-white hover:bg-white/10">Monthly subscription</Link>
            </div>
            <p className="mt-4 text-sm text-white/80">No registration needed - order as a guest. Delivery from {lead >= 1 ? `${lead} hours` : `${settings.lead_time_minutes} minutes`} after ordering.</p>
          </div>
          <div className="hidden justify-center md:flex" aria-hidden>
            <div className="relative">
              <div className="flex h-72 w-72 items-center justify-center rounded-full bg-white/15"><Droplets size={150} className="text-white/90" /></div>
              <div className="absolute -left-6 bottom-6 rounded-2xl bg-white p-3 text-slate-800 shadow-xl"><p className="text-xs text-slate-500">Starting at</p><p className="text-xl font-extrabold text-brand-700">{products.length ? inr(Math.min(...products.map((p) => p.price))) : "-"}</p></div>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-14">
        <h2 className="text-center text-2xl font-bold sm:text-3xl">Choose your water quality</h2>
        <p className="mx-auto mt-2 max-w-xl text-center text-slate-500">Three carefully maintained qualities, one simple price per can.</p>
        <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {products.filter((p) => p.available).map((p) => <ProductCard key={p.id} product={p} />)}
        </div>
        {products.length === 0 && <p className="mt-8 text-center text-slate-500">Our products will be listed here shortly.</p>}
      </section>

      <section className="bg-white">
        <div className="mx-auto grid max-w-6xl gap-6 px-4 py-14 sm:grid-cols-2 lg:grid-cols-4">
          {[
            [CalendarCheck, "Pick your slot", "Choose a delivery date and time that suits you, up to a month ahead."],
            [QrCode, "Pay by UPI", "A QR for your exact amount. Share the screenshot on WhatsApp."],
            [Truck, "We deliver", "Our team delivers to your floor and updates your order status."],
            [ShieldCheck, "Safe and verified", "Every payment is verified by our team before delivery is confirmed."],
          ].map(([Icon, title, text]: any) => (
            <div key={title} className="card p-5">
              <div className="mb-3 inline-flex rounded-xl bg-gradient-to-br from-brand-500 to-aqua-400 p-2.5 text-white"><Icon size={22} /></div>
              <h3 className="font-semibold">{title}</h3>
              <p className="mt-1 text-sm text-slate-500">{text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-14">
        <div className="card flex flex-col items-center gap-4 bg-gradient-to-r from-brand-50 to-aqua-50 p-8 text-center sm:flex-row sm:text-left">
          <div className="flex-1">
            <h2 className="text-2xl font-bold">Need water every day?</h2>
            <p className="mt-1 text-slate-600">Start a monthly subscription. We deliver your cans daily - including Sundays and holidays - and bill per delivery.</p>
          </div>
          <Link to="/order?type=subscription" className="btn-primary btn-lg">Start a subscription</Link>
        </div>
      </section>
    </div>
  );
}
