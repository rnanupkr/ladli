import { Menu, Phone, X, MessageCircle, MapPin } from "lucide-react";
import { useState } from "react";
import { Link, NavLink, Outlet } from "react-router-dom";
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

export default function PublicLayout() {
  const [open, setOpen] = useState(false);
  const { user, logout } = useAuth();
  const { settings } = useConfig();
  const home = user ? (user.role === "admin" ? "/admin" : user.role === "employee" ? "/employee" : "/account") : null;
  const link = ({ isActive }: { isActive: boolean }) => `rounded-lg px-3 py-2 text-sm font-medium ${isActive ? "bg-brand-50 text-brand-700" : "text-slate-600 hover:text-brand-700"}`;
  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-40 border-b border-slate-100 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
          <Link to="/" aria-label="Laadli Enterprises home"><Logo /></Link>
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
          <button className="rounded-lg p-2 md:hidden" onClick={() => setOpen(!open)} aria-label="Toggle menu" aria-expanded={open}>{open ? <X /> : <Menu />}</button>
        </div>
        {open && (
          <div className="border-t border-slate-100 bg-white px-4 pb-4 md:hidden">
            <nav className="flex flex-col py-2">
              {nav.map((n) => <NavLink key={n.to} to={n.to} end={n.end} onClick={() => setOpen(false)} className={link}>{n.label}</NavLink>)}
            </nav>
            <div className="flex gap-2">
              {home ? (
                <>
                  <Link to={home} onClick={() => setOpen(false)} className="btn-primary flex-1">My account</Link>
                  <button onClick={() => { setOpen(false); logout(); }} className="btn-secondary flex-1">Log out</button>
                </>
              ) : (
                <>
                  <Link to="/login" onClick={() => setOpen(false)} className="btn-secondary flex-1">Log in</Link>
                  <Link to="/register" onClick={() => setOpen(false)} className="btn-primary flex-1">Register</Link>
                </>
              )}
            </div>
          </div>
        )}
      </header>
      <main className="flex-1"><Outlet /></main>
      <footer className="bg-brand-950 text-slate-300">
        <div className="mx-auto grid max-w-6xl gap-6 px-4 py-10 sm:grid-cols-3">
          <div><Logo light /><p className="mt-3 text-sm text-slate-400">Pure, safe drinking water delivered to your door in Jaipur. One-time orders and daily monthly subscriptions.</p></div>
          <div className="text-sm">
            <p className="mb-2 font-semibold text-white">Quick links</p>
            <ul className="space-y-1">{nav.map((n) => <li key={n.to}><Link className="hover:text-white" to={n.to}>{n.label}</Link></li>)}</ul>
          </div>
          <div className="space-y-2 text-sm">
            <p className="font-semibold text-white">Reach us</p>
            <p className="flex items-start gap-2"><MapPin size={16} className="mt-0.5 shrink-0" />{settings.business_address}</p>
            {settings.contact_number && <p className="flex items-center gap-2"><Phone size={16} /><a href={`tel:${settings.contact_number}`}>{settings.contact_number}</a></p>}
            {settings.whatsapp_number && <p className="flex items-center gap-2"><MessageCircle size={16} /><a href={`https://wa.me/${settings.whatsapp_number.replace(/\D/g, "").replace(/^(\d{10})$/, "91$1")}`} target="_blank" rel="noreferrer">WhatsApp us</a></p>}
          </div>
        </div>
        <div className="border-t border-white/10 py-3 text-center text-xs text-slate-500">
          &copy; {new Date().getFullYear()} {settings.business_name}. All rights reserved. <Link to="/staff" className="ml-2 text-slate-500 hover:text-slate-300">Staff login</Link>
        </div>
      </footer>
    </div>
  );
}
