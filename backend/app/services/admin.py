"""Administrator oriented queries: delivery queue, dashboard, employees, customers."""
from datetime import timedelta

from flask import request

from ..db import db
from ..utils.http import ApiError, not_found, oid, regex_contains
from ..utils.money import money
from ..utils.timeutils import day_bounds_utc, parse_date, today_local, utcnow
from . import payments as payment_svc
from .auth import hash_password, revoke_all_refresh_tokens
from .core import audit, get_settings

UNSETTLED = payment_svc.UNSETTLED


# --------------------------------------------------------- delivery queue

def delivery_query(args=None, default_today=True):
    """Build a deliveries query from request args (all filters optional)."""
    a = args if args is not None else request.args
    settings = get_settings()
    q = {}
    if a.get("date_from") or a.get("date_to"):
        rng = {}
        if a.get("date_from"):
            rng["$gte"] = parse_date(a["date_from"]).isoformat()
        if a.get("date_to"):
            rng["$lte"] = parse_date(a["date_to"]).isoformat()
        q["delivery_date"] = rng
    elif a.get("date"):
        q["delivery_date"] = parse_date(a["date"]).isoformat()
    elif default_today and a.get("all") != "1":
        q["delivery_date"] = today_local(settings["timezone"]).isoformat()
    if a.get("customer"):
        q["customer.name"] = regex_contains(a["customer"])
    if a.get("mobile"):
        q["customer.mobile"] = regex_contains(a["mobile"])
    if a.get("employee_id"):
        q["employee_id"] = oid(a["employee_id"], "Employee")
    if a.get("colony"):
        q["address.colony"] = regex_contains(a["colony"])
    if a.get("product_id"):
        q["items.product_id"] = oid(a["product_id"], "Product")
    if a.get("assigned") == "yes":
        q["employee_id"] = {"$ne": None}
    elif a.get("assigned") == "no":
        q["employee_id"] = None
    if a.get("status"):
        q["delivery_status"] = {"$in": a["status"].split(",")} if "," in a["status"] else a["status"]
    elif a.get("include_cancelled") != "1":
        q["delivery_status"] = {"$ne": "CANCELLED"}
    if a.get("type") in ("ONE_TIME", "SUBSCRIPTION"):
        q["type"] = a["type"]
    if a.get("payment_status") == "UNPAID":  # money not received yet
        q["payment_status"] = {"$in": UNSETTLED}
    elif a.get("payment_status"):
        q["payment_status"] = a["payment_status"]
    if a.get("subscription_id"):
        q["subscription_id"] = oid(a["subscription_id"], "Subscription")
    if a.get("q"):
        pat = regex_contains(a["q"])
        q["$or"] = [{"display_ref": pat}, {"customer.name": pat}, {"customer.mobile": pat}]
    return q


def summarize_deliveries(docs):
    """Per-quality quantities, per-employee workload and totals for a list of deliveries."""
    by_product, by_employee = {}, {}
    cans = 0
    value = 0.0
    for d in docs:
        cans += d["total_cans"]
        value += d["total_amount"]
        for i in d["items"]:
            key = str(i["product_id"])
            row = by_product.setdefault(key, {"product_id": i["product_id"], "name": i["name"],
                                              "display_order": i.get("display_order", 0), "quantity": 0})
            row["quantity"] += i["quantity"]
        ekey = str(d["employee_id"]) if d.get("employee_id") else "unassigned"
        e = by_employee.setdefault(ekey, {"employee_id": d.get("employee_id"),
                                          "employee_name": d.get("employee_name") or "Unassigned",
                                          "deliveries": 0, "cans": 0, "completed": 0})
        e["deliveries"] += 1
        e["cans"] += d["total_cans"]
        e["completed"] += 1 if d["delivery_status"] == "DELIVERED" else 0
    return {
        "total_deliveries": len(docs),
        "total_cans": cans,
        "total_value": money(value),
        "by_product": sorted(by_product.values(), key=lambda r: r["display_order"]),
        "by_employee": sorted(by_employee.values(), key=lambda r: r["employee_name"]),
    }


# --------------------------------------------------------------- dashboard

