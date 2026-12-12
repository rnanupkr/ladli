"""Monthly (daily recurring) subscriptions.

Architecture
------------
* ``subscriptions`` holds the *master* recurring commitment.
* ``deliveries`` holds one independent fulfilment record per subscription day.
  A unique compound index on ``(subscription_id, delivery_date, order_id)``
  guarantees that a day can only ever be generated once.
* Generation is idempotent and driven by a ``generated_through`` cursor, so a
  scheduler that was offline simply catches up on the next run.
"""
from datetime import timedelta

from bson import ObjectId
from flask import current_app
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from ..db import db
from ..utils.http import ApiError, not_found, oid
from ..utils.timeutils import local_to_utc, parse_date, parse_time, today_local, utcnow
from . import deliveries as delivery_svc
from .core import audit, get_settings, make_reference, notify_admins
from .areas import resolve_area
from .pricing import price_items
from .scheduling import validate_subscription_start

REFERENCE_PREFIX = "SUB"


def _lookahead():
    try:
        return current_app.config.get("SUBSCRIPTION_LOOKAHEAD_DAYS", 7)
    except RuntimeError:
        return 7


# ----------------------------------------------------------------- creation

def create_subscription(data, user):
    settings = get_settings()
    delivery_at, start_s, time_s = validate_subscription_start(data.start_date, data.preferred_time, settings)
    items_req = [(i.product_id, i.quantity) for i in data.items if i.quantity > 0]
    address = data.address.model_dump()
    area_id = resolve_area(address)
    items, total_cans, daily_amount = price_items(items_req, settings, area_id=area_id)
    customer = db().customers.find_one({"_id": user["customer_id"]})
    cust_in = data.customer
    now = utcnow()
    sub = {
        "sub_ref": make_reference(REFERENCE_PREFIX, settings["timezone"]),
        "status": "PENDING_APPROVAL",
        "customer_id": user["customer_id"],
        "customer": {
            "name": cust_in.name if cust_in else customer["name"],
            "mobile": cust_in.mobile if cust_in else customer["mobile"],
            "email": (cust_in.email if cust_in else customer.get("email")),
        },
        "address": address,
        "items": [
            {"product_id": i["product_id"], "name": i["name"], "quantity": i["quantity"],
             "unit_price": i["unit_price"]}
            for i in items
        ],
        "daily_cans": total_cans,
        "indicative_daily_amount": daily_amount,
        "start_date": start_s,
        "end_date": None,
        "preferred_time": time_s,
        "instructions": data.instructions,
        "generated_through": None,
        "cancellation": None,
        "created_at": now,
        "updated_at": now,
        "history": [{"at": now, "event": "CREATED", "by": "CUSTOMER"}],
    }
    sub["_id"] = db().subscriptions.insert_one(sub).inserted_id
    notify_admins(
        "New subscription request",
        f"{sub['sub_ref']} from {sub['customer']['name']} - {total_cans} cans/day from {start_s}",
        kind="NEW_SUBSCRIPTION",
        data={"subscription_id": str(sub["_id"])},
    )
    return sub


def get_subscription(sub_id):
    sub = db().subscriptions.find_one({"_id": oid(sub_id, "Subscription")})
    if not sub:
        raise not_found("Subscription")
    return sub


def get_customer_subscription(user, sub_id):
    sub = db().subscriptions.find_one({"_id": oid(sub_id, "Subscription"), "customer_id": user["customer_id"]})
    if not sub:
        raise not_found("Subscription")
    return sub


def _history(sub_id, event, by, extra=None):
    entry = {"at": utcnow(), "event": event, "by": by}
    if extra:
        entry.update(extra)
    db().subscriptions.update_one({"_id": sub_id}, {"$push": {"history": entry}})


# ---------------------------------------------------------------- generation

