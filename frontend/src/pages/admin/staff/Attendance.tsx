import clsx from "clsx";
import { CalendarOff, Check, CheckCircle2, Clock, Download, Plus, Trash2, UserMinus, XCircle } from "lucide-react";
import { ReactNode, useEffect, useMemo, useState } from "react";
import { DoubleConfirm } from "../../../components/DoubleConfirm";
import { useToast } from "../../../components/Toast";
import { EmptyState, ErrorBox, Field, PageHeader, Spinner, StatCard } from "../../../components/ui";
import { useFetch } from "../../../hooks/useFetch";
import { useT } from "../../../i18n";
import { del, downloadCsv, get, parseError, post, put } from "../../../services/api";
import { fmtDate, fmtMonth, fmtTime, fmtWeekday, minutesOf, nowIST, spanParts, todayIST } from "../../../utils/format";
import { Avatar, DayPicker, MonthPicker, StateBadge, StaffTabs, usePeople } from "./shared";

// ------------------------------------------------------------------ one row of the marking page

type Mode = "PRESENT" | "HALF_DAY" | "ABSENT" | "TIME" | "NONE";
type Choice = { mode: Mode; time: string; counts: "FULL" | "HALF" };

/** What the page shows first: the saved record, else Present (or Absent when a leave was written for the day).
 *  On a holiday or weekly off nothing is pre-selected: only the people who came are marked. */
function initChoice(r: any, offDay = false): Choice {
  if (!r.marked && offDay) return { mode: "NONE", time: "", counts: "FULL" };
  const st = r.marked ? r.state : r.suggested;
  if (st === "ABSENT") return { mode: "ABSENT", time: "", counts: "FULL" };
  if (r.marked && r.arrival_time) return { mode: "TIME", time: r.arrival_time, counts: st === "HALF_DAY" ? "HALF" : "FULL" };
  return { mode: st === "HALF_DAY" ? "HALF_DAY" : "PRESENT", time: "", counts: "FULL" };
}

const entryOf = (c: Choice) => (c.mode === "TIME" ? { status: c.counts === "HALF" ? "HALF_DAY" : "PRESENT", arrival_time: c.time || null } : { status: c.mode, arrival_time: null });
const sameEntry = (a: any, b: any) => a.status === b.status && (a.arrival_time || null) === (b.arrival_time || null);
const lateBy = (r: any, time: string) => (r.duty_start && time ? Math.max(0, minutesOf(time) - minutesOf(r.duty_start)) : null);

const BUTTONS: { mode: Mode; label: string; icon: ReactNode; on: string }[] = [
  { mode: "PRESENT", label: "Present", icon: <Check size={20} />, on: "border-emerald-600 bg-emerald-600 text-white" },
  { mode: "HALF_DAY", label: "Half day", icon: <Clock size={20} />, on: "border-amber-500 bg-amber-500 text-white" },
  { mode: "ABSENT", label: "Absent", icon: <XCircle size={20} />, on: "border-rose-600 bg-rose-600 text-white" },
  { mode: "TIME", label: "Came at", icon: <Clock size={20} />, on: "border-brand-600 bg-brand-600 text-white" },
];

