"""Monthly salary from attendance, and the record of what was paid.  Administrator only.

How the amount is worked out (one rule, no leave policy):
* working days of a month = days of the month minus holidays and weekly offs (those are paid).
* one day's pay = monthly salary / working days of the month.
* a full absent day cuts one day's pay, a half day cuts half.  Leave is just an absence with a reason: all leave is unpaid.
* someone who joined or left inside the month is paid only for the working days between those dates.
* a past working day nobody marked is paid as a normal day (and shown as a warning).

A month can be paid only once per person (unique index), only after the person's last day of that month has passed,
and the amount that was paid is stored with its attendance numbers, so later changes never rewrite what was paid.
"""
from datetime import timedelta
from decimal import Decimal

from pymongo.errors import DuplicateKeyError

from ..db import db
from ..utils.http import ApiError, not_found, oid, serialize
from ..utils.money import money, q2
from ..utils.timeutils import parse_date, utcnow
from . import attendance as att
from .core import audit

MODES = ("CASH", "UPI", "BANK", "OTHER")


def compute(emp, month_s, t=None, cal=None):
    """Attendance numbers and the salary for one person for one month."""
    start, end = att.month_range(month_s)
    t = t or att.today()
    cal = cal or att.Calendar(start, end)
    working = cal.working_days(start, end)
    joined = parse_date(emp["joining_date"]) if emp.get("joining_date") else None
    left = parse_date(emp["leaving_date"]) if emp.get("leaving_date") else None
    p_start = max(start, joined) if joined else start
    p_end = min(end, left) if left else end
    employed = p_start <= p_end
    present = half = absent = leave_days = unmarked = pending = period_working = 0
    if employed:
        recs = att._records([emp["_id"]], p_start, p_end)
        leaves = att._leave_days([emp["_id"]], p_start, p_end)
        for d in att.daterange(p_start, p_end):
            if cal.kind(d)[0] != att.WORKING:
                continue
            period_working += 1
            key = (emp["_id"], d.isoformat())
            rec = recs.get(key)
            status = rec["status"] if rec else "ABSENT" if key in leaves else "PRESENT"
            if not rec and key not in leaves:
                if d < t:
                    unmarked += 1
                else:
                    pending += 1
            if status == "ABSENT":
                absent += 1
                leave_days += 1 if key in leaves else 0
            elif status == "HALF_DAY":
                half += 1
            else:
                present += 1
    salary = emp.get("monthly_salary")
    deduct_days = Decimal(absent) + Decimal("0.5") * half
    per_day = base = deduction = payable = None
    if salary is not None and employed:
        s = Decimal(str(salary))
        if working:
            per_day = q2(s / working)
            base = q2(s * period_working / working)
            payable = max(Decimal(0), q2(s * (Decimal(period_working) - deduct_days) / working))
            deduction = base - payable
        else:  # a month with no working days at all: the salary is simply paid
            per_day, base, payable, deduction = Decimal(0), q2(s), q2(s), Decimal(0)
    return {
        "employee_id": emp["_id"], "name": emp["full_name"], "code": emp["employee_code"], "month": month_s,
        "monthly_salary": money(salary) if salary is not None else None,
        "employed": employed, "from_date": p_start.isoformat() if employed else None, "to_date": p_end.isoformat() if employed else None,
        "working_days_in_month": working, "working_days": period_working, "present": present, "half_days": half, "absent": absent,
        "leave_days": leave_days, "unmarked": unmarked, "pending_days": pending, "deduct_days": float(deduct_days),
        "days_worked": float(Decimal(period_working) - deduct_days) if employed else 0.0,
        "per_day": money(per_day) if per_day is not None else None, "base": money(base) if base is not None else None,
        "deduction": money(deduction) if deduction is not None else None, "payable": money(payable) if payable is not None else None,
        "complete": bool(employed and p_end < t),
    }


def _status(calc, payment):
    if payment:
        return "PAID"
    if not calc["employed"]:
        return "NOT_EMPLOYED"
    if calc["payable"] is None:
        return "NO_SALARY"
    if not calc["complete"]:
        return "NOT_READY"
    return "DUE" if calc["payable"] > 0 else "NOTHING"


