import clsx from "clsx";
import { CalendarDays, ChevronLeft, ChevronRight, ClipboardCheck, IndianRupee, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { NavLink } from "react-router-dom";
import { useT } from "../../../i18n";
import { fetchBlobUrl, get } from "../../../services/api";
import { addDays, fmtMonth, shiftMonth, todayIST } from "../../../utils/format";

/** The three parts of Employee Management, one tap apart. */
export function StaffTabs() {
  const { t } = useT();
  const tabs = [
    { to: "/admin/employees", label: "Staff", icon: <Users size={18} /> },
    { to: "/admin/attendance", label: "Attendance", icon: <ClipboardCheck size={18} /> },
    { to: "/admin/salary", label: "Salary", icon: <IndianRupee size={18} /> },
  ];
  return (
    <nav className="mb-4 grid grid-cols-3 gap-2" aria-label={t("Employee management")}>
      {tabs.map((x) => (
        <NavLink key={x.to} to={x.to} className={({ isActive }) => clsx("flex min-h-[48px] items-center justify-center gap-2 rounded-xl border px-2 text-base font-semibold", isActive ? "border-brand-600 bg-brand-600 text-white" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50")}>
          {x.icon}<span>{t(x.label)}</span>
        </NavLink>
      ))}
    </nav>
  );
}

// Photos are private (only the admin may open them), so they are fetched with the login and remembered.
const photos = new Map<string, Promise<string>>();

export function Avatar({ fileId, name, size = 44 }: { fileId?: string | null; name: string; size?: number }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!fileId) { setUrl(null); return; }
    let live = true;
    let p = photos.get(fileId);
    if (!p) { p = fetchBlobUrl(`/admin/files/${fileId}`); photos.set(fileId, p); }
    p.then((u) => { if (live) setUrl(u); }).catch(() => { photos.delete(fileId); });
    return () => { live = false; };
  }, [fileId]);
  const style = { width: size, height: size };
  if (url) return <img src={url} alt={name} style={style} className="shrink-0 rounded-full object-cover" />;
  return <span style={style} aria-hidden className="inline-flex shrink-0 items-center justify-center rounded-full bg-brand-100 text-base font-bold text-brand-700" data-raw>{name.trim().slice(0, 1).toUpperCase()}</span>;
}

export const STATE_LABELS: Record<string, string> = {
  PRESENT: "Present", HALF_DAY: "Half day", ABSENT: "Absent", UNMARKED: "Not written", OFF: "Day off", NOT_YET: "Not yet", NA: "-",
};
const STATE_STYLES: Record<string, string> = {
  PRESENT: "bg-emerald-100 text-emerald-800", HALF_DAY: "bg-amber-100 text-amber-800", ABSENT: "bg-rose-100 text-rose-800",
  UNMARKED: "bg-slate-100 text-slate-600", OFF: "bg-sky-100 text-sky-800", NOT_YET: "bg-slate-100 text-slate-500", NA: "text-slate-400",
};

export function StateBadge({ state, label }: { state: string; label?: string }) {
  const { t } = useT();
  return <span className={clsx("inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold", STATE_STYLES[state] || "bg-slate-100 text-slate-700")}>{t(label || STATE_LABELS[state] || state)}</span>;
}

/** Previous / next day with a date box.  Days after today cannot be chosen when `max` is today. */
export function DayPicker({ value, onChange, max = todayIST() }: { value: string; onChange: (v: string) => void; max?: string }) {
  const { t } = useT();
  return (
    <div className="flex items-center gap-2">
      <button type="button" className="btn-secondary !min-h-[48px] !px-3" aria-label={t("Day before")} onClick={() => onChange(addDays(value, -1))}><ChevronLeft size={20} /></button>
      <input type="date" className="input min-w-0 flex-1 text-center font-semibold" value={value} max={max} onChange={(e) => e.target.value && onChange(e.target.value)} aria-label={t("Choose a day")} />
      <button type="button" className="btn-secondary !min-h-[48px] !px-3" aria-label={t("Day after")} disabled={value >= max} onClick={() => onChange(addDays(value, 1))}><ChevronRight size={20} /></button>
    </div>
  );
}

export function MonthPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { t } = useT();
  return (
    <div className="flex items-center gap-2">
      <button type="button" className="btn-secondary !min-h-[48px] !px-3" aria-label={t("Month before")} onClick={() => onChange(shiftMonth(value, -1))}><ChevronLeft size={20} /></button>
      <label className="relative min-w-0 flex-1">
        <span className="pointer-events-none flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-base font-semibold"><CalendarDays size={18} className="text-slate-500" />{fmtMonth(value)}</span>
        <input type="month" className="absolute inset-0 h-full w-full cursor-pointer opacity-0" value={value} onChange={(e) => e.target.value && onChange(e.target.value)} aria-label={t("Choose a month")} />
      </label>
      <button type="button" className="btn-secondary !min-h-[48px] !px-3" aria-label={t("Month after")} onClick={() => onChange(shiftMonth(value, 1))}><ChevronRight size={20} /></button>
    </div>
  );
}

export function usePeople() {
  const [list, setList] = useState<any[]>([]);
  useEffect(() => {
    get("/admin/employees", { per_page: 200, brief: 1 }).then((r) => setList(r.data)).catch(() => {});
  }, []);
  return list;
}