def _build_delivery(sub, day_iso, prices, tzname):
    items = [
        {**{k: v for k, v in p.items()}}
        for p in prices[0]
    ]
    delivery_at = local_to_utc(parse_date(day_iso), parse_time(sub["preferred_time"]), tzname)
    now = utcnow()
    return {
        "type": "SUBSCRIPTION",
        "order_id": None,
        "subscription_id": sub["_id"],
        "display_ref": f"{sub['sub_ref']}/{day_iso}",
        "order_ref": None,
        "sub_ref": sub["sub_ref"],
        "customer_id": sub["customer_id"],
        "customer": {"name": sub["customer"]["name"], "mobile": sub["customer"]["mobile"]},
        "address": sub["address"],
        "delivery_date": day_iso,
        "delivery_time": sub["preferred_time"],
        "delivery_at": delivery_at,
        "items": items,
        "total_cans": prices[1],
        "total_amount": prices[2],
        "payment_status": "PENDING",
        "delivery_status": "PENDING",
        "employee_id": None,
        "employee_name": None,
        "assignment_id": None,
        "instructions": sub.get("instructions"),
        "created_at": now,
        "updated_at": now,
        "delivered_at": None,
    }


def generate_for_subscription(sub, today=None, lookahead=None, settings=None):
    """Create any missing daily deliveries up to ``today + lookahead``.  Idempotent."""
    if sub["status"] != "ACTIVE":
        return 0
    settings = settings or get_settings()
    tzname = settings["timezone"]
    today = today or today_local(tzname)
    lookahead = _lookahead() if lookahead is None else lookahead
    start = parse_date(sub["start_date"])
    first = start
    if sub.get("generated_through"):
        first = max(start, parse_date(sub["generated_through"]) + timedelta(days=1))
    last = today + timedelta(days=lookahead)
    if sub.get("end_date"):
        last = min(last, parse_date(sub["end_date"]))
    if first > last:
        return 0
    prices = price_items([(i["product_id"], i["quantity"]) for i in sub["items"]], settings,
                         enforce_available=False, area_id=(sub.get("address") or {}).get("area_id"))
    created = 0
    day = first
    while day <= last:
        doc = _build_delivery(sub, day.isoformat(), prices, tzname)
        try:
            db().deliveries.insert_one(doc)
            created += 1
        except DuplicateKeyError:
            pass  # already generated (e.g. by a concurrent run) - safe to ignore
        day += timedelta(days=1)
    db().subscriptions.update_one(
        {"_id": sub["_id"], "status": "ACTIVE"},
        {"$set": {"generated_through": last.isoformat(), "last_generated_at": utcnow()}},
    )
    return created


def generate_all(today=None):
    """Scheduler entry point: generate / catch up for every ACTIVE subscription."""
    settings = get_settings()
    summary = {"subscriptions": 0, "created": 0, "errors": []}
    for sub in db().subscriptions.find({"status": "ACTIVE"}):
        summary["subscriptions"] += 1
        try:
            summary["created"] += generate_for_subscription(sub, today=today, settings=settings)
        except Exception as exc:  # keep processing the other subscriptions
            summary["errors"].append({"subscription": sub["sub_ref"], "error": str(exc)})
    # Repair: confirmed one-time orders must always have a delivery record.
    for order in db().orders.find({"status": "CONFIRMED"}, {"_id": 1}):
        if not db().deliveries.find_one({"order_id": order["_id"]}, {"_id": 1}):
            full = db().orders.find_one({"_id": order["_id"]})
            delivery_svc.ensure_delivery_for_order(full)
            summary["created"] += 1
    return summary


# ------------------------------------------------------------ admin workflow

