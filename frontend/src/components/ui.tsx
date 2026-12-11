import clsx from "clsx";
import { AlertCircle, ChevronLeft, ChevronRight, Inbox, Loader2, X } from "lucide-react";
import { cloneElement, isValidElement, ReactElement, ReactNode, useEffect, useId } from "react";
import { fmtDate, fmtDateTime, titleCase } from "../utils/format";

export function Spinner({ label = "Loading..." }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500" role="status">
      <Loader2 className="animate-spin" size={18} /> {label}
    </div>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800" role="alert">
      <AlertCircle size={18} className="mt-0.5 shrink-0" />
      <div className="flex-1">{message}</div>
      {onRetry && (
        <button className="btn-secondary btn-sm" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

export function EmptyState({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
      <div className="mb-3 rounded-full bg-brand-50 p-3 text-brand-600">
        <Inbox size={24} />
      </div>
      <p className="font-semibold text-slate-800">{title}</p>
      {hint && <p className="mt-1 max-w-sm text-sm text-slate-500">{hint}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3 sm:mb-5">
      <div className="min-w-0">
        <h1 className="text-xl font-bold sm:text-2xl">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Field({ label, error, hint, required, children }: { label: string; error?: string; hint?: string; required?: boolean; children: ReactNode }) {
  const id = useId();
  const noteId = `${id}-note`;
  // Associate the label (and hint / error text) with the single form control inside.
  const control =
    isValidElement(children) && typeof children.type === "string" && ["input", "select", "textarea"].includes(children.type)
      ? cloneElement(children as ReactElement<any>, {
          id: (children.props as any).id || id,
          "aria-invalid": error ? true : undefined,
          "aria-describedby": error || hint ? noteId : undefined,
        })
      : children;
  const forId = isValidElement(children) && typeof children.type === "string" ? ((children.props as any).id || id) : undefined;
  return (
    <div>
      <label className="label" htmlFor={forId}>
        {label} {required && <span className="text-rose-500">*</span>}
      </label>
      {control}
      {hint && !error && <p id={noteId} className="mt-1 text-xs text-slate-500">{hint}</p>}
      {error && (
        <p id={noteId} className="mt-1 text-xs font-medium text-rose-600" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

const STATUS_STYLES: Record<string, string> = {
  PENDING_APPROVAL: "bg-amber-100 text-amber-800",
  CONFIRMED: "bg-emerald-100 text-emerald-800",
  REJECTED: "bg-rose-100 text-rose-800",
  CANCELLED: "bg-slate-200 text-slate-700",
  PENDING: "bg-amber-100 text-amber-800",
  PAYMENT_SUBMITTED: "bg-sky-100 text-sky-800",
  VERIFIED: "bg-emerald-100 text-emerald-800",
  FAILED: "bg-rose-100 text-rose-800",
  REFUNDED: "bg-purple-100 text-purple-800",
  CREDIT_APPROVED: "bg-indigo-100 text-indigo-800",
  ASSIGNED: "bg-sky-100 text-sky-800",
  ACCEPTED: "bg-blue-100 text-blue-800",
  DELIVERED: "bg-emerald-100 text-emerald-800",
  ACTIVE: "bg-emerald-100 text-emerald-800",
  PAUSED: "bg-orange-100 text-orange-800",
  ONE_TIME: "bg-slate-100 text-slate-700",
  SUBSCRIPTION: "bg-aqua-100 text-aqua-800",
  INACTIVE: "bg-slate-200 text-slate-700",
  ON_LEAVE: "bg-orange-100 text-orange-800",
  REQUESTED: "bg-amber-100 text-amber-800",
  SUBMITTED: "bg-sky-100 text-sky-800",
  APPROVED: "bg-emerald-100 text-emerald-800",
};

export function StatusBadge({ status, label }: { status?: string | null; label?: string }) {
  if (!status) return <span className="text-slate-400">-</span>;
  return <span className={clsx("inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold", STATUS_STYLES[status] || "bg-slate-100 text-slate-700")}>{label || titleCase(status)}</span>;
}

export function Modal({ open, title, onClose, children, wide }: { open: boolean; title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.target === e.currentTarget && onClose()}>
      {/* bottom sheet on phones, centred dialog from `sm` up */}
      <div className={clsx("max-h-[92dvh] w-full overflow-y-auto overscroll-contain rounded-t-3xl bg-white shadow-xl sm:rounded-2xl", wide ? "sm:max-w-3xl" : "sm:max-w-lg")}>
        <div className="sticky top-0 z-10 border-b border-slate-100 bg-white px-4 pb-1 pt-2 sm:px-5 sm:py-3">
          <div className="mx-auto mb-1 h-1.5 w-10 rounded-full bg-slate-200 sm:hidden" aria-hidden />
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold">{title}</h2>
            <button onClick={onClose} aria-label="Close" className="icon-btn -mr-2 text-slate-500">
              <X size={22} />
            </button>
          </div>
        </div>
        <div className="px-4 pb-6 pt-4 sm:p-5" style={{ paddingBottom: "max(1.5rem, env(safe-area-inset-bottom))" }}>{children}</div>
      </div>
    </div>
  );
}

export function Pagination({ meta, onPage }: { meta?: { page: number; pages: number; total: number }; onPage: (p: number) => void }) {
  if (!meta || meta.pages <= 1) return meta ? <p className="px-1 pt-2 text-xs text-slate-500">{meta.total} record(s)</p> : null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-1 pt-3 text-sm text-slate-600">
      <span>
        Page {meta.page} of {meta.pages} <span className="hidden sm:inline">({meta.total} records)</span>
      </span>
      <div className="flex gap-2">
        <button className="btn-secondary btn-sm" disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)}>
          <ChevronLeft size={14} /> Prev
        </button>
        <button className="btn-secondary btn-sm" disabled={meta.page >= meta.pages} onClick={() => onPage(meta.page + 1)}>
          Next <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
}

export function StatCard({ label, value, tone = "brand", hint }: { label: string; value: ReactNode; tone?: "brand" | "aqua" | "amber" | "rose" | "emerald" | "slate"; hint?: string }) {
  const tones: Record<string, string> = {
    brand: "from-brand-50 to-white text-brand-700",
    aqua: "from-aqua-50 to-white text-aqua-700",
    amber: "from-amber-50 to-white text-amber-700",
    rose: "from-rose-50 to-white text-rose-700",
    emerald: "from-emerald-50 to-white text-emerald-700",
    slate: "from-slate-100 to-white text-slate-700",
  };
  return (
    <div className={clsx("card bg-gradient-to-br p-4", tones[tone])}>
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-bold">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

export function BarChart({ data, unit = "" }: { data: { label: string; value: number }[]; unit?: string }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  if (!data.length) return <EmptyState title="No data yet" />;
  return (
    <div className="space-y-2">
      {data.map((d) => (
        <div key={d.label}>
          <div className="mb-0.5 flex justify-between text-xs text-slate-600">
            <span>{d.label}</span>
            <span className="font-semibold">
              {d.value}
              {unit}
            </span>
          </div>
          <div className="h-2.5 rounded-full bg-slate-100">
            <div className="h-2.5 rounded-full bg-gradient-to-r from-brand-500 to-aqua-400" style={{ width: `${(d.value / max) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function KeyValue({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
      {items.map(([k, v]) => (
        <div key={k} className="flex justify-between gap-3 border-b border-slate-50 py-1 sm:block sm:border-0">
          <dt className="text-slate-500">{k}</dt>
          <dd className="text-right font-medium text-slate-800 sm:text-left">{v ?? "-"}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Stamp({ value }: { value?: string | null }) {
  return <span title={value || ""}>{fmtDateTime(value)}</span>;
}
export { fmtDate };

/**
 * Primary action pinned to the bottom of the screen on phones (thumb reach), inline from `md`.
 * `summary` is a short running total shown beside the button.  Give the page `pb-24` so nothing hides behind it.
 */
export function StickyCta({ summary, children }: { summary?: ReactNode; children: ReactNode }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 px-3 pt-2 shadow-[0_-4px_12px_rgba(15,23,42,0.06)] backdrop-blur safe-bottom md:static md:z-auto md:border-0 md:bg-transparent md:p-0 md:shadow-none">
      <div className="mx-auto flex max-w-3xl items-center gap-3 pb-2 md:pb-0">
        {summary && <div className="shrink-0 leading-tight md:hidden">{summary}</div>}
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
