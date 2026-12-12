"""Delivery records (the unified fulfilment queue) and employee assignment.

Every confirmed one-time order and every subscription day has exactly one
document in ``deliveries``.  State transitions are performed with atomic
``find_one_and_update`` calls that include the expected current state in the
filter so concurrent requests cannot corrupt the workflow.
"""
from urllib.parse import quote

from bson import ObjectId
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from ..db import db
from ..utils.http import ApiError, not_found, oid
from ..utils.timeutils import local_to_utc, parse_date, parse_time, utcnow
from .core import audit, get_settings, notify, notify_admins

ASSIGNABLE = ["PENDING", "ASSIGNED", "ACCEPTED", "REJECTED"]
OPEN_STATUSES = ["PENDING", "ASSIGNED", "ACCEPTED", "REJECTED"]


def maps_link(address):
    parts = [
        address.get("house_no"),
        address.get("building"),
        address.get("colony"),
        address.get("landmark"),
        address.get("city"),
        address.get("pincode"),
    ]
    query = ", ".join(p for p in parts if p)
    return "https://www.google.com/maps/search/?api=1&query=" + quote(query)


def address_text(address):
    parts = [
        f"{address.get('house_no')}",
        address.get("building"),
        address.get("colony"),
        address.get("area_name") if address.get("area_name") and address.get("area_name") != address.get("colony") else None,
        f"Floor {address.get('floor')}" if address.get("floor") else None,
        address.get("landmark") and f"Near {address['landmark']}",
        address.get("city"),
        address.get("pincode"),
    ]
    return ", ".join(p for p in parts if p)


# ------------------------------------------------------------- construction

def build_delivery_from_order(order):
    return {
        "type": "ONE_TIME",
        "order_id": order["_id"],
        "subscription_id": None,
        "display_ref": order["order_ref"],
        "order_ref": order["order_ref"],
        "customer_id": order.get("customer_id"),
        "customer": {"name": order["customer"]["name"], "mobile": order["customer"]["mobile"]},
        "address": order["address"],
        "delivery_date": order["delivery_date"],
        "delivery_time": order["delivery_time"],
        "delivery_at": order["delivery_at"],
        "items": order["items"],
        "total_cans": order["total_cans"],
        "total_amount": order["total_amount"],
        "payment_status": order["payment_status"],
        "delivery_status": "PENDING",
        "employee_id": None,
        "employee_name": None,
        "assignment_id": None,
        "instructions": order.get("instructions"),
        "payment_mode": order.get("payment_mode"),
        "created_at": utcnow(),
        "updated_at": utcnow(),
        "delivered_at": None,
    }


def ensure_delivery_for_order(order):
    """Idempotently create the delivery record of a confirmed order."""
    existing = db().deliveries.find_one({"order_id": order["_id"]})
    if existing:
        return existing
    doc = build_delivery_from_order(order)
    try:
        res = db().deliveries.insert_one(doc)
        doc["_id"] = res.inserted_id
        return doc
    except DuplicateKeyError:
        return db().deliveries.find_one({"order_id": order["_id"]})


def mirror_to_order(delivery, fields):
    if delivery.get("order_id"):
        db().orders.update_one({"_id": delivery["order_id"]}, {"$set": {**fields, "updated_at": utcnow()}})


def _employee_for_user(user):
    emp = db().employees.find_one({"user_id": user["_id"]})
    if not emp:
        raise ApiError("FORBIDDEN", "Employee profile not found", 403)
    return emp


# ------------------------------------------------------------------ queries

def get_delivery(delivery_id):
    d = db().deliveries.find_one({"_id": oid(delivery_id, "Delivery")})
    if not d:
        raise not_found("Delivery")
    return d


def employee_view(d):
    """What a delivery employee may see about an assigned delivery."""
    return {
        "_id": d["_id"],
        "display_ref": d["display_ref"],
        "type": d["type"],
        "customer": d["customer"],
        "address": d["address"],
        "address_text": address_text(d["address"]),
        "maps_link": maps_link(d["address"]),
        "delivery_date": d["delivery_date"],
        "delivery_time": d["delivery_time"],
        "items": [
            {"product_id": i["product_id"], "name": i["name"], "quantity": i["quantity"]} for i in d["items"]
        ],
        "total_cans": d["total_cans"],
        "total_amount": d["total_amount"],
        "payment_status": d["payment_status"],
        "payment_mode": d.get("payment_mode"),
        "delivery_status": d["delivery_status"],
        "instructions": d.get("instructions"),
        "assigned_at": d.get("assigned_at"),
        "accepted_at": d.get("accepted_at"),
        "delivered_at": d.get("delivered_at"),
        "last_rejection": d.get("last_rejection") if d.get("last_rejection", {}).get("employee_id") else None,
    }


def admin_view(d):
    out = dict(d)
    out["address_text"] = address_text(d["address"])
    out["maps_link"] = maps_link(d["address"])
    return out


