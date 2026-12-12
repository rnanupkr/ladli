"""/api/employee/* - delivery employee portal (own assigned deliveries only)."""
from flask import Blueprint, g, request

from ..db import db
from ..middleware.auth import employee_required
from ..services import deliveries as delivery_svc
from ..utils.http import ApiError, not_found, oid, ok, paginate, parse_body, regex_contains, sort_param
from ..utils.timeutils import parse_date, today_local
from ..validators.schemas import ReasonIn
from ..services.core import get_settings

bp = Blueprint("employee", __name__, url_prefix="/api/employee")


@bp.before_request
def _guard():
    from ..middleware.auth import _load_user

    if request.method != "OPTIONS":
        user = _load_user()
        if user["role"] != "employee":
            raise ApiError("FORBIDDEN", "Employee access only", 403)


def emp():
    e = db().employees.find_one({"user_id": g.user["_id"]})
    if not e:
        raise ApiError("FORBIDDEN", "Employee profile not found", 403)
    return e


def _items_summary(deliveries):
    by_product, cans, value = {}, 0, 0.0
    for d in deliveries:
        cans += d["total_cans"]
        value += d["total_amount"]
        for i in d["items"]:
            key = str(i["product_id"])
            row = by_product.setdefault(key, {"product_id": i["product_id"], "name": i["name"], "quantity": 0})
            row["quantity"] += i["quantity"]
    return {"total_deliveries": len(deliveries), "total_cans": cans, "order_value": round(value, 2),
            "by_product": list(by_product.values())}


@bp.get("/dashboard")
def dashboard():
    e = emp()
    today = today_local(get_settings()["timezone"]).isoformat()
    todays = list(db().deliveries.find({"employee_id": e["_id"], "delivery_date": today,
                                        "delivery_status": {"$in": ["ASSIGNED", "ACCEPTED", "DELIVERED"]}}))
    pending = [d for d in todays if d["delivery_status"] in ("ASSIGNED", "ACCEPTED")]
    overdue = db().deliveries.count_documents({"employee_id": e["_id"], "delivery_date": {"$lt": today},
                                               "delivery_status": {"$in": ["ASSIGNED", "ACCEPTED"]}})
    rejected_today = db().assignments.count_documents({"employee_id": e["_id"], "status": "REJECTED"})
    return ok({
        "employee": {"name": e["full_name"], "employee_code": e["employee_code"]},
        "today": today,
        "assigned_today": len(todays),
        "total_cans_today": sum(d["total_cans"] for d in todays),
        "pending_today": len(pending),
        "completed_today": len([d for d in todays if d["delivery_status"] == "DELIVERED"]),
        "awaiting_acceptance": len([d for d in todays if d["delivery_status"] == "ASSIGNED"]),
        "overdue": overdue,
        "rejected_total": rejected_today,
        "pending_cans_today": sum(d["total_cans"] for d in pending),
        "delivered_amount_today": round(sum(d["total_amount"] for d in todays if d["delivery_status"] == "DELIVERED"), 2),
        "pending_amount_today": round(sum(d["total_amount"] for d in pending), 2),
    })


def _money(deliveries):
    return {"count": len(deliveries), "cans": sum(d["total_cans"] for d in deliveries),
            "amount": round(sum(d["total_amount"] for d in deliveries), 2)}


@bp.get("/amounts")
def amounts():
    """Money value of the orders of one day (default today): delivered, still pending, and everything delivered so far."""
    e = emp()
    day = parse_date(request.args["date"]).isoformat() if request.args.get("date") else today_local(get_settings()["timezone"]).isoformat()
    mine = list(db().deliveries.find({"employee_id": e["_id"], "delivery_date": day,
                                      "delivery_status": {"$in": ["ASSIGNED", "ACCEPTED", "DELIVERED"]}}).sort("delivery_time", 1))
    delivered = [d for d in mine if d["delivery_status"] == "DELIVERED"]
    pending = [d for d in mine if d["delivery_status"] != "DELIVERED"]
    all_done = list(db().deliveries.find({"employee_id": e["_id"], "delivery_status": "DELIVERED"},
                                         {"total_cans": 1, "total_amount": 1}))
    return ok({
        "date": day,
        "delivered": _money(delivered),
        "pending": _money(pending),
        "total_so_far": _money(all_done),
        "deliveries": [delivery_svc.employee_view(d) for d in mine],
        "note": "This is the value of the orders. It is not salary or commission.",
    })


