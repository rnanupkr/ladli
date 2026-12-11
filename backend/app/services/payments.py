"""UPI payments: dynamic QR generation, submissions and manual verification.

The module is deliberately gateway-agnostic: a payment gateway integration can
later create ``payments`` documents with ``method='GATEWAY'`` and call
``mark_verified`` without touching order / delivery logic.
"""
from io import BytesIO
from urllib.parse import quote

import qrcode
from bson import ObjectId
from pymongo import ReturnDocument

from ..db import db
from ..utils.http import ApiError, not_found, oid
from ..utils.money import money, q2, same_amount
from ..utils.timeutils import utcnow
from .core import audit, get_settings, notify_admins, whatsapp_link

UNSETTLED = ["PENDING", "PAYMENT_SUBMITTED", "FAILED", "CREDIT_APPROVED"]


# ----------------------------------------------------------------- UPI / QR

def build_upi_uri(settings, reference, amount):
    upi_id = settings.get("upi_id")
    if not upi_id:
        raise ApiError("UPI_NOT_CONFIGURED", "Online payment is not configured yet. Please contact us.", 503)
    payee = settings.get("upi_payee_name") or settings.get("business_name")
    return (
        f"upi://pay?pa={quote(upi_id, safe='@')}&pn={quote(payee)}"
        f"&am={q2(amount):.2f}&cu=INR&tn={quote('Order ' + reference)}"
    )


def qr_png(uri: str) -> bytes:
    qr = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_M, box_size=8, border=3)
    qr.add_data(uri)
    qr.make(fit=True)
    img = qr.make_image(fill_color="#0b3c5d", back_color="white")
    buf = BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def payment_info(order, settings=None):
    """Payment instructions for an order, always derived from the stored server amount."""
    settings = settings or get_settings()
    configured = bool(settings.get("upi_id"))
    uri = build_upi_uri(settings, order["order_ref"], order["total_amount"]) if configured else None
    message = f"Hello Laadli Enterprises, I have made payment for Order {order['order_ref']}. Please verify my payment."
    return {
        "amount": order["total_amount"],
        "currency": "INR",
        "upi_configured": configured,
        "upi_uri": uri,
        "upi_id": settings.get("upi_id") or None,
        "payee_name": settings.get("upi_payee_name"),
        "instructions": settings.get("payment_instructions"),
        "whatsapp_message": message,
        "whatsapp_link": whatsapp_link(settings.get("whatsapp_number"), message),
    }


# ------------------------------------------------------------------ helpers

def _target(ref_type, ref_id):
    if ref_type == "ORDER":
        doc = db().orders.find_one({"_id": oid(ref_id, "Order")})
    else:
        doc = db().deliveries.find_one({"_id": oid(ref_id, "Delivery")})
    if not doc:
        raise not_found("Order" if ref_type == "ORDER" else "Delivery")
    return doc


def set_payment_status(order_id=None, delivery_id=None, status=None):
    """Keep the payment status of an order and its delivery record in sync."""
    now = utcnow()
    if order_id:
        db().orders.update_one({"_id": order_id}, {"$set": {"payment_status": status, "updated_at": now}})
        db().deliveries.update_one({"order_id": order_id}, {"$set": {"payment_status": status, "updated_at": now}})
    if delivery_id:
        d = db().deliveries.find_one_and_update(
            {"_id": delivery_id}, {"$set": {"payment_status": status, "updated_at": now}}
        )
        if d and d.get("order_id"):
            db().orders.update_one({"_id": d["order_id"]}, {"$set": {"payment_status": status, "updated_at": now}})


def _payment_doc(order=None, delivery=None, **extra):
    src = order or delivery
    doc = {
        "order_id": order["_id"] if order else delivery.get("order_id"),
        "delivery_id": delivery["_id"] if delivery else None,
        "order_ref": src.get("order_ref") or src.get("display_ref"),
        "display_ref": src.get("display_ref") or src.get("order_ref"),
        "customer_id": src.get("customer_id"),
        "customer": {
            "name": src["customer"]["name"],
            "mobile": src["customer"]["mobile"],
        },
        "expected_amount": src["total_amount"],
        "created_at": utcnow(),
    }
    doc.update(extra)
    return doc


