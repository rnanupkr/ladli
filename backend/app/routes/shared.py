"""Cross-role endpoints: /api/reports, /api/notifications, /api/products, /api/areas, /api/settings."""
from flask import Blueprint, Response, g, request

from ..db import db
from ..middleware.auth import roles_required
from ..services import areas as area_svc, catalog, reports as report_svc
from ..services.core import public_settings
from ..utils.http import ApiError, ok, oid, not_found, paginate
from ..utils.timeutils import utcnow

bp = Blueprint("shared", __name__, url_prefix="/api")


# ---------------------------------------------------------------- catalogue

@bp.get("/products")
def products():
    return ok([catalog.public_product(p) for p in catalog.list_products()])


@bp.get("/areas")
def areas():
    return ok([area_svc.public_area(a) for a in area_svc.list_areas(only_active=True)])


@bp.get("/settings")
def settings():
    return ok(public_settings())


# ------------------------------------------------------------------ reports

def _respond(result, name):
    if request.args.get("format") == "csv":
        body = report_svc.to_csv(result)
        fname = f"{name}_{result['filters']['start_date']}_{result['filters']['end_date']}.csv"
        return Response("\ufeff" + body, mimetype="text/csv; charset=utf-8",
                        headers={"Content-Disposition": f'attachment; filename="{fname}"'})
    return ok(result)


@bp.get("/reports")
@roles_required("admin")
def list_reports():
    return ok([{"key": k, "title": v} for k, v in report_svc.REPORT_TITLES.items()])


@bp.get("/reports/admin/<name>")
@roles_required("admin")
def admin_report(name):
    return _respond(report_svc.run_admin_report(name, request.args), name)


@bp.get("/reports/employee/my-deliveries")
@roles_required("employee")
def employee_report():
    return _respond(report_svc.run_employee_report(_employee(), request.args), "my_deliveries")


@bp.get("/reports/customer/my-orders")
@roles_required("customer")
def customer_report():
    customer = db().customers.find_one({"_id": g.user["customer_id"]})
    return _respond(report_svc.run_customer_report(customer, request.args), "my_orders")


# ------------------------------------------------------------ notifications

def _employee():
    emp = db().employees.find_one({"user_id": g.user["_id"]})
    if not emp:
        raise ApiError("FORBIDDEN", "Employee profile not found", 403)
    return emp


def _scope():
    if g.user["role"] == "admin":
        return {"recipient_role": "admin"}
    return {"recipient_role": "employee", "recipient_id": _employee()["_id"]}


@bp.get("/notifications")
@roles_required("admin", "employee")
def notifications():
    q = _scope()
    if request.args.get("unread") == "1":
        q["read"] = False
    items, meta = paginate(db().notifications, q, [("created_at", -1)], default_per_page=30)
    meta["unread"] = db().notifications.count_documents({**_scope(), "read": False})
    return ok(items, meta=meta)


@bp.get("/notifications/unread-count")
@roles_required("admin", "employee")
def unread_count():
    return ok({"unread": db().notifications.count_documents({**_scope(), "read": False})})


@bp.post("/notifications/read-all")
@roles_required("admin", "employee")
def read_all():
    res = db().notifications.update_many({**_scope(), "read": False}, {"$set": {"read": True, "read_at": utcnow()}})
    return ok({"updated": res.modified_count})


@bp.post("/notifications/<notification_id>/read")
@roles_required("admin", "employee")
def read_one(notification_id):
    res = db().notifications.update_one({**_scope(), "_id": oid(notification_id, "Notification")},
                                        {"$set": {"read": True, "read_at": utcnow()}})
    if res.matched_count == 0:
        raise not_found("Notification")
    return ok({"read": True})
