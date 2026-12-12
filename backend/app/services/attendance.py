"""Staff attendance, leave and holidays.  Administrator only.

Rules in one place:
* Every day is a working day unless it is a holiday (named, added by the admin) or a weekly off day (set in HR settings).
  Holidays and weekly offs are paid and are never counted as absence.
* Each employee has at most one attendance record per date: PRESENT, HALF_DAY or ABSENT, with the arrival time when it was written down.
* Only today can be marked or changed freely.  Writing a past date needs two explicit confirmations, and is audited.
* Leave is always unpaid.  It records who, which days and why.  A leave day without an attendance record counts as absent.
* A past working day nobody marked is "UNMARKED".  It is paid as a full day (and shown as a warning), so a forgotten click never cuts salary.
"""
import calendar
from datetime import date, timedelta

from ..db import db
from ..utils.http import ApiError, not_found, oid
from ..utils.timeutils import parse_date, today_local, utcnow
from .core import audit, get_settings

STATUSES = ("PRESENT", "HALF_DAY", "ABSENT")
WORKING, HOLIDAY, WEEKLY_OFF = "WORKING", "HOLIDAY", "WEEKLY_OFF"
HR_ID = "hr"
MAX_LEAVE_DAYS = 62
WEEKDAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")


# ------------------------------------------------------------------ helpers

def today():
    return today_local(get_settings()["timezone"])


def to_date(value, what="Date"):
    try:
        return parse_date(value)
    except (ValueError, TypeError):
        raise ApiError("VALIDATION_ERROR", f"{what} must look like 2026-12-31", 422)


def month_range(month_s):
    try:
        y, m = (int(p) for p in str(month_s).split("-"))
        start = date(y, m, 1)
    except (ValueError, TypeError):
        raise ApiError("VALIDATION_ERROR", "Month must look like 2026-12", 422)
    return start, date(y, m, calendar.monthrange(y, m)[1])


def month_key(d):
    return d.strftime("%Y-%m")


def daterange(start, end):
    d = start
    while d <= end:
        yield d
        d += timedelta(days=1)


def _mins(t):
    h, m = str(t).split(":")[:2]
    return int(h) * 60 + int(m)


def late_minutes(emp, arrival):
    """How many minutes after the duty start the person came (None when it cannot be known)."""
    if not arrival or not emp.get("duty_start"):
        return None
    return max(0, _mins(arrival) - _mins(emp["duty_start"]))


def employed_on(emp, d):
    j, left = emp.get("joining_date"), emp.get("leaving_date")
    iso = d.isoformat()
    return not (j and iso < j) and not (left and iso > left)


def still_here(emp):
    """Currently on the staff list (an INACTIVE person stays listed only when a last working day was written)."""
    return emp.get("employment_status") != "INACTIVE" or bool(emp.get("leaving_date"))


def staff_start(emp):
    """First day the person counts: the joining date, else the day the record was created."""
    j = emp.get("joining_date")
    if j:
        return parse_date(j)
    created = emp.get("created_at")
    return created.date() if created else None


def days_with_us(emp, on=None):
    start = staff_start(emp)
    if not start:
        return None
    end = on or today()
    if emp.get("leaving_date"):
        end = min(end, parse_date(emp["leaving_date"]))
    return max(0, (end - start).days + 1)


# ----------------------------------------------------------- HR settings

def hr_settings():
    """Weekly off days (0 = Monday ... 6 = Sunday), grace minutes and the first month salary is tracked from."""
    db().settings.update_one({"_id": HR_ID}, {"$setOnInsert": {"weekly_off_days": [], "grace_minutes": 60,
                                                              "salary_start_month": month_key(today())}}, upsert=True)
    doc = db().settings.find_one({"_id": HR_ID})
    return {"weekly_off_days": sorted(doc.get("weekly_off_days") or []), "grace_minutes": doc.get("grace_minutes", 60),
            "salary_start_month": doc.get("salary_start_month") or month_key(today())}