# ---------------------------------------------------------------- assignment

def get_assignable_employee(employee_id):
    emp = db().employees.find_one({"_id": oid(employee_id, "Employee")})
    if not emp:
        raise not_found("Employee")
    if not emp.get("active", True) or emp.get("employment_status") != "ACTIVE":
        raise ApiError("EMPLOYEE_INACTIVE", "Employee is not active and cannot receive deliveries", 409)
    return emp


def assign_deliveries(delivery_ids, employee_id, admin):
    emp = get_assignable_employee(employee_id)
    results = {"assigned": [], "failed": []}
    now = utcnow()
    for did in delivery_ids:
        _id = ObjectId(did)
        assignment_id = ObjectId()
        db().assignments.insert_one(
            {
                "_id": assignment_id,
                "delivery_id": _id,
                "employee_id": emp["_id"],
                "employee_name": emp["full_name"],
                "assigned_by": admin["_id"],
                "assigned_at": now,
                "status": "ASSIGNED",
            }
        )
        before = db().deliveries.find_one_and_update(
            {"_id": _id, "delivery_status": {"$in": ASSIGNABLE}},
            {
                "$set": {
                    "delivery_status": "ASSIGNED",
                    "employee_id": emp["_id"],
                    "employee_name": emp["full_name"],
                    "assignment_id": assignment_id,
                    "assigned_at": now,
                    "accepted_at": None,
                    "updated_at": now,
                }
            },
            return_document=ReturnDocument.BEFORE,
        )
        if before is None:
            db().assignments.delete_one({"_id": assignment_id})
            existing = db().deliveries.find_one({"_id": _id})
            reason = "Delivery not found" if not existing else f"Delivery is {existing['delivery_status'].lower()}"
            results["failed"].append({"delivery_id": did, "reason": reason})
            continue
        if before.get("assignment_id"):
            db().assignments.update_one(
                {"_id": before["assignment_id"], "status": {"$in": ["ASSIGNED", "ACCEPTED"]}},
                {"$set": {"status": "REASSIGNED", "ended_at": now, "reassigned_to": emp["_id"]}},
            )
        mirror_to_order(before, {"delivery_status": "ASSIGNED"})
        notify(
            "employee",
            "New delivery assigned",
            f"{before['display_ref']} - {before['total_cans']} cans on {before['delivery_date']} {before['delivery_time']}",
            recipient_id=emp["_id"],
            kind="ASSIGNED",
            data={"delivery_id": str(_id)},
        )
        audit(admin, "DELIVERY_ASSIGNED", "delivery", _id,
              {"employee_id": str(emp["_id"]), "previous_employee_id": str(before["employee_id"]) if before.get("employee_id") else None})
        results["assigned"].append(did)
    return results


def release_employee_deliveries(emp):
    """Put a person's open (not yet delivered) deliveries back in the queue, e.g. when they are switched off."""
    now = utcnow()
    released = []
    for d in db().deliveries.find({"employee_id": emp["_id"], "delivery_status": {"$in": ["ASSIGNED", "ACCEPTED"]}}):
        before = db().deliveries.find_one_and_update(
            {"_id": d["_id"], "employee_id": emp["_id"], "delivery_status": {"$in": ["ASSIGNED", "ACCEPTED"]}},
            {"$set": {"delivery_status": "PENDING", "employee_id": None, "employee_name": None, "assignment_id": None,
                      "accepted_at": None, "updated_at": now}},
            return_document=ReturnDocument.BEFORE,
        )
        if not before:
            continue
        if before.get("assignment_id"):
            db().assignments.update_one(
                {"_id": before["assignment_id"], "status": {"$in": ["ASSIGNED", "ACCEPTED"]}},
                {"$set": {"status": "CANCELLED", "ended_at": now, "end_reason": "Employee switched off"}},
            )
        mirror_to_order(before, {"delivery_status": "PENDING"})
        released.append(before["display_ref"])
    if released:
        notify_admins("Deliveries back in the queue",
                      f"{emp['full_name']} was switched off: {len(released)} open deliveries need a new delivery person",
                      kind="DELIVERIES_RELEASED", data={"employee_id": str(emp["_id"])})
    return released


def employee_accept(delivery_id, user):
    emp = _employee_for_user(user)
    now = utcnow()
    d = db().deliveries.find_one_and_update(
        {"_id": oid(delivery_id, "Delivery"), "employee_id": emp["_id"], "delivery_status": "ASSIGNED"},
        {"$set": {"delivery_status": "ACCEPTED", "accepted_at": now, "updated_at": now}},
        return_document=ReturnDocument.AFTER,
    )
    if not d:
        _raise_employee_state_error(delivery_id, emp, "accepted")
    db().assignments.update_one({"_id": d["assignment_id"]}, {"$set": {"status": "ACCEPTED", "accepted_at": now}})
    mirror_to_order(d, {"delivery_status": "ACCEPTED"})
    return d


