"""One-time order lifecycle."""
import hashlib
import re
import secrets

from bson import ObjectId
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from ..db import db
from ..utils.http import ApiError, not_found, oid
from ..utils.timeutils import utcnow
from . import deliveries as delivery_svc
from . import payments as payment_svc
from .core import audit, get_settings, make_reference, notify, notify_admins, whatsapp_link
from .areas import resolve_area
from .pricing import price_items
from .scheduling import admin_slot, validate_customer_slot

REFERENCE_PREFIX = "LE"


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


# ----------------------------------------------------------------- creation

def create_order(data, user=None, idempotency_key=None):
    """Create a PENDING_APPROVAL order.  Returns ``(order, tracking_token, created)``."""
    settings = get_settings()
    if idempotency_key:
        idem_id = f"order:{idempotency_key}"
        try:
            db().idempotency_keys.insert_one(
                {"_id": idem_id, "created_at": utcnow(), "mobile": data.customer.mobile, "order_id": None}
            )
        except DuplicateKeyError:
            rec = db().idempotency_keys.find_one({"_id": idem_id})
            if rec and rec.get("mobile") == data.customer.mobile and rec.get("order_id"):
                order = db().orders.find_one({"_id": rec["order_id"]})
                return order, rec.get("tracking_token"), False
            raise ApiError("REQUEST_IN_PROGRESS", "This order is already being processed", 409)
    try:
        order, token = _build_and_insert(data, user, settings)
    except Exception:
        if idempotency_key:
            db().idempotency_keys.delete_one({"_id": f"order:{idempotency_key}"})
        raise
    if idempotency_key:
        db().idempotency_keys.update_one(
            {"_id": f"order:{idempotency_key}"}, {"$set": {"order_id": order["_id"], "tracking_token": token}}
        )
    return order, token, True


def _build_and_insert(data, user, settings):
    delivery_at, d_date, d_time = validate_customer_slot(data.delivery_date, data.delivery_time, settings)
    address = data.address.model_dump()
    area_id = resolve_area(address)
    items, total_cans, total_amount = price_items(
        [(i.product_id, i.quantity) for i in data.items], settings, area_id=area_id
    )
    token = secrets.token_urlsafe(32)
    now = utcnow()
    order = {
        "order_ref": make_reference(REFERENCE_PREFIX, settings["timezone"]),
        "type": "ONE_TIME",
        "source": "CUSTOMER" if user else "GUEST",
        "status": "PENDING_APPROVAL",
        "payment_status": "PENDING",
        "delivery_status": "PENDING",
        "customer_id": user.get("customer_id") if user else None,
        "customer": {"name": data.customer.name, "mobile": data.customer.mobile, "email": data.customer.email},
        "address": address,
        "items": items,
        "total_cans": total_cans,
        "total_amount": total_amount,
        "delivery_at": delivery_at,
        "delivery_date": d_date,
        "delivery_time": d_time,
        "instructions": data.instructions,
        "tracking_token_hash": hash_token(token),
        "cancellation": None,
        "created_at": now,
        "updated_at": now,
    }
    res = db().orders.insert_one(order)
    order["_id"] = res.inserted_id
    notify_admins(
        "New order received",
        f"{order['order_ref']} from {order['customer']['name']} - {total_cans} cans, Rs {total_amount:.2f}",
        kind="NEW_ORDER",
        data={"order_id": str(order["_id"])},
    )
    return order, token


# ------------------------------------------------------------------- lookup

def get_order(order_id):
    order = db().orders.find_one({"_id": oid(order_id, "Order")})
    if not order:
        raise not_found("Order")
    return order


def get_order_by_token(token):
    if not token or len(token) > 100:
        raise not_found("Order")
    order = db().orders.find_one({"tracking_token_hash": hash_token(token)})
    if not order:
        raise not_found("Order")
    return order


def get_customer_order(user, order_id):
    """Customers can only ever load their own orders (404 otherwise)."""
    order = db().orders.find_one({"_id": oid(order_id, "Order"), "customer_id": user["customer_id"]})
    if not order:
        raise not_found("Order")
    return order


# -------------------------------------------------------------------- views

def mask_mobile(m):
    return "XXXXXX" + m[-4:] if m else m