def update_hr_settings(data, admin):
    before = hr_settings()
    changes = data.model_dump(exclude_unset=True)
    changes = {k: v for k, v in changes.items() if v is not None}
    if not changes:
        raise ApiError("NO_CHANGES", "Nothing to update", 400)
    if "weekly_off_days" in changes:
        changes["weekly_off_days"] = sorted(set(changes["weekly_off_days"]))
    if "salary_start_month" in changes:
        month_range(changes["salary_start_month"])
    changes["updated_at"] = utcnow()
    db().settings.update_one({"_id": HR_ID}, {"$set": changes})
    audit(admin, "HR_SETTINGS_UPDATED", "settings", HR_ID,
          {"changed": {k: {"from": before.get(k), "to": v} for k, v in changes.items() if k != "updated_at" and before.get(k) != v}})
    return hr_settings()


class Calendar:
    """Which days of a range are working days."""

    def __init__(self, start, end):
        self.off = set(hr_settings()["weekly_off_days"])
        self.holidays = {h["date"]: h["name"] for h in db().holidays.find({"date": {"$gte": start.isoformat(), "$lte": end.isoformat()}})}

    def kind(self, d):
        if d.isoformat() in self.holidays:
            return HOLIDAY, self.holidays[d.isoformat()]
        if d.weekday() in self.off:
            return WEEKLY_OFF, None
        return WORKING, None

    def working_days(self, start, end):
        return sum(1 for d in daterange(start, end) if self.kind(d)[0] == WORKING)


# --------------------------------------------------------------- holidays

def list_holidays(year=None):
    q = {}
    if year:
        q["date"] = {"$gte": f"{int(year)}-01-01", "$lte": f"{int(year)}-12-31"}
    return list(db().holidays.find(q).sort("date", 1))


def add_holiday(day, name, admin):
    iso = to_date(day).isoformat()
    if db().holidays.find_one({"date": iso}):
        raise ApiError("DUPLICATE", "This day is already marked as a holiday", 409)
    doc = {"date": iso, "name": name, "created_at": utcnow(), "created_by": admin["_id"]}
    doc["_id"] = db().holidays.insert_one(doc).inserted_id
    audit(admin, "HOLIDAY_ADDED", "holiday", doc["_id"], {"date": iso, "name": name})
    return doc


def delete_holiday(holiday_id, admin):
    h = db().holidays.find_one({"_id": oid(holiday_id, "Holiday")})
    if not h:
        raise not_found("Holiday")
    db().holidays.delete_one({"_id": h["_id"]})
    audit(admin, "HOLIDAY_REMOVED", "holiday", h["_id"], {"date": h["date"], "name": h["name"]})
    return {"removed": True}


# ------------------------------------------------------------------ leave

def _leave_days(employee_ids, start, end):
    """{(employee_id, 'YYYY-MM-DD'): leave} for every active leave day inside [start, end]."""
    out = {}
    q = {"status": "ACTIVE", "from_date": {"$lte": end.isoformat()}, "to_date": {"$gte": start.isoformat()}}
    if employee_ids is not None:
        q["employee_id"] = {"$in": list(employee_ids)}
    for lv in db().leaves.find(q):
        a, b = max(parse_date(lv["from_date"]), start), min(parse_date(lv["to_date"]), end)
        for d in daterange(a, b):
            out[(lv["employee_id"], d.isoformat())] = lv
    return out


def _need_two_confirmations(confirm1, confirm2, what):
    if not (confirm1 and confirm2):
        raise ApiError("CONFIRM_REQUIRED", f"{what} needs two confirmations", 409, {"needs": 2})


def add_leave(data, admin):
    emp = db().employees.find_one({"_id": oid(data.employee_id, "Employee")})
    if not emp:
        raise not_found("Employee")
    start = data.from_date
    end = data.to_date or data.from_date
    if end < start:
        raise ApiError("VALIDATION_ERROR", "The last day cannot be before the first day", 422)
    if (end - start).days + 1 > MAX_LEAVE_DAYS:
        raise ApiError("VALIDATION_ERROR", f"A leave can be at most {MAX_LEAVE_DAYS} days", 422)
    if start < today():
        _need_two_confirmations(data.confirm_past_1, data.confirm_past_2, "Writing a leave for a past day")
    clash = db().leaves.find_one({"employee_id": emp["_id"], "status": "ACTIVE", "from_date": {"$lte": end.isoformat()},
                                  "to_date": {"$gte": start.isoformat()}})
    if clash:
        raise ApiError("DUPLICATE", "A leave is already written for some of these days", 409)
    now = utcnow()
    doc = {"employee_id": emp["_id"], "employee_name": emp["full_name"], "from_date": start.isoformat(), "to_date": end.isoformat(),
           "days": (end - start).days + 1, "reason": data.reason, "status": "ACTIVE", "created_by": admin["_id"], "created_at": now}
    doc["_id"] = db().leaves.insert_one(doc).inserted_id
    audit(admin, "LEAVE_ADDED", "employee", emp["_id"], {"from": doc["from_date"], "to": doc["to_date"], "reason": data.reason})
    return doc


