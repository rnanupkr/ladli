import { useT } from "../i18n";
import { fmtAddress, fmtDate, fmtTime, inr } from "../utils/format";
import { KeyValue, StatusBadge } from "./ui";

export function ItemsTable({ items, total }: { items: any[]; total?: number }) {
  const { t } = useT();
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-100">
      <table className="w-full text-base">
        <thead><tr><th className="th">{t("Water")}</th><th className="th text-right">{t("Cans")}</th><th className="th text-right">{t("Price")}</th><th className="th text-right">{t("Amount")}</th></tr></thead>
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
          <tfoot><tr className="bg-brand-50"><td className="td font-bold" colSpan={3}>{t("Total to pay")}</td><td className="td text-right text-lg font-extrabold text-brand-800">{inr(total)}</td></tr></tfoot>
        )}
      </table>
    </div>
  );
}

/** Order, payment and delivery state, each named ("Payment: Paid") so a villager can tell them apart. */
export function OrderBadges({ order }: { order: any }) {
  return (
    <>
      <StatusBadge prefix="Order" status={order.status} />
      <StatusBadge prefix="Payment" status={order.payment_status} />
      <StatusBadge prefix="Delivery" status={order.delivery_status} />
    </>
  );
}

export function OrderSummary({ order, masked }: { order: any; masked?: boolean }) {
  const { t } = useT();
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <OrderBadges order={order} />
      </div>
      <ItemsTable items={order.items} total={order.total_amount} />
      <KeyValue
        items={[
          ["Delivery date", fmtDate(order.delivery_date)],
          ["Delivery time", fmtTime(order.delivery_time)],
          ["Name", order.customer.name],
          ["Mobile", order.customer.mobile],
          ["Address", fmtAddress(order.address_text)],
          ...(order.address?.floor ? [["Floor", order.address.floor === "Ground" ? t("Ground floor") : order.address.floor] as [string, string]] : []),
          ...(order.instructions ? [["Note for delivery", order.instructions] as [string, string]] : []),
        ]}
      />
      {masked && <p className="text-sm text-slate-500">{t("Some personal details are hidden on this page for your safety.")}</p>}
    </div>
  );
}

const STEPS = ["Order placed", "Approved", "On the way", "Delivered"];

export function OrderTimeline({ order }: { order: any }) {
  const { t } = useT();
  if (order.status === "CANCELLED" || order.status === "REJECTED") {
    return (
      <p className="rounded-xl bg-slate-100 p-3 text-base font-medium text-slate-700">
        {t(order.status === "CANCELLED" ? "This order was cancelled." : "This order was not accepted.")}
        {order.rejection_reason ? ` ${t("Reason")}: ${order.rejection_reason}` : ""}
      </p>
    );
  }
  let step = 0;
  if (order.status === "CONFIRMED") step = 1;
  if (["ASSIGNED", "ACCEPTED"].includes(order.delivery_status)) step = 2;
  if (order.delivery_status === "DELIVERED") step = 3;
  // One plain sentence for people who do not read the four small labels.
  const sentence = ["We are checking your order.", "Your order is approved. Water will come at the time you chose.", "The water is on the way to you.", "The water has been delivered. Thank you!"][step];
  return (
    <div className="space-y-3">
      <ol className="grid grid-cols-4 gap-1" aria-label={t("Order progress")}>
        {STEPS.map((s, i) => (
          <li key={s} className="text-center">
            <div className={`mx-auto mb-1 flex h-9 w-9 items-center justify-center rounded-full text-sm font-bold ${i <= step ? "bg-aqua-500 text-white" : "bg-slate-200 text-slate-500"}`}>{i < step ? "✓" : i + 1}</div>
            <p className={`text-sm font-medium leading-tight ${i <= step ? "text-slate-800" : "text-slate-400"}`}>{t(s)}</p>
          </li>
        ))}
      </ol>
      <p className="rounded-xl bg-aqua-50 p-3 text-center text-base font-bold text-aqua-900">{t(sentence)}</p>
    </div>
  );
}
