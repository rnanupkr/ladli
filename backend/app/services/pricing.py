"""Server-side pricing.  Client supplied prices / totals are never trusted."""
from bson import ObjectId

from ..db import db
from ..utils.http import ApiError
from ..utils.money import money, q2


def price_items(requested, settings, enforce_available=True, skip_zero=True, area_id=None, overrides=None):
    """Build priced item snapshots.

    ``requested`` is an iterable of ``(product_id, quantity)``.
    Returns ``(items, total_cans, total_amount)`` where every item holds the product
    name and unit price *as of now* so later price changes never alter history.
    With ``area_id`` the area's own price is used (falling back to the normal price).
    ``overrides`` ({product_id: price}) is only for the administrator: a price typed by hand for this order.
    """
    requested = [(str(pid), int(qty)) for pid, qty in requested if not (skip_zero and int(qty) == 0)]
    if not requested:
        raise ApiError("VALIDATION_ERROR", "Select at least one product", 422)
    ids = [ObjectId(pid) for pid, _ in requested]
    products = {str(p["_id"]): p for p in db().products.find({"_id": {"$in": ids}})}
    max_qty = settings.get("max_quantity_per_item", 100)
    items, total_cans, total = [], 0, q2(0)
    for pid, qty in requested:
        product = products.get(pid)
        if not product:
            raise ApiError("INVALID_PRODUCT", "One of the selected products does not exist", 422)
        if enforce_available and not product.get("available", True):
            raise ApiError("PRODUCT_UNAVAILABLE", f"{product['name']} is currently unavailable", 422)
        if qty < 1:
            raise ApiError("INVALID_QUANTITY", "Quantity must be at least 1", 422)
        if qty > max_qty:
            raise ApiError("INVALID_QUANTITY", f"Maximum {max_qty} cans per product", 422)
        area_price = (product.get("area_prices") or {}).get(str(area_id)) if area_id else None
        unit = q2(area_price if area_price is not None else product["price"])
        if overrides and overrides.get(pid) is not None:
            unit = q2(overrides[pid])
        line = unit * qty
        items.append(
            {
                "product_id": product["_id"],
                "name": product["name"],
                "display_order": product.get("display_order", 0),
                "unit_price": money(unit),
                "quantity": qty,
                "line_total": money(line),
            }
        )
        total_cans += qty
        total += line
    items.sort(key=lambda i: (i["display_order"], i["name"]))
    return items, total_cans, money(total)
