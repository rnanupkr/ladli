import { LogOut, Menu, X } from "lucide-react";
import { ReactNode, useState } from "react";
import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import { Logo } from "../components/Logo";
import NotificationBell from "../components/NotificationBell";
import { useAuth } from "../context/AuthContext";

export interface NavItem { to: string; label: string; icon: ReactNode; end?: boolean }

export default function AppShell({ items, area, bell }: { items: NavItem[]; area: "admin" | "employee" | "customer"; bell?: boolean }) {
  const [open, setOpen] = useState(false);
  const { user, logout } = useAuth();
  const nav = useNavigate();
  const doLogout = async () => { await logout(); nav(area === "customer" ? "/login" : "/staff"); };
  const cls = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${isActive ? "bg-brand-600 text-white shadow" : "text-slate-600 hover:bg-brand-50 hover:text-brand-700"}`;
  const sidebar = (
    <nav className="space-y-1" aria-label="Sidebar">
      {items.map((i) => (
        <NavLink key={i.to} to={i.to} end={i.end} className={cls} onClick={() => setOpen(false)}>
          {i.icon}<span>{i.label}</span>
        </NavLink>
      ))}
    </nav>
  );
  const title = area === "admin" ? "Administrator" : area === "employee" ? "Delivery" : "My account";

  if (area === "employee") {
    // Simple, big-target mobile-first layout with a bottom tab bar.
    return (
      <div className="min-h-screen bg-slate-50 pb-20">
        <header className="sticky top-0 z-30 flex items-center justify-between bg-gradient-to-r from-brand-700 to-aqua-600 px-4 py-3 text-white">
          <Logo light compact />
          <div className="flex items-center gap-1">
            {bell && <span className="rounded-xl bg-white/90"><NotificationBell role="employee" /></span>}
            <button onClick={doLogout} className="rounded-xl p-2 hover:bg-white/10" aria-label="Log out"><LogOut size={20} /></button>
          </div>
        </header>
        <main className="mx-auto max-w-3xl p-4"><Outlet /></main>
        <nav className="fixed inset-x-0 bottom-0 z-30 grid border-t border-slate-200 bg-white" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }} aria-label="Employee navigation">
          {items.map((i) => (
            <NavLink key={i.to} to={i.to} end={i.end} className={({ isActive }) => `flex flex-col items-center gap-0.5 py-2 text-[11px] font-semibold ${isActive ? "text-brand-700" : "text-slate-500"}`}>
              {i.icon}<span>{i.label}</span>
            </NavLink>
          ))}
        </nav>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 lg:flex">
      <aside className="hidden w-64 shrink-0 border-r border-slate-100 bg-white p-4 lg:block">
        <Link to="/" className="mb-6 block px-2"><Logo /></Link>
        <p className="mb-2 px-3 text-xs font-semibold uppercase tracking-wider text-slate-400">{title}</p>
        {sidebar}
      </aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setOpen(false)} />
          <aside className="absolute left-0 top-0 h-full w-72 overflow-y-auto bg-white p-4 shadow-xl">
            <div className="mb-4 flex items-center justify-between"><Logo compact /><button onClick={() => setOpen(false)} aria-label="Close menu"><X /></button></div>
            {sidebar}
          </aside>
        </div>
      )}
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-100 bg-white/95 px-4 py-2.5 backdrop-blur">
          <button className="rounded-lg p-2 lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu"><Menu /></button>
          <div className="hidden text-sm text-slate-500 lg:block">Signed in as <b className="text-slate-800">{user?.name}</b></div>
          <div className="flex items-center gap-1">
            {bell && <NotificationBell role="admin" />}
            <button onClick={doLogout} className="btn-ghost btn-sm"><LogOut size={16} /> Log out</button>
          </div>
        </header>
        <main className="mx-auto max-w-[1500px] p-4 sm:p-6"><Outlet /></main>
      </div>
    </div>
  );
}
