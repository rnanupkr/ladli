"""/api/admin/* part 2 - subscriptions, employees, customers, products, settings, audit logs."""
from flask import Blueprint, g, request

from ..db import db
from ..middleware.auth import _load_user
from ..services import admin as admin_svc
from ..services import areas as area_svc, catalog, core, deliveries as delivery_svc, dispatch, instant as instant_svc, orders as order_svc
from ..services import subscriptions as sub_svc
from ..utils.http import ApiError, ok, paginate, parse_body, regex_contains, sort_param, oid
from ..validators.schemas import (AreaIn, AreaUpdateIn, AdminSubscriptionApproveIn, EmployeeCreateIn, EmployeeUpdateIn, InstantCustomerIn,
                                  InstantCustomerUpdateIn, InstantOrderIn, PasswordResetIn, SlotSuggestIn,
                                  ProductIn, ProductUpdateIn, ReasonIn, SettingsIn, SubscriptionCancelIn,
                                  SubscriptionUpdateIn)

bp = Blueprint("admin_manage", __name__, url_prefix="/api/admin")


@bp.before_request
def _guard():
    if request.method != "OPTIONS":
        user = _load_user()
        if user["role"] != "admin":
            raise ApiError("FORBIDDEN", "Administrator access only", 403)


# ------------------------------------------------------------ subscriptions

@bp.get("/subscriptions")
def list_subscriptions():
    a = request.args
    q = {}
    if a.get("status"):
        q["status"] = a["status"]
    if a.get("q"):
        pat = regex_contains(a["q"])
        q["$or"] = [{"sub_ref": pat}, {"customer.name": pat}, {"customer.mobile": pat}]
    if a.get("cancellation") == "requested":
        q["cancellation.status"] = "REQUESTED"
    items, meta = paginate(db().subscriptions, q, sort_param({"created_at", "start_date"}, ("created_at", -1)))
    for s in items:
        s["address_text"] = delivery_svc.address_text(s["address"])
    return ok(items, meta=meta)


@bp.get("/subscriptions/<sub_id>")
def get_subscription(sub_id):
    sub = sub_svc.get_subscription(sub_id)
    sub["address_text"] = delivery_svc.address_text(sub["address"])
    deliveries, meta = paginate(db().deliveries, {"subscription_id": sub["_id"]}, [("delivery_date", -1)], default_per_page=40)
    sub["deliveries"] = [delivery_svc.admin_view(d) for d in deliveries]
    sub["stats"] = {
        "delivered": db().deliveries.count_documents({"subscription_id": sub["_id"], "delivery_status": "DELIVERED"}),
        "cancelled": db().deliveries.count_documents({"subscription_id": sub["_id"], "delivery_status": "CANCELLED"}),
        "open": db().deliveries.count_documents({"subscription_id": sub["_id"], "delivery_status": {"$in": delivery_svc.OPEN_STATUSES}}),
    }
    return ok(sub, meta=meta)


@bp.post("/subscriptions/<sub_id>/approve")
def approve_subscription(sub_id):
    body = request.get_json(silent=True) or {}
    data = parse_body(AdminSubscriptionApproveIn, body)
    return ok(sub_svc.approve_subscription(sub_id, g.user, data.start_date, data.end_date))


@bp.post("/subscriptions/<sub_id>/reject")
def reject_subscription(sub_id):
    data = parse_body(ReasonIn)
    return ok(sub_svc.reject_subscription(sub_id, g.user, data.reason))


@bp.post("/subscriptions/<sub_id>/pause")
def pause_subscription(sub_id):
    body = request.get_json(silent=True) or {}
    return ok(sub_svc.pause_subscription(sub_id, g.user, body.get("reason")))


@bp.post("/subscriptions/<sub_id>/resume")
def resume_subscription(sub_id):
    return ok(sub_svc.resume_subscription(sub_id, g.user))


@bp.post("/subscriptions/<sub_id>/cancel")
def cancel_subscription(sub_id):
    data = parse_body(SubscriptionCancelIn)
    sub = sub_svc.get_subscription(sub_id)
    return ok(sub_svc.cancel_subscription(sub, g.user, data.reason, data.effective, cancelled_by="ADMIN"))


@bp.post("/subscriptions/<sub_id>/cancellation")
def resolve_cancellation(sub_id):
    body = request.get_json(silent=True) or {}
    effective = body.get("effective") if body.get("effective") in ("IMMEDIATE", "NEXT_DAY") else None
    return ok(sub_svc.resolve_cancellation(sub_id, g.user, bool(body.get("approve")), body.get("note"), effective))


