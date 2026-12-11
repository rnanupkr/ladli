"""Business reports.  Every report returns ``{title, columns, rows, totals}`` so the
same structure serves the UI tables and the CSV export."""
import csv
import io
from collections import OrderedDict
from datetime import timedelta

from ..db import db
from ..utils.http import ApiError, oid, regex_contains
from ..utils.money import money
from ..utils.timeutils import day_bounds_utc, parse_date, to_local, today_local
from .core import get_settings

UNPAID = ["PENDING", "PAYMENT_SUBMITTED", "FAILED", "CREDIT_APPROVED"]


def _col(key, label, kind="text"):
    return {"key": key, "label": label, "type": kind}


class Filters:
    def __init__(self, args, tz, default_days=30):
        today = today_local(tz)
        self.tz = tz
        self.end = parse_date(args.get("end_date")) if args.get("end_date") else today
        self.start = parse_date(args.get("start_date")) if args.get("start_date") else self.end - timedelta(days=default_days - 1)
        if self.start > self.end:
            raise ApiError("VALIDATION_ERROR", "Start date must not be after end date", 422)
        if (self.end - self.start).days > 800:
            raise ApiError("VALIDATION_ERROR", "Date range is too large (max ~2 years)", 422)
        self.customer = args.get("customer") or None
        self.employee_id = args.get("employee_id") or None
        self.product_id = args.get("product_id") or None
        self.type = args.get("type") or None
        self.payment_status = args.get("payment_status") or None
        self.delivery_status = args.get("delivery_status") or None

    def created_bounds(self):
        return day_bounds_utc(self.start, self.tz)[0], day_bounds_utc(self.end, self.tz)[1]

    def delivery_query(self, include_cancelled=False):
        q = {"delivery_date": {"$gte": self.start.isoformat(), "$lte": self.end.isoformat()}}
        if self.customer:
            q["$or"] = [{"customer.name": regex_contains(self.customer)}, {"customer.mobile": regex_contains(self.customer)}]
        if self.employee_id:
            q["employee_id"] = oid(self.employee_id, "Employee")
        if self.product_id:
            q["items.product_id"] = oid(self.product_id, "Product")
        if self.type in ("ONE_TIME", "SUBSCRIPTION"):
            q["type"] = self.type
        if self.payment_status:
            q["payment_status"] = self.payment_status
        if self.delivery_status:
            q["delivery_status"] = self.delivery_status
        elif not include_cancelled:
            q["delivery_status"] = {"$ne": "CANCELLED"}
        return q

    def order_query(self):
        lo, hi = self.created_bounds()
        q = {"created_at": {"$gte": lo, "$lt": hi}}
        if self.customer:
            q["$or"] = [{"customer.name": regex_contains(self.customer)}, {"customer.mobile": regex_contains(self.customer)}]
        if self.product_id:
            q["items.product_id"] = oid(self.product_id, "Product")
        if self.payment_status:
            q["payment_status"] = self.payment_status
        return q


def _local_date(dt, tz):
    return to_local(dt, tz).date()


def _result(title, columns, rows, totals=None):
    return {"title": title, "columns": columns, "rows": rows, "totals": totals or {}}


# ---------------------------------------------------------------- reports

def daily_orders(f, monthly=False):
    groups = OrderedDict()
    for o in db().orders.find(f.order_query()).sort("created_at", 1):
        d = _local_date(o["created_at"], f.tz)
        key = d.strftime("%Y-%m") if monthly else d.isoformat()
        g = groups.setdefault(key, {"period": key, "orders": 0, "pending": 0, "confirmed": 0, "rejected": 0,
                                    "cancelled": 0, "cans": 0, "amount": 0.0})
        g["orders"] += 1
        g[{"PENDING_APPROVAL": "pending", "CONFIRMED": "confirmed", "REJECTED": "rejected",
           "CANCELLED": "cancelled"}[o["status"]]] += 1
        g["cans"] += o["total_cans"]
        g["amount"] += o["total_amount"]
    rows = [{**g, "amount": money(g["amount"])} for g in groups.values()]
    totals = _sum(rows, ["orders", "pending", "confirmed", "rejected", "cancelled", "cans", "amount"])
    cols = [_col("period", "Month" if monthly else "Date"), _col("orders", "Orders", "int"),
            _col("pending", "Pending", "int"), _col("confirmed", "Confirmed", "int"),
            _col("rejected", "Rejected", "int"), _col("cancelled", "Cancelled", "int"),
            _col("cans", "Cans", "int"), _col("amount", "Amount (INR)", "money")]
    return _result("Monthly orders" if monthly else "Daily orders", cols, rows, totals)