# --------------------------------------------------- customer side submission

def submit_payment(order, transaction_ref=None, screenshot_file_id=None, submitted_by="CUSTOMER"):
    """Customer reports that they have paid.  Never marks anything as verified."""
    if order["status"] in ("REJECTED", "CANCELLED"):
        raise ApiError("INVALID_STATE", "Payments cannot be submitted for this order", 409)
    if order["payment_status"] in ("VERIFIED", "REFUNDED"):
        raise ApiError("INVALID_STATE", "Payment for this order is already settled", 409)
    if not transaction_ref and not screenshot_file_id:
        raise ApiError("VALIDATION_ERROR", "Provide a transaction reference or upload a screenshot", 422)
    if transaction_ref:
        dup = db().payments.find_one(
            {"utr": transaction_ref, "status": "VERIFIED", "order_id": {"$ne": order["_id"]}}
        )
        if dup:
            raise ApiError("DUPLICATE_REFERENCE", "This transaction reference has already been used", 409)

    # Reuse the open submission (so reference + screenshot can arrive in separate requests).
    open_pay = db().payments.find_one({"order_id": order["_id"], "status": "SUBMITTED"})
    now = utcnow()
    if open_pay:
        updates = {"updated_at": now}
        if transaction_ref:
            updates["utr"] = transaction_ref
        if screenshot_file_id:
            updates["screenshot_file_id"] = screenshot_file_id
        db().payments.update_one({"_id": open_pay["_id"]}, {"$set": updates})
        pay_id = open_pay["_id"]
    else:
        delivery = db().deliveries.find_one({"order_id": order["_id"]})
        doc = _payment_doc(
            order=order,
            ref_type="ORDER",
            status="SUBMITTED",
            method="UPI",
            utr=transaction_ref,
            screenshot_file_id=screenshot_file_id,
            submitted_at=now,
            submitted_by=submitted_by,
        )
        pay_id = db().payments.insert_one(doc).inserted_id
    set_payment_status(order_id=order["_id"], status="PAYMENT_SUBMITTED")
    notify_admins(
        "Payment submitted",
        f"{order['order_ref']}: customer submitted payment for verification (Rs {order['total_amount']:.2f})",
        kind="PAYMENT_SUBMITTED",
        data={"order_id": str(order["_id"]), "payment_id": str(pay_id)},
    )
    return db().payments.find_one({"_id": pay_id})


# ----------------------------------------------------------- admin verification

def verify_payment(payment_id, admin, verified_amount, transaction_ref=None, note=None):
    pay = db().payments.find_one({"_id": oid(payment_id, "Payment")})
    if not pay:
        raise not_found("Payment")
    if pay["status"] != "SUBMITTED":
        raise ApiError("INVALID_STATE", f"Payment is already {pay['status'].lower()}", 409)
    if not same_amount(verified_amount, pay["expected_amount"]):
        raise ApiError(
            "AMOUNT_MISMATCH",
            f"Verified amount Rs {q2(verified_amount)} does not match the payable amount Rs {q2(pay['expected_amount'])}. "
            "Mark the payment as failed or record the correct amount.",
            422,
        )
    return mark_verified(pay, admin, verified_amount, transaction_ref or pay.get("utr"), note)


def mark_verified(pay, admin, verified_amount, utr=None, note=None, method=None):
    now = utcnow()
    updated = db().payments.find_one_and_update(
        {"_id": pay["_id"], "status": {"$in": ["SUBMITTED", "CREDIT_APPROVED", "PENDING"]}},
        {
            "$set": {
                "status": "VERIFIED",
                "verified_by": admin["_id"],
                "verified_by_name": admin.get("name"),
                "verified_at": now,
                "verified_amount": money(verified_amount),
                "utr": utr,
                "note": note,
                **({"method": method} if method else {}),
            }
        },
        return_document=ReturnDocument.AFTER,
    )
    if not updated:
        raise ApiError("INVALID_STATE", "Payment was already processed", 409)
    set_payment_status(order_id=pay.get("order_id") if pay["ref_type"] == "ORDER" else None,
                       delivery_id=pay.get("delivery_id") if pay["ref_type"] == "DELIVERY" else None,
                       status="VERIFIED")
    audit(admin, "PAYMENT_VERIFIED", "payment", pay["_id"],
          {"order_ref": pay.get("order_ref"), "verified_amount": money(verified_amount), "utr": utr})
    return updated