def approve_subscription(sub_id, admin, start_date=None, end_date=None):
    sub = get_subscription(sub_id)
    settings = get_settings()
    today = today_local(settings["timezone"])
    start = start_date or parse_date(sub["start_date"])
    if start < today:
        start = today  # never back-fill deliveries before approval
    if end_date and end_date < start:
        raise ApiError("VALIDATION_ERROR", "End date cannot be before the start date", 422)
    now = utcnow()
    changes = {
        "status": "ACTIVE",
        "start_date": start.isoformat(),
        "end_date": end_date.isoformat() if end_date else sub.get("end_date"),
        "approved_by": admin["_id"],
        "approved_at": now,
        "generated_through": (start - timedelta(days=1)).isoformat(),
        "updated_at": now,
    }
    updated = db().subscriptions.find_one_and_update(
        {"_id": sub["_id"], "status": "PENDING_APPROVAL"}, {"$set": changes}, return_document=ReturnDocument.AFTER
    )
    if not updated:
        raise ApiError("INVALID_STATE", "Only subscriptions awaiting approval can be approved", 409)
    created = generate_for_subscription(updated, settings=settings)
    _history(sub["_id"], "APPROVED", "ADMIN", {"admin_id": admin["_id"], "generated": created})
    audit(admin, "SUBSCRIPTION_APPROVED", "subscription", sub["_id"],
          {"sub_ref": sub["sub_ref"], "start_date": changes["start_date"], "generated": created})
    return db().subscriptions.find_one({"_id": sub["_id"]})


def reject_subscription(sub_id, admin, reason):
    sub = get_subscription(sub_id)
    now = utcnow()
    updated = db().subscriptions.find_one_and_update(
        {"_id": sub["_id"], "status": "PENDING_APPROVAL"},
        {"$set": {"status": "CANCELLED", "rejection_reason": reason, "cancelled_at": now,
                  "cancelled_by": "ADMIN_REJECTED", "updated_at": now}},
        return_document=ReturnDocument.AFTER,
    )
    if not updated:
        raise ApiError("INVALID_STATE", "Only subscriptions awaiting approval can be rejected", 409)
    _history(sub["_id"], "REJECTED", "ADMIN", {"reason": reason})
    audit(admin, "SUBSCRIPTION_REJECTED", "subscription", sub["_id"], {"sub_ref": sub["sub_ref"], "reason": reason})
    return updated


def _open_deliveries_from(sub_id, from_date_iso, extra=None):
    q = {
        "subscription_id": sub_id,
        "delivery_date": {"$gte": from_date_iso},
        "delivery_status": {"$in": delivery_svc.OPEN_STATUSES},
    }
    if extra:
        q.update(extra)
    return list(db().deliveries.find(q))


def cancel_subscription(sub, actor, reason, effective=None, cancelled_by="ADMIN"):
    """Cancel a subscription.  Completed deliveries are never touched."""
    if sub["status"] == "CANCELLED":
        raise ApiError("INVALID_STATE", "Subscription is already cancelled", 409)
    settings = get_settings()
    effective = effective or settings.get("subscription_cancel_effective", "NEXT_DAY")
    today = today_local(settings["timezone"])
    cutoff = today if effective == "IMMEDIATE" else today + timedelta(days=1)
    now = utcnow()
    cancellation = dict(sub.get("cancellation") or {})
    cancellation.update({"final_reason": reason, "cancelled_by": cancelled_by, "cancelled_at": now,
                         "effective_from": cutoff.isoformat()})
    if cancellation.get("status") == "REQUESTED":
        cancellation["status"] = "APPROVED"
    updated = db().subscriptions.find_one_and_update(
        {"_id": sub["_id"], "status": {"$in": ["PENDING_APPROVAL", "ACTIVE", "PAUSED"]}},
        {"$set": {"status": "CANCELLED", "cancelled_at": now, "cancelled_by": cancelled_by,
                  "cancel_reason": reason, "cancelled_from": cutoff.isoformat(),
                  "cancellation": cancellation, "updated_at": now}},
        return_document=ReturnDocument.AFTER,
    )
    if not updated:
        raise ApiError("INVALID_STATE", "Subscription is already cancelled", 409)
    cancelled = 0
    for d in _open_deliveries_from(sub["_id"], cutoff.isoformat()):
        try:
            delivery_svc.cancel_delivery(d, f"Subscription cancelled: {reason}", actor, cancelled_by)
            cancelled += 1
        except ApiError:
            pass
    _history(sub["_id"], "CANCELLED", cancelled_by, {"reason": reason, "effective_from": cutoff.isoformat(),
                                                    "deliveries_cancelled": cancelled})
    audit(actor, "SUBSCRIPTION_CANCELLED", "subscription", sub["_id"],
          {"sub_ref": sub["sub_ref"], "reason": reason, "by": cancelled_by,
           "effective_from": cutoff.isoformat(), "deliveries_cancelled": cancelled})
    return db().subscriptions.find_one({"_id": sub["_id"]})