def _payment_view(p):
    return {k: p.get(k) for k in ("_id", "month", "amount", "mode", "reference", "note", "paid_on", "paid_at", "employee_name")}


def salary_sheet(month_s):
    """Everyone for one month: what to pay, what is already paid and how."""
    start, end = att.month_range(month_s)
    t = att.today()
    cal = att.Calendar(start, end)
    pays = {p["employee_id"]: p for p in db().salary_payments.find({"month": month_s})}
    marked = {r["employee_id"] for r in db().attendance.find({"date": {"$gte": start.isoformat(), "$lte": end.isoformat()}}, {"employee_id": 1})}
    rows = []
    for e in db().employees.find({}):
        if (e.get("joining_date") and e["joining_date"] > end.isoformat()) or (e.get("leaving_date") and e["leaving_date"] < start.isoformat()):
            continue
        if not att.still_here(e) and e["_id"] not in pays and e["_id"] not in marked:
            continue
        calc = compute(e, month_s, t, cal)
        pay = pays.get(e["_id"])
        calc["status"] = _status(calc, pay)
        calc["payment"] = _payment_view(pay) if pay else None
        rows.append(calc)
    rows.sort(key=lambda r: r["name"].lower())
    totals = {
        "to_pay": money(sum(r["payable"] for r in rows if r["status"] == "DUE")),
        "paid": money(sum(r["payment"]["amount"] for r in rows if r["payment"])),
        "not_ready": money(sum(r["payable"] or 0 for r in rows if r["status"] == "NOT_READY")),
        "due_count": sum(1 for r in rows if r["status"] == "DUE"),
        "paid_count": sum(1 for r in rows if r["status"] == "PAID"),
    }
    return {"month": month_s, "month_complete": end < t, "working_days_in_month": cal.working_days(start, end), "rows": rows, "totals": totals}


def salary_report(month_s):
    """The salary sheet in the shape every report has, for CSV."""
    sheet = salary_sheet(month_s)
    cols = [("name", "Name", "text"), ("monthly_salary", "Monthly salary (INR)", "money"), ("working_days", "Working days", "int"),
            ("present", "Full days", "int"), ("half_days", "Half days", "int"), ("absent", "Absent days", "int"),
            ("leave_days", "Of which leave", "int"), ("deduction", "Deduction (INR)", "money"), ("payable", "To pay (INR)", "money"),
            ("status", "Status", "text"), ("mode", "Paid by", "text"), ("paid_on", "Paid on", "text"), ("reference", "Reference", "text")]
    rows = []
    for r in sheet["rows"]:
        p = r["payment"] or {}
        rows.append({**r, "mode": p.get("mode", ""), "paid_on": p.get("paid_on", ""), "reference": p.get("reference") or ""})
    start, end = att.month_range(month_s)
    return {"title": "Salary", "columns": [{"key": k, "label": lbl, "type": ty} for k, lbl, ty in cols], "rows": rows,
            "totals": {"deduction": money(sum(r["deduction"] or 0 for r in rows)), "payable": money(sum(r["payable"] or 0 for r in rows))},
            "filters": {"start_date": start.isoformat(), "end_date": end.isoformat()}}


def due_overview(max_months=12):
    """Every finished month, from the month salary tracking started, in which someone is still unpaid."""
    t = att.today()
    first = att.month_range(att.hr_settings()["salary_start_month"])[0]
    months, d = [], t.replace(day=1)
    while len(months) < max_months:
        d = (d - timedelta(days=1)).replace(day=1)  # step back one month
        if d < first:
            break
        months.append(att.month_key(d))
    out, total = [], 0.0
    for m in sorted(months):
        sheet = salary_sheet(m)
        due = [r for r in sheet["rows"] if r["status"] == "DUE"]
        if due:
            out.append({"month": m, "rows": due, "total": money(sum(r["payable"] for r in due))})
            total += sum(r["payable"] for r in due)
    return {"months": out, "total": money(total), "from_month": att.month_key(first)}