def dashboard():
    settings = get_settings()
    tz = settings["timezone"]
    today = today_local(tz)
    today_s = today.isoformat()
    deliveries = list(db().deliveries.find({"delivery_date": today_s, "delivery_status": {"$ne": "CANCELLED"}}))
    summary = summarize_deliveries(deliveries)
    unassigned = [d for d in deliveries if d.get("employee_id") is None and d["delivery_status"] in ("PENDING", "REJECTED")]
    assigned = [d for d in deliveries if d["delivery_status"] in ("ASSIGNED", "ACCEPTED")]
    completed = [d for d in deliveries if d["delivery_status"] == "DELIVERED"]
    start, end = day_bounds_utc(today, tz)
    revenue = sum(p.get("verified_amount", 0) for p in db().payments.find(
        {"status": "VERIFIED", "verified_at": {"$gte": start, "$lt": end}}))
    outstanding_docs = db().deliveries.find({"delivery_status": "DELIVERED", "payment_status": {"$in": UNSETTLED}})
    outstanding = sum(d["total_amount"] for d in outstanding_docs)
    cancel_requests = (
        db().orders.count_documents({"cancellation.status": "REQUESTED"})
        + db().subscriptions.count_documents({"cancellation.status": "REQUESTED"})
        + db().deliveries.count_documents({"cancellation.status": "REQUESTED", "type": "SUBSCRIPTION"})
    )
    status = db().settings.find_one({"_id": "scheduler_status"}) or {}
    return {
        "date": today_s,
        "deliveries_today": len(deliveries),
        "unassigned_today": len(unassigned),
        "assigned_today": len(assigned),
        "completed_today": len(completed),
        "total_cans_today": summary["total_cans"],
        "by_product": summary["by_product"],
        "pending_order_approvals": db().orders.count_documents({"status": "PENDING_APPROVAL"}),
        "pending_subscription_approvals": db().subscriptions.count_documents({"status": "PENDING_APPROVAL"}),
        "pending_payment_verifications": db().payments.count_documents({"status": "SUBMITTED"}),
        "active_subscriptions": db().subscriptions.count_documents({"status": "ACTIVE"}),
        "daily_revenue": money(revenue),
        "outstanding_payments": money(outstanding),
        "rejected_awaiting_reassignment": db().deliveries.count_documents({"delivery_status": "REJECTED"}),
        "cancellation_requests": cancel_requests,
        "scheduler": {"last_run_at": status.get("last_run_at"), "last_summary": status.get("last_summary")},
    }


# --------------------------------------------------------------- employees

# Never part of the staff list used to give deliveries: only Employee Management (HR) endpoints show these.
PRIVATE_EMPLOYEE_FIELDS = ("monthly_salary", "photo_file_id")


def employee_view(emp):
    emp = {k: v for k, v in emp.items() if k not in PRIVATE_EMPLOYEE_FIELDS}
    open_n = db().deliveries.count_documents({"employee_id": emp["_id"], "delivery_status": {"$in": ["ASSIGNED", "ACCEPTED"]}})
    # Everyone sees the shared contact number; the person's own mobile is only for the admin.
    contact = emp.get("contact_number") or get_settings().get("contact_number")
    from .attendance import days_with_us

    return {**emp, "open_assignments": open_n, "contact_number": contact, "days_with_us": days_with_us(emp)}


def employee_brief(emp):
    """Who somebody is and what they drive: all a delivery screen or a filter needs."""
    return {k: emp.get(k) for k in ("_id", "full_name", "employee_code", "vehicle", "capacity", "duty_start", "duty_end", "active", "employment_status")}


def create_employee(data, admin):
    from .auth import code_variants

    code = data.employee_code  # already small letters, no spaces
    if db().employees.find_one({"employee_code": {"$in": code_variants(code)}}):
        raise ApiError("DUPLICATE", "That login ID is already used", 409)
    if db().users.find_one({"username": code}):
        raise ApiError("DUPLICATE", "That login ID is already used", 409)
    if data.mobile:
        _check_staff_mobile(data.mobile)
    now = utcnow()
    user_doc = {"role": "employee", "name": data.full_name, "employee_code": code, "email": None,
                "password_hash": hash_password(data.password), "active": data.employment_status != "INACTIVE",
                "created_at": now}
    if data.mobile:
        user_doc["mobile"] = data.mobile
    user_id = db().users.insert_one(user_doc).inserted_id
    emp_doc = {"user_id": user_id, "full_name": data.full_name, "mobile": data.mobile, "employee_code": code,
               "contact_number": data.contact_number, "duty_start": data.duty_start, "duty_end": data.duty_end,
               "vehicle": data.vehicle, "capacity": data.capacity,
               "address": data.address, "joining_date": data.joining_date.isoformat() if data.joining_date else None,
               "leaving_date": data.leaving_date.isoformat() if data.leaving_date else None,
               "monthly_salary": money(data.monthly_salary) if data.monthly_salary is not None else None,
               "employment_status": data.employment_status, "active": data.employment_status != "INACTIVE",
               "created_at": now}
    emp_id = db().employees.insert_one(emp_doc).inserted_id
    audit(admin, "EMPLOYEE_CREATED", "employee", emp_id, {"code": code})
    return employee_view(db().employees.find_one({"_id": emp_id}))