def customer_cancel(sub, user, reason):
    if sub["status"] == "CANCELLED":
        raise ApiError("INVALID_STATE", "Subscription is already cancelled", 409)
    if sub["status"] == "PENDING_APPROVAL":
        return cancel_subscription(sub, user, reason, cancelled_by="CUSTOMER"), "CANCELLED"
    now = utcnow()
    updated = db().subscriptions.find_one_and_update(
        {"_id": sub["_id"], "status": {"$in": ["ACTIVE", "PAUSED"]}, "cancellation.status": {"$ne": "REQUESTED"}},
        {"$set": {"cancellation": {"status": "REQUESTED", "reason": reason, "requested_at": now,
                                   "requested_by": {"role": "customer", "id": user["_id"]}},
                  "updated_at": now}},
        return_document=ReturnDocument.AFTER,
    )
    if not updated:
        raise ApiError("CANCELLATION_NOT_ALLOWED", "A cancellation request is already pending", 409)
    _history(sub["_id"], "CANCELLATION_REQUESTED", "CUSTOMER", {"reason": reason})
    notify_admins("Subscription cancellation requested", f"{sub['sub_ref']}: {reason}",
                  kind="SUBSCRIPTION_CANCELLATION_REQUEST", data={"subscription_id": str(sub["_id"])})
    return updated, "REQUESTED"


def resolve_cancellation(sub_id, admin, approve, note=None, effective=None):
    sub = get_subscription(sub_id)
    c = sub.get("cancellation") or {}
    if c.get("status") != "REQUESTED":
        raise ApiError("INVALID_STATE", "There is no pending cancellation request", 409)
    if approve:
        return cancel_subscription(sub, admin, c.get("reason") or "Cancellation approved", effective,
                                   cancelled_by="CUSTOMER_REQUEST")
    c.update({"status": "REJECTED", "resolved_by": admin["_id"], "resolved_at": utcnow(), "resolution_note": note})
    db().subscriptions.update_one({"_id": sub["_id"]}, {"$set": {"cancellation": c, "updated_at": utcnow()}})
    _history(sub["_id"], "CANCELLATION_REJECTED", "ADMIN", {"note": note})
    audit(admin, "SUBSCRIPTION_CANCELLATION_REJECTED", "subscription", sub["_id"], {"sub_ref": sub["sub_ref"]})
    return get_subscription(sub_id)


def pause_subscription(sub_id, admin, reason=None):
    sub = get_subscription(sub_id)
    settings = get_settings()
    tomorrow = today_local(settings["timezone"]) + timedelta(days=1)
    updated = db().subscriptions.find_one_and_update(
        {"_id": sub["_id"], "status": "ACTIVE"},
        {"$set": {"status": "PAUSED", "paused_at": utcnow(), "updated_at": utcnow()}},
        return_document=ReturnDocument.AFTER,
    )
    if not updated:
        raise ApiError("INVALID_STATE", "Only active subscriptions can be paused", 409)
    n = 0
    for d in _open_deliveries_from(sub["_id"], tomorrow.isoformat()):
        try:
            delivery_svc.cancel_delivery(d, "Subscription paused", admin, "SUBSCRIPTION_PAUSED")
            n += 1
        except ApiError:
            pass
    _history(sub["_id"], "PAUSED", "ADMIN", {"reason": reason, "deliveries_cancelled": n})
    audit(admin, "SUBSCRIPTION_PAUSED", "subscription", sub["_id"], {"sub_ref": sub["sub_ref"], "reason": reason})
    return updated