def daily_deliveries(f, monthly=False):
    groups = OrderedDict()
    for d in db().deliveries.find(f.delivery_query()).sort("delivery_date", 1):
        key = d["delivery_date"][:7] if monthly else d["delivery_date"]
        g = groups.setdefault(key, {"period": key, "deliveries": 0, "delivered": 0, "pending": 0, "cans": 0,
                                    "cans_delivered": 0, "amount": 0.0, "delivered_amount": 0.0})
        g["deliveries"] += 1
        if d["delivery_status"] == "DELIVERED":
            g["delivered"] += 1
            g["cans_delivered"] += d["total_cans"]
            g["delivered_amount"] += d["total_amount"]
        else:
            g["pending"] += 1
        g["cans"] += d["total_cans"]
        g["amount"] += d["total_amount"]
    rows = [{**g, "amount": money(g["amount"]), "delivered_amount": money(g["delivered_amount"])} for g in groups.values()]
    totals = _sum(rows, ["deliveries", "delivered", "pending", "cans", "cans_delivered", "amount", "delivered_amount"])
    cols = [_col("period", "Month" if monthly else "Date"), _col("deliveries", "Deliveries", "int"),
            _col("delivered", "Delivered", "int"), _col("pending", "Not delivered", "int"),
            _col("cans", "Cans", "int"), _col("cans_delivered", "Cans delivered", "int"),
            _col("amount", "Value (INR)", "money"), _col("delivered_amount", "Delivered value (INR)", "money")]
    return _result("Monthly deliveries" if monthly else "Daily deliveries", cols, rows, totals)


def product_sales(f):
    rows = {}
    for d in db().deliveries.find(f.delivery_query()):
        for i in d["items"]:
            if f.product_id and str(i["product_id"]) != f.product_id:
                continue
            r = rows.setdefault(str(i["product_id"]), {"product": i["name"], "order": i.get("display_order", 0),
                                                       "deliveries": 0, "cans": 0, "revenue": 0.0})
            r["deliveries"] += 1
            r["cans"] += i["quantity"]
            r["revenue"] += i["line_total"]
    data = sorted(rows.values(), key=lambda r: r["order"])
    for r in data:
        r["revenue"] = money(r["revenue"])
        r.pop("order")
    cols = [_col("product", "Product / quality"), _col("deliveries", "Deliveries", "int"), _col("cans", "Cans", "int"),
            _col("revenue", "Sales value (INR)", "money")]
    return _result("Product-wise sales", cols, data, _sum(data, ["deliveries", "cans", "revenue"]))


def quality_distribution(f):
    products = {}
    days = OrderedDict()
    q = f.delivery_query()
    q["delivery_status"] = "DELIVERED"
    for d in db().deliveries.find(q).sort("delivery_date", 1):
        row = days.setdefault(d["delivery_date"], {"date": d["delivery_date"]})
        for i in d["items"]:
            key = "p_" + str(i["product_id"])
            products[key] = (i.get("display_order", 0), i["name"])
            row[key] = row.get(key, 0) + i["quantity"]
    ordered = sorted(products.items(), key=lambda kv: kv[1])
    cols = [_col("date", "Date")] + [_col(k, name, "int") for k, (_, name) in ordered] + [_col("total", "Total cans", "int")]
    rows = []
    for r in days.values():
        for k, _ in ordered:
            r.setdefault(k, 0)
        r["total"] = sum(r[k] for k, _ in ordered)
        rows.append(r)
    return _result("Quality-wise can distribution (delivered)", cols, rows,
                   _sum(rows, [k for k, _ in ordered] + ["total"]))


def customer_orders(f):
    rows = {}
    for d in db().deliveries.find(f.delivery_query()):
        key = d["customer"]["mobile"]
        r = rows.setdefault(key, {"customer": d["customer"]["name"], "mobile": key, "orders": 0, "subscription_days": 0,
                                  "cans": 0, "amount": 0.0})
        if d["type"] == "ONE_TIME":
            r["orders"] += 1
        else:
            r["subscription_days"] += 1
        r["cans"] += d["total_cans"]
        r["amount"] += d["total_amount"]
    data = sorted(rows.values(), key=lambda r: -r["amount"])
    for r in data:
        r["amount"] = money(r["amount"])
    cols = [_col("customer", "Customer"), _col("mobile", "Mobile"), _col("orders", "One-time orders", "int"),
            _col("subscription_days", "Subscription deliveries", "int"), _col("cans", "Cans", "int"),
            _col("amount", "Value (INR)", "money")]
    return _result("Customer-wise orders", cols, data, _sum(data, ["orders", "subscription_days", "cans", "amount"]))