def cancel_leave(leave_id, confirm1, confirm2, admin):
    lv = db().leaves.find_one({"_id": oid(leave_id, "Leave")})
    if not lv:
        raise not_found("Leave")
    if lv["status"] != "ACTIVE":
        raise ApiError("INVALID_STATE", "This leave is already cancelled", 409)
    if parse_date(lv["from_date"]) < today():
        _need_two_confirmations(confirm1, confirm2, "Cancelling a leave that already started")
    db().leaves.update_one({"_id": lv["_id"], "status": "ACTIVE"}, {"$set": {"status": "CANCELLED", "cancelled_at": utcnow(), "cancelled_by": admin["_id"]}})
    audit(admin, "LEAVE_CANCELLED", "employee", lv["employee_id"], {"from": lv["from_date"], "to": lv["to_date"]})
    return db().leaves.find_one({"_id": lv["_id"]})


def list_leaves(scope="all", employee_id=None, month=None):
    t = today().isoformat()
    q = {"status": "ACTIVE"}
    if employee_id:
        q["employee_id"] = oid(employee_id, "Employee")
    if scope == "upcoming":
        q["from_date"] = {"$gt": t}
    elif scope == "current":
        q["from_date"] = {"$lte": t}
        q["to_date"] = {"$gte": t}
    elif scope == "past":
        q["to_date"] = {"$lt": t}
    if month:
        a, b = month_range(month)
        q["from_date"] = {**(q.get("from_date") or {}), "$lte": b.isoformat()}
        q["to_date"] = {**(q.get("to_date") or {}), "$gte": a.isoformat()}
    docs = list(db().leaves.find(q).sort("from_date", 1 if scope == "upcoming" else -1))
    for lv in docs:
        lv["when"] = "UPCOMING" if lv["from_date"] > t else "PAST" if lv["to_date"] < t else "NOW"
    return docs


# ---------------------------------------------------------- day by day

def day_state(d, today_d, kind, holiday_name, rec, leave):
    """Everything the screens need to know about one person on one day."""
    if rec:
        state = rec["status"]
    elif kind != WORKING:
        state = "OFF"
    elif leave:
        state = "ABSENT"
    elif d < today_d:
        state = "UNMARKED"
    else:
        state = "NOT_YET"
    return {"date": d.isoformat(), "kind": kind, "holiday_name": holiday_name, "state": state, "marked": bool(rec),
            "arrival_time": rec.get("arrival_time") if rec else None,
            "late_minutes": rec.get("late_minutes") if rec else None,
            "note": rec.get("note") if rec else None, "edited_later": bool(rec and rec.get("edited_after_day")),
            "leave_reason": leave["reason"] if leave else None, "leave_id": leave["_id"] if leave else None}


def _records(employee_ids, start, end):
    out = {}
    for r in db().attendance.find({"employee_id": {"$in": list(employee_ids)}, "date": {"$gte": start.isoformat(), "$lte": end.isoformat()}}):
        out[(r["employee_id"], r["date"])] = r
    return out


