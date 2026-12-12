import { Bell } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useT } from "../i18n";
import { get, post } from "../services/api";
import { fmtDateTime } from "../utils/format";
import { EmptyState, Modal, Spinner } from "./ui";

const LINKS: Record<string, string> = {
  NEW_ORDER: "/admin/approvals",
  PAYMENT_SUBMITTED: "/admin/payments",
  NEW_SUBSCRIPTION: "/admin/subscriptions",
  DELIVERY_REJECTED: "/admin/assignment",
  CANCELLATION_REQUEST: "/admin/orders",
  SUBSCRIPTION_CANCELLATION_REQUEST: "/admin/subscriptions",
  DELIVERY_CANCELLATION_REQUEST: "/admin/future",
  DELIVERIES_RELEASED: "/admin/assignment",
};

export default function NotificationBell({ role }: { role: "admin" | "employee" }) {
  const { t } = useT();
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<any[] | null>(null);

  const poll = useCallback(async () => {
    try {
      const r = await get("/notifications/unread-count");
      setUnread(r.data.unread);
    } catch {
      /* ignore transient errors */
    }
  }, []);

  useEffect(() => {
    poll();
    const t = setInterval(poll, 30000);
    return () => clearInterval(t);
  }, [poll]);

  async function openPanel() {
    setOpen(true);
    setItems(null);
    try {
      const r = await get("/notifications", { per_page: 30 });
      setItems(r.data);
    } catch {
      setItems([]);
    }
  }
  async function markAll() {
    try {
      await post("/notifications/read-all");
      setUnread(0);
      setItems((s) => (s || []).map((n) => ({ ...n, read: true })));
    } catch {
      poll();
    }
  }

  return (
    <>
      <button onClick={openPanel} className="icon-btn relative" aria-label={t("Notifications ({n} unread)", { n: unread })}>
        <Bell size={20} />
        {unread > 0 && <span className="absolute right-0 top-0 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-rose-600 px-1 text-xs font-bold text-white">{unread > 99 ? "99+" : unread}</span>}
      </button>
      <Modal open={open} title="Notifications" onClose={() => { setOpen(false); poll(); }}>
        {items === null ? (
          <Spinner />
        ) : items.length === 0 ? (
          <EmptyState title="No notifications" hint="New orders and payments will show here." />
        ) : (
          <>
            <div className="mb-3 flex justify-end"><button className="btn-secondary btn-sm" onClick={markAll}>{t("Mark all read")}</button></div>
            <ul className="divide-y divide-slate-100">
              {items.map((n) => {
                const to = role === "admin" ? LINKS[n.kind] : ["ASSIGNED", "RESCHEDULED"].includes(n.kind) ? "/employee/deliveries" : undefined;
                const body = (
                  <div className={`py-3 ${n.read ? "opacity-60" : ""}`}>
                    <p className="text-sm font-semibold text-slate-800">{!n.read && <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-brand-600" />}{t(n.title)}</p>
                    <p className="text-sm text-slate-600">{t(n.message)}</p>
                    <p className="mt-0.5 text-xs text-slate-400">{fmtDateTime(n.created_at)}</p>
                  </div>
                );
                return <li key={n.id}>{to ? <Link to={to} onClick={() => { post(`/notifications/${n.id}/read`).then(poll); setOpen(false); }}>{body}</Link> : body}</li>;
              })}
            </ul>
          </>
        )}
      </Modal>
    </>
  );
}