def resume_subscription(sub_id, admin):
    sub = get_subscription(sub_id)
    settings = get_settings()
    today = today_local(settings["timezone"])
    changes = {"status": "ACTIVE", "resumed_at": utcnow(), "updated_at": utcnow()}
    # Days that passed while paused must not be generated afterwards.
    yesterday = (today - timedelta(days=1)).isoformat()
    if not sub.get("generated_through") or sub["generated_through"] < yesterday:
        changes["generated_through"] = max(yesterday, (parse_date(sub["start_date"]) - timedelta(days=1)).isoformat())
    updated = db().subscriptions.find_one_and_update(
        {"_id": sub["_id"], "status": "PAUSED"},
        {"$set": changes},
        return_document=ReturnDocument.AFTER,
    )
    if not updated:
        raise ApiError("INVALID_STATE", "Only paused subscriptions can be resumed", 409)
    # Re-open deliveries that were cancelled by the pause and are still in the future.
    db().deliveries.update_many(
        {"subscription_id": sub["_id"], "delivery_status": "CANCELLED",
         "cancelled_by": "SUBSCRIPTION_PAUSED", "delivery_date": {"$gte": today.isoformat()}},
        {"$set": {"delivery_status": "PENDING", "updated_at": utcnow()},
         "$unset": {"cancel_reason": "", "cancelled_at": "", "cancelled_by": ""}},
    )
    created = generate_for_subscription(updated, settings=settings)
    _history(sub["_id"], "RESUMED", "ADMIN", {"generated": created})
    audit(admin, "SUBSCRIPTION_RESUMED", "subscription", sub["_id"], {"sub_ref": sub["sub_ref"]})
    return db().subscriptions.find_one({"_id": sub["_id"]})


def update_subscription(sub_id, admin, data):
    sub = get_subscription(sub_id)
    if sub["status"] == "CANCELLED":
        raise ApiError("INVALID_STATE", "Cancelled subscriptions cannot be edited", 409)
    settings = get_settings()
    changes = {}
    area_id = (sub.get("address") or {}).get("area_id")
    if data.address is not None:
        changes["address"] = data.address.model_dump()
        area_id = resolve_area(changes["address"], required=False if not area_id else None)
    if data.preferred_time is not None:
        changes["preferred_time"] = data.preferred_time
    if data.instructions is not None:
        changes["instructions"] = data.instructions
    if "end_date" in data.model_fields_set:  # an explicit null removes the end date
        if data.end_date and data.end_date < parse_date(sub["start_date"]):
            raise ApiError("VALIDATION_ERROR", "End date cannot be before the start date", 422)
        new_end = data.end_date.isoformat() if data.end_date else None
        if new_end != sub.get("end_date"):
            changes["end_date"] = new_end
    prices = None
    area_changed = "address" in changes and area_id != (sub.get("address") or {}).get("area_id")
    if data.items is not None or area_changed:
        req = ([(i.product_id, i.quantity) for i in data.items if i.quantity > 0] if data.items is not None
               else [(i["product_id"], i["quantity"]) for i in sub["items"]])
        items, cans, amount = price_items(req, settings, area_id=area_id)
        changes["items"] = [{"product_id": i["product_id"], "name": i["name"], "quantity": i["quantity"],
                             "unit_price": i["unit_price"]} for i in items]
        changes["daily_cans"] = cans
        changes["indicative_daily_amount"] = amount
        prices = (items, cans, amount)
    if not changes:
        raise ApiError("NO_CHANGES", "Nothing to update", 400)
    changes["updated_at"] = utcnow()
    db().subscriptions.update_one({"_id": sub["_id"]}, {"$set": changes})
    sub = get_subscription(sub_id)
    if changes.get("end_date"):  # a shorter subscription: drop the open deliveries after the new last day
        for d in _open_deliveries_from(sub["_id"], (data.end_date + timedelta(days=1)).isoformat()):
            try:
                delivery_svc.cancel_delivery(d, "Subscription end date changed", admin, "SUBSCRIPTION_ENDED")
            except ApiError:
                pass
    # Apply to future, not-yet-delivered deliveries (never touches completed ones).
    tomorrow = (today_local(settings["timezone"]) + timedelta(days=1)).isoformat()
    for d in _open_deliveries_from(sub["_id"], tomorrow):
        upd = {"updated_at": utcnow()}
        if "address" in changes:
            upd["address"] = sub["address"]
        if "instructions" in changes:
            upd["instructions"] = sub["instructions"]
        if "preferred_time" in changes:
            upd["delivery_time"] = sub["preferred_time"]
            upd["delivery_at"] = local_to_utc(parse_date(d["delivery_date"]), parse_time(sub["preferred_time"]),
                                              settings["timezone"])
        if prices:
            upd["items"], upd["total_cans"], upd["total_amount"] = prices
        db().deliveries.update_one({"_id": d["_id"], "delivery_status": {"$in": delivery_svc.OPEN_STATUSES}},
                                   {"$set": upd})
    _history(sub["_id"], "UPDATED", "ADMIN", {"fields": [k for k in changes if k != "updated_at"]})
    audit(admin, "SUBSCRIPTION_UPDATED", "subscription", sub["_id"],
          {"sub_ref": sub["sub_ref"], "fields": [k for k in changes if k != "updated_at"]})
    return sub


