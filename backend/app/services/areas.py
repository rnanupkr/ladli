"""Delivery areas (localities).  Each water quality can have its own price per area.

Prices live on the product: ``product.area_prices = {"<area id>": 45.0, ...}``.  An area with no entry
uses the product's normal ``price``.  When areas exist, every new order / subscription must name one.
"""
import re

from bson import ObjectId

from ..db import db
from ..utils.http import ApiError, not_found, oid
from ..utils.money import money
from ..utils.timeutils import utcnow
from .core import audit


def list_areas(only_active=False):
    query = {"active": True} if only_active else {}
    return list(db().areas.find(query).sort([("active", -1), ("display_order", 1), ("name", 1)]))


def public_area(a):
    return {"_id": a["_id"], "name": a["name"]}


def areas_in_use():
    return db().areas.count_documents({"active": True}) > 0


def _name_taken(name, exclude_id=None):
    query = {"name": {"$regex": f"^{re.escape(name)}$", "$options": "i"}}
    if exclude_id:
        query["_id"] = {"$ne": exclude_id}
    return db().areas.find_one(query) is not None


def _check_products(prices):
    if not prices:
        return
    ids = [ObjectId(pid) for pid in prices]
    known = {str(p["_id"]) for p in db().products.find({"_id": {"$in": ids}}, {"_id": 1})}
    if any(pid not in known for pid in prices):
        raise ApiError("INVALID_PRODUCT", "One of the selected products does not exist", 422)


def _set_prices(area_id, prices):
    """prices: {product_id: price}; call _check_products first."""
    saved = {}
    for pid, price in (prices or {}).items():
        saved[pid] = money(price)
        db().products.update_one({"_id": ObjectId(pid)},
                                 {"$set": {f"area_prices.{area_id}": saved[pid], "updated_at": utcnow()}})
    return saved


def create_area(data, admin):
    if _name_taken(data.name):
        raise ApiError("AREA_EXISTS", "An area with this name already exists", 409)
    _check_products(data.prices)
    now = utcnow()
    doc = {"name": data.name, "active": data.active, "display_order": data.display_order,
           "created_at": now, "updated_at": now}
    area_id = db().areas.insert_one(doc).inserted_id
    saved = _set_prices(str(area_id), data.prices)
    audit(admin, "AREA_CREATED", "area", area_id, {"name": data.name, "prices": saved})
    return db().areas.find_one({"_id": area_id})


def update_area(area_id, data, admin):
    area = db().areas.find_one({"_id": oid(area_id, "Area")})
    if not area:
        raise not_found("Area")
    changes = {k: v for k, v in data.model_dump(exclude_unset=True).items() if k != "prices" and v is not None}
    if "name" in changes and _name_taken(changes["name"], area["_id"]):
        raise ApiError("AREA_EXISTS", "An area with this name already exists", 409)
    _check_products(data.prices)
    if changes:
        changes["updated_at"] = utcnow()
        db().areas.update_one({"_id": area["_id"]}, {"$set": changes})
    saved = _set_prices(str(area["_id"]), data.prices) if data.prices is not None else {}
    if not changes and not saved:
        raise ApiError("NO_CHANGES", "Nothing to update", 400)
    audit(admin, "AREA_UPDATED", "area", area["_id"],
          {"before": {k: area.get(k) for k in changes if k != "updated_at"},
           "after": {k: v for k, v in changes.items() if k != "updated_at"}, "prices": saved})
    return db().areas.find_one({"_id": area["_id"]})


def resolve_area(address, required=None):
    """Check the area on an address dict and copy its name in.  Returns the area id (str) or None.

    ``required`` defaults to "whenever the business has active areas".
    """
    area_id = address.get("area_id")
    if not area_id:
        address.pop("area_name", None)
        address["area_id"] = None
        if required if required is not None else areas_in_use():
            raise ApiError("AREA_REQUIRED", "Choose your area", 422,
                           [{"field": "address.area_id", "message": "Choose your area"}])
        return None
    area = db().areas.find_one({"_id": oid(area_id, "Area")})
    if not area or not area.get("active", True):
        raise ApiError("INVALID_AREA", "We do not deliver to this area now. Please choose your area again.", 422,
                       [{"field": "address.area_id", "message": "Choose your area"}])
    address["area_id"] = str(area["_id"])
    address["area_name"] = area["name"]
    return address["area_id"]