def owner_view(order, settings=None):
    """Full view for the owner (logged-in customer, or the guest right after placing the order)."""
    settings = settings or get_settings()
    view = {k: v for k, v in order.items() if k not in ("admin_notes",)}
    view["address_text"] = delivery_svc.address_text(order["address"])
    view["show_payment"] = (
        order["status"] in ("PENDING_APPROVAL", "CONFIRMED")
        and order["payment_status"] in ("PENDING", "FAILED", "PAYMENT_SUBMITTED")
    )
    view["payment"] = payment_svc.payment_info(order, settings)
    view["cancellable"] = can_request_cancel(order, settings)[0]
    submitted = db().payments.find_one({"order_id": order["_id"], "status": "SUBMITTED"})
    view["payment_submission"] = (
        {
            "transaction_ref": submitted.get("utr"),
            "has_screenshot": bool(submitted.get("screenshot_file_id")),
            "submitted_at": submitted.get("submitted_at"),
        }
        if submitted
        else None
    )
    return view


def tracking_view(order, settings=None):
    """View behind a guest tracking token.  Personal data is masked."""
    view = owner_view(order, settings)
    view["customer"] = {"name": order["customer"]["name"], "mobile": mask_mobile(order["customer"]["mobile"])}
    addr = order["address"]
    view["address"] = {"colony": addr.get("colony"), "city": addr.get("city"), "floor": addr.get("floor")}
    view["address_text"] = f"{addr.get('colony')}, {addr.get('city')}"
    view.pop("customer_id", None)
    return view


def reference_view(order, settings=None):
    """Read-only view opened by order number (not by the private link).

    Order numbers can be guessed, so this shows less than the private link: first name only, no street,
    no payment details, and no buttons to pay or cancel.
    """
    view = tracking_view(order, settings)
    view["customer"] = {"name": (order["customer"]["name"] or "").split(" ")[0], "mobile": None}
    city = order["address"].get("city")
    view["address"] = {"city": city}
    view["address_text"] = city
    view["show_payment"] = False
    view["payment"] = None
    view["payment_submission"] = None
    view["cancellable"] = False
    view["cancellation"] = None
    view["read_only"] = True
    return view


def search_by_reference(text, limit=20):
    """Orders whose number contains ``text`` (at least 3 letters/digits).  Returns (orders, has_more)."""
    q = re.sub(r"[^A-Za-z0-9]", "", text or "").upper()[:30]
    if len(q) < 3:
        raise ApiError("SEARCH_TOO_SHORT", "Write at least 3 letters or digits of the order number", 422)
    # Order numbers look like LE-20261211-000001; ignore the dashes the customer may or may not type.
    pattern = "".join(re.escape(c) + "-?" for c in q[:-1]) + re.escape(q[-1])
    found = list(db().orders.find({"order_ref": {"$regex": pattern, "$options": "i"}},
                                  {"order_ref": 1, "status": 1, "delivery_status": 1, "delivery_date": 1,
                                   "total_cans": 1, "created_at": 1}).sort([("created_at", -1), ("_id", -1)]).limit(limit + 1))
    return found[:limit], len(found) > limit


def get_order_by_reference(ref):
    order = db().orders.find_one({"order_ref": (ref or "").strip().upper()})
    if not order:
        raise not_found("Order")
    return order


def admin_view(order):
    view = dict(order)
    view["address_text"] = delivery_svc.address_text(order["address"])
    view["maps_link"] = delivery_svc.maps_link(order["address"])
    settings = get_settings()
    mobile = order["customer"]["mobile"]
    view["customer_whatsapp_link"] = whatsapp_link(
        mobile,
        f"Hello {order['customer']['name']}, this is {settings['business_name']} regarding your order {order['order_ref']}.",
    )
    view["payments"] = list(db().payments.find({"order_id": order["_id"]}).sort("created_at", -1))
    delivery = db().deliveries.find_one({"order_id": order["_id"]})
    view["delivery"] = (
        {
            "id": delivery["_id"],
            "delivery_status": delivery["delivery_status"],
            "employee_name": delivery.get("employee_name"),
            "delivered_at": delivery.get("delivered_at"),
            "last_rejection": delivery.get("last_rejection"),
        }
        if delivery
        else None
    )
    return view


# --------------------------------------------------------------- admin flow

