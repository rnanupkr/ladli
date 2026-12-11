"""/api/public/* - unauthenticated website endpoints."""
from flask import Blueprint, Response, request, send_file

from .. import limiter
from ..middleware.auth import optional_user
from ..services import areas as area_svc, catalog, orders as order_svc
from ..services.core import get_settings, public_settings
from ..services.scheduling import earliest_slot
from ..utils.http import ApiError, ok, parse_body
from ..validators.schemas import OrderCreateIn
from . import _order_actions as actions

bp = Blueprint("public", __name__, url_prefix="/api/public")


@bp.get("/config")
def config():
    settings = get_settings()
    return ok({"settings": public_settings(), "scheduling": earliest_slot(settings)})


@bp.get("/products")
def products():
    return ok([catalog.public_product(p) for p in catalog.list_products(only_available=False)])


@bp.get("/areas")
def areas():
    return ok([area_svc.public_area(a) for a in area_svc.list_areas(only_active=True)])


@bp.get("/scheduling")
def scheduling():
    return ok(earliest_slot())


@bp.post("/orders")
@limiter.limit("20 per hour; 5 per minute")
def place_order():
    from flask import current_app

    user = optional_user()
    if user and user["role"] != "customer":
        user = None
    data = parse_body(OrderCreateIn)
    key = request.headers.get("Idempotency-Key")
    if key is not None and not (8 <= len(key) <= 64):
        raise ApiError("INVALID_IDEMPOTENCY_KEY", "Idempotency-Key must be 8-64 characters", 400)
    order, token, created = order_svc.create_order(data, user, key)
    view = order_svc.owner_view(order)
    if token:
        view["tracking_token"] = token
        view["tracking_url"] = f"{current_app.config['PUBLIC_BASE_URL']}/track/{token}"
    return ok(view, 201 if created else 200)


# ---------------------------------------------------------- guest tracking

@bp.get("/orders/search")
@limiter.limit("60 per hour; 10 per minute")
def search_orders():
    found, more = order_svc.search_by_reference(request.args.get("q", ""))
    return ok([{k: o.get(k) for k in ("_id", "order_ref", "status", "delivery_status", "delivery_date", "total_cans", "created_at")}
               for o in found], meta={"more": more})


@bp.get("/orders/by-number/<ref>")
@limiter.limit("120 per hour; 20 per minute")
def order_by_number(ref):
    return ok(order_svc.reference_view(order_svc.get_order_by_reference(ref)))


@bp.get("/track/<token>")
def track(token):
    order = order_svc.get_order_by_token(token)
    return ok(order_svc.tracking_view(order))


@bp.get("/track/<token>/qr.png")
@limiter.limit("60 per hour")
def track_qr(token):
    return actions.qr_response(order_svc.get_order_by_token(token))


@bp.post("/track/<token>/payment")
@limiter.limit("20 per hour")
def track_payment(token):
    return actions.submit_payment_json(order_svc.get_order_by_token(token))


@bp.post("/track/<token>/payment/screenshot")
@limiter.limit("10 per hour")
def track_screenshot(token):
    return actions.upload_screenshot(order_svc.get_order_by_token(token))


@bp.post("/track/<token>/cancel")
@limiter.limit("10 per hour")
def track_cancel(token):
    order = order_svc.get_order_by_token(token)
    return actions.cancel(order, {"role": "guest", "mobile_masked": order_svc.mask_mobile(order["customer"]["mobile"])})


# -------------------------------------------------------------------- files

@bp.get("/files/<file_id>")
def public_file(file_id):
    doc = catalog.get_file(file_id, public_only=True)
    resp = send_file(doc["path"], mimetype=doc["mime"], max_age=3600)
    resp.headers["Cache-Control"] = "public, max-age=3600"
    return resp