@bp.put("/subscriptions/<sub_id>")
def update_subscription(sub_id):
    data = parse_body(SubscriptionUpdateIn)
    return ok(sub_svc.update_subscription(sub_id, g.user, data))


@bp.post("/scheduler/run")
def run_scheduler_now():
    """Manually trigger the (idempotent) delivery generation."""
    from ..scheduler.runner import run_cycle

    return ok(run_cycle())


# ---------------------------------------------------------------- employees

@bp.get("/employees")
def list_employees():
    a = request.args
    q = {}
    if a.get("status"):
        q["employment_status"] = a["status"]
    if a.get("active") in ("true", "false"):
        q["active"] = a["active"] == "true"
    if a.get("q"):
        pat = regex_contains(a["q"])
        q["$or"] = [{"full_name": pat}, {"contact_number": pat}, {"employee_code": pat}]
    items, meta = paginate(db().employees, q, [("full_name", 1)], default_per_page=100)
    if a.get("brief") == "1":  # for pickers and filters: just who they are, nothing private
        return ok([admin_svc.employee_brief(e) for e in items], meta=meta)
    return ok([admin_svc.employee_view(e) for e in items], meta=meta)


@bp.post("/employees")
def create_employee():
    data = parse_body(EmployeeCreateIn)
    return ok(admin_svc.create_employee(data, g.user), 201)


@bp.get("/employees/<emp_id>")
def get_employee(emp_id):
    return ok(admin_svc.employee_detail(emp_id))


@bp.put("/employees/<emp_id>")
def update_employee(emp_id):
    data = parse_body(EmployeeUpdateIn)
    return ok(admin_svc.update_employee(emp_id, data, g.user))


@bp.post("/employees/<emp_id>/activate")
def activate_employee(emp_id):
    return ok(admin_svc.set_employee_active(emp_id, True, g.user))


@bp.post("/employees/<emp_id>/deactivate")
def deactivate_employee(emp_id):
    return ok(admin_svc.set_employee_active(emp_id, False, g.user))


@bp.post("/employees/<emp_id>/reset-password")
def reset_password(emp_id):
    data = parse_body(PasswordResetIn)
    admin_svc.reset_employee_password(emp_id, data.new_password, g.user)
    return ok({"reset": True})


# ---------------------------------------------------------------- customers

@bp.get("/customers")
def list_customers():
    a = request.args
    if a.get("type") == "guest":
        registered = {c["mobile"] for c in db().customers.find({}, {"mobile": 1})}
        groups = {}
        for o in db().orders.find({"customer_id": None}).sort("created_at", 1):
            m = o["customer"]["mobile"]
            if m in registered:
                continue
            if a.get("q") and a["q"].lower() not in (o["customer"]["name"] + m).lower():
                continue
            gdoc = groups.setdefault(m, {"mobile": m, "name": o["customer"]["name"], "orders": 0, "last_order_at": None})
            gdoc["orders"] += 1
            gdoc["name"] = o["customer"]["name"]
            gdoc["last_order_at"] = o["created_at"]
        rows = sorted(groups.values(), key=lambda r: r["last_order_at"], reverse=True)
        return ok(rows, meta={"page": 1, "per_page": len(rows), "total": len(rows), "pages": 1})
    q = {}
    if a.get("q"):
        pat = regex_contains(a["q"])
        q["$or"] = [{"name": pat}, {"mobile": pat}, {"email": pat}]
    if a.get("active") in ("true", "false"):
        q["active"] = a["active"] == "true"
    items, meta = paginate(db().customers, q, sort_param({"created_at", "name"}, ("created_at", -1)))
    for c in items:
        c["orders"] = db().orders.count_documents({"customer_id": c["_id"]})
        c["active_subscriptions"] = db().subscriptions.count_documents({"customer_id": c["_id"], "status": "ACTIVE"})
        c["outstanding_amount"] = admin_svc.outstanding_for(c)[0]
    return ok(items, meta=meta)


@bp.get("/customers/guest/<mobile>")
def guest_detail(mobile):
    return ok(admin_svc.customer_detail(mobile=mobile))


@bp.get("/customers/<customer_id>")
def customer_detail(customer_id):
    return ok(admin_svc.customer_detail(customer_id=customer_id))


@bp.post("/customers/<customer_id>/activate")
def activate_customer(customer_id):
    return ok(admin_svc.set_customer_active(customer_id, True, g.user))