def day_sheet(day):
    """All staff for one date: their saved record (if any), leave, and what to pre-select on the marking screen."""
    d = to_date(day)
    t = today()
    cal = Calendar(d, d)
    kind, holiday_name = cal.kind(d)
    emps = list(db().employees.find({}))
    recs = _records([e["_id"] for e in emps], d, d)
    emps = [e for e in emps if (employed_on(e, d) and still_here(e)) or (e["_id"], d.isoformat()) in recs]
    emps.sort(key=lambda e: e["full_name"].lower())
    leaves = _leave_days([e["_id"] for e in emps], d, d)
    rows, counts = [], {"PRESENT": 0, "HALF_DAY": 0, "ABSENT": 0, "UNMARKED": 0, "OFF": 0, "NOT_YET": 0}
    for e in emps:
        rec = recs.get((e["_id"], d.isoformat()))
        st = day_state(d, t, kind, holiday_name, rec, leaves.get((e["_id"], d.isoformat())))
        counts[st["state"]] += 1
        rows.append({**st, "employee_id": e["_id"], "name": e["full_name"], "code": e["employee_code"],
                     "duty_start": e.get("duty_start"), "duty_end": e.get("duty_end"), "photo_file_id": e.get("photo_file_id"),
                     "suggested": st["state"] if st["state"] in STATUSES else ("ABSENT" if st["leave_reason"] else "PRESENT")})
    return {"date": d.isoformat(), "kind": kind, "holiday_name": holiday_name, "is_today": d == t, "is_past": d < t,
            "can_mark": d <= t, "grace_minutes": hr_settings()["grace_minutes"], "rows": rows, "summary": {**counts, "total": len(rows)}}


def _paid_months(emp_ids, dates):
    months = {month_key(d) for d in dates}
    paid = db().salary_payments.find({"employee_id": {"$in": list(emp_ids)}, "month": {"$in": sorted(months)}})
    return [{"employee_id": p["employee_id"], "employee_name": p.get("employee_name"), "month": p["month"]} for p in paid]


def save_day(day, entries, confirm1, confirm2, admin):
    """Save the whole page at once.  A past date needs both confirmations."""
    d = to_date(day)
    t = today()
    if d > t:
        raise ApiError("FUTURE_DATE", "Attendance cannot be written for a day that has not come. Use Leave for coming days.", 422)
    past = d < t
    if past:
        _need_two_confirmations(confirm1, confirm2, "Changing past attendance")
    ids = [e.employee_id for e in entries]
    if len(set(ids)) != len(ids):
        raise ApiError("VALIDATION_ERROR", "A person is listed twice", 422)
    emps = {str(e["_id"]): e for e in db().employees.find({"_id": {"$in": [oid(i, "Employee") for i in ids]}})}
    if len(emps) != len(ids):
        raise ApiError("NOT_FOUND", "Employee not found", 404)
    existing = {r["employee_id"]: r for r in db().attendance.find({"date": d.isoformat(), "employee_id": {"$in": [e["_id"] for e in emps.values()]}})}
    saved, unchanged, changes, changed_ids = 0, 0, [], []
    now = utcnow()
    for ent in entries:
        emp = emps[ent.employee_id]
        old = existing.get(emp["_id"])
        if not old and not employed_on(emp, d):
            raise ApiError("VALIDATION_ERROR", f"{emp['full_name']} was not working on this day", 422)
        arrival = ent.arrival_time if ent.status != "ABSENT" else None
        note = ent.note or None
        if old and old["status"] == ent.status and old.get("arrival_time") == arrival and (old.get("note") or None) == note:
            unchanged += 1
            continue
        fields = {"status": ent.status, "arrival_time": arrival, "late_minutes": late_minutes(emp, arrival), "note": note,
                  "updated_at": now, "updated_by": admin["_id"]}
        if past:
            fields["edited_after_day"] = True
        db().attendance.update_one({"employee_id": emp["_id"], "date": d.isoformat()},
                                   {"$set": fields, "$setOnInsert": {"created_at": now, "marked_by": admin["_id"], "employee_name": emp["full_name"]}},
                                   upsert=True)
        saved += 1
        changed_ids.append(emp["_id"])
        changes.append({"employee": emp["full_name"], "from": old["status"] if old else None, "from_time": old.get("arrival_time") if old else None,
                        "to": ent.status, "to_time": arrival})
    if changes:
        audit(admin, "ATTENDANCE_PAST_CHANGED" if past else "ATTENDANCE_SAVED", "attendance", d.isoformat(), {"date": d.isoformat(), "changes": changes})
    paid = _paid_months(changed_ids, [d]) if changed_ids else []
    return {"date": d.isoformat(), "saved": saved, "unchanged": unchanged, "salary_already_paid": paid}


# ---------------------------------------------------------------- reports

