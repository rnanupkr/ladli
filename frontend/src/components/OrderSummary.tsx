import { fmtDate, fmtTime, inr } from "../utils/format";
import { KeyValue, StatusBadge } from "./ui";

export function ItemsTable({ items, total }: { items: any[]; total?: number }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-100">
      <table className="w-full min-w-[420px] text-sm">
        <thead><tr><th className="th">Product</th><th className="th text-right">Qty</th><th className="th text-right">Price / can</th><th className="th text-right">Amount</th></tr></thead>
        <tbody className="divide-y divide-slate-50">
          {items.map((i) => (
            <tr key={i.product_id}>
              <td className="td font-medium">{i.name}</td>
              <td className="td text-right">{i.quantity}</td>
              <td className="td text-right">{inr(i.unit_price)}</td>
              <td className="td text-right">{inr(i.line_total ?? i.unit_price * i.quantity)}</td>
            </tr>
          ))}
        </tbody>
        {total !== undefined && (
          <tfoot><tr className="bg-brand-50"><td className="td font-bold" colSpan={3}>Total payable</td><td className="td text-right text-base font-extrabold text-brand-800">{inr(total)}</td></tr></tfoot>
        )}
      </table>
    </div>
  );
}

export function OrderSummary({ order, masked }: { order: any; masked?: boolean }) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={order.status} />
        <StatusBadge status={order.payment_status} label={`Payment: ${order.payment_status.replace(/_/g, " ").toLowerCase()}`} />
        <StatusBadge status={order.delivery_status} label={`Delivery: ${String(order.delivery_status).replace(/_/g, " ").toLowerCase()}`} />
      </div>
      <ItemsTable items={order.items} total={order.total_amount} />
      <KeyValue
        items={[
          ["Delivery date", fmtDate(order.delivery_date)],
          ["Delivery time", fmtTime(order.delivery_time)],
          ["Customer", order.customer.name],
          ["Mobile", order.customer.mobile],
          ["Delivery address", order.address_text],
          ["Floor", order.address.floor],
          ...(order.instructions ? [["Instructions", order.instructions] as [string, string]] : []),
        ]}
      />
      {masked && <p className="text-xs text-slate-500">Some personal details are hidden on this page for your privacy.</p>}
    </div>
  );
}

const STEPS = ["Order placed", "Approved", "Assigned", "Delivered"];

export function OrderTimeline({ order }: { order: any }) {
  if (order.status === "CANCELLED" || order.status === "REJECTED") {
    return <p className="rounded-xl bg-slate-100 p-3 text-sm font-medium text-slate-700">This order was {order.status.toLowerCase()}.{order.rejection_reason ? ` Reason: ${order.rejection_reason}` : ""}</p>;
  }
  let step = 0;
  if (order.status === "CONFIRMED") step = 1;
  if (["ASSIGNED", "ACCEPTED"].includes(order.delivery_status)) step = 2;
  if (order.delivery_status === "DELIVERED") step = 3;
  return (
    <ol className="grid grid-cols-4 gap-1" aria-label="Order progress">
      {STEPS.map((s, i) => (
        <li key={s} className="text-center">
          <div className={`mx-auto mb-1 flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold ${i <= step ? "bg-aqua-500 text-white" : "bg-slate-200 text-slate-500"}`}>{i + 1}</div>
          <p className={`text-[11px] font-medium sm:text-xs ${i <= step ? "text-slate-800" : "text-slate-400"}`}>{s}</p>
        </li>
      ))}
    </ol>
  );
}
