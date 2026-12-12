"""/api/customer/* - endpoints for logged-in customers (strictly scoped to their own data)."""
from bson import ObjectId
from flask import Blueprint, g, request

from .. import limiter
from ..db import db
from ..middleware.auth import customer_required
from ..services.areas import resolve_area
from ..services import catalog, deliveries as delivery_svc, orders as order_svc
from ..services import subscriptions as sub_svc
from ..utils.http import ApiError, not_found, oid, ok, paginate, parse_body, sort_param
from ..services.core import get_settings
from ..utils.timeutils import today_local, utcnow
from ..validators.schemas import (ProfileUpdateIn, ReasonIn, SavedAddressIn, SubscriptionCreateIn)
from . import _order_actions as actions

bp = Blueprint("customer", __name__, url_prefix="/api/customer")


def cid():
    return g.user["customer_id"]


@bp.before_request
def _guard():
    # Every customer route requires a customer token.
    from ..middleware.auth import _load_user

    if request.method != "OPTIONS":
        user = _load_user()
        if user["role"] != "customer":
            raise ApiError("FORBIDDEN", "Customer access only", 403)


# ------------------------------------------------------------------ profile

@bp.get("/profile")
def profile():
    c = db().customers.find_one({"_id": cid()})
    return ok(c)


@bp.put("/profile")
def update_profile():
    data = parse_body(ProfileUpdateIn)
    db().customers.update_one({"_id": cid()}, {"$set": {"name": data.name, "email": data.email}})
    db().users.update_one({"_id": g.user["_id"]}, {"$set": {"name": data.name, "email": data.email}})
    return ok(db().customers.find_one({"_id": cid()}))


@bp.get("/dashboard")
def dashboard():
    counts = {}
    for status in ("PENDING_APPROVAL", "CONFIRMED", "CANCELLED", "REJECTED"):
        counts[status] = db().orders.count_documents({"customer_id": cid(), "status": status})
    active_subs = db().subscriptions.count_documents({"customer_id": cid(), "status": "ACTIVE"})
    upcoming = list(db().orders.find({"customer_id": cid(), "status": {"$in": ["PENDING_APPROVAL", "CONFIRMED"]},
                                      "delivery_status": {"$nin": ["DELIVERED", "CANCELLED"]}}).sort("delivery_at", 1).limit(5))
    today = today_local(get_settings()["timezone"]).isoformat()
    recent_sub_deliveries = list(
        db().deliveries.find({"customer_id": cid(), "type": "SUBSCRIPTION", "delivery_date": {"$gte": today},
                              "delivery_status": {"$nin": ["CANCELLED", "DELIVERED"]}})
        .sort("delivery_date", 1).limit(5)
    )
    unpaid = db().deliveries.aggregate([
        {"$match": {"customer_id": cid(), "delivery_status": "DELIVERED",
                    "payment_status": {"$in": ["PENDING", "PAYMENT_SUBMITTED", "FAILED", "CREDIT_APPROVED"]}}},
        {"$group": {"_id": None, "total": {"$sum": "$total_amount"}}},
    ])
    unpaid = next(iter(unpaid), {"total": 0})["total"]
    return ok({"orders": counts, "active_subscriptions": active_subs, "upcoming_orders": [_summary(o) for o in upcoming],
               "upcoming_subscription_deliveries": [_delivery_summary(d) for d in recent_sub_deliveries],
               "outstanding_amount": unpaid})


# ---------------------------------------------------------------- addresses

@bp.get("/addresses")
def list_addresses():
    return ok(list(db().addresses.find({"customer_id": cid()}).sort([("is_default", -1), ("_id", -1)])))


@bp.post("/addresses")
def add_address():
    data = parse_body(SavedAddressIn)
    doc = data.model_dump()
    resolve_area(doc, required=False)
    doc.update({"customer_id": cid(), "created_at": utcnow()})
    if db().addresses.count_documents({"customer_id": cid()}) >= 20:
        raise ApiError("LIMIT_REACHED", "You can save up to 20 addresses", 409)
    if doc["is_default"] or db().addresses.count_documents({"customer_id": cid()}) == 0:
        doc["is_default"] = True
        db().addresses.update_many({"customer_id": cid()}, {"$set": {"is_default": False}})
    doc["_id"] = db().addresses.insert_one(doc).inserted_id
    return ok(doc, 201)


@bp.put("/addresses/<address_id>")
def update_address(address_id):
    data = parse_body(SavedAddressIn)
    existing = db().addresses.find_one({"_id": oid(address_id, "Address"), "customer_id": cid()})
    if not existing:
        raise not_found("Address")
    doc = data.model_dump()
    resolve_area(doc, required=False)
    if doc["is_default"]:
        db().addresses.update_many({"customer_id": cid()}, {"$set": {"is_default": False}})
    db().addresses.update_one({"_id": existing["_id"]}, {"$set": doc})
    return ok(db().addresses.find_one({"_id": existing["_id"]}))


@bp.delete("/addresses/<address_id>")
def delete_address(address_id):
    res = db().addresses.delete_one({"_id": oid(address_id, "Address"), "customer_id": cid()})
    if res.deleted_count == 0:
        raise not_found("Address")
    return ok({"deleted": True})


# ------------------------------------------------------------------- orders