function PersonRow({ r, c, grace, isToday, onChange }: { r: any; c: Choice; grace: number; isToday: boolean; onChange: (c: Choice) => void }) {
  const { t } = useT();
  const late = c.mode === "TIME" ? lateBy(r, c.time) : null;
  const pick = (mode: Mode) => {
    if (mode !== "TIME") return onChange({ ...c, mode });
    const time = c.time || r.arrival_time || (isToday ? nowIST() : r.duty_start || "09:00");
    const l = lateBy(r, time);
    onChange({ mode, time, counts: l !== null && l > grace ? "HALF" : "FULL" });
  };
  const setTime = (time: string) => { const l = lateBy(r, time); onChange({ ...c, time, counts: l !== null && l > grace ? "HALF" : "FULL" }); };
  return (
    <li className="card p-3">
      <div className="flex items-center gap-3">
        <Avatar fileId={r.photo_file_id} name={r.name} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg font-bold" data-raw>{r.name}</p>
          <p className="text-sm text-slate-500">{r.duty_start && r.duty_end ? `${fmtTime(r.duty_start)} - ${fmtTime(r.duty_end)}` : t("Duty time not set")}</p>
        </div>
        {!r.marked && <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600">{t("Not saved yet")}</span>}
      </div>
      {r.leave_reason && <p className="mt-2 rounded-lg bg-orange-50 p-2 text-sm text-orange-800">{t("Leave")}: {r.leave_reason}</p>}
      <div className="mt-3 grid grid-cols-4 gap-1.5" role="radiogroup" aria-label={r.name}>
        {BUTTONS.map((b) => (
          <button key={b.mode} type="button" role="radio" aria-checked={c.mode === b.mode} onClick={() => pick(b.mode)}
            className={clsx("flex min-h-[60px] flex-col items-center justify-center gap-0.5 rounded-xl border-2 px-1 text-sm font-semibold leading-tight", c.mode === b.mode ? b.on : "border-slate-200 bg-white text-slate-700 active:bg-slate-50")}>
            {b.icon}<span>{t(b.label)}</span>
          </button>
        ))}
      </div>
      {c.mode === "TIME" && (
        <div className="mt-3 space-y-3 rounded-xl bg-slate-50 p-3">
          <Field label="Time of coming">
            <input type="time" className="input" value={c.time} onChange={(e) => setTime(e.target.value)} />
          </Field>
          <p className={clsx("text-sm font-medium", late && late > grace ? "text-amber-800" : "text-emerald-700")}>
            {late === null ? t("Duty time is not set, so lateness cannot be counted.") : late === 0 ? t("On time.") : late > grace ? t("{n} minutes late (more than {g} minutes).", { n: late, g: grace }) : t("{n} minutes late (within {g} minutes).", { n: late, g: grace })}
          </p>
          <div>
            <p className="label">{t("Count this day as")}</p>
            <div className="grid grid-cols-2 gap-2">
              {([["FULL", "Full day"], ["HALF", "Half day"]] as const).map(([v, label]) => (
                <button key={v} type="button" onClick={() => onChange({ ...c, counts: v })}
                  className={clsx("min-h-[52px] rounded-xl border-2 px-2 text-base font-bold", c.counts === v ? (v === "FULL" ? "border-emerald-600 bg-emerald-600 text-white" : "border-amber-500 bg-amber-500 text-white") : "border-slate-200 bg-white text-slate-700")}>
                  {t(label)}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </li>
  );
}

// ------------------------------------------------------------------------- tab 1: mark

function MarkTab() {
  const { t } = useT();
  const toast = useToast();
  const [day, setDay] = useState(todayIST());
  const { data, loading, error, reload } = useFetch<any>(() => get("/admin/attendance/day", { date: day }), [day]);
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [paid, setPaid] = useState<any[]>([]);
  const offDay = !!data && data.kind !== "WORKING";
  useEffect(() => { if (data) setChoices(Object.fromEntries(data.rows.map((r: any) => [r.employee_id, initChoice(r, data.kind !== "WORKING")]))); }, [data]);
  useEffect(() => { setPaid([]); }, [day]);

  const rows: any[] = data?.rows || [];
  const changed = useMemo(() => rows.filter((r) => {
    const c = choices[r.employee_id];
    return c && c.mode !== "NONE" && (!r.marked || !sameEntry(entryOf(c), entryOf(initChoice(r, offDay))));
  }), [rows, choices, offDay]);
  const count = (f: (c: Choice) => boolean) => rows.filter((r) => choices[r.employee_id] && f(choices[r.employee_id])).length;
  const present = count((c) => c.mode === "PRESENT" || (c.mode === "TIME" && c.counts === "FULL"));
  const half = count((c) => c.mode === "HALF_DAY" || (c.mode === "TIME" && c.counts === "HALF"));
  const absent = count((c) => c.mode === "ABSENT");

  async function save(confirmed: boolean) {
    const entries = changed.map((r) => ({ employee_id: r.employee_id, ...entryOf(choices[r.employee_id]) }));
    const res = await post("/admin/attendance/day", { day, entries, confirm_past_1: confirmed, confirm_past_2: confirmed });
    toast.success("Attendance saved");
    setPaid(res.data.salary_already_paid || []);
    reload();
  }
  async function saveToday() {
    setBusy(true);
    try { await save(false); } catch (e) { toast.error(parseError(e).message); } finally { setBusy(false); }
  }
  const label = (c: Choice) => (c.mode === "TIME" ? `${t(c.counts === "HALF" ? "Half day" : "Present")} (${fmtTime(c.time)})` : t(BUTTONS.find((b) => b.mode === c.mode)!.label));
  const was = (r: any) => (r.marked ? `${t(r.state === "HALF_DAY" ? "Half day" : r.state === "PRESENT" ? "Present" : "Absent")}${r.arrival_time ? ` (${fmtTime(r.arrival_time)})` : ""}` : t("Not written"));

  return (
    <div className="space-y-4 pb-4">
      <DayPicker value={day} onChange={setDay} />
      {day !== todayIST() && <button className="btn-secondary w-full" onClick={() => setDay(todayIST())}>{t("Go to today")}</button>}
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner /> : data && (
        <>
          {data.kind !== "WORKING" && (
            <p className="rounded-xl bg-sky-50 p-3 text-base text-sky-900">
              {data.kind === "HOLIDAY" ? t("Holiday: {name}. Everyone is paid for this day.", { name: data.holiday_name }) : t("Weekly off. Everyone is paid for this day.")} {t("Mark only the people who came.")}
            </p>
          )}
          {data.is_past && <p className="rounded-xl bg-amber-50 p-3 text-base text-amber-900">{t("This day has passed. Saving a change will ask you to confirm twice.")}</p>}
          {!data.can_mark && <p className="rounded-xl bg-slate-100 p-3 text-base text-slate-700">{t("This day has not come yet. Write coming days under Leaves.")}</p>}
          {paid.length > 0 && <p className="rounded-xl bg-amber-50 p-3 text-base text-amber-900">{paid.map((p) => t("Salary of {name} for {month} was already paid. That payment is not changed.", { name: p.employee_name, month: fmtMonth(p.month) })).join(" ")}</p>}
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-emerald-50 p-2"><p className="text-2xl font-extrabold text-emerald-700">{present}</p><p className="text-sm text-emerald-800">{t("Present")}</p></div>
            <div className="rounded-xl bg-amber-50 p-2"><p className="text-2xl font-extrabold text-amber-700">{half}</p><p className="text-sm text-amber-800">{t("Half day")}</p></div>
            <div className="rounded-xl bg-rose-50 p-2"><p className="text-2xl font-extrabold text-rose-700">{absent}</p><p className="text-sm text-rose-800">{t("Absent")}</p></div>
          </div>
          {rows.length === 0 ? <div className="card"><EmptyState title="No staff for this day" hint="Add people under Staff." /></div> : (
            <ul className="space-y-3">
              {rows.map((r) => choices[r.employee_id] && <PersonRow key={r.employee_id} r={r} c={choices[r.employee_id]} grace={data.grace_minutes} isToday={data.is_today} onChange={(c) => setChoices((s) => ({ ...s, [r.employee_id]: c }))} />)}
            </ul>
          )}
          {data.can_mark && rows.length > 0 && (
            <div className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 lg:bottom-4">
              <div className="card flex items-center gap-3 p-3 shadow-lg">
                <p className="shrink-0 text-sm leading-tight text-slate-600">{changed.length > 0 ? t("{n} to save", { n: changed.length }) : t("All saved")}</p>
                <button className="btn-primary btn-lg min-w-0 flex-1" disabled={busy || loading || changed.length === 0} onClick={() => (data.is_past ? setConfirm(true) : saveToday())}>
                  <CheckCircle2 size={20} /> {busy ? t("Please wait...") : t("Save attendance")}
                </button>
              </div>
            </div>
          )}
          <DoubleConfirm open={confirm} onClose={() => setConfirm(false)} title="Change a past day?" yesLabel="Yes, save the change" onConfirmed={() => save(true)}>
            <div className="space-y-2">
              <p className="text-base font-semibold">{t("Day")}: {fmtDate(day)} ({fmtWeekday(day, true)})</p>
              <ul className="max-h-60 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 text-sm">
                {changed.map((r) => <li key={r.employee_id} className="flex flex-wrap items-center justify-between gap-1 px-3 py-2"><b data-raw>{r.name}</b><span>{was(r)} → <b>{label(choices[r.employee_id])}</b></span></li>)}
              </ul>
            </div>
          </DoubleConfirm>
        </>
      )}
    </div>
  );
}

// -------------------------------------------------------------------- tab 2: who was there on a day

function DayReport() {
  const { t } = useT();
  const toast = useToast();
  const [day, setDay] = useState(todayIST());
  const { data, loading, error, reload } = useFetch<any>(() => get("/admin/attendance/day", { date: day }), [day]);
  const groups: { state: string; title: string; tone: string }[] = [
    { state: "PRESENT", title: "Present", tone: "border-emerald-200 bg-emerald-50" },
    { state: "HALF_DAY", title: "Half day", tone: "border-amber-200 bg-amber-50" },
    { state: "ABSENT", title: "Absent", tone: "border-rose-200 bg-rose-50" },
    { state: "UNMARKED", title: "Not written", tone: "border-slate-200 bg-slate-50" },
    { state: "NOT_YET", title: "Not written yet", tone: "border-slate-200 bg-slate-50" },
    { state: "OFF", title: "Day off", tone: "border-sky-200 bg-sky-50" },
  ];
  const detail = (r: any) => {
    const parts: string[] = [];
    if (r.arrival_time) parts.push(`${t("came at")} ${fmtTime(r.arrival_time)}${r.late_minutes ? ` (${t("{n} min late", { n: r.late_minutes })})` : ""}`);
    if (r.state === "ABSENT") parts.push(r.leave_reason ? `${t("Leave")}: ${r.leave_reason}` : t("No leave reason written"));
    if (r.note) parts.push(r.note);
    return parts.join(" · ");
  };
  return (
    <div className="space-y-4">
      <DayPicker value={day} onChange={setDay} />
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner /> : data && (
        <>
          <p className="text-base font-semibold">{fmtWeekday(day, true)}, {fmtDate(day)}{data.holiday_name ? ` - ${data.holiday_name}` : ""}</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <StatCard label="Present" value={data.summary.PRESENT} tone="emerald" />
            <StatCard label="Half day" value={data.summary.HALF_DAY} tone="amber" />
            <StatCard label="Absent" value={data.summary.ABSENT} tone="rose" />
            <StatCard label="All staff" value={data.summary.total} tone="slate" />
          </div>
          {groups.filter((g) => data.rows.some((r: any) => r.state === g.state)).map((g) => {
            const list = data.rows.filter((r: any) => r.state === g.state);
            return (
              <section key={g.state} className={clsx("rounded-2xl border p-3", g.tone)}>
                <h3 className="mb-2 text-base font-bold">{t(g.title)} ({list.length})</h3>
                <ul className="space-y-2">
                  {list.map((r: any) => (
                    <li key={r.employee_id} className="flex items-center gap-3 rounded-xl bg-white p-2">
                      <Avatar fileId={r.photo_file_id} name={r.name} size={38} />
                      <div className="min-w-0"><p className="font-semibold" data-raw>{r.name}</p>{detail(r) && <p className="text-sm text-slate-600">{detail(r)}</p>}</div>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
          <button className="btn-secondary w-full" onClick={() => downloadCsv("/admin/attendance/sheet", { month: day.slice(0, 7) }, `attendance_${day.slice(0, 7)}.csv`).catch((e) => toast.error(parseError(e).message))}>
            <Download size={16} /> {t("Download month sheet for {month}", { month: fmtMonth(day.slice(0, 7)) })}
          </button>
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ tab 3: one person, month or day

function PersonReport() {
  const { t } = useT();
  const people = usePeople();
  const [emp, setEmp] = useState("");
  const [month, setMonth] = useState(todayIST().slice(0, 7));
  const [oneDay, setOneDay] = useState("");
  useEffect(() => { if (!emp && people.length) setEmp(people[0].id); }, [people, emp]);
  const { data, loading, error, reload } = useFetch<any>(() => (emp ? get("/admin/attendance/employee", { employee_id: emp, month, date: oneDay.startsWith(month) ? oneDay : "" }) : Promise.resolve({ data: null })), [emp, month, oneDay]);
  const s = data?.summary;
  const detail = (d: any) => [d.arrival_time ? `${t("came at")} ${fmtTime(d.arrival_time)}${d.late_minutes ? ` (${t("{n} min late", { n: d.late_minutes })})` : ""}` : "", d.state === "ABSENT" ? (d.leave_reason ? `${t("Leave")}: ${d.leave_reason}` : t("No leave reason written")) : "", d.holiday_name || "", d.note || ""].filter(Boolean).join(" · ");
  const span = data ? spanParts(data.employee.days_with_us || 0) : null;
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Person"><select className="input" value={emp} onChange={(e) => setEmp(e.target.value)}>{people.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select></Field>
        <div><span className="label">{t("Month")}</span><MonthPicker value={month} onChange={(m) => { setMonth(m); setOneDay(""); }} /></div>
      </div>
      <Field label="Check one day (optional)" hint="Choose a date to see only that day for this person.">
        <input type="date" className="input" value={oneDay} max={todayIST()} onChange={(e) => { setOneDay(e.target.value); if (e.target.value) setMonth(e.target.value.slice(0, 7)); }} />
      </Field>
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner /> : data && s && (
        <>
          <div className="card flex items-center gap-3 p-3">
            <Avatar name={data.employee.name} size={48} />
            <div><p className="text-lg font-bold" data-raw>{data.employee.name}</p>
              <p className="text-sm text-slate-600">{data.employee.days_with_us != null ? t("With us: {years} year(s) {months} month(s) {days} day(s)", span!) : ""}</p></div>
          </div>
          {oneDay && data.day && (
            <div className="rounded-2xl border-2 border-brand-200 bg-brand-50 p-4">
              <p className="text-sm text-slate-600">{fmtWeekday(data.day.date, true)}, {fmtDate(data.day.date)}</p>
              <div className="mt-1 flex flex-wrap items-center gap-2"><StateBadge state={data.day.state} /><span className="text-base">{detail(data.day) || "-"}</span></div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <StatCard label="Days worked" value={s.days_worked} tone="emerald" hint={t("of {n} working days", { n: s.working_days })} />
            <StatCard label="Half days" value={s.half_days} tone="amber" />
            <StatCard label="Absent" value={s.absent} tone="rose" hint={t("{n} with leave", { n: s.leave_days })} />
            <StatCard label="Not written" value={s.unmarked} tone="slate" hint={t("Counted as worked")} />
            <StatCard label="Days off" value={s.off_days} tone="aqua" />
          </div>
          {data.leaves.length > 0 && (
            <section className="card p-3"><h3 className="mb-2 font-bold">{t("Leave in {month}", { month: fmtMonth(month) })}</h3>
              <ul className="space-y-1.5 text-sm">{data.leaves.map((lv: any) => <li key={lv.id} className="rounded-lg bg-orange-50 p-2"><b>{fmtDate(lv.from_date)}{lv.to_date !== lv.from_date ? ` - ${fmtDate(lv.to_date)}` : ""}</b> ({t("{n} day(s)", { n: lv.days })}): {lv.reason}</li>)}</ul>
            </section>
          )}
          <div className="card overflow-x-auto">
            <table className="stack w-full min-w-[520px]"><thead><tr><th className="th">{t("Date")}</th><th className="th">{t("Day")}</th><th className="th">{t("Status")}</th><th className="th">{t("Details")}</th></tr></thead>
              <tbody className="divide-y divide-slate-50">{data.days.map((d: any) => (
                <tr key={d.date} className={clsx(d.date === oneDay && "bg-brand-50")}>
                  <td className="td whitespace-nowrap">{fmtDate(d.date)}</td><td className="td">{fmtWeekday(d.date)}</td>
                  <td className="td"><StateBadge state={d.state} /></td><td className="td text-slate-600">{detail(d)}</td>
                </tr>))}</tbody></table>
          </div>
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------------------------- tab 4: leaves

function LeaveRow({ lv, onChanged }: { lv: any; onChanged: () => void }) {
  const { t } = useT();
  const toast = useToast();
  const [ask, setAsk] = useState(false);
  const started = lv.when !== "UPCOMING";
  async function cancel(confirmed: boolean) {
    await post(`/admin/leaves/${lv.id}/cancel`, { confirm_past_1: confirmed, confirm_past_2: confirmed });
    toast.success("Leave removed"); onChanged();
  }
  return (
    <li className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3">
      <div className="min-w-0">
        <p className="font-bold" data-raw>{lv.employee_name}</p>
        <p className="text-sm text-slate-600">{fmtDate(lv.from_date)}{lv.to_date !== lv.from_date ? ` - ${fmtDate(lv.to_date)}` : ""} · {t("{n} day(s)", { n: lv.days })}</p>
        <p className="mt-1 text-base">{lv.reason}</p>
      </div>
      <button className="btn-ghost btn-sm text-rose-700" onClick={async () => { if (started) setAsk(true); else if (window.confirm(t("Remove this leave?"))) { try { await cancel(false); } catch (e) { toast.error(parseError(e).message); } } }}><Trash2 size={14} /> {t("Remove")}</button>
      <DoubleConfirm open={ask} onClose={() => setAsk(false)} title="Remove a leave that started?" yesLabel="Yes, remove it" onConfirmed={() => cancel(true)}><p className="text-base">{lv.employee_name}: {fmtDate(lv.from_date)} - {fmtDate(lv.to_date)}</p></DoubleConfirm>
    </li>
  );
}

function LeavesTab() {
  const { t } = useT();
  const toast = useToast();
  const people = usePeople();
  const [form, setForm] = useState({ employee_id: "", from_date: todayIST(), to_date: "", reason: "" });
  const [err, setErr] = useState<string | null>(null);
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const today = useFetch<any>(() => get("/admin/attendance/day", { date: todayIST() }), []);
  const all = useFetch<any[]>(() => get("/admin/leaves", { scope: "all" }), []);
  const reload = () => { today.reload(); all.reload(); };
  useEffect(() => { if (!form.employee_id && people.length) setForm((f) => ({ ...f, employee_id: people[0].id })); }, [people, form.employee_id]);
  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const isPast = form.from_date < todayIST();
  const body = (confirmed: boolean) => ({ employee_id: form.employee_id, from_date: form.from_date, to_date: form.to_date || null, reason: form.reason, confirm_past_1: confirmed, confirm_past_2: confirmed });
  async function send(confirmed: boolean) {
    await post("/admin/leaves", body(confirmed));
    toast.success("Leave written");
    setForm((f) => ({ ...f, reason: "", to_date: "" })); reload();
  }
  function submit() {
    setErr(null);
    if (!form.employee_id) return setErr("Choose a person");
    if (!form.from_date) return setErr("Choose the first day");
    if (form.to_date && form.to_date < form.from_date) return setErr("The last day cannot be before the first day");
    if (form.reason.trim().length < 3) return setErr("Write the reason (at least 3 letters)");
    if (isPast) return setAsk(true);
    setBusy(true);
    send(false).catch((e) => setErr(parseError(e).message)).finally(() => setBusy(false));
  }
  const leaves = all.data || [];
  const absentToday = (today.data?.rows || []).filter((r: any) => r.state === "ABSENT");
  const section = (title: string, items: any[], empty: string) => (
    <section><h3 className="mb-2 text-base font-bold">{t(title)} ({items.length})</h3>
      {items.length === 0 ? <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-500">{t(empty)}</p> : <ul className="space-y-2">{items.map((lv) => <LeaveRow key={lv.id} lv={lv} onChanged={reload} />)}</ul>}
    </section>
  );
  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-rose-200 bg-rose-50 p-3">
        <h3 className="mb-2 flex items-center gap-2 text-base font-bold"><UserMinus size={18} /> {t("Absent today")} ({absentToday.length})</h3>
        {absentToday.length === 0 ? <p className="text-sm text-slate-600">{t("Nobody is absent today.")}</p> : (
          <ul className="space-y-1.5">{absentToday.map((r: any) => <li key={r.employee_id} className="rounded-lg bg-white p-2 text-sm"><b data-raw>{r.name}</b> - {r.leave_reason ? `${t("Leave")}: ${r.leave_reason}` : t("No leave reason written")}</li>)}</ul>
        )}
      </section>

      <section className="card space-y-3 p-4">
        <h3 className="text-lg font-bold">{t("Write a leave")}</h3>
        <p className="text-sm text-slate-500">{t("All leave is without pay. The day is cut from the salary.")}</p>
        <Field label="Person"><select className="input" value={form.employee_id} onChange={(e) => set("employee_id", e.target.value)}>{people.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="From"><input type="date" className="input" value={form.from_date} onChange={(e) => set("from_date", e.target.value)} /></Field>
          <Field label="Till (empty = one day)"><input type="date" className="input" value={form.to_date} min={form.from_date} onChange={(e) => set("to_date", e.target.value)} /></Field>
        </div>
        <Field label="Reason" required><input className="input" maxLength={300} value={form.reason} onChange={(e) => set("reason", e.target.value)} placeholder={t("e.g. fever, marriage in family")} /></Field>
        {isPast && <p className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900">{t("This day has passed. You will be asked to confirm twice.")}</p>}
        {err && <p className="text-sm font-medium text-rose-600" role="alert">{t(err)}</p>}
        <button className="btn-primary btn-lg w-full" disabled={busy} onClick={submit}><Plus size={18} /> {t("Save leave")}</button>
      </section>
      <DoubleConfirm open={ask} onClose={() => setAsk(false)} title="Write a leave for a past day?" yesLabel="Yes, save the leave" onConfirmed={() => send(true)}>
        <p className="text-base">{people.find((p) => p.id === form.employee_id)?.full_name}: {fmtDate(form.from_date)}{form.to_date ? ` - ${fmtDate(form.to_date)}` : ""}<br />{form.reason}</p>
      </DoubleConfirm>

      {all.error ? <ErrorBox message={all.error} onRetry={all.reload} /> : all.loading && !all.data ? <Spinner /> : (
        <>
          {section("Leave now", leaves.filter((l) => l.when === "NOW"), "Nobody is on leave now.")}
          {section("Coming leaves", leaves.filter((l) => l.when === "UPCOMING").reverse(), "No coming leave written.")}
          {section("Past leaves", leaves.filter((l) => l.when === "PAST"), "No past leave.")}
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ tab 5: holidays, weekly off

const WEEK = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

function DaysOffTab() {
  const { t } = useT();
  const toast = useToast();
  const [year, setYear] = useState(Number(todayIST().slice(0, 4)));
  const { data, loading, error, reload } = useFetch<any>(() => get("/admin/hr/settings", { year }), [year]);
  const [off, setOff] = useState<number[]>([]);
  const [grace, setGrace] = useState("60");
  const [hol, setHol] = useState({ holiday_date: "", name: "" });
  useEffect(() => { if (data) { setOff(data.weekly_off_days); setGrace(String(data.grace_minutes)); } }, [data]);
  async function saveRules() {
    try { await put("/admin/hr/settings", { weekly_off_days: off, grace_minutes: Number(grace) }); toast.success("Saved"); reload(); } catch (e) { toast.error(parseError(e).message); }
  }
  async function addHoliday() {
    if (!hol.holiday_date || hol.name.trim().length < 2) return toast.error("Choose the date and write the name");
    try { await post("/admin/holidays", hol); toast.success("Holiday added"); setHol({ holiday_date: "", name: "" }); reload(); } catch (e) { toast.error(parseError(e).message); }
  }
  async function remove(h: any) {
    if (!window.confirm(t("Remove {name}?", { name: h.name }))) return;
    try { await del(`/admin/holidays/${h.id}`); toast.success("Holiday removed"); reload(); } catch (e) { toast.error(parseError(e).message); }
  }
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (loading && !data) return <Spinner />;
  return (
    <div className="space-y-5">
      <p className="rounded-xl bg-sky-50 p-3 text-base text-sky-900">{t("Holidays and weekly off days are paid. They are not counted as working days, so nobody is cut for them.")}</p>
      <section className="card space-y-3 p-4">
        <h3 className="text-lg font-bold">{t("Weekly off days")}</h3>
        <p className="text-sm text-slate-500">{t("Everybody works all 7 days unless you choose a day here.")}</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {WEEK.map((w, i) => (
            <button key={w} type="button" aria-pressed={off.includes(i)} onClick={() => setOff((s) => (s.includes(i) ? s.filter((x) => x !== i) : [...s, i].sort()))}
              className={clsx("min-h-[52px] rounded-xl border-2 text-base font-semibold", off.includes(i) ? "border-sky-600 bg-sky-600 text-white" : "border-slate-200 bg-white text-slate-700")}>{t(w)}</button>
          ))}
        </div>
        <Field label="Late grace (minutes)" hint="Coming later than this after the duty start is suggested as a half day."><input inputMode="numeric" className="input" value={grace} onChange={(e) => setGrace(e.target.value.replace(/\D/g, ""))} /></Field>
        <p className="text-sm text-amber-800">{t("Changing this changes every month whose salary is not paid yet.")}</p>
        <button className="btn-primary w-full" onClick={saveRules}>{t("Save")}</button>
      </section>
      <section className="card space-y-3 p-4">
        <div className="flex items-center justify-between"><h3 className="text-lg font-bold">{t("Holidays")}</h3>
          <div className="flex items-center gap-1"><button className="btn-secondary btn-sm" onClick={() => setYear(year - 1)} aria-label={t("Year before")}>‹</button><b className="px-2">{year}</b><button className="btn-secondary btn-sm" onClick={() => setYear(year + 1)} aria-label={t("Year after")}>›</button></div></div>
        <div className="grid gap-2 sm:grid-cols-[10rem_1fr_auto]">
          <input type="date" className="input" aria-label={t("Date")} value={hol.holiday_date} onChange={(e) => setHol({ ...hol, holiday_date: e.target.value })} />
          <input className="input" aria-label={t("Name")} placeholder={t("e.g. Diwali")} maxLength={80} value={hol.name} onChange={(e) => setHol({ ...hol, name: e.target.value })} />
          <button className="btn-primary" onClick={addHoliday}><Plus size={16} /> {t("Add holiday")}</button>
        </div>
        {data.holidays.length === 0 ? <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-500">{t("No holiday written for this year.")}</p> : (
          <ul className="space-y-1.5">{data.holidays.map((h: any) => <li key={h.id} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 p-2"><span><b>{fmtDate(h.date)}</b> ({fmtWeekday(h.date)}) - {h.name}</span><button className="btn-ghost btn-sm text-rose-700" onClick={() => remove(h)}><Trash2 size={14} /> {t("Remove")}</button></li>)}</ul>
        )}
      </section>
    </div>
  );
}

// ------------------------------------------------------------------------------------- the page

const TABS = [
  { key: "mark", label: "Mark" }, { key: "day", label: "Who came" }, { key: "person", label: "One person" },
  { key: "leaves", label: "Leaves" }, { key: "off", label: "Days off" },
] as const;

export default function Attendance() {
  const { t } = useT();
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("mark");
  return (
    <div className="mx-auto max-w-3xl">
      <StaffTabs />
      <PageHeader title="Staff attendance" subtitle="Mark who came, see any day, write leaves." />
      <div className="mb-4 flex gap-1.5 overflow-x-auto pb-1" role="tablist">
        {TABS.map((x) => (
          <button key={x.key} role="tab" aria-selected={tab === x.key} onClick={() => setTab(x.key)}
            className={clsx("min-h-[46px] shrink-0 rounded-full border px-4 text-base font-semibold", tab === x.key ? "border-brand-600 bg-brand-600 text-white" : "border-slate-200 bg-white text-slate-700")}>
            {x.key === "off" && <CalendarOff size={14} className="mr-1 inline" />}{t(x.label)}
          </button>
        ))}
      </div>
      {tab === "mark" && <MarkTab />}
      {tab === "day" && <DayReport />}
      {tab === "person" && <PersonReport />}
      {tab === "leaves" && <LeavesTab />}
      {tab === "off" && <DaysOffTab />}
    </div>
  );
}