# ------------------------------------------------- single delivery cancellation

def request_delivery_cancellation(delivery, user, reason):
    """A customer asks to skip a single subscription day (independent of the subscription)."""
    settings = get_settings()
    if delivery["type"] != "SUBSCRIPTION":
        raise ApiError("INVALID_STATE", "Use order cancellation for one-time orders", 409)
    if delivery["delivery_status"] not in ("PENDING", "ASSIGNED", "REJECTED", "ACCEPTED"):
        raise ApiError("CANCELLATION_NOT_ALLOWED", "This delivery can no longer be cancelled", 409)
    cutoff = settings.get("customer_cancel_cutoff_minutes", 0)
    if cutoff and (delivery["delivery_at"] - utcnow()).total_seconds() < cutoff * 60:
        raise ApiError("CANCELLATION_NOT_ALLOWED",
                       f"Deliveries cannot be cancelled within {cutoff} minutes of delivery time", 409)
    now = utcnow()
    updated = db().deliveries.find_one_and_update(
        {"_id": delivery["_id"], "cancellation.status": {"$ne": "REQUESTED"},
         "delivery_status": {"$in": delivery_svc.OPEN_STATUSES}},
        {"$set": {"cancellation": {"status": "REQUESTED", "reason": reason, "requested_at": now,
                                   "requested_by": {"role": "customer", "id": user["_id"]}},
                  "updated_at": now}},
        return_document=ReturnDocument.AFTER,
    )
    if not updated:
        raise ApiError("CANCELLATION_NOT_ALLOWED", "A cancellation request is already pending", 409)
    notify_admins("Delivery cancellation requested", f"{delivery['display_ref']}: {reason}",
                  kind="DELIVERY_CANCELLATION_REQUEST", data={"delivery_id": str(delivery["_id"])})
    return updated


def resolve_delivery_cancellation(delivery_id, admin, approve, note=None):
    d = delivery_svc.get_delivery(delivery_id)
    c = d.get("cancellation") or {}
    if c.get("status") != "REQUESTED":
        raise ApiError("INVALID_STATE", "There is no pending cancellation request", 409)
    c.update({"resolved_by": admin["_id"], "resolved_at": utcnow(), "resolution_note": note})
    if approve:
        # Cancel first: if the delivery was completed meanwhile, the request stays open instead of saying "approved".
        delivery_svc.cancel_delivery(d, c.get("reason") or "Cancellation approved", admin, "CUSTOMER_REQUEST")
        c["status"] = "APPROVED"
        db().deliveries.update_one({"_id": d["_id"]}, {"$set": {"cancellation": c}})
    else:
        c["status"] = "REJECTED"
        db().deliveries.update_one({"_id": d["_id"]}, {"$set": {"cancellation": c, "updated_at": utcnow()}})
    audit(admin, "DELIVERY_CANCELLATION_" + ("APPROVED" if approve else "REJECTED"), "delivery", d["_id"],
          {"display_ref": d["display_ref"]})
    return delivery_svc.get_delivery(delivery_id)
