import { Grid2x2, HelpCircle, LogOut, X } from "lucide-react";
import { ReactNode, useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { Logo } from "../components/Logo";
import NotificationBell from "../components/NotificationBell";
import { useAuth } from "../context/AuthContext";
import LanguageSwitch from "../components/LanguageSwitch";
import { useT } from "../i18n";

export interface NavItem { to: string; label: string; icon: ReactNode; end?: boolean; short?: string; primary?: boolean }

/**
 * Logged-in shell.
 *  - phones / small tablets (< lg): compact top bar + a bottom tab bar (thumb reach); admin gets a "More" sheet for the long tail
 *  - desktop (lg+): classic sidebar
 */
export default function AppShell({ items, area, bell }: { items: NavItem[]; area: "admin" | "employee" | "customer"; bell?: boolean }) {
  const { t } = useT();
  const [more, setMore] = useState(false);
  const { user, logout } = useAuth();
  const nav = useNavigate();
  const { pathname } = useLocation();
  const doLogout = async () => { setMore(false); await logout(); nav(area === "customer" ? "/login" : "/staff"); };

  useEffect(() => { setMore(false); window.scrollTo(0, 0); }, [pathname]);
  useEffect(() => {
    if (!more) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMore(false);
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [more]);

  const side = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${isActive ? "bg-brand-600 text-white shadow" : "text-slate-600 hover:bg-brand-50 hover:text-brand-700"}`;
  const homePath = area === "customer" ? "/account" : `/${area}`;
  const title = area === "admin" ? "Administrator" : area === "employee" ? "Delivery" : "My account";

  const tabItems = area === "admin" ? items.filter((i) => i.primary) : items;
  const hasMore = area === "admin" && items.length > tabItems.length;
  const moreActive = hasMore && !tabItems.some((i) => pathname === i.to || pathname.startsWith(i.to + "/"));
  const cols = tabItems.length + (hasMore ? 1 : 0);

  const topBar = (
    <header className="sticky top-0 z-30 border-b border-slate-100 bg-white/95 backdrop-blur safe-top lg:hidden">
      <div className="flex h-14 items-center justify-between px-3">
        <Link to={area === "customer" ? "/account" : area === "admin" ? "/admin" : "/employee"} aria-label={t("Home")} className="inline-flex min-h-[44px] items-center"><Logo compact /></Link>
        <div className="flex items-center">
          <Link to={`${homePath}/help`} className="icon-btn" aria-label={t("Help")}><HelpCircle size={20} /></Link>
          {bell && area !== "customer" && <NotificationBell role={area} />}
          {area === "customer"
            // Customers are not used to icons: the button says what it does.
            ? <button onClick={doLogout} className="ml-1 inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-sm font-semibold text-slate-700 active:bg-slate-100"><LogOut size={18} /> {t("Log out")}</button>
            : <button onClick={doLogout} className="icon-btn" aria-label={t("Log out")}><LogOut size={20} /></button>}
        </div>
      </div>
    </header>
  );

  return (
    <div className="min-h-screen bg-slate-50">
      <LanguageSwitch />
      <div className="lg:flex">
      {area !== "employee" && (
        <aside className="hidden w-64 shrink-0 border-r border-slate-100 bg-white p-4 lg:block">
          <Link to="/" className="mb-6 block px-2"><Logo /></Link>
          <p className="mb-2 px-3 text-xs font-semibold uppercase tracking-wider text-slate-400">{t(title)}</p>
          <nav className="space-y-1" aria-label={t("Menu")}>
            {items.map((i) => <NavLink key={i.to} to={i.to} end={i.end} className={side}>{i.icon}<span>{t(i.label)}</span></NavLink>)}
          </nav>
        </aside>
      )}

      <div className={`min-w-0 flex-1 has-bottom-bar ${area === "employee" ? "" : "lg:pb-0"}`}>
        {topBar}
        <header className="sticky top-0 z-30 hidden items-center justify-between border-b border-slate-100 bg-white/95 px-4 py-2.5 backdrop-blur lg:flex">
          <div className="text-sm text-slate-500">{t("Signed in as")} <b className="text-slate-800">{user?.name}</b></div>
          <div className="flex items-center gap-1">
            <Link to={`${homePath}/help`} className="btn-ghost btn-sm"><HelpCircle size={16} /> {t("Help")}</Link>
            {bell && area !== "customer" && <NotificationBell role={area} />}
            <button onClick={doLogout} className="btn-ghost btn-sm"><LogOut size={16} /> {t("Log out")}</button>
          </div>
        </header>
        <main className={`mx-auto p-4 sm:p-6 ${area === "employee" ? "max-w-3xl" : "max-w-[1500px]"}`}><Outlet /></main>
      </div>
      </div>

      {/* bottom tab bar (phones / tablets; always for delivery staff, who have no sidebar) */}
      <nav className={`bottom-bar grid ${area === "employee" ? "" : "lg:hidden"}`} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }} aria-label={t(title)}>
        {tabItems.map((i) => (
          <NavLink key={i.to} to={i.to} end={i.end} className={({ isActive }) => `tab ${isActive ? "tab-active" : ""}`}>
            {i.icon}<span className="max-w-full truncate">{t(i.short || i.label)}</span>
          </NavLink>
        ))}
        {hasMore && (
          <button className={`tab ${moreActive || more ? "tab-active" : ""}`} onClick={() => setMore(true)} aria-haspopup="dialog" aria-expanded={more}>
            <Grid2x2 size={20} /><span>{t("More")}</span>
          </button>
        )}
      </nav>

      {more && (
        <div className="fixed inset-0 z-50 flex items-end bg-slate-900/50 lg:hidden" role="dialog" aria-modal="true" aria-label={t("All sections")} onClick={() => setMore(false)}>
          <div className="max-h-[88dvh] w-full overflow-y-auto rounded-t-3xl bg-white px-4 pb-6 pt-2 shadow-2xl safe-bottom" onClick={(e) => e.stopPropagation()}>
            <div className="mx-auto mb-2 h-1.5 w-10 rounded-full bg-slate-200" aria-hidden />
            <div className="mb-3 flex items-center justify-between">
              <div><p className="text-base font-bold">{t("All sections")}</p><p className="text-sm text-slate-500">{t("Signed in as")} {user?.name}</p></div>
              <button className="icon-btn" onClick={() => setMore(false)} aria-label={t("Close")}><X size={22} /></button>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              {items.map((i) => (
                <NavLink key={i.to} to={i.to} end={i.end} className={({ isActive }) => `flex min-h-[84px] flex-col items-center justify-center gap-1.5 rounded-2xl border px-1.5 py-3 text-center text-sm font-semibold leading-tight ${isActive ? "border-brand-200 bg-brand-50 text-brand-700" : "border-slate-100 bg-slate-50 text-slate-700 active:bg-slate-100"}`}>
                  {i.icon}<span>{t(i.label)}</span>
                </NavLink>
              ))}
            </div>
            <button className="btn-secondary mt-4 w-full text-rose-700" onClick={doLogout}><LogOut size={18} /> {t("Log out")}</button>
          </div>
        </div>
      )}
    </div>
  );
}
