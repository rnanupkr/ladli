"""Instant orders: the administrator takes an order himself (usually on the phone) for a saved customer.

* ``instant_customers`` are accounts kept by the owner. They have no login and may share a phone number.
* An instant order is approved straight away (the owner made it), at the price he typed or the price of the
  customer's area. It is paid on delivery (cash or UPI) unless he says it is already paid.
"""
import re
import secrets

from bson import ObjectId

from ..db import db
from ..utils.http import ApiError, not_found, oid, regex_contains
from ..utils.timeutils import today_local, utcnow
from . import deliveries as delivery_svc
from . import orders as order_svc
from . import payments as payment_svc
from .areas import resolve_area
from .core import audit, get_settings, make_reference
from .pricing import price_items
from .scheduling import admin_slot

MODE_TEXT = {
    "CASH_ON_DELIVERY": "Cash on delivery",
    "UPI_ON_DELIVERY": "UPI on delivery",
    "PAID_CASH": "Already paid (cash)",
    "PAID_UPI": "Already paid (UPI)",
}


# ---------------------------------------------------------------- customers

def address_of(c):
    """The order address built from a saved customer."""
    addr = {"house_no": c["house_no"], "building": None, "colony": c.get("colony"), "floor": c.get("floor"),
            "landmark": c.get("landmark"), "city": c.get("city"), "pincode": None, "area_id": str(c["area_id"])}
    resolve_area(addr, required=True)  # also copies the area name in
    return addr


def view(c):
    out = {
        "id": c["_id"], "name": c["name"], "mobile": c["mobile"], "area_id": str(c["area_id"]),
        "area_name": c.get("area_name"), "house_no": c["house_no"], "floor": c.get("floor"),
        "colony": c.get("colony"), "landmark": c.get("landmark"), "note": c.get("note"),
        "active": c.get("active", True), "created_at": c.get("created_at"),
    }
    out["address_text"] = delivery_svc.address_text({**c, "area_name": c.get("area_name"), "building": None, "city": c.get("city")})
    return out


def _area_name(area_id):
    area = db().areas.find_one({"_id": oid(area_id, "Area")})
    if not area or not area.get("active", True):
        raise ApiError("INVALID_AREA", "Choose a region that is switched on", 422,
                       [{"field": "area_id", "message": "Choose a region"}])
    return area["name"]


def _same(c, house_no, floor, name):
    return db().instant_customers.find_one({
        "name": {"$regex": f"^{re.escape(name)}$", "$options": "i"},
        "house_no": {"$regex": f"^{re.escape(house_no)}$", "$options": "i"},
        "floor": floor, "_id": {"$ne": c.get("_id")} if c else {"$exists": True}})


def create_customer(data, admin):
    if _same(None, data.house_no, data.floor, data.name):
        raise ApiError("DUPLICATE", "This customer with the same address is already saved", 409)
    now = utcnow()
    doc = {"name": data.name, "mobile": data.mobile, "area_id": ObjectId(data.area_id), "area_name": _area_name(data.area_id),
           "house_no": data.house_no, "floor": data.floor, "colony": data.colony, "landmark": data.landmark,
           "note": data.note, "active": data.active, "created_at": now, "updated_at": now}
    doc["_id"] = db().instant_customers.insert_one(doc).inserted_id
    audit(admin, "INSTANT_CUSTOMER_CREATED", "instant_customer", doc["_id"], {"name": data.name})
    return doc


def get_customer(customer_id):
    c = db().instant_customers.find_one({"_id": oid(customer_id, "Customer")})
    if not c:
        raise not_found("Customer")
    return c


def update_customer(customer_id, data, admin):
    c = get_customer(customer_id)
    required = ("name", "mobile", "area_id", "house_no", "active")
    changes = {k: v for k, v in data.model_dump(exclude_unset=True).items() if v is not None or k not in required}
    if not changes:
        raise ApiError("NO_CHANGES", "Nothing to update", 400)
    if changes.get("area_id"):
        changes["area_name"] = _area_name(changes["area_id"])
        changes["area_id"] = ObjectId(changes["area_id"])
    if any(k in changes for k in ("name", "house_no", "floor")):
        n, h, f = changes.get("name", c["name"]), changes.get("house_no", c["house_no"]), changes.get("floor", c.get("floor"))
        if _same(c, h, f, n):
            raise ApiError("DUPLICATE", "This customer with the same address is already saved", 409)
    changes["updated_at"] = utcnow()
    db().instant_customers.update_one({"_id": c["_id"]}, {"$set": changes})
    audit(admin, "INSTANT_CUSTOMER_UPDATED", "instant_customer", c["_id"], {"fields": sorted(k for k in changes if k != "updated_at")})
    return get_customer(customer_id)


