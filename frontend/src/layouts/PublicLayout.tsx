import { Droplets, Home, MapPin, MessageCircle, PackageSearch, Phone, ShoppingCart, User } from "lucide-react";
import { useEffect } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { Logo } from "../components/Logo";
import { useAuth } from "../context/AuthContext";
import { useConfig } from "../context/ConfigContext";

const nav = [
  { to: "/", label: "Home", end: true },
  { to: "/products", label: "Products" },
  { to: "/order", label: "Place Order" },
  { to: "/track", label: "Track Order" },
  { to: "/contact", label: "Contact" },
];

const waLink = (n: string) => `https://wa.me/${n.replace(/\D/g, "").replace(/^(\d{10})$/, "91$1")}`;

/**
 * Public site.  Phones get an app-style layout: slim header with one-tap call / WhatsApp, and a bottom tab bar
 * (thumb reach) with "Order" as the primary action.  From `md` up it is the normal website header.
 */
export default function PublicLayout() {
  const { user, logout } = useAuth();
  const { settings } = useConfig();
  const { pathname } = useLocation();
  const home = user ? (user.role === "admin" ? "/admin" : user.role === "employee" ? "/employee" : "/account") : null;
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  // The order form has its own sticky "Review order" bar, so the tab bar steps aside while checking out.
  const checkout = pathname === "/order";
  const showTabs = !checkout && pathname !== "/staff";
  const link = ({ isActive }: { isActive: boolean }) => `rounded-lg px-3 py-2 text-sm font-medium ${isActive ? "bg-brand-50 text-brand-700" : "text-slate-600 hover:text-brand-700"}`;
  const tab = ({ isActive }: { isActive: boolean }) => `tab ${isActive ? "tab-active" : ""}`;

  return (
    <div className={`flex min-h-screen flex-col ${showTabs ? "has-bottom-bar md:pb-0" : ""}`}>
      <header className="sticky top-0 z-40 border-b border-slate-100 bg-white/95 backdrop-blur safe-top">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-3 md:h-auto md:px-4 md:py-3">
          <Link to="/" aria-label="Laadli Enterprises home" className="inline-flex min-h-[44px] items-center"><Logo /></Link>
          <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
            {nav.map((n) => <NavLink key={n.to} to={n.to} end={n.end} className={link}>{n.label}</NavLink>)}
          </nav>
          <div className="hidden items-center gap-2 md:flex">
            {home ? (
              <>
                <Link to={home} className="btn-primary btn-sm">My account</Link>
                <button onClick={logout} className="btn-ghost btn-sm">Log out</button>
              </>
            ) : (
              <>
                <Link to="/login" className="btn-secondary btn-sm">Log in</Link>
                <Link to="/register" className="btn-primary btn-sm">Register</Link>
              </>
            )}
          </div>
          {/* phone quick actions */}
          <div className="flex items-center md:hidden">
            {settings.contact_number && <a href={`tel:${settings.contact_number}`} className="icon-btn text-brand-700" aria-label="Call us"><Phone size={21} /></a>}
            {settings.whatsapp_number && <a href={waLink(settings.whatsapp_number)} target="_blank" rel="noreferrer" className="icon-btn text-emerald-600" aria-label="Chat on WhatsApp"><MessageCircle size={22} /></a>}
          </div>
        </div>
      </header>

      <main className="flex-1"><Outlet /></main>

      <footer className="bg-brand-950 text-slate-300">
        <div className="mx-auto grid max-w-6xl gap-6 px-4 py-8 sm:grid-cols-3 md:py-10">
          <div><Logo light /><p className="mt-3 text-sm text-slate-400">Pure, safe drinking water delivered to your door in Jaipur. One-time orders and daily monthly subscriptions.</p></div>
          <div className="hidden text-sm sm:block">
            <p className="mb-2 font-semibold text-white">Quick links</p>
            <ul className="space-y-1">{nav.map((n) => <li key={n.to}><Link className="hover:text-white" to={n.to}>{n.label}</Link></li>)}</ul>
          </div>
          <div className="space-y-3 text-sm">
            <p className="font-semibold text-white">Reach us</p>
            <p className="flex items-start gap-2"><MapPin size={16} className="mt-0.5 shrink-0" />{settings.business_address}</p>
            <div className="flex flex-wrap gap-2">
              {settings.contact_number && <a href={`tel:${settings.contact_number}`} className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-white/10 px-4 font-medium text-white"><Phone size={16} /> Call {settings.contact_number}</a>}
              {settings.whatsapp_number && <a href={waLink(settings.whatsapp_number)} target="_blank" rel="noreferrer" className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-emerald-600 px-4 font-medium text-white"><MessageCircle size={16} /> WhatsApp</a>}
            </div>
          </div>
        </div>
        <div className="border-t border-white/10 px-4 py-3 text-center text-xs text-slate-400">
          &copy; {new Date().getFullYear()} {settings.business_name}. All rights reserved.
          <Link to="/staff" className="ml-2 inline-flex min-h-[44px] items-center px-2 text-slate-400 hover:text-slate-200 md:min-h-0">Staff login</Link>
        </div>
      </footer>

      {showTabs && (
        <nav className="bottom-bar grid grid-cols-5 md:hidden" aria-label="Main">
          <NavLink to="/" end className={tab}><Home size={21} /><span>Home</span></NavLink>
          <NavLink to="/products" className={tab}><Droplets size={21} /><span>Products</span></NavLink>
          <NavLink to="/order" className="relative flex min-h-[56px] flex-col items-center justify-center text-[12px] font-bold text-brand-700" aria-label="Place order">
            <span className="-mt-6 flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-brand-600 to-aqua-500 text-white shadow-lg ring-4 ring-white"><ShoppingCart size={24} /></span>
            <span className="mt-0.5">Order</span>
          </NavLink>
          <NavLink to="/track" className={tab}><PackageSearch size={21} /><span>Track</span></NavLink>
          <NavLink to={home || "/login"} className={tab}><User size={21} /><span>{home ? "Account" : "Log in"}</span></NavLink>
        </nav>
      )}
    </div>
  );
}
