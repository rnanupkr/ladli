"""/api/admin/* - Employee Management: attendance, leave, holidays, salary and the private staff card.

Everything here is administrator only.  Salary and attendance never appear in a delivery or assignment response.
"""
import os

from flask import Blueprint, Response, g, request

from ..db import db
from ..middleware.auth import _load_user
from ..services import attendance as att, catalog, payroll
from ..services import reports as report_svc
from ..services.core import audit
from ..utils.http import ApiError, not_found, ok, oid, parse_body
from ..validators.schemas import (AttendanceDayIn, HolidayIn, HrSettingsIn, LeaveCancelIn, LeaveIn, SalaryPayIn, SalaryVoidIn)

bp = Blueprint("admin_hr", __name__, url_prefix="/api/admin")


@bp.before_request
def _guard():
    if request.method != "OPTIONS":
        user = _load_user()
        if user["role"] != "admin":
            raise ApiError("FORBIDDEN", "Administrator access only", 403)


def _csv(result, name):
    body = report_svc.to_csv(result)
    fname = f"{name}_{result['filters']['start_date']}_{result['filters']['end_date']}.csv"
    return Response("\ufeff" + body, mimetype="text/csv; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="{fname}"'})


def _month():
    return request.args.get("month") or att.month_key(att.today())


# --------------------------------------------------------------- attendance

@bp.get("/attendance/day")
def attendance_day():
    return ok(att.day_sheet(request.args.get("date") or att.today().isoformat()))


@bp.post("/attendance/day")
def save_attendance_day():
    data = parse_body(AttendanceDayIn)
    return ok(att.save_day(data.day, data.entries, data.confirm_past_1, data.confirm_past_2, g.user))


@bp.get("/attendance/employee")
def attendance_employee():
    if not request.args.get("employee_id"):
        raise ApiError("VALIDATION_ERROR", "Choose a person", 422)
    month = request.args.get("month") or (request.args.get("date") or "")[:7] or att.month_key(att.today())
    return ok(att.employee_month(request.args["employee_id"], month, request.args.get("date")))


@bp.get("/attendance/sheet")
def attendance_sheet():
    result = att.month_sheet(_month())
    return _csv(result, "attendance") if request.args.get("format") == "csv" else ok(result)


# -------------------------------------------------------------------- leave

@bp.get("/leaves")
def list_leaves():
    scope = request.args.get("scope", "all")
    if scope not in ("all", "upcoming", "current", "past"):
        scope = "all"
    return ok(att.list_leaves(scope, request.args.get("employee_id") or None, request.args.get("month") or None))


@bp.post("/leaves")
def add_leave():
    data = parse_body(LeaveIn)
    return ok(att.add_leave(data, g.user), 201)


@bp.post("/leaves/<leave_id>/cancel")
def cancel_leave(leave_id):
    data = parse_body(LeaveCancelIn)
    return ok(att.cancel_leave(leave_id, data.confirm_past_1, data.confirm_past_2, g.user))


# -------------------------------------------------- holidays and HR settings

@bp.get("/hr/settings")
def hr_settings():
    return ok({**att.hr_settings(), "holidays": att.list_holidays(request.args.get("year"))})


@bp.put("/hr/settings")
def update_hr_settings():
    data = parse_body(HrSettingsIn)
    return ok(att.update_hr_settings(data, g.user))


@bp.post("/holidays")
def add_holiday():
    data = parse_body(HolidayIn)
    return ok(att.add_holiday(data.holiday_date, data.name, g.user), 201)


@bp.delete("/holidays/<holiday_id>")
def delete_holiday(holiday_id):
    return ok(att.delete_holiday(holiday_id, g.user))


# ------------------------------------------------------------------- salary

@bp.get("/salary")
def salary():
    month = _month()
    if request.args.get("format") == "csv":
        return _csv(payroll.salary_report(month), "salary")
    return ok(payroll.salary_sheet(month))


@bp.get("/salary/due")
def salary_due():
    return ok(payroll.due_overview())


@bp.post("/salary/pay")
def pay_salary():
    data = parse_body(SalaryPayIn)
    return ok(payroll.pay_salary(data, g.user), 201)


@bp.post("/salary/payments/<payment_id>/remove")
def remove_payment(payment_id):
    data = parse_body(SalaryVoidIn)
    return ok(payroll.void_payment(payment_id, data.reason, data.confirm_past_1, data.confirm_past_2, g.user))


# --------------------------------------------------------- the private card

@bp.get("/hr/employees/<emp_id>")
def hr_profile(emp_id):
    return ok(payroll.profile(emp_id))


@bp.post("/employees/<emp_id>/photo")
def upload_photo(emp_id):
    emp = db().employees.find_one({"_id": oid(emp_id, "Employee")})
    if not emp:
        raise not_found("Employee")
    stored = catalog.save_image(request.files.get("file"), "employee_photo", owner=str(g.user["_id"]))
    old = emp.get("photo_file_id")
    db().employees.update_one({"_id": emp["_id"]}, {"$set": {"photo_file_id": stored["_id"]}})
    if old:  # keep one photo per person
        prev = db().uploaded_files.find_one({"_id": old, "purpose": "employee_photo"})
        if prev:
            db().uploaded_files.delete_one({"_id": prev["_id"]})
            try:
                os.remove(prev["path"])
            except OSError:
                pass
    audit(g.user, "EMPLOYEE_PHOTO_CHANGED", "employee", emp["_id"])
    return ok({"photo_file_id": stored["_id"]}, 201)