def confirm_order(order_id, admin, authorization=None, reason=None):
    order = get_order(order_id)
    if order["status"] != "PENDING_APPROVAL":
        raise ApiError("INVALID_STATE", f"Order is already {order['status'].lower().replace('_', ' ')}", 409)
    current_pay = order["payment_status"]
    new_pay = current_pay
    auth_doc = None
    if current_pay != "VERIFIED":
        if not authorization:
            raise ApiError(
                "PAYMENT_NOT_VERIFIED",
                "Payment is not verified. Verify the payment, or explicitly approve without payment "
                "(credit / pay on delivery) with a reason.",
                409,
            )
        if not reason or len(reason.strip()) < 3:
            raise ApiError("REASON_REQUIRED", "A reason is required to approve an order without verified payment", 422)
        if authorization == "CREDIT":
            new_pay = "CREDIT_APPROVED"
        elif current_pay == "FAILED":
            new_pay = "PENDING"
        auth_doc = {"type": authorization, "reason": reason.strip(), "by": admin["_id"], "at": utcnow()}
    now = utcnow()
    updated = db().orders.find_one_and_update(
        {"_id": order["_id"], "status": "PENDING_APPROVAL", "payment_status": current_pay},
        {
            "$set": {
                "status": "CONFIRMED",
                "payment_status": new_pay,
                "confirmed_at": now,
                "confirmed_by": admin["_id"],
                "payment_authorization": auth_doc,
                "updated_at": now,
            }
        },
        return_document=ReturnDocument.AFTER,
    )
    if not updated:
        raise ApiError("CONFLICT", "The order changed while you were confirming it. Reload and try again.", 409)
    delivery_svc.ensure_delivery_for_order(updated)
    audit(
        admin,
        "ORDER_CONFIRMED_WITHOUT_PAYMENT" if auth_doc else "ORDER_CONFIRMED",
        "order",
        order["_id"],
        {"order_ref": order["order_ref"], "payment_status": new_pay, "authorization": authorization, "reason": reason},
    )
    return updated


def reject_order(order_id, admin, reason):
    order = get_order(order_id)
    now = utcnow()
    updated = db().orders.find_one_and_update(
        {"_id": order["_id"], "status": "PENDING_APPROVAL"},
        {"$set": {"status": "REJECTED", "rejection_reason": reason, "rejected_at": now,
                  "rejected_by": admin["_id"], "delivery_status": "CANCELLED",
                  "refund_due": order["payment_status"] == "VERIFIED", "updated_at": now}},
        return_document=ReturnDocument.AFTER,
    )
    if not updated:
        raise ApiError("INVALID_STATE", "Only orders awaiting approval can be rejected", 409)
    audit(admin, "ORDER_REJECTED", "order", order["_id"], {"order_ref": order["order_ref"], "reason": reason})
    return updated


def update_schedule(order_id, admin, d_date, d_time):
    order = get_order(order_id)
    if order["status"] not in ("PENDING_APPROVAL", "CONFIRMED") or order["delivery_status"] == "DELIVERED":
        raise ApiError("INVALID_STATE", "This order's schedule can no longer be changed", 409)
    delivery_at, date_s, time_s = admin_slot(d_date, d_time)
    db().orders.update_one(
        {"_id": order["_id"]},
        {"$set": {"delivery_at": delivery_at, "delivery_date": date_s, "delivery_time": time_s, "updated_at": utcnow()}},
    )
    delivery = db().deliveries.find_one({"order_id": order["_id"]})
    if delivery:
        delivery_svc.update_schedule(delivery, delivery_at, date_s, time_s)
        if delivery.get("employee_id") and delivery["delivery_status"] in ("ASSIGNED", "ACCEPTED"):
            notify("employee", "Delivery time changed", f"{order['order_ref']} is now on {date_s} {time_s}",
                   recipient_id=delivery["employee_id"], kind="RESCHEDULED", data={"delivery_id": str(delivery["_id"])})
    audit(admin, "ORDER_SCHEDULE_CHANGED", "order", order["_id"],
          {"from": f"{order['delivery_date']} {order['delivery_time']}", "to": f"{date_s} {time_s}"})
    return get_order(order_id)


# ------------------------------------------------------------- cancellation

def can_request_cancel(order, settings=None):
    settings = settings or get_settings()
    if order["status"] in ("REJECTED", "CANCELLED"):
        return False, "This order is already closed"
    if order.get("delivery_status") == "DELIVERED":
        return False, "Delivered orders cannot be cancelled"
    if order.get("cancellation") and order["cancellation"].get("status") == "REQUESTED":
        return False, "A cancellation request is already pending"
    if order["status"] == "CONFIRMED":
        cutoff = settings.get("customer_cancel_cutoff_minutes", 0)
        if cutoff and (order["delivery_at"] - utcnow()).total_seconds() < cutoff * 60:
            return False, f"Orders cannot be cancelled within {cutoff} minutes of delivery. Please call us."
    return True, None