def employee_month(employee_id, month_s, day=None):
    """One person, a whole month (and optionally one day in detail)."""
    emp = db().employees.find_one({"_id": oid(employee_id, "Employee")})
    if not emp:
        raise not_found("Employee")
    start, end = month_range(month_s)
    t = today()
    cal = Calendar(start, end)
    recs = _records([emp["_id"]], start, end)
    leaves = _leave_days([emp["_id"]], start, end)
    days = []
    summary = {"present": 0, "half_days": 0, "absent": 0, "leave_days": 0, "unmarked": 0, "off_days": 0, "working_days": 0}
    for d in daterange(start, end):
        kind, hname = cal.kind(d)
        if kind == WORKING:
            summary["working_days"] += 1
        if not employed_on(emp, d) and (emp["_id"], d.isoformat()) not in recs:
            days.append({"date": d.isoformat(), "kind": kind, "holiday_name": hname, "state": "NA", "marked": False, "arrival_time": None,
                         "late_minutes": None, "note": None, "edited_later": False, "leave_reason": None, "leave_id": None})
            continue
        st = day_state(d, t, kind, hname, recs.get((emp["_id"], d.isoformat())), leaves.get((emp["_id"], d.isoformat())))
        days.append(st)
        if kind != WORKING:
            summary["off_days"] += 1
            continue
        if st["state"] == "PRESENT":
            summary["present"] += 1
        elif st["state"] == "HALF_DAY":
            summary["half_days"] += 1
        elif st["state"] == "ABSENT":
            summary["absent"] += 1
            summary["leave_days"] += 1 if st["leave_reason"] else 0
        elif st["state"] == "UNMARKED":
            summary["unmarked"] += 1
    summary["days_worked"] = summary["present"] + summary["half_days"] * 0.5 + summary["unmarked"]
    out = {"employee": {"id": emp["_id"], "name": emp["full_name"], "code": emp["employee_code"], "duty_start": emp.get("duty_start"),
                        "duty_end": emp.get("duty_end"), "joining_date": emp.get("joining_date"), "days_with_us": days_with_us(emp)},
           "month": month_key(start), "summary": summary, "days": days,
           "leaves": [lv for lv in list_leaves("all", str(emp["_id"]), month_key(start))]}
    if day:
        dd = to_date(day).isoformat()
        out["day"] = next((x for x in days if x["date"] == dd), None)
    return out


CODES = {"PRESENT": "P", "HALF_DAY": "H", "ABSENT": "A", "UNMARKED": "?", "OFF": "off", "NOT_YET": "", "NA": ""}


def month_sheet(month_s):
    """Everybody x every day, in the same shape as the other reports so it can be a CSV."""
    start, end = month_range(month_s)
    t = today()
    cal = Calendar(start, end)
    emps = [e for e in db().employees.find({}) if employed_on(e, end) or employed_on(e, start)]
    recs = _records([e["_id"] for e in emps], start, end)
    emps = [e for e in emps if still_here(e) or any((e["_id"], d.isoformat()) in recs for d in daterange(start, end))]
    emps.sort(key=lambda e: e["full_name"].lower())
    leaves = _leave_days([e["_id"] for e in emps], start, end)
    cols = [{"key": "name", "label": "Name", "type": "text"}]
    cols += [{"key": f"d{d.day}", "label": str(d.day), "type": "text"} for d in daterange(start, end)]
    cols += [{"key": "present", "label": "Present", "type": "int"}, {"key": "half", "label": "Half days", "type": "int"},
             {"key": "absent", "label": "Absent", "type": "int"}, {"key": "worked", "label": "Days worked", "type": "text"}]
    rows = []
    for e in emps:
        row = {"name": e["full_name"]}
        p = h = a = u = 0
        for d in daterange(start, end):
            kind, hname = cal.kind(d)
            key = (e["_id"], d.isoformat())
            if not employed_on(e, d) and key not in recs:
                row[f"d{d.day}"] = ""
                continue
            st = day_state(d, t, kind, hname, recs.get(key), leaves.get(key))["state"]
            code = "L" if st == "ABSENT" and leaves.get(key) else CODES[st]
            row[f"d{d.day}"] = code
            if kind == WORKING:
                p += st == "PRESENT"
                h += st == "HALF_DAY"
                a += st == "ABSENT"
                u += st == "UNMARKED"
        row.update({"present": p, "half": h, "absent": a, "worked": f"{p + u + h * 0.5:g}"})
        rows.append(row)
    return {"title": "Attendance sheet", "columns": cols, "rows": rows, "totals": {},
            "filters": {"start_date": start.isoformat(), "end_date": end.isoformat()}}