@bp.post("/customers/<customer_id>/deactivate")
def deactivate_customer(customer_id):
    return ok(admin_svc.set_customer_active(customer_id, False, g.user))


# ----------------------------------------------------------------- products

@bp.get("/products")
def list_products():
    return ok(catalog.list_products())


@bp.post("/products")
def create_product():
    data = parse_body(ProductIn)
    return ok(catalog.create_product(data, g.user), 201)


@bp.put("/products/<product_id>")
def update_product(product_id):
    data = parse_body(ProductUpdateIn)
    return ok(catalog.update_product(product_id, data, g.user))


# -------------------------------------------------------------------- areas

@bp.get("/areas")
def list_areas():
    return ok(area_svc.list_areas())


@bp.post("/areas")
def create_area():
    data = parse_body(AreaIn)
    return ok(area_svc.create_area(data, g.user), 201)


@bp.put("/areas/<area_id>")
def update_area(area_id):
    data = parse_body(AreaUpdateIn)
    return ok(area_svc.update_area(area_id, data, g.user))


@bp.post("/uploads")
def upload_image():
    purpose = request.form.get("purpose", "product_image")
    if purpose not in ("product_image", "logo"):
        raise ApiError("VALIDATION_ERROR", "Unsupported upload purpose", 422)
    stored = catalog.save_image(request.files.get("file"), purpose, owner=str(g.user["_id"]))
    return ok({"file_id": stored["_id"], "mime": stored["mime"], "size": stored["size"]}, 201)


# ----------------------------------------------------------------- settings

@bp.get("/settings")
def get_settings():
    return ok(core.get_settings())


@bp.put("/settings")
def update_settings():
    data = parse_body(SettingsIn)
    changes = data.model_dump(exclude_unset=True)
    if "logo_file_id" in changes and changes["logo_file_id"]:
        from bson import ObjectId

        changes["logo_file_id"] = ObjectId(changes["logo_file_id"])
    before = core.get_settings()
    settings = core.update_settings(changes, g.user["_id"])
    core.audit(g.user, "SETTINGS_UPDATED", "settings", "business",
               {"changed": {k: {"from": before.get(k), "to": v} for k, v in changes.items() if before.get(k) != v}})
    return ok(settings)


# --------------------------------------------------------------- audit logs

@bp.get("/audit-logs")
def audit_logs():
    a = request.args
    q = {}
    if a.get("action"):
        q["action"] = a["action"]
    if a.get("entity_type"):
        q["entity_type"] = a["entity_type"]
    if a.get("actor"):
        q["actor_name"] = regex_contains(a["actor"])
    items, meta = paginate(db().audit_logs, q, [("created_at", -1)], default_per_page=50)
    return ok(items, meta=meta)


# ------------------------------------------------------------ instant orders

@bp.get("/instant-customers")
def list_instant_customers():
    q = instant_svc.search_query(request.args)
    items, meta = paginate(db().instant_customers, q, [("name", 1), ("house_no", 1)], default_per_page=20)
    return ok([instant_svc.view(c) for c in items], meta=meta)


@bp.post("/instant-customers")
def create_instant_customer():
    data = parse_body(InstantCustomerIn)
    return ok(instant_svc.view(instant_svc.create_customer(data, g.user)), 201)


@bp.get("/instant-customers/<customer_id>")
def get_instant_customer(customer_id):
    c = instant_svc.get_customer(customer_id)
    orders = list(db().orders.find({"instant_customer_id": c["_id"]}).sort("created_at", -1).limit(10))
    out = instant_svc.view(c)
    out["recent_orders"] = [{"id": o["_id"], "order_ref": o["order_ref"], "delivery_date": o["delivery_date"],
                             "total_cans": o["total_cans"], "total_amount": o["total_amount"], "status": o["status"],
                             "payment_status": o["payment_status"], "delivery_status": o["delivery_status"]} for o in orders]
    return ok(out)


@bp.put("/instant-customers/<customer_id>")
def update_instant_customer(customer_id):
    data = parse_body(InstantCustomerUpdateIn)
    return ok(instant_svc.view(instant_svc.update_customer(customer_id, data, g.user)))


@bp.post("/instant-orders")
def create_instant_order():
    data = parse_body(InstantOrderIn)
    order = instant_svc.create_order(data, g.user)
    return ok(order_svc.admin_view(order), 201)


@bp.post("/suggest-employees")
def suggest_for_slot():
    data = parse_body(SlotSuggestIn)
    return ok(dispatch.suggest_for_slot(data.delivery_date.isoformat(), data.delivery_time, data.cans))