def employee_deliveries(f):
    rows = {}
    q = f.delivery_query()
    q["employee_id"] = {"$ne": None} if not f.employee_id else q["employee_id"]
    for d in db().deliveries.find(q):
        key = str(d["employee_id"])
        r = rows.setdefault(key, {"employee": d.get("employee_name"), "assigned": 0, "delivered": 0, "cans_delivered": 0,
                                  "value_delivered": 0.0})
        r["assigned"] += 1
        if d["delivery_status"] == "DELIVERED":
            r["delivered"] += 1
            r["cans_delivered"] += d["total_cans"]
            r["value_delivered"] += d["total_amount"]
    data = sorted(rows.values(), key=lambda r: r["employee"] or "")
    for r in data:
        r["value_delivered"] = money(r["value_delivered"])
    cols = [_col("employee", "Employee"), _col("assigned", "Open + completed assignments", "int"),
            _col("delivered", "Delivered", "int"), _col("cans_delivered", "Cans delivered", "int"),
            _col("value_delivered", "Order value delivered (INR)", "money")]
    return _result("Employee-wise deliveries", cols, data, _sum(data, ["assigned", "delivered", "cans_delivered", "value_delivered"]))


def employee_rejections(f):
    lo, hi = f.created_bounds()
    q = {"status": "REJECTED", "rejected_at": {"$gte": lo, "$lt": hi}}
    if f.employee_id:
        q["employee_id"] = oid(f.employee_id, "Employee")
    rows = []
    for a in db().assignments.find(q).sort("rejected_at", -1):
        d = db().deliveries.find_one({"_id": a["delivery_id"]}) or {}
        rows.append({"rejected_on": _local_date(a["rejected_at"], f.tz).isoformat(), "employee": a.get("employee_name"),
                     "delivery": d.get("display_ref"), "delivery_date": d.get("delivery_date"),
                     "cans": d.get("total_cans"), "reason": a.get("rejection_reason")})
    cols = [_col("rejected_on", "Rejected on"), _col("employee", "Employee"), _col("delivery", "Delivery"),
            _col("delivery_date", "Delivery date"), _col("cans", "Cans", "int"), _col("reason", "Reason")]
    return _result("Employee rejections", cols, rows, {"count": len(rows)})


def revenue(f):
    lo, hi = f.created_bounds()
    groups = OrderedDict()
    for p in db().payments.find({"status": "VERIFIED", "verified_at": {"$gte": lo, "$lt": hi}}).sort("verified_at", 1):
        key = _local_date(p["verified_at"], f.tz).isoformat()
        g = groups.setdefault(key, {"date": key, "payments": 0, "upi": 0.0, "cash": 0.0, "other": 0.0, "total": 0.0})
        amt = p.get("verified_amount", 0)
        g["payments"] += 1
        g[{"UPI": "upi", "CASH": "cash"}.get(p.get("method", "UPI"), "other")] += amt
        g["total"] += amt
    rows = [{**g, **{k: money(g[k]) for k in ("upi", "cash", "other", "total")}} for g in groups.values()]
    cols = [_col("date", "Date"), _col("payments", "Payments", "int"), _col("upi", "UPI (INR)", "money"),
            _col("cash", "Cash (INR)", "money"), _col("other", "Other (INR)", "money"), _col("total", "Total (INR)", "money")]
    return _result("Revenue (verified payments)", cols, rows, _sum(rows, ["payments", "upi", "cash", "other", "total"]))


def pending_payments(f):
    q = f.delivery_query()
    q["payment_status"] = f.payment_status or {"$in": ["PENDING", "PAYMENT_SUBMITTED", "FAILED"]}
    return _delivery_rows("Pending payments", db().deliveries.find(q).sort("delivery_date", 1))


def _delivery_rows(title, cursor):
    rows = []
    for d in cursor:
        rows.append({"delivery": d["display_ref"], "date": d["delivery_date"], "customer": d["customer"]["name"],
                     "mobile": d["customer"]["mobile"], "cans": d["total_cans"], "amount": d["total_amount"],
                     "payment_status": d["payment_status"], "delivery_status": d["delivery_status"]})
    cols = [_col("delivery", "Order / delivery"), _col("date", "Date"), _col("customer", "Customer"), _col("mobile", "Mobile"),
            _col("cans", "Cans", "int"), _col("amount", "Amount (INR)", "money"), _col("payment_status", "Payment"),
            _col("delivery_status", "Delivery")]
    return _result(title, cols, rows, _sum(rows, ["cans", "amount"]))


