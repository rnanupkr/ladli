import clsx from "clsx";
import { AlertTriangle, CheckCircle2, Download, Eye, IndianRupee, Undo2 } from "lucide-react";
import { useEffect, useState } from "react";
import { DoubleConfirm } from "../../../components/DoubleConfirm";
import { useToast } from "../../../components/Toast";
import { EmptyState, ErrorBox, Field, KeyValue, Modal, PageHeader, Spinner, StatCard } from "../../../components/ui";
import { useFetch } from "../../../hooks/useFetch";
import { useT } from "../../../i18n";
import { downloadCsv, get, parseError, post } from "../../../services/api";
import { fmtDate, fmtMonth, inr, shiftMonth, todayIST } from "../../../utils/format";
import { methodLabel } from "../shared";
import { MonthPicker, StaffTabs } from "./shared";

const MODES = ["CASH", "UPI", "BANK", "OTHER"];
const STATUS: Record<string, [string, string]> = {
  PAID: ["Salary paid", "bg-emerald-100 text-emerald-800"], DUE: ["To pay", "bg-amber-100 text-amber-800"],
  NOT_READY: ["Month not finished", "bg-slate-100 text-slate-600"], NO_SALARY: ["Salary not written", "bg-rose-100 text-rose-800"],
  NOTHING: ["Nothing to pay", "bg-slate-100 text-slate-600"], NOT_EMPLOYED: ["Not working this month", "bg-slate-100 text-slate-500"],
};