def cancel_order(order, actor, reason, cancelled_by):
    """Final cancellation of an order (and its delivery).  Never allowed after delivery."""
    now = utcnow()
    cancellation = dict(order.get("cancellation") or {})
    cancellation.update({"status": "APPROVED" if cancelled_by == "CUSTOMER_REQUEST" else "DIRECT",
                         "final_reason": reason, "cancelled_at": now, "cancelled_by": cancelled_by})
    updated = db().orders.find_one_and_update(
        {"_id": order["_id"], "status": {"$in": ["PENDING_APPROVAL", "CONFIRMED"]},
         "delivery_status": {"$nin": ["DELIVERED"]}},
        {"$set": {"status": "CANCELLED", "delivery_status": "CANCELLED", "cancellation": cancellation,
                  "refund_due": order["payment_status"] == "VERIFIED", "updated_at": now}},
        return_document=ReturnDocument.AFTER,
    )
    if not updated:
        raise ApiError("INVALID_STATE", "This order can no longer be cancelled", 409)
    delivery = db().deliveries.find_one({"order_id": order["_id"]})
    if delivery and delivery["delivery_status"] != "CANCELLED":
        try:
            delivery_svc.cancel_delivery(delivery, reason, actor, cancelled_by)
        except ApiError:
            pass
    audit(actor, "ORDER_CANCELLED", "order", order["_id"],
          {"order_ref": order["order_ref"], "reason": reason, "by": cancelled_by})
    return updated


def customer_cancel(order, reason, requester):
    """Customer / guest cancellation.  Pending orders cancel immediately; confirmed orders
    become a cancellation *request* that needs administrator approval."""
    settings = get_settings()
    allowed, why = can_request_cancel(order, settings)
    if not allowed:
        raise ApiError("CANCELLATION_NOT_ALLOWED", why, 409)
    if order["status"] == "PENDING_APPROVAL" and settings.get("allow_customer_cancel_pending", True):
        return cancel_order(order, None, reason, "CUSTOMER"), "CANCELLED"
    now = utcnow()
    updated = db().orders.find_one_and_update(
        {"_id": order["_id"], "status": {"$in": ["PENDING_APPROVAL", "CONFIRMED"]},
         "delivery_status": {"$nin": ["DELIVERED", "CANCELLED"]},
         "cancellation.status": {"$ne": "REQUESTED"}},
        {"$set": {"cancellation": {"status": "REQUESTED", "reason": reason, "requested_at": now,
                                   "requested_by": requester}, "updated_at": now}},
        return_document=ReturnDocument.AFTER,
    )
    if not updated:
        raise ApiError("CANCELLATION_NOT_ALLOWED", "Cancellation cannot be requested for this order", 409)
    notify_admins(
        "Cancellation requested",
        f"{order['order_ref']}: {reason}",
        kind="CANCELLATION_REQUEST",
        data={"order_id": str(order["_id"])},
    )
    return updated, "REQUESTED"


def resolve_cancellation(order_id, admin, approve, note=None):
    order = get_order(order_id)
    cancellation = order.get("cancellation") or {}
    if cancellation.get("status") != "REQUESTED":
        raise ApiError("INVALID_STATE", "There is no pending cancellation request", 409)
    if approve:
        # Saved together with the cancellation itself, so a failed cancel leaves the request untouched.
        cancellation.update({"resolved_by": admin["_id"], "resolved_at": utcnow(), "resolution_note": note})
        return cancel_order({**order, "cancellation": cancellation}, admin,
                            cancellation.get("reason") or "Cancellation approved", "CUSTOMER_REQUEST")
    cancellation.update({"status": "REJECTED", "resolved_by": admin["_id"], "resolved_at": utcnow(),
                         "resolution_note": note})
    db().orders.update_one({"_id": order["_id"]}, {"$set": {"cancellation": cancellation, "updated_at": utcnow()}})
    audit(admin, "CANCELLATION_REJECTED", "order", order["_id"], {"order_ref": order["order_ref"], "note": note})
    return get_order(order_id)