def outstanding_payments(f):
    q = f.delivery_query()
    q["delivery_status"] = "DELIVERED"
    q["payment_status"] = {"$in": UNPAID}
    rows = {}
    for d in db().deliveries.find(q).sort("delivery_date", 1):
        key = d["customer"]["mobile"]
        r = rows.setdefault(key, {"customer": d["customer"]["name"], "mobile": key, "deliveries": 0, "amount": 0.0,
                                  "oldest": d["delivery_date"], "credit_approved": 0.0})
        r["deliveries"] += 1
        r["amount"] += d["total_amount"]
        if d["payment_status"] == "CREDIT_APPROVED":
            r["credit_approved"] += d["total_amount"]
    data = sorted(rows.values(), key=lambda r: -r["amount"])
    for r in data:
        r["amount"] = money(r["amount"])
        r["credit_approved"] = money(r["credit_approved"])
    cols = [_col("customer", "Customer"), _col("mobile", "Mobile"), _col("deliveries", "Unpaid deliveries", "int"),
            _col("amount", "Outstanding (INR)", "money"), _col("credit_approved", "Of which credit-approved (INR)", "money"),
            _col("oldest", "Oldest delivery")]
    return _result("Outstanding payments (delivered, not paid)", cols, data, _sum(data, ["deliveries", "amount", "credit_approved"]))


def subscription_report(f):
    q = {}
    lo, hi = f.created_bounds()
    q["created_at"] = {"$gte": lo, "$lt": hi}
    if f.customer:
        q["customer.name"] = regex_contains(f.customer)
    rows = []
    for s in db().subscriptions.find(q).sort("created_at", -1):
        ds = list(db().deliveries.find({"subscription_id": s["_id"]}))
        delivered = [d for d in ds if d["delivery_status"] == "DELIVERED"]
        rows.append({"subscription": s["sub_ref"], "customer": s["customer"]["name"], "mobile": s["customer"]["mobile"],
                     "status": s["status"], "daily_cans": s["daily_cans"], "start_date": s["start_date"],
                     "delivered": len(delivered), "cancelled": len([d for d in ds if d["delivery_status"] == "CANCELLED"]),
                     "delivered_value": money(sum(d["total_amount"] for d in delivered)),
                     "unpaid_value": money(sum(d["total_amount"] for d in delivered if d["payment_status"] in UNPAID))})
    cols = [_col("subscription", "Subscription"), _col("customer", "Customer"), _col("mobile", "Mobile"),
            _col("status", "Status"), _col("daily_cans", "Cans/day", "int"), _col("start_date", "Start"),
            _col("delivered", "Delivered days", "int"), _col("cancelled", "Cancelled days", "int"),
            _col("delivered_value", "Delivered value (INR)", "money"), _col("unpaid_value", "Unpaid (INR)", "money")]
    return _result("Subscriptions", cols, rows, _sum(rows, ["delivered", "cancelled", "delivered_value", "unpaid_value"]))


def cancelled_orders(f):
    q = f.order_query()
    q["status"] = {"$in": ["CANCELLED", "REJECTED"]}
    rows = []
    for o in db().orders.find(q).sort("created_at", -1):
        c = o.get("cancellation") or {}
        rows.append({"order": o["order_ref"], "created": _local_date(o["created_at"], f.tz).isoformat(),
                     "customer": o["customer"]["name"], "status": o["status"], "amount": o["total_amount"],
                     "cans": o["total_cans"], "paid": "Yes" if o["payment_status"] == "VERIFIED" else "No",
                     "reason": c.get("final_reason") or o.get("rejection_reason") or c.get("reason"),
                     "by": c.get("cancelled_by") or ("ADMIN" if o["status"] == "REJECTED" else "")})
    cols = [_col("order", "Order"), _col("created", "Placed"), _col("customer", "Customer"), _col("status", "Status"),
            _col("amount", "Amount (INR)", "money"), _col("cans", "Cans", "int"), _col("paid", "Payment verified"),
            _col("reason", "Reason"), _col("by", "By")]
    return _result("Cancelled and rejected orders", cols, rows, _sum(rows, ["amount", "cans"]))