function PayDialog({ row, month, onClose, onDone }: { row: any | null; month: string; onClose: () => void; onDone: () => void }) {
  const { t } = useT();
  const toast = useToast();
  const [mode, setMode] = useState("CASH");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (row) { setMode("CASH"); setReference(""); setNote(""); } }, [row?.employee_id, month]); // eslint-disable-line
  async function pay() {
    setBusy(true);
    try {
      await post("/admin/salary/pay", { employee_id: row.employee_id, month, mode, amount: row.payable, reference: mode !== "CASH" ? reference.trim() || null : null, note: note.trim() || null });
      toast.success("Salary marked as paid"); onDone(); onClose();
    } catch (e) {
      const er = parseError(e);
      toast.error(er.message);
      if (er.code === "ALREADY_PAID" || er.code === "AMOUNT_CHANGED") { onDone(); onClose(); }
    } finally { setBusy(false); }
  }
  return (
    <Modal open={!!row} onClose={onClose} title="Pay salary">
      {row && (
        <div className="space-y-4">
          <div className="rounded-xl bg-emerald-50 p-4 text-center">
            <p className="text-base font-semibold text-emerald-900" data-raw>{row.name}</p>
            <p className="text-sm text-emerald-800">{fmtMonth(month)}</p>
            <p className="text-4xl font-extrabold text-emerald-800">{inr(row.payable)}</p>
            {row.deduction > 0 && <p className="mt-1 text-sm text-emerald-800">{t("After cutting {amount} for {n} day(s).", { amount: inr(row.deduction), n: row.deduct_days })}</p>}
          </div>
          <div>
            <p className="label">{t("How will you pay?")}</p>
            <div className="grid grid-cols-2 gap-2">
              {MODES.map((m) => <button key={m} type="button" onClick={() => setMode(m)} className={clsx("min-h-[52px] rounded-xl border-2 text-base font-bold", mode === m ? "border-brand-600 bg-brand-600 text-white" : "border-slate-200 bg-white text-slate-700")}>{t(methodLabel(m))}</button>)}
            </div>
          </div>
          {mode !== "CASH" && <Field label="Payment number or note" hint="Optional"><input className="input" maxLength={60} value={reference} onChange={(e) => setReference(e.target.value)} /></Field>}
          <Field label="Note" hint="Optional"><input className="input" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{t("After you save, this month cannot be paid to this person again.")}</p>
          <div className="grid grid-cols-2 gap-2">
            <button className="btn-secondary btn-lg" onClick={onClose}>{t("Cancel")}</button>
            <button className="btn btn-lg bg-emerald-600 text-white hover:bg-emerald-700" disabled={busy} onClick={pay}><CheckCircle2 size={18} /> {busy ? t("Please wait...") : t("Yes, paid {amount}", { amount: inr(row.payable) })}</button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function Breakdown({ row, onClose }: { row: any | null; onClose: () => void }) {
  const { t } = useT();
  const p = row?.payment;
  return (
    <Modal open={!!row} onClose={onClose} title="How this salary is worked out">
      {row && (
        <div className="space-y-3">
          <p className="text-lg font-bold" data-raw>{row.name}</p>
          <KeyValue items={[
            ["Monthly salary", row.monthly_salary != null ? inr(row.monthly_salary) : "-"],
            ["Working days in the month", row.working_days_in_month],
            ["One day's pay", row.per_day != null ? inr(row.per_day) : "-"],
            ["Days counted for this person", row.working_days],
            ["Full days", row.present],
            ["Half days", row.half_days],
            ["Absent days", `${row.absent} (${t("{n} with leave", { n: row.leave_days })})`],
            ["Not written (counted as worked)", row.unmarked],
            ["Salary for those days", row.base != null ? inr(row.base) : "-"],
            ["Cut for absence", row.deduction != null ? inr(row.deduction) : "-"],
            ["To pay", row.payable != null ? inr(row.payable) : "-"],
          ]} />
          {p && <p className="rounded-xl bg-emerald-50 p-3 text-base text-emerald-900">{t("Paid {amount} by {mode} on {date}.", { amount: inr(p.amount), mode: t(methodLabel(p.mode)), date: fmtDate(p.paid_on) })}{p.reference ? ` (${p.reference})` : ""}</p>}
          <p className="text-sm text-slate-500">{t("A holiday or weekly off is paid and is not a working day. A half day cuts half a day's pay.")}</p>
        </div>
      )}
    </Modal>
  );
}

function UndoPayment({ row, onClose, onDone }: { row: any | null; onClose: () => void; onDone: () => void }) {
  const { t } = useT();
  const toast = useToast();
  const [reason, setReason] = useState("");
  return (
    <DoubleConfirm open={!!row} onClose={() => { onClose(); setReason(""); }} title="Remove this salary payment?" yesLabel="Yes, remove it"
      intro="Use this only if the payment was written by mistake." last="Last check: the payment record will be removed and this month will show as not paid."
      check={() => (reason.trim().length < 3 ? "Write the reason (at least 3 letters)" : null)}
      onConfirmed={async () => {
        if (reason.trim().length < 3) throw new Error("Write the reason (at least 3 letters)");
        await post(`/admin/salary/payments/${row.payment.id}/remove`, { reason: reason.trim(), confirm_past_1: true, confirm_past_2: true });
        toast.success("Payment removed"); setReason(""); onDone();
      }}>
      {row?.payment && (
        <div className="space-y-3">
          <p className="text-base"><b data-raw>{row.name}</b>: {inr(row.payment.amount)} ({t(methodLabel(row.payment.mode))}, {fmtDate(row.payment.paid_on)})</p>
          <Field label="Why are you removing it?" required><input className="input" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        </div>
      )}
    </DoubleConfirm>
  );
}

export default function Salary() {
  const { t } = useT();
  const [month, setMonth] = useState(shiftMonth(todayIST().slice(0, 7), -1));
  const sheet = useFetch<any>(() => get("/admin/salary", { month }), [month]);
  const due = useFetch<any>(() => get("/admin/salary/due"), []);
  const [pay, setPay] = useState<any | null>(null);
  const [view, setView] = useState<any | null>(null);
  const [undo, setUndo] = useState<any | null>(null);
  const reload = () => { sheet.reload(); due.reload(); };
  const d = sheet.data;
  return (
    <div className="mx-auto max-w-5xl">
      <StaffTabs />
      <PageHeader title="Staff salary" subtitle="Who is to be paid how much, and who is already paid." actions={<button className="btn-secondary btn-sm" onClick={() => downloadCsv("/admin/salary", { month }, `salary_${month}.csv`)}><Download size={14} /> {t("Download")}</button>} />

      {due.data && due.data.months.length > 0 && (
        <section className="mb-4 rounded-2xl border-2 border-amber-300 bg-amber-50 p-3">
          <h2 className="flex items-center gap-2 text-base font-bold text-amber-900"><AlertTriangle size={18} /> {t("Salary still to pay: {amount}", { amount: inr(due.data.total) })}</h2>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {due.data.months.map((m: any) => (
              <button key={m.month} onClick={() => setMonth(m.month)} className={clsx("rounded-xl border bg-white p-3 text-left", m.month === month ? "border-amber-500" : "border-amber-200")}>
                <p className="font-bold">{fmtMonth(m.month)} - {inr(m.total)}</p>
                <p className="text-sm text-slate-600" data-raw>{m.rows.map((r: any) => `${r.name} ${inr(r.payable)}`).join(", ")}</p>
              </button>
            ))}
          </div>
        </section>
      )}

      <div className="mb-4"><MonthPicker value={month} onChange={setMonth} /></div>
      {sheet.error ? <ErrorBox message={sheet.error} onRetry={sheet.reload} /> : sheet.loading && !d ? <Spinner /> : d && (
        <>
          {!d.month_complete && <p className="mb-4 rounded-xl bg-sky-50 p-3 text-base text-sky-900">{t("This month is not finished. Salary can be paid after its last day. The numbers show the days so far.")}</p>}
          <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <StatCard label="To pay now" value={inr(d.totals.to_pay)} tone="amber" hint={t("{n} person(s)", { n: d.totals.due_count })} />
            <StatCard label="Salary already paid" value={inr(d.totals.paid)} tone="emerald" hint={t("{n} person(s)", { n: d.totals.paid_count })} />
            <StatCard label="Not ready yet" value={inr(d.totals.not_ready)} tone="slate" />
            <StatCard label="Working days" value={d.working_days_in_month} tone="aqua" />
          </div>
          {d.rows.length === 0 ? <div className="card"><EmptyState title="No staff for this month" hint="Add people and their salary under Staff." /></div> : (
            <div className="card overflow-x-auto">
              <table className="stack w-full min-w-[900px]">
                <thead><tr><th className="th">{t("Name")}</th><th className="th text-right">{t("Salary")}</th><th className="th text-center">{t("Full / Half / Absent")}</th><th className="th text-right">{t("Cut")}</th><th className="th text-right">{t("To pay")}</th><th className="th">{t("Status")}</th><th className="th" data-actions>{t("Actions")}</th></tr></thead>
                <tbody className="divide-y divide-slate-50">{d.rows.map((r: any) => {
                  const [label, tone] = STATUS[r.status] || [r.status, ""];
                  return (
                    <tr key={r.employee_id}>
                      <td className="td"><b data-raw>{r.name}</b>{r.unmarked > 0 && <p className="text-xs text-amber-700">{t("{n} day(s) not written (counted as worked)", { n: r.unmarked })}</p>}</td>
                      <td className="td text-right">{r.monthly_salary != null ? inr(r.monthly_salary) : "-"}</td>
                      <td className="td text-center">{r.employed ? `${r.present} / ${r.half_days} / ${r.absent}` : "-"}</td>
                      <td className="td text-right">{r.deduction ? inr(r.deduction) : "-"}</td>
                      <td className="td text-right text-base font-bold">{r.payment ? inr(r.payment.amount) : r.payable != null ? inr(r.payable) : "-"}</td>
                      <td className="td"><span className={clsx("inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold", tone)}>{t(label)}</span>
                        {r.payment && <p className="mt-1 text-xs text-slate-600">{t(methodLabel(r.payment.mode))} · {fmtDate(r.payment.paid_on)}</p>}</td>
                      <td className="td whitespace-nowrap">
                        {r.status === "DUE" && <button className="btn-primary btn-sm" onClick={() => setPay(r)}><IndianRupee size={14} /> {t("Mark paid")}</button>}
                        <button className="btn-secondary btn-sm" onClick={() => setView(r)}><Eye size={14} /> {t("Details")}</button>
                        {r.status === "PAID" && <button className="btn-ghost btn-sm text-rose-700" onClick={() => setUndo(r)}><Undo2 size={14} /> {t("Undo")}</button>}
                      </td>
                    </tr>
                  );
                })}</tbody>
              </table>
            </div>
          )}
        </>
      )}
      <PayDialog row={pay} month={month} onClose={() => setPay(null)} onDone={reload} />
      <Breakdown row={view} onClose={() => setView(null)} />
      <UndoPayment row={undo} onClose={() => setUndo(null)} onDone={reload} />
    </div>
  );
}