def pay_salary(data, admin):
    emp = db().employees.find_one({"_id": oid(data.employee_id, "Employee")})
    if not emp:
        raise not_found("Employee")
    existing = db().salary_payments.find_one({"employee_id": emp["_id"], "month": data.month})
    if existing:
        raise ApiError("ALREADY_PAID", "Salary for this month is already paid", 409, serialize(_payment_view(existing)))
    calc = compute(emp, data.month)
    if not calc["employed"]:
        raise ApiError("NOT_EMPLOYED", "This person was not working in that month", 422)
    if calc["payable"] is None:
        raise ApiError("NO_SALARY", "Write the monthly salary of this person first", 422)
    if not calc["complete"]:
        raise ApiError("MONTH_NOT_FINISHED", "Salary can be paid after the last day of the month", 409)
    if calc["payable"] <= 0:
        raise ApiError("NOTHING_TO_PAY", "There is nothing to pay for this month", 422)
    if abs(calc["payable"] - money(data.amount)) > 0.004:
        raise ApiError("AMOUNT_CHANGED", "The amount has changed. Please check the salary again.", 409, {"payable": calc["payable"]})
    now = utcnow()
    doc = {"employee_id": emp["_id"], "employee_name": emp["full_name"], "employee_code": emp["employee_code"], "month": data.month,
           "amount": calc["payable"], "mode": data.mode, "reference": data.reference or None, "note": data.note or None,
           "paid_on": att.today().isoformat(), "paid_at": now, "paid_by": admin["_id"],
           "snapshot": {k: calc[k] for k in ("monthly_salary", "working_days_in_month", "working_days", "present", "half_days", "absent",
                                             "leave_days", "unmarked", "per_day", "base", "deduction")}}
    try:
        doc["_id"] = db().salary_payments.insert_one(doc).inserted_id
    except DuplicateKeyError:
        raise ApiError("ALREADY_PAID", "Salary for this month is already paid", 409, serialize(_payment_view(db().salary_payments.find_one(
            {"employee_id": emp["_id"], "month": data.month}) or {})))
    audit(admin, "SALARY_PAID", "employee", emp["_id"], {"month": data.month, "amount": doc["amount"], "mode": data.mode})
    return _payment_view(doc)


def void_payment(payment_id, reason, confirm1, confirm2, admin):
    """For a payment written by mistake.  Two confirmations and a reason; the full record is kept in the change history."""
    p = db().salary_payments.find_one({"_id": oid(payment_id, "Payment")})
    if not p:
        raise not_found("Payment")
    if not (confirm1 and confirm2):
        raise ApiError("CONFIRM_REQUIRED", "Removing a salary payment needs two confirmations", 409, {"needs": 2})
    db().salary_payments.delete_one({"_id": p["_id"]})
    audit(admin, "SALARY_PAYMENT_REMOVED", "employee", p["employee_id"],
          {"month": p["month"], "amount": p["amount"], "mode": p["mode"], "paid_on": p["paid_on"], "reference": p.get("reference"), "reason": reason})
    return {"removed": True}


def payments_for(emp_id, limit=24):
    return [_payment_view(p) for p in db().salary_payments.find({"employee_id": emp_id}).sort("month", -1).limit(limit)]


def profile(emp_id):
    """The private HR card of one person: salary, hours, days with us, this month and past salary payments."""
    emp = db().employees.find_one({"_id": oid(emp_id, "Employee")})
    if not emp:
        raise not_found("Employee")
    t = att.today()
    month = att.month_key(t)
    start, end = (emp.get("duty_start"), emp.get("duty_end"))
    hours = None
    if start and end:
        mins = (att._mins(end) - att._mins(start)) % (24 * 60)
        hours = round(mins / 60, 2)
    keys = ("full_name", "employee_code", "monthly_salary", "duty_start", "duty_end", "vehicle", "capacity", "mobile", "contact_number",
            "address", "joining_date", "leaving_date", "employment_status", "active", "photo_file_id")
    return {"id": emp["_id"], **{k: emp.get(k) for k in keys}, "duty_hours": hours, "days_with_us": att.days_with_us(emp),
            "this_month": compute(emp, month, t), "payments": payments_for(emp["_id"])}