def reject_payment(payment_id, admin, reason):
    pay = db().payments.find_one_and_update(
        {"_id": oid(payment_id, "Payment"), "status": "SUBMITTED"},
        {"$set": {"status": "FAILED", "failed_reason": reason, "failed_at": utcnow(), "failed_by": admin["_id"]}},
        return_document=ReturnDocument.AFTER,
    )
    if not pay:
        raise ApiError("INVALID_STATE", "Only submitted payments can be rejected", 409)
    # Customer may submit again.
    set_payment_status(order_id=pay.get("order_id") if pay["ref_type"] == "ORDER" else None,
                       delivery_id=pay.get("delivery_id") if pay["ref_type"] == "DELIVERY" else None,
                       status="FAILED")
    audit(admin, "PAYMENT_REJECTED", "payment", pay["_id"], {"reason": reason, "order_ref": pay.get("order_ref")})
    return pay


def record_payment(admin, ref_type, ref_id, amount, method, transaction_ref=None, note=None):
    """Admin records a payment received outside the customer flow (cash, UPI on delivery,
    settling a credit order, subscription daily payments)."""
    target = _target(ref_type, ref_id)
    if target.get("status") in ("REJECTED", "CANCELLED") or target.get("delivery_status") == "CANCELLED":
        raise ApiError("INVALID_STATE", "Cannot record a payment for a cancelled/rejected record", 409)
    if target["payment_status"] in ("VERIFIED", "REFUNDED"):
        raise ApiError("INVALID_STATE", "Payment is already settled", 409)
    if not same_amount(amount, target["total_amount"]):
        raise ApiError("AMOUNT_MISMATCH", f"Payment must equal the payable amount Rs {q2(target['total_amount'])}", 422)
    if transaction_ref:
        dup = db().payments.find_one({"utr": transaction_ref, "status": "VERIFIED"})
        if dup:
            raise ApiError("DUPLICATE_REFERENCE", "This transaction reference has already been used", 409)
    now = utcnow()
    order = target if ref_type == "ORDER" else None
    delivery = target if ref_type == "DELIVERY" else None
    # Close any open submission for the same record.
    q = {"order_id": order["_id"]} if order else {"delivery_id": delivery["_id"]}
    db().payments.update_many({**q, "status": "SUBMITTED"}, {"$set": {"status": "FAILED", "failed_reason": "Superseded by admin entry", "failed_at": now}})
    doc = _payment_doc(
        order=order, delivery=delivery, ref_type=ref_type, status="PENDING", method=method,
        utr=transaction_ref, submitted_at=now, submitted_by="ADMIN",
    )
    pay_id = db().payments.insert_one(doc).inserted_id
    pay = db().payments.find_one({"_id": pay_id})
    return mark_verified(pay, admin, amount, transaction_ref, note, method=method)


def refund_payment(payment_id, admin, reason):
    pay = db().payments.find_one_and_update(
        {"_id": oid(payment_id, "Payment"), "status": "VERIFIED"},
        {"$set": {"status": "REFUNDED", "refund_reason": reason, "refunded_at": utcnow(), "refunded_by": admin["_id"]}},
        return_document=ReturnDocument.AFTER,
    )
    if not pay:
        raise ApiError("INVALID_STATE", "Only verified payments can be refunded", 409)
    set_payment_status(order_id=pay.get("order_id") if pay["ref_type"] == "ORDER" else None,
                       delivery_id=pay.get("delivery_id") if pay["ref_type"] == "DELIVERY" else None,
                       status="REFUNDED")
    audit(admin, "PAYMENT_REFUNDED", "payment", pay["_id"], {"reason": reason, "order_ref": pay.get("order_ref")})
    return pay