ADMIN_REPORTS = {
    "daily_orders": lambda f: daily_orders(f),
    "monthly_orders": lambda f: daily_orders(f, monthly=True),
    "daily_deliveries": lambda f: daily_deliveries(f),
    "monthly_deliveries": lambda f: daily_deliveries(f, monthly=True),
    "product_sales": product_sales,
    "quality_distribution": quality_distribution,
    "customer_orders": customer_orders,
    "employee_deliveries": employee_deliveries,
    "employee_rejections": employee_rejections,
    "revenue": revenue,
    "pending_payments": pending_payments,
    "subscriptions": subscription_report,
    "cancelled_orders": cancelled_orders,
    "outstanding_payments": outstanding_payments,
}

REPORT_TITLES = {
    "daily_orders": "Daily orders", "monthly_orders": "Monthly orders", "daily_deliveries": "Daily deliveries",
    "monthly_deliveries": "Monthly deliveries", "product_sales": "Product-wise sales",
    "quality_distribution": "Quality-wise can distribution", "customer_orders": "Customer-wise orders",
    "employee_deliveries": "Employee-wise deliveries", "employee_rejections": "Employee-wise rejections",
    "revenue": "Revenue", "pending_payments": "Pending payments", "subscriptions": "Subscriptions",
    "cancelled_orders": "Cancelled orders", "outstanding_payments": "Outstanding payments",
}


def run_admin_report(name, args):
    fn = ADMIN_REPORTS.get(name)
    if not fn:
        raise ApiError("NOT_FOUND", "Unknown report", 404)
    f = Filters(args, get_settings()["timezone"])
    result = fn(f)
    result["filters"] = {"start_date": f.start.isoformat(), "end_date": f.end.isoformat()}
    return result


def run_employee_report(employee, args):
    """Employee reports are restricted to the employee's own deliveries."""
    f = Filters(args, get_settings()["timezone"])
    f.employee_id = str(employee["_id"])
    q = f.delivery_query(include_cancelled=False)
    q["employee_id"] = employee["_id"]
    rows = []
    for d in db().deliveries.find(q).sort("delivery_date", -1):
        rows.append({"date": d["delivery_date"], "delivery": d["display_ref"], "customer": d["customer"]["name"],
                     "cans": d["total_cans"], "value": d["total_amount"], "status": d["delivery_status"],
                     "completed_at": d["delivered_at"].isoformat() + "Z" if d.get("delivered_at") else ""})
    cols = [_col("date", "Date"), _col("delivery", "Order"), _col("customer", "Customer"), _col("cans", "Cans", "int"),
            _col("value", "Order value (INR)", "money"), _col("status", "Status"), _col("completed_at", "Completed at")]
    res = _result("My deliveries", cols, rows, _sum(rows, ["cans", "value"]))
    res["filters"] = {"start_date": f.start.isoformat(), "end_date": f.end.isoformat()}
    return res


def run_customer_report(customer, args):
    f = Filters(args, get_settings()["timezone"])
    q = f.delivery_query(include_cancelled=True)
    q.pop("$or", None)
    q["customer_id"] = customer["_id"]
    rows = []
    for d in db().deliveries.find(q).sort("delivery_date", -1):
        rows.append({"date": d["delivery_date"], "reference": d["display_ref"], "type": d["type"],
                     "cans": d["total_cans"], "amount": d["total_amount"], "payment": d["payment_status"],
                     "delivery": d["delivery_status"]})
    cols = [_col("date", "Date"), _col("reference", "Reference"), _col("type", "Type"), _col("cans", "Cans", "int"),
            _col("amount", "Amount (INR)", "money"), _col("payment", "Payment"), _col("delivery", "Delivery")]
    res = _result("My orders", cols, rows, _sum([r for r in rows if r["delivery"] != "CANCELLED"], ["cans", "amount"]))
    res["filters"] = {"start_date": f.start.isoformat(), "end_date": f.end.isoformat()}
    return res


def _sum(rows, keys):
    totals = {}
    for k in keys:
        total = sum((r.get(k) or 0) for r in rows)
        totals[k] = money(total) if isinstance(total, float) else total
    return totals


# --------------------------------------------------------------------- CSV

def _safe_cell(value):
    if value is None:
        return ""
    if isinstance(value, str) and value[:1] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + value  # neutralise spreadsheet formula injection
    return value


def to_csv(result):
    buf = io.StringIO()
    w = csv.writer(buf)
    cols = result["columns"]
    w.writerow([c["label"] for c in cols])
    for r in result["rows"]:
        w.writerow([_safe_cell(r.get(c["key"])) for c in cols])
    if result.get("totals"):
        w.writerow([])
        w.writerow(["TOTAL"] + [result["totals"].get(c["key"], "") for c in cols[1:]])
    return buf.getvalue()