def _check_staff_mobile(mobile, exclude_user=None):
    q = {"role": {"$in": ["admin", "employee"]}, "mobile": mobile}
    if exclude_user:
        q["_id"] = {"$ne": exclude_user}
    if db().users.find_one(q):
        raise ApiError("DUPLICATE", "A staff account with this mobile number already exists", 409)


def update_employee(emp_id, data, admin):
    emp = db().employees.find_one({"_id": oid(emp_id, "Employee")})
    if not emp:
        raise not_found("Employee")
    changes = {k: v for k, v in data.model_dump(exclude_unset=True).items()
               if v is not None or k not in ("full_name", "employment_status")}
    if not changes:
        raise ApiError("NO_CHANGES", "Nothing to update", 400)
    if "mobile" in changes and changes["mobile"]:
        _check_staff_mobile(changes["mobile"], emp["user_id"])
    for key in ("joining_date", "leaving_date"):
        if key in changes and changes[key]:
            changes[key] = changes[key].isoformat()
    if changes.get("monthly_salary") is not None:
        changes["monthly_salary"] = money(changes["monthly_salary"])
    start, left = changes.get("joining_date", emp.get("joining_date")), changes.get("leaving_date", emp.get("leaving_date"))
    if start and left and left < start:
        raise ApiError("VALIDATION_ERROR", "The last working day cannot be before the joining date", 422)
    db().employees.update_one({"_id": emp["_id"]}, {"$set": changes})
    user_changes, user_unset = {}, {}
    if "full_name" in changes:
        user_changes["name"] = changes["full_name"]
    if "mobile" in changes:
        if changes["mobile"]:
            user_changes["mobile"] = changes["mobile"]
        else:
            user_unset["mobile"] = ""
    if user_changes or user_unset:
        op = {}
        if user_changes:
            op["$set"] = user_changes
        if user_unset:
            op["$unset"] = user_unset
        db().users.update_one({"_id": emp["user_id"]}, op)
    if "employment_status" in changes:
        set_employee_active(emp["_id"], changes["employment_status"] != "INACTIVE", admin, sync_status=False)
    audit(admin, "EMPLOYEE_UPDATED", "employee", emp["_id"], {"fields": list(changes)})
    if "monthly_salary" in changes and changes["monthly_salary"] != emp.get("monthly_salary"):
        audit(admin, "SALARY_CHANGED", "employee", emp["_id"], {"from": emp.get("monthly_salary"), "to": changes["monthly_salary"]})
    return employee_view(db().employees.find_one({"_id": emp["_id"]}))


def set_employee_active(emp_id, active, admin, sync_status=True):
    emp = db().employees.find_one({"_id": oid(emp_id, "Employee")})
    if not emp:
        raise not_found("Employee")
    updates = {"active": active}
    if sync_status:
        updates["employment_status"] = "ACTIVE" if active else "INACTIVE"
    db().employees.update_one({"_id": emp["_id"]}, {"$set": updates})
    db().users.update_one({"_id": emp["user_id"]}, {"$set": {"active": active}})
    released = []
    if not active:
        revoke_all_refresh_tokens(emp["user_id"])
        from .deliveries import release_employee_deliveries

        released = release_employee_deliveries(emp)
    audit(admin, "EMPLOYEE_ACTIVATED" if active else "EMPLOYEE_DEACTIVATED", "employee", emp["_id"],
          {"deliveries_released": released} if released else None)
    return employee_view(db().employees.find_one({"_id": emp["_id"]}))