def search_query(args):
    q = {}
    if args.get("active") in ("true", "false"):
        q["active"] = args["active"] == "true"
    if args.get("q") and args["q"].strip():
        pat = regex_contains(args["q"])
        q["$or"] = [{"name": pat}, {"house_no": pat}, {"colony": pat}, {"mobile": pat}, {"area_name": pat}]
    if args.get("area_id"):
        q["area_id"] = oid(args["area_id"], "Area")
    return q


# ------------------------------------------------------------------- orders

def create_order(data, admin):
    """Take the order, approve it, optionally give it to a delivery person and note the payment."""
    customer = get_customer(data.customer_id)
    if not customer.get("active", True):
        raise ApiError("CUSTOMER_INACTIVE", "This customer is switched off", 409)
    settings = get_settings()
    if data.delivery_date < today_local(settings["timezone"]):
        raise ApiError("INVALID_DELIVERY_SLOT", "The date has already passed", 422,
                       [{"field": "delivery_date", "message": "Choose today or a later day"}])
    emp = delivery_svc.get_assignable_employee(data.employee_id) if data.employee_id else None  # fail before anything is saved
    address = address_of(customer)
    area_id = address["area_id"]
    overrides = {i.product_id: i.unit_price for i in data.items if i.unit_price is not None}
    items, total_cans, total_amount = price_items([(i.product_id, i.quantity) for i in data.items], settings,
                                                  area_id=area_id, overrides=overrides)
    delivery_at, d_date, d_time = admin_slot(data.delivery_date, data.delivery_time, settings)
    now = utcnow()
    token = secrets.token_urlsafe(32)
    order = {
        "order_ref": make_reference(order_svc.REFERENCE_PREFIX, settings["timezone"]),
        "type": "ONE_TIME", "source": "ADMIN_INSTANT",
        "status": "PENDING_APPROVAL", "payment_status": "PENDING", "delivery_status": "PENDING",
        "customer_id": None, "instant_customer_id": customer["_id"],
        "customer": {"name": customer["name"], "mobile": customer["mobile"], "email": None},
        "address": address, "items": items, "total_cans": total_cans, "total_amount": total_amount,
        "price_edited": bool(overrides),
        "delivery_at": delivery_at, "delivery_date": d_date, "delivery_time": d_time,
        "instructions": data.instructions, "payment_mode": data.payment_mode,
        "tracking_token_hash": order_svc.hash_token(token), "cancellation": None,
        "created_at": now, "updated_at": now,
    }
    order["_id"] = db().orders.insert_one(order).inserted_id
    audit(admin, "INSTANT_ORDER_CREATED", "order", order["_id"],
          {"order_ref": order["order_ref"], "customer": customer["name"], "total": total_amount,
           "payment_mode": data.payment_mode, "edited_prices": bool(overrides)})
    note = MODE_TEXT[data.payment_mode]
    if data.payment_mode.startswith("PAID_"):
        method = "CASH" if data.payment_mode == "PAID_CASH" else "UPI"
        payment_svc.record_payment(admin, "ORDER", str(order["_id"]), total_amount, method, note="Instant order: already paid")
        confirmed = order_svc.confirm_order(str(order["_id"]), admin)
    else:
        confirmed = order_svc.confirm_order(str(order["_id"]), admin, authorization="PAY_ON_DELIVERY",
                                            reason=f"Instant order by the owner: {note.lower()}")
    delivery = db().deliveries.find_one({"order_id": order["_id"]})
    if emp and delivery:
        delivery_svc.assign_deliveries([str(delivery["_id"])], str(emp["_id"]), admin)
    return db().orders.find_one({"_id": confirmed["_id"]})