def employee_reject(delivery_id, user, reason):
    emp = _employee_for_user(user)
    now = utcnow()
    rejection = {"employee_id": emp["_id"], "employee_name": emp["full_name"], "reason": reason, "at": now}
    # Also after accepting: a breakdown on the way still has to go back to the owner.
    before = db().deliveries.find_one_and_update(
        {"_id": oid(delivery_id, "Delivery"), "employee_id": emp["_id"], "delivery_status": {"$in": ["ASSIGNED", "ACCEPTED"]}},
        {
            "$set": {
                "delivery_status": "REJECTED",
                "accepted_at": None,
                "employee_id": None,
                "employee_name": None,
                "assignment_id": None,
                "last_rejection": rejection,
                "updated_at": now,
            },
            "$push": {"rejection_history": rejection},
        },
        return_document=ReturnDocument.BEFORE,
    )
    if not before:
        _raise_employee_state_error(delivery_id, emp, "rejected")
    db().assignments.update_one(
        {"_id": before["assignment_id"]},
        {"$set": {"status": "REJECTED", "rejection_reason": reason, "rejected_at": now}},
    )
    mirror_to_order(before, {"delivery_status": "REJECTED"})
    notify_admins(
        "Delivery rejected by employee",
        f"{emp['full_name']} rejected {before['display_ref']}: {reason}",
        kind="DELIVERY_REJECTED",
        data={"delivery_id": str(before["_id"]), "employee_id": str(emp["_id"])},
    )
    audit(user, "DELIVERY_REJECTED_BY_EMPLOYEE", "delivery", before["_id"], {"reason": reason})
    return db().deliveries.find_one({"_id": before["_id"]})


def employee_complete(delivery_id, user):
    emp = _employee_for_user(user)
    now = utcnow()
    d = db().deliveries.find_one_and_update(
        {"_id": oid(delivery_id, "Delivery"), "employee_id": emp["_id"], "delivery_status": "ACCEPTED"},
        {"$set": {"delivery_status": "DELIVERED", "delivered_at": now, "delivered_by": emp["_id"], "updated_at": now}},
        return_document=ReturnDocument.AFTER,
    )
    if not d:
        _raise_employee_state_error(delivery_id, emp, "completed")
    db().assignments.update_one({"_id": d["assignment_id"]}, {"$set": {"status": "COMPLETED", "completed_at": now}})
    mirror_to_order(d, {"delivery_status": "DELIVERED", "delivered_at": now})
    audit(user, "DELIVERY_COMPLETED", "delivery", d["_id"])
    return d


def _raise_employee_state_error(delivery_id, emp, verb):
    d = db().deliveries.find_one({"_id": oid(delivery_id, "Delivery")})
    # Do not reveal the existence of other employees' deliveries.
    if not d or d.get("employee_id") != emp["_id"]:
        raise not_found("Delivery")
    raise ApiError(
        "INVALID_STATE",
        f"This delivery is {d['delivery_status'].lower()} and cannot be {verb}",
        409,
    )


# -------------------------------------------------------------- admin actions

def cancel_delivery(delivery, reason, actor, cancelled_by="ADMIN"):
    """Cancel a delivery that has not been delivered yet."""
    now = utcnow()
    before = db().deliveries.find_one_and_update(
        {"_id": delivery["_id"], "delivery_status": {"$in": OPEN_STATUSES}},
        {
            "$set": {
                "delivery_status": "CANCELLED",
                "cancel_reason": reason,
                "cancelled_at": now,
                "cancelled_by": cancelled_by,
                "updated_at": now,
            }
        },
        return_document=ReturnDocument.BEFORE,
    )
    if not before:
        raise ApiError("INVALID_STATE", "Delivered or already cancelled deliveries cannot be cancelled", 409)
    if before.get("assignment_id"):
        db().assignments.update_one(
            {"_id": before["assignment_id"], "status": {"$in": ["ASSIGNED", "ACCEPTED"]}},
            {"$set": {"status": "CANCELLED", "ended_at": now}},
        )
        if before.get("employee_id"):
            notify(
                "employee",
                "Delivery cancelled",
                f"{before['display_ref']} has been cancelled",
                recipient_id=before["employee_id"],
                kind="CANCELLED",
            )
    mirror_to_order(before, {"delivery_status": "CANCELLED"})
    return before


def update_schedule(delivery, delivery_at, delivery_date, delivery_time):
    db().deliveries.update_one(
        {"_id": delivery["_id"], "delivery_status": {"$in": OPEN_STATUSES}},
        {"$set": {
            "delivery_at": delivery_at,
            "delivery_date": delivery_date,
            "delivery_time": delivery_time,
            "updated_at": utcnow(),
        }},
    )
