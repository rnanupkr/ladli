import { CalendarCheck, Droplets, MapPin, MessageCircle, PackageSearch, Phone, ShoppingCart, Smartphone, Truck } from "lucide-react";
import { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { useConfig } from "../../context/ConfigContext";
import { useT } from "../../i18n";
import { fileUrl } from "../../services/api";
import { PriceText } from "../../components/ProductCard";

const wa = (n: string) => `https://wa.me/${n.replace(/\D/g, "").replace(/^(\d{10})$/, "91$1")}`;

function Tile({ to, href, icon, title, sub, tone = "white", wide }: { to?: string; href?: string; icon: ReactNode; title: string; sub?: string; tone?: "brand" | "aqua" | "white" | "green"; wide?: boolean }) {
  const tones = {
    brand: "bg-gradient-to-br from-brand-600 to-brand-700 text-white",
    aqua: "bg-gradient-to-br from-aqua-500 to-aqua-600 text-white",
    green: "bg-emerald-600 text-white",
    white: "bg-white text-slate-800 border border-slate-200",
  };
  const body = (
    <>
      <span className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl ${tone === "white" ? "bg-brand-50 text-brand-700" : "bg-white/20"}`}>{icon}</span>
      <span className="min-w-0 max-w-full">
        <span className="block text-lg font-bold leading-snug">{title}</span>
        {sub && <span className={`block break-words text-sm ${tone === "white" ? "text-slate-500" : "text-white/85"}`}>{sub}</span>}
      </span>
    </>
  );
  // Half-width tiles stack the icon above the words, so long words and phone numbers never run out of the box on a small phone.
  const cls = `flex min-h-[92px] gap-3 rounded-2xl p-4 shadow-sm active:scale-[0.99] ${wide ? "col-span-2 items-center" : "flex-col items-start"} ${tones[tone]}`;
  return to ? <Link to={to} className={cls}>{body}</Link> : <a href={href} target={href?.startsWith("http") ? "_blank" : undefined} rel="noreferrer" className={cls}>{body}</a>;
}

export default function Home() {
  const { t } = useT();
  const { products, settings } = useConfig();
  const { user } = useAuth();
  const hours = Math.max(1, Math.round(settings.lead_time_minutes / 60));
  const available = products.filter((p) => p.available);

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-3 py-4 sm:px-4 sm:py-8">
      <section className="rounded-3xl bg-gradient-to-br from-brand-700 via-brand-600 to-aqua-500 p-5 text-white">
        <div className="flex items-center gap-3">
          <Droplets size={40} className="shrink-0" aria-hidden />
          <div>
            <h1 className="text-2xl font-extrabold leading-tight text-white sm:text-3xl">{t("Clean drinking water at your door")}</h1>
            <p className="mt-1 text-base text-white/90">{t("20 litre cans. Order in one minute. No sign-up needed.")}</p>
          </div>
        </div>
      </section>

      <section className="grid grid-cols-2 gap-3" aria-label={t("What do you want to do?")}>
        <Tile wide to="/order" tone="brand" icon={<ShoppingCart size={30} />} title={t("Order water")} sub={t("Cans will come in {h} hours", { h: hours })} />
        <Tile wide to="/order?type=subscription" tone="aqua" icon={<CalendarCheck size={30} />} title={t("Water every day")} sub={t("Daily cans for the whole month")} />
        <Tile to={user?.role === "customer" ? "/account/orders" : "/track"} icon={<PackageSearch size={26} />} title={t("My order")} sub={t("Where is it?")} />
        {settings.contact_number
          ? <Tile href={`tel:${settings.contact_number}`} icon={<Phone size={26} />} title={t("Call us")} sub={settings.contact_number} />
          : <Tile to="/contact" icon={<Phone size={26} />} title={t("Call us")} />}
        {settings.whatsapp_number && <Tile wide href={wa(settings.whatsapp_number)} tone="green" icon={<MessageCircle size={28} />} title={t("Talk on WhatsApp")} sub={t("Send a message, we will reply")} />}
      </section>

      <section className="card p-4">
        <h2 className="mb-3 text-xl font-bold">{t("Our water and prices")}</h2>
        {available.length === 0 ? (
          <p className="text-base text-slate-500">{t("Prices will be shown here soon. Please call us.")}</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {available.map((p) => {
              const img = fileUrl(p.image_file_id);
              return (
                <li key={p.id} className="flex items-center gap-3 py-3">
                  <span className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-brand-50">
                    {img ? <img src={img} alt="" className="h-full w-full object-cover" loading="lazy" /> : <Droplets size={28} className="text-brand-500" aria-hidden />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-base font-semibold">{p.name}</span>
                    <PriceText product={p} />
                  </span>
                  <Link to="/order" className="btn-primary">{t("Order now")}</Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="card p-4">
        <h2 className="mb-3 text-xl font-bold">{t("How it works")}</h2>
        <ol className="space-y-3">
          {[
            [ShoppingCart, "Choose water and number of cans"],
            [MapPin, "Write your name and address"],
            [Smartphone, "Pay by UPI from your phone"],
            [Truck, "We bring the water to your door"],
          ].map(([Icon, text]: any, i) => (
            <li key={text} className="flex items-center gap-3 text-base">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-700"><Icon size={22} /></span>
              <span><b className="mr-1">{i + 1}.</b>{t(text)}</span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
