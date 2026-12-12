"""/api/admin/* part 1 - dashboard, delivery queue, orders, payments."""
from flask import Blueprint, g, request, send_file

from ..db import db
from ..middleware.auth import _load_user
from ..services import admin as admin_svc
from ..services import catalog, deliveries as delivery_svc, dispatch, orders as order_svc
from ..services import payments as payment_svc
from ..services import subscriptions as sub_svc
from ..services.core import get_settings
from ..utils.http import ApiError, not_found, oid, ok, paginate, parse_body, regex_contains, sort_param
from ..utils.timeutils import parse_date
from ..validators.schemas import (AssignIn, OptionalReasonIn, OrderConfirmIn, OrderScheduleIn, PaymentRecordIn,
                                  PaymentVerifyIn, ReasonIn, SuggestIn)

bp = Blueprint("admin", __name__, url_prefix="/api/admin")


@bp.before_request
def _guard():
    if request.method != "OPTIONS":
        user = _load_user()
        if user["role"] != "admin":
            raise ApiError("FORBIDDEN", "Administrator access only", 403)


@bp.get("/dashboard")
def dashboard():
    return ok(admin_svc.dashboard())


# --------------------------------------------------------- delivery queue

@bp.get("/deliveries")
def list_deliveries():
    q = admin_svc.delivery_query()
    sort = sort_param({"delivery_time", "delivery_date", "total_amount", "customer.name", "delivery_status"},
                      ("delivery_time", 1))
    items, meta = paginate(db().deliveries, q, sort, default_per_page=100, max_per_page=500)
    everything = list(db().deliveries.find(q)) if meta["total"] <= 2000 else items
    return ok({"deliveries": [delivery_svc.admin_view(d) for d in items],
               "summary": admin_svc.summarize_deliveries(everything)}, meta=meta)


@bp.get("/deliveries/<delivery_id>")
def get_delivery(delivery_id):
    d = delivery_svc.get_delivery(delivery_id)
    out = delivery_svc.admin_view(d)
    out["assignments"] = list(db().assignments.find({"delivery_id": d["_id"]}).sort("assigned_at", -1))
    ors = [{"delivery_id": d["_id"]}] + ([{"order_id": d["order_id"]}] if d.get("order_id") else [])
    out["payments"] = list(db().payments.find({"$or": ors}).sort("created_at", -1))
    return ok(out)


@bp.post("/deliveries/assign")
def assign():
    data = parse_body(AssignIn)
    result = delivery_svc.assign_deliveries(data.delivery_ids, data.employee_id, g.user)
    status = 200 if result["assigned"] else 409
    return ok(result, status)


@bp.post("/deliveries/<delivery_id>/cancel")
def cancel_delivery(delivery_id):
    data = parse_body(ReasonIn)
    d = delivery_svc.get_delivery(delivery_id)
    if d.get("order_id"):
        # A one-time order has exactly one delivery: cancelling it cancels the order too (keeps both in step).
        order_svc.cancel_order(order_svc.get_order(d["order_id"]), g.user, data.reason, "ADMIN_DIRECT")
    else:
        delivery_svc.cancel_delivery(d, data.reason, g.user, "ADMIN")
    from ..services.core import audit

    audit(g.user, "DELIVERY_CANCELLED", "delivery", d["_id"], {"reason": data.reason, "ref": d["display_ref"]})
    return ok(delivery_svc.admin_view(delivery_svc.get_delivery(delivery_id)))


@bp.post("/deliveries/<delivery_id>/cancellation")
def resolve_delivery_cancellation(delivery_id):
    body = request.get_json(silent=True) or {}
    d = sub_svc.resolve_delivery_cancellation(delivery_id, g.user, bool(body.get("approve")), body.get("note"))
    return ok(delivery_svc.admin_view(d))


@bp.get("/employee-summary")
def employee_summary():
    q = admin_svc.delivery_query()
    return ok(admin_svc.summarize_deliveries(list(db().deliveries.find(q)))["by_employee"])


# ------------------------------------------------------------------ orders

@bp.get("/orders")
def list_orders():
    a = request.args
    q = {}
    for key in ("status", "payment_status", "delivery_status"):
        if a.get(key):
            q[key] = a[key]
    if a.get("q"):
        pat = regex_contains(a["q"])
        q["$or"] = [{"order_ref": pat}, {"customer.name": pat}, {"customer.mobile": pat}]
    if a.get("date_from") or a.get("date_to"):
        rng = {}
        if a.get("date_from"):
            rng["$gte"] = parse_date(a["date_from"]).isoformat()
        if a.get("date_to"):
            rng["$lte"] = parse_date(a["date_to"]).isoformat()
        q["delivery_date"] = rng
    if a.get("cancellation") == "requested":
        q["cancellation.status"] = "REQUESTED"
    items, meta = paginate(db().orders, q, sort_param({"created_at", "delivery_date", "total_amount"}, ("created_at", -1)))
    return ok([_order_row(o) for o in items], meta=meta)


def _order_row(o):
    row = dict(o)
    row["address_text"] = delivery_svc.address_text(o["address"])
    return row


@bp.get("/orders/<order_id>")
def get_order(order_id):
    return ok(order_svc.admin_view(order_svc.get_order(order_id)))