def _summary(o):
    return {
        "id": o["_id"], "order_ref": o["order_ref"], "status": o["status"], "payment_status": o["payment_status"],
        "delivery_status": o.get("delivery_status"), "total_amount": o["total_amount"], "total_cans": o["total_cans"],
        "delivery_date": o["delivery_date"], "delivery_time": o["delivery_time"], "created_at": o["created_at"],
        "items": [{"name": i["name"], "quantity": i["quantity"]} for i in o["items"]],
        "cancellation": o.get("cancellation"),
    }


@bp.get("/orders")
def list_orders():
    query = {"customer_id": cid()}
    for key in ("status", "payment_status", "delivery_status"):
        if request.args.get(key):
            query[key] = request.args[key]
    items, meta = paginate(db().orders, query, sort_param({"created_at", "delivery_date", "total_amount"},
                                                          ("created_at", -1)))
    return ok([_summary(o) for o in items], meta=meta)


@bp.get("/orders/<order_id>")
def get_order(order_id):
    order = order_svc.get_customer_order(g.user, order_id)
    return ok(order_svc.owner_view(order))


@bp.get("/orders/<order_id>/qr.png")
def order_qr(order_id):
    return actions.qr_response(order_svc.get_customer_order(g.user, order_id))


@bp.post("/orders/<order_id>/payment")
@limiter.limit("20 per hour")
def order_payment(order_id):
    return actions.submit_payment_json(order_svc.get_customer_order(g.user, order_id))


@bp.post("/orders/<order_id>/payment/screenshot")
@limiter.limit("10 per hour")
def order_screenshot(order_id):
    return actions.upload_screenshot(order_svc.get_customer_order(g.user, order_id))


@bp.post("/orders/<order_id>/cancel")
@limiter.limit("20 per hour")
def order_cancel(order_id):
    order = order_svc.get_customer_order(g.user, order_id)
    return actions.cancel(order, {"role": "customer", "id": g.user["_id"]})


@bp.post("/link-guest-orders")
def link_guest_orders():
    """Attach guest orders placed with this (OTP-verified) mobile number to the account."""
    if g.user.get("mobile_verified") is False:
        raise ApiError("MOBILE_NOT_VERIFIED", "Your mobile number has not been verified, so guest orders cannot be "
                       "linked automatically. Please contact us and we will help.", 403)
    mobile = g.user["mobile"]
    res = db().orders.update_many({"customer_id": None, "customer.mobile": mobile},
                                  {"$set": {"customer_id": cid(), "linked_at": utcnow()}})
    db().deliveries.update_many({"customer_id": None, "customer.mobile": mobile}, {"$set": {"customer_id": cid()}})
    return ok({"linked": res.modified_count})


# ------------------------------------------------------------ subscriptions

def _sub_summary(s):
    return {k: s.get(k) for k in ("_id", "sub_ref", "status", "items", "daily_cans", "indicative_daily_amount",
                                  "start_date", "end_date", "preferred_time", "cancellation", "created_at",
                                  "address", "instructions", "cancelled_from", "rejection_reason")}


def _delivery_summary(d):
    return {k: d.get(k) for k in ("_id", "display_ref", "type", "delivery_date", "delivery_time", "items",
                                  "total_cans", "total_amount", "payment_status", "delivery_status", "delivered_at",
                                  "cancellation", "cancel_reason", "subscription_id")}


@bp.get("/subscriptions")
def list_subscriptions():
    items, meta = paginate(db().subscriptions, {"customer_id": cid()}, [("created_at", -1)])
    return ok([_sub_summary(s) for s in items], meta=meta)


@bp.post("/subscriptions")
@limiter.limit("10 per hour")
def create_subscription():
    data = parse_body(SubscriptionCreateIn)
    sub = sub_svc.create_subscription(data, g.user)
    return ok(_sub_summary(sub), 201)


@bp.get("/subscriptions/<sub_id>")
def get_subscription(sub_id):
    sub = sub_svc.get_customer_subscription(g.user, sub_id)
    status = request.args.get("delivery_status")
    q = {"subscription_id": sub["_id"]}
    if status:
        q["delivery_status"] = status
    deliveries, meta = paginate(db().deliveries, q, [("delivery_date", -1)], default_per_page=31)
    totals = {"delivered": db().deliveries.count_documents({"subscription_id": sub["_id"], "delivery_status": "DELIVERED"})}
    view = _sub_summary(sub)
    view["history"] = sub.get("history", [])
    view["totals"] = totals
    view["deliveries"] = [_delivery_summary(d) for d in deliveries]
    return ok(view, meta=meta)


@bp.post("/subscriptions/<sub_id>/cancel")
@limiter.limit("20 per hour")
def cancel_subscription(sub_id):
    sub = sub_svc.get_customer_subscription(g.user, sub_id)
    data = parse_body(ReasonIn)
    updated, outcome = sub_svc.customer_cancel(sub, g.user, data.reason)
    return ok({"outcome": outcome, "status": updated["status"]})


@bp.post("/deliveries/<delivery_id>/cancel")
@limiter.limit("30 per hour")
def cancel_delivery(delivery_id):
    d = db().deliveries.find_one({"_id": oid(delivery_id, "Delivery"), "customer_id": cid()})
    if not d:
        raise not_found("Delivery")
    data = parse_body(ReasonIn)
    updated = sub_svc.request_delivery_cancellation(d, g.user, data.reason)
    return ok(_delivery_summary(updated))