@bp.get("/deliveries")
def list_deliveries():
    """Active (not yet delivered) assignments of the logged-in employee."""
    e = emp()
    q = {"employee_id": e["_id"], "delivery_status": {"$in": ["ASSIGNED", "ACCEPTED"]}}
    if request.args.get("date"):
        q["delivery_date"] = request.args["date"]
    if request.args.get("status") in ("ASSIGNED", "ACCEPTED"):
        q["delivery_status"] = request.args["status"]
    items, meta = paginate(db().deliveries, q, [("delivery_date", 1), ("delivery_time", 1)], default_per_page=50)
    return ok([delivery_svc.employee_view(d) for d in items], meta=meta)


@bp.get("/deliveries/<delivery_id>")
def get_delivery(delivery_id):
    e = emp()
    d = db().deliveries.find_one({"_id": oid(delivery_id, "Delivery"), "employee_id": e["_id"]})
    if not d:
        raise not_found("Delivery")  # same answer whether it exists or belongs to someone else
    return ok(delivery_svc.employee_view(d))


@bp.post("/deliveries/<delivery_id>/accept")
def accept(delivery_id):
    return ok(delivery_svc.employee_view(delivery_svc.employee_accept(delivery_id, g.user)))


@bp.post("/deliveries/<delivery_id>/reject")
def reject(delivery_id):
    data = parse_body(ReasonIn)
    delivery_svc.employee_reject(delivery_id, g.user, data.reason)
    return ok({"rejected": True, "delivery_id": delivery_id})


@bp.post("/deliveries/<delivery_id>/complete")
def complete(delivery_id):
    return ok(delivery_svc.employee_view(delivery_svc.employee_complete(delivery_id, g.user)))


@bp.get("/completed")
def completed():
    e = emp()
    q = {"employee_id": e["_id"]}
    _apply_history_filters(q)
    q["delivery_status"] = "DELIVERED"
    items, meta = paginate(db().deliveries, q, sort_param({"delivery_date", "delivered_at", "total_amount"},
                                                          ("delivered_at", -1)), default_per_page=25)
    all_matching = list(db().deliveries.find(q))
    return ok({"deliveries": [delivery_svc.employee_view(d) for d in items],
               "summary": {**_items_summary(all_matching),
                           "note": "Order value is the value of the delivered orders. It is not salary or commission."}},
              meta=meta)


def _apply_history_filters(q):
    a = request.args
    if a.get("date_from") or a.get("date_to"):
        rng = {}
        if a.get("date_from"):
            rng["$gte"] = parse_date(a["date_from"]).isoformat()
        if a.get("date_to"):
            rng["$lte"] = parse_date(a["date_to"]).isoformat()
        q["delivery_date"] = rng
    if a.get("customer"):
        q["customer.name"] = regex_contains(a["customer"])
    if a.get("product_id"):
        q["items.product_id"] = oid(a["product_id"], "Product")
    if a.get("status") and a["status"] in ("DELIVERED", "CANCELLED", "ASSIGNED", "ACCEPTED"):
        q["delivery_status"] = a["status"]


@bp.get("/history")
def history():
    """All deliveries ever handled by this employee (any status), with filters."""
    e = emp()
    q = {"employee_id": e["_id"]}
    _apply_history_filters(q)
    items, meta = paginate(db().deliveries, q, [("delivery_date", -1)], default_per_page=25)
    return ok({"deliveries": [delivery_svc.employee_view(d) for d in items],
               "summary": _items_summary(list(db().deliveries.find(q)))}, meta=meta)


@bp.get("/rejected")
def rejected():
    e = emp()
    items, meta = paginate(db().assignments, {"employee_id": e["_id"], "status": "REJECTED"}, [("rejected_at", -1)])
    out = []
    for a in items:
        d = db().deliveries.find_one({"_id": a["delivery_id"]}, {"display_ref": 1, "delivery_date": 1,
                                                                "total_cans": 1, "customer.name": 1})
        out.append({
            "id": a["_id"], "rejected_at": a.get("rejected_at"), "reason": a.get("rejection_reason"),
            "assigned_at": a.get("assigned_at"),
            "delivery": {"display_ref": d["display_ref"], "delivery_date": d["delivery_date"],
                         "total_cans": d["total_cans"], "customer_name": d["customer"]["name"]} if d else None,
        })
    return ok(out, meta=meta)


@bp.get("/profile")
def profile():
    e = emp()
    return ok({"full_name": e["full_name"], "employee_code": e["employee_code"],
               "contact_number": e.get("contact_number") or get_settings().get("contact_number"),
               "vehicle": e.get("vehicle"), "capacity": e.get("capacity"),
               "duty_start": e.get("duty_start"), "duty_end": e.get("duty_end"),
               "joining_date": e.get("joining_date"), "employment_status": e["employment_status"],
               "address": e.get("address")})