@bp.post("/orders/<order_id>/confirm")
def confirm_order(order_id):
    data = parse_body(OrderConfirmIn)
    if data.employee_id:
        delivery_svc.get_assignable_employee(data.employee_id)  # refuse before anything is changed
    order = order_svc.confirm_order(order_id, g.user, data.authorization, data.reason)
    if data.employee_id:
        delivery = db().deliveries.find_one({"order_id": order["_id"]})
        if delivery:
            delivery_svc.assign_deliveries([str(delivery["_id"])], data.employee_id, g.user)
    return ok(order_svc.admin_view(order))


@bp.get("/orders/<order_id>/suggest-employees")
def suggest_for_order(order_id):
    return ok(dispatch.suggest_for_order(order_svc.get_order(order_id)))


@bp.post("/deliveries/suggest-employees")
def suggest_for_deliveries():
    data = parse_body(SuggestIn)
    return ok(dispatch.suggest_for_deliveries(data.delivery_ids))


@bp.post("/orders/<order_id>/reject")
def reject_order(order_id):
    data = parse_body(ReasonIn)
    return ok(order_svc.admin_view(order_svc.reject_order(order_id, g.user, data.reason)))


@bp.put("/orders/<order_id>/schedule")
def reschedule(order_id):
    data = parse_body(OrderScheduleIn)
    return ok(order_svc.admin_view(order_svc.update_schedule(order_id, g.user, data.delivery_date, data.delivery_time)))


@bp.post("/orders/<order_id>/cancel")
def cancel_order(order_id):
    data = parse_body(ReasonIn)
    order = order_svc.get_order(order_id)
    return ok(order_svc.admin_view(order_svc.cancel_order(order, g.user, data.reason, "ADMIN_DIRECT")))


@bp.post("/orders/<order_id>/cancellation")
def resolve_order_cancellation(order_id):
    body = request.get_json(silent=True) or {}
    return ok(order_svc.admin_view(order_svc.resolve_cancellation(order_id, g.user, bool(body.get("approve")), body.get("note"))))


@bp.get("/cancellation-requests")
def cancellation_requests():
    orders = list(db().orders.find({"cancellation.status": "REQUESTED"}).sort("cancellation.requested_at", 1))
    subs = list(db().subscriptions.find({"cancellation.status": "REQUESTED"}).sort("cancellation.requested_at", 1))
    deliveries = list(db().deliveries.find({"cancellation.status": "REQUESTED", "type": "SUBSCRIPTION"})
                      .sort("cancellation.requested_at", 1))
    rows = []
    for o in orders:
        rows.append({"kind": "ORDER", "id": o["_id"], "reference": o["order_ref"], "customer": o["customer"]["name"],
                     "mobile": o["customer"]["mobile"], "reason": o["cancellation"].get("reason"),
                     "requested_at": o["cancellation"].get("requested_at"), "amount": o["total_amount"]})
    for s in subs:
        rows.append({"kind": "SUBSCRIPTION", "id": s["_id"], "reference": s["sub_ref"], "customer": s["customer"]["name"],
                     "mobile": s["customer"]["mobile"], "reason": s["cancellation"].get("reason"),
                     "requested_at": s["cancellation"].get("requested_at"), "amount": None})
    for d in deliveries:
        rows.append({"kind": "DELIVERY", "id": d["_id"], "reference": d["display_ref"], "customer": d["customer"]["name"],
                     "mobile": d["customer"]["mobile"], "reason": d["cancellation"].get("reason"),
                     "requested_at": d["cancellation"].get("requested_at"), "amount": d["total_amount"]})
    rows.sort(key=lambda r: (r["requested_at"] is None, r["requested_at"] or 0))
    return ok(rows)


# ---------------------------------------------------------------- payments

@bp.get("/payments")
def list_payments():
    a = request.args
    q = {}
    if a.get("status"):
        q["status"] = a["status"]
    if a.get("method"):
        q["method"] = a["method"]
    if a.get("q"):
        pat = regex_contains(a["q"])
        q["$or"] = [{"order_ref": pat}, {"display_ref": pat}, {"customer.name": pat}, {"customer.mobile": pat}, {"utr": pat}]
    items, meta = paginate(db().payments, q, sort_param({"created_at", "submitted_at", "expected_amount"}, ("created_at", -1)))
    out = []
    for p in items:
        row = dict(p)
        row["has_screenshot"] = bool(p.get("screenshot_file_id"))
        out.append(row)
    return ok(out, meta=meta)


@bp.post("/payments/<payment_id>/verify")
def verify_payment(payment_id):
    data = parse_body(PaymentVerifyIn)
    pay = payment_svc.verify_payment(payment_id, g.user, data.verified_amount, data.transaction_ref, data.note)
    return ok(pay)


@bp.post("/payments/<payment_id>/reject")
def reject_payment(payment_id):
    data = parse_body(ReasonIn)
    return ok(payment_svc.reject_payment(payment_id, g.user, data.reason))


@bp.post("/payments/<payment_id>/refund")
def refund_payment(payment_id):
    data = parse_body(ReasonIn)
    return ok(payment_svc.refund_payment(payment_id, g.user, data.reason))


@bp.post("/payments/record")
def record_payment():
    data = parse_body(PaymentRecordIn)
    pay = payment_svc.record_payment(g.user, data.ref_type, data.ref_id, data.amount, data.method,
                                     (data.transaction_ref or "").upper() or None, data.note)
    return ok(pay, 201)


@bp.get("/files/<file_id>")
def get_file(file_id):
    """Private files (payment screenshots) are only served to administrators."""
    doc = catalog.get_file(file_id)
    resp = send_file(doc["path"], mimetype=doc["mime"], max_age=0)
    resp.headers["Content-Disposition"] = "inline"
    return resp
