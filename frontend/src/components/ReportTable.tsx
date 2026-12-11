import { Download } from "lucide-react";
import { ReactNode, useState } from "react";
import { useToast } from "./Toast";
import { EmptyState, ErrorBox, Spinner, STATUS_LABELS } from "./ui";
import { useT } from "../i18n";
import { downloadCsv, get, parseError } from "../services/api";
import { addDays, fmtDate, inr, todayIST } from "../utils/format";

export interface ReportResult {
  title: string;
  columns: { key: string; label: string; type: string }[];
  rows: Record<string, any>[];
  totals: Record<string, any>;
  filters: { start_date: string; end_date: string };
}

function cell(v: any, type: string, key: string, t: (s: string) => string) {
  if (v === null || v === undefined || v === "") return "-";
  if (type === "money") return inr(v);
  if (type === "int") return String(v);
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) return fmtDate(v);
  if (typeof v === "string" && STATUS_LABELS[v]) return t(STATUS_LABELS[v]);
  return t(String(v).replace(/_/g, " "));
}

/** Date-range report runner with table output and CSV export. */
export default function ReportTable({ endpoint, csvName, extra, extraParams }: { endpoint: string; csvName: string; extra?: ReactNode; extraParams?: Record<string, string> }) {
  const { t } = useT();
  const toast = useToast();
  const [range, setRange] = useState({ start_date: addDays(todayIST(), -29), end_date: todayIST() });
  const [result, setResult] = useState<ReportResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const params = { ...range, ...(extraParams || {}) };

  async function run() {
    setLoading(true); setError(null);
    try { setResult((await get<ReportResult>(endpoint, params)).data); } catch (e) { setError(parseError(e).message); setResult(null); } finally { setLoading(false); }
  }
  async function csv() {
    try { await downloadCsv(endpoint, params, `${csvName}_${range.start_date}_${range.end_date}.csv`); } catch (e) { toast.error(parseError(e).message); }
  }
  return (
    <div>
      <div className="card mb-4 grid grid-cols-2 gap-3 p-3 lg:grid-cols-4">
        <label><span className="label">{t("From")}</span><input type="date" className="input" value={range.start_date} onChange={(e) => setRange({ ...range, start_date: e.target.value })} /></label>
        <label><span className="label">{t("To")}</span><input type="date" className="input" value={range.end_date} onChange={(e) => setRange({ ...range, end_date: e.target.value })} /></label>
        {extra}
        <div className="col-span-2 flex items-end gap-2 lg:col-span-1"><button className="btn-primary flex-1 sm:flex-none" onClick={run} disabled={loading}>{t("Show report")}</button><button className="btn-secondary flex-1 sm:flex-none" onClick={csv} disabled={loading}><Download size={14} /> {t("Download (Excel)")}</button></div>
      </div>
      {error ? <ErrorBox message={error} /> : loading ? <Spinner /> : !result ? <div className="card"><EmptyState title="Choose dates and press Show report" /></div> : result.rows.length === 0 ? <div className="card"><EmptyState title="No data for these dates" /></div> : (
        <div className="card overflow-x-auto">
          <div className="border-b border-slate-100 px-4 py-3"><h2 className="font-semibold">{t(result.title)}</h2><p className="text-sm text-slate-500">{t("{from} to {to} - {n} row(s)", { from: fmtDate(result.filters.start_date), to: fmtDate(result.filters.end_date), n: result.rows.length })}</p></div>
          <table className="stack w-full">
            <thead><tr>{result.columns.map((c) => <th key={c.key} className={`th ${c.type !== "text" ? "text-right" : ""}`}>{t(c.label)}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-50">{result.rows.map((r, i) => <tr key={i}>{result.columns.map((c) => <td key={c.key} className={`td ${c.type !== "text" ? "text-right" : ""}`}>{cell(r[c.key], c.type, c.key, t)}</td>)}</tr>)}</tbody>
            {result.totals && Object.keys(result.totals).length > 0 && (
              <tfoot><tr className="bg-slate-50 font-semibold">{result.columns.map((c, i) => <td key={c.key} className={`td ${c.type !== "text" ? "text-right" : ""}`}>{i === 0 ? t("Total") : result.totals[c.key] !== undefined ? cell(result.totals[c.key], c.type, c.key, t) : ""}</td>)}</tr></tfoot>
            )}
          </table>
        </div>
      )}
    </div>
  );
}
