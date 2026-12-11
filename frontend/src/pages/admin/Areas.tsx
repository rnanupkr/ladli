import { MapPin, Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { useToast } from "../../components/Toast";
import { EmptyState, ErrorBox, Field, Modal, PageHeader, Spinner, StatusBadge } from "../../components/ui";
import { priceFor, useConfig } from "../../context/ConfigContext";
import { useFetch } from "../../hooks/useFetch";
import { useT } from "../../i18n";
import { get, parseError, post, put } from "../../services/api";
import { inr } from "../../utils/format";

export interface PriceRow { id: string; name: string; note?: string }

/** One price box per row (water type or area).  Values are kept as typed text. */
export function PriceList({ rows, values, onChange, empty }: {
  rows: PriceRow[]; values: Record<string, string>; onChange: (v: Record<string, string>) => void; empty?: string;
}) {
  const { t } = useT();
  if (rows.length === 0) return empty ? <p className="text-sm text-slate-500">{t(empty)}</p> : null;
  return (
    <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
      {rows.map((r) => (
        <label key={r.id} className="flex items-center gap-3 px-3 py-2">
          <span className="min-w-0 flex-1 text-base font-semibold">
            <span data-raw>{r.name}</span>
            {r.note && <span className="ml-1 text-sm font-normal text-slate-500">({t(r.note)})</span>}
          </span>
          <span className="text-base text-slate-500">₹</span>
          <input
            className="input !w-24 text-right text-lg font-bold"
            inputMode="decimal"
            aria-label={t("Price in {place}", { place: r.name })}
            value={values[r.id] ?? ""}
            onFocus={(e) => e.target.select()}
            onChange={(e) => onChange({ ...values, [r.id]: e.target.value.replace(/[^\d.]/g, "") })}
          />
        </label>
      ))}
    </div>
  );
}

/** Turns typed prices into numbers; returns null when a box is empty or not a valid price. */
export function readPrices(values: Record<string, string>, ids: string[]): Record<string, number> | null {
  const out: Record<string, number> = {};
  for (const id of ids) {
    const n = Number(values[id]);
    if (!values[id] || !Number.isFinite(n) || n <= 0 || n > 100000) return null;
    out[id] = Math.round(n * 100) / 100;
  }
  return out;
}

function AreaForm({ area, products, onClose, onDone }: { area: any | null; products: any[]; onClose: () => void; onDone: () => void }) {
  const { t } = useT();
  const toast = useToast();
  const [name, setName] = useState<string>(area?.name || "");
  const [active, setActive] = useState<boolean>(area ? area.active !== false : true);
  const [prices, setPrices] = useState<Record<string, string>>(() =>
    Object.fromEntries(products.map((p) => [p.id, String(area ? priceFor(p, area.id) : p.price)])));
  const [nameErr, setNameErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    if (name.trim().length < 2) { setNameErr("Write the area name"); return; }
    const nums = readPrices(prices, products.map((p) => p.id));
    if (!nums) { toast.error("Write a correct price in every box"); return; }
    setBusy(true);
    try {
      const body = { name: name.trim(), active, prices: nums };
      if (area) await put(`/admin/areas/${area.id}`, body); else await post("/admin/areas", body);
      toast.success(area ? "Area saved" : "Area added");
      onDone(); onClose();
    } catch (e) {
      const f = parseError(e);
      if (f.code === "AREA_EXISTS") setNameErr(f.message); else toast.error(f.message);
    } finally { setBusy(false); }
  }

  return (
    <form className="space-y-4" noValidate onSubmit={(e) => { e.preventDefault(); save(); }}>
      <Field label="Area name" required hint="For example: Shastri Nagar, Gaon Rampura" error={nameErr || undefined}>
        <input className={`input text-lg ${nameErr ? "input-error" : ""}`} value={name} onChange={(e) => { setName(e.target.value); setNameErr(null); }} maxLength={60} />
      </Field>
      <div>
        <p className="label">{t("Price of each water in this area")}</p>
        <p className="mb-2 text-sm text-slate-500">{t("The normal price is already filled. Change it only if this area has a different price.")}</p>
        <PriceList rows={products.map((p) => ({ id: p.id, name: p.name, note: p.available ? undefined : "not available now" }))} values={prices} onChange={setPrices} empty="First add a water type." />
      </div>
      <label className="flex min-h-[44px] items-center gap-3 text-base">
        <input type="checkbox" className="h-5 w-5" checked={active} onChange={(e) => setActive(e.target.checked)} />
        {t("We deliver to this area now")}
      </label>
      <div className="grid grid-cols-2 gap-2 pt-2 sm:flex sm:justify-end">
        <button type="button" className="btn-secondary" onClick={onClose}>{t("Cancel")}</button>
        <button className="btn-primary" disabled={busy}>{busy ? t("Please wait...") : t("Save")}</button>
      </div>
    </form>
  );
}

export default function Areas() {
  const { t } = useT();
  const cfg = useConfig();
  const areas = useFetch<any[]>(() => get("/admin/areas"), []);
  const products = useFetch<any[]>(() => get("/admin/products"), []);
  const [editing, setEditing] = useState<{ area: any | null } | null>(null);
  const done = () => { areas.reload(); products.reload(); cfg.reload(); };
  const error = areas.error || products.error;
  const list = areas.data || [];
  const prods = products.data || [];

  return (
    <div>
      <PageHeader
        title="Areas and their prices"
        subtitle="Make a list of the places where you deliver. Each area can have its own price for each water."
        actions={<button className="btn-primary" onClick={() => setEditing({ area: null })}><Plus size={16} /> {t("Add area")}</button>}
      />
      {list.length === 0 && !error && !areas.loading && (
        <p className="mb-4 rounded-xl bg-amber-50 p-3 text-base text-amber-900">{t("No area yet. Everyone pays the normal price. Add an area only if prices are different in different places.")}</p>
      )}
      {error ? <ErrorBox message={error} onRetry={done} /> : (areas.loading && !areas.data) || (products.loading && !products.data) ? <Spinner /> : list.length === 0 ? (
        <div className="card"><EmptyState title="No area yet" action={<button className="btn-primary" onClick={() => setEditing({ area: null })}><Plus size={16} /> {t("Add area")}</button>} /></div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((a) => (
            <div key={a.id} className={`card p-4 ${a.active === false ? "opacity-70" : ""}`}>
              <div className="flex items-start justify-between gap-2">
                <h3 className="flex items-center gap-2 text-lg font-bold"><MapPin size={20} className="shrink-0 text-brand-600" aria-hidden /><span data-raw>{a.name}</span></h3>
                <StatusBadge status={a.active === false ? "INACTIVE" : "ACTIVE"} label={a.active === false ? "Not delivering" : "Delivering"} />
              </div>
              <ul className="mt-3 space-y-1">
                {prods.map((p) => (
                  <li key={p.id} className="flex justify-between gap-2 text-base"><span data-raw className="text-slate-600">{p.name}</span><b className="text-brand-700">{inr(priceFor(p, a.id))}</b></li>
                ))}
              </ul>
              <button className="btn-secondary mt-3 w-full" onClick={() => setEditing({ area: a })}><Pencil size={16} /> {t("Change name or prices")}</button>
            </div>
          ))}
        </div>
      )}
      <Modal open={!!editing} title={editing?.area ? t("Change {name}", { name: editing.area.name }) : "Add area"} onClose={() => setEditing(null)}>
        {editing && <AreaForm area={editing.area} products={prods} onClose={() => setEditing(null)} onDone={done} />}
      </Modal>
    </div>
  );
}