def reset_employee_password(emp_id, new_password, admin):
    emp = db().employees.find_one({"_id": oid(emp_id, "Employee")})
    if not emp:
        raise not_found("Employee")
    db().users.update_one({"_id": emp["user_id"]}, {"$set": {"password_hash": hash_password(new_password)}})
    revoke_all_refresh_tokens(emp["user_id"])
    audit(admin, "EMPLOYEE_PASSWORD_RESET", "employee", emp["_id"])


def employee_detail(emp_id):
    emp = db().employees.find_one({"_id": oid(emp_id, "Employee")})
    if not emp:
        raise not_found("Employee")
    today = today_local(get_settings()["timezone"]).isoformat()
    open_docs = list(db().deliveries.find({"employee_id": emp["_id"], "delivery_status": {"$in": ["ASSIGNED", "ACCEPTED"]}}))
    completed = list(db().deliveries.find({"employee_id": emp["_id"], "delivery_status": "DELIVERED"}))
    rejections = list(db().assignments.find({"employee_id": emp["_id"], "status": "REJECTED"}).sort("rejected_at", -1).limit(50))
    return {
        "employee": employee_view(emp),
        "workload_today": summarize_deliveries([d for d in open_docs if d["delivery_date"] == today]),
        "open_assignments": len(open_docs),
        "completed": summarize_deliveries(completed),
        "open_deliveries": sorted(open_docs, key=lambda d: (d["delivery_date"], d["delivery_time"])),
        "recent_completed": sorted(completed, key=lambda d: d.get("delivered_at") or utcnow(), reverse=True)[:20],
        "rejections": rejections,
    }


# --------------------------------------------------------------- customers

def outstanding_for(customer=None, mobile=None):
    q = {"delivery_status": "DELIVERED", "payment_status": {"$in": UNSETTLED}}
    ors = []
    if customer:
        ors.append({"customer_id": customer["_id"]})
        ors.append({"customer.mobile": customer["mobile"]})
    if mobile:
        ors.append({"customer.mobile": mobile})
    q["$or"] = ors
    docs = list(db().deliveries.find(q).sort("delivery_date", 1))
    return money(sum(d["total_amount"] for d in docs)), docs


def customer_detail(customer_id=None, mobile=None):
    customer = None
    if customer_id:
        customer = db().customers.find_one({"_id": oid(customer_id, "Customer")})
        if not customer:
            raise not_found("Customer")
        mobile = customer["mobile"]
        order_q = {"$or": [{"customer_id": customer["_id"]}, {"customer.mobile": mobile}]}
    else:
        order_q = {"customer.mobile": mobile}
    orders = list(db().orders.find(order_q).sort("created_at", -1).limit(100))
    subs = list(db().subscriptions.find({"customer_id": customer["_id"]} if customer else {"customer.mobile": mobile}).sort("created_at", -1))
    pay_q = {"customer.mobile": mobile}
    payments = list(db().payments.find(pay_q).sort("created_at", -1).limit(100))
    outstanding, unpaid = outstanding_for(customer, mobile)
    return {
        "customer": customer,
        "mobile": mobile,
        "name": customer["name"] if customer else (orders[0]["customer"]["name"] if orders else mobile),
        "orders": [{k: o.get(k) for k in ("_id", "order_ref", "status", "payment_status", "delivery_status",
                                          "total_amount", "total_cans", "delivery_date", "created_at")} for o in orders],
        "subscriptions": subs,
        "payments": payments,
        "outstanding_amount": outstanding,
        "outstanding_deliveries": [{k: d.get(k) for k in ("_id", "display_ref", "delivery_date", "total_amount",
                                                          "payment_status")} for d in unpaid],
    }


def set_customer_active(customer_id, active, admin):
    c = db().customers.find_one({"_id": oid(customer_id, "Customer")})
    if not c:
        raise not_found("Customer")
    db().customers.update_one({"_id": c["_id"]}, {"$set": {"active": active}})
    db().users.update_one({"_id": c.get("user_id")}, {"$set": {"active": active}})
    if not active and c.get("user_id"):
        revoke_all_refresh_tokens(c["user_id"])
    audit(admin, "CUSTOMER_ACTIVATED" if active else "CUSTOMER_DEACTIVATED", "customer", c["_id"])
    return db().customers.find_one({"_id": c["_id"]})
