"""Order actions shared by the guest-tracking and logged-in customer routes."""
from flask import Response, request

from ..services import catalog, orders as order_svc
from ..services import payments as payment_svc
from ..services.core import get_settings
from ..utils.http import ApiError, ok, parse_body
from ..validators.schemas import ReasonIn, TrackPaymentIn


def qr_response(order):
    if order["status"] not in ("PENDING_APPROVAL", "CONFIRMED") or order["payment_status"] in (
        "VERIFIED", "REFUNDED", "CREDIT_APPROVED"
    ):
        raise ApiError("INVALID_STATE", "No payment is due for this order", 409)
    # The amount always comes from the server-side order total.
    uri = payment_svc.build_upi_uri(get_settings(), order["order_ref"], order["total_amount"])
    return Response(payment_svc.qr_png(uri), mimetype="image/png", headers={"Cache-Control": "no-store"})


def submit_payment_json(order):
    data = parse_body(TrackPaymentIn)
    pay = payment_svc.submit_payment(order, transaction_ref=data.transaction_ref)
    return ok({"payment_status": "PAYMENT_SUBMITTED", "payment_id": pay["_id"]}, 201)


def upload_screenshot(order):
    file = request.files.get("screenshot")
    stored = catalog.save_image(file, "payment_screenshot", owner=str(order["_id"]))
    ref = request.form.get("transaction_ref") or None
    if ref:
        ref = TrackPaymentIn(transaction_ref=ref).transaction_ref
    pay = payment_svc.submit_payment(order, transaction_ref=ref, screenshot_file_id=stored["_id"])
    return ok({"payment_status": "PAYMENT_SUBMITTED", "payment_id": pay["_id"]}, 201)


def cancel(order, requester):
    data = parse_body(ReasonIn)
    updated, outcome = order_svc.customer_cancel(order, data.reason, requester)
    return ok({"outcome": outcome, "order_status": updated["status"]})
