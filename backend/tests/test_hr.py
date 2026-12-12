"""Employee Management: attendance, leave, holidays, salary, and keeping all of it away from delivery screens."""
from datetime import datetime
from decimal import Decimal

import pytest

from app.db import db
from app.utils import timeutils

from .conftest import EMP_PW, data

TODAY = "2026-12-12"           # a Saturday; "now" is 12:00 in Jaipur
NOW_UTC = datetime(2026, 12, 12, 6, 30)


@pytest.fixture(autouse=True)
def frozen_clock(app):
    timeutils.set_now(NOW_UTC)
    yield
    timeutils.clear_now()


def put_salary(admin, emp_id, salary=30000, **extra):
    r = admin.put(f"/api/admin/employees/{emp_id}", json={"monthly_salary": salary, "joining_date": "2026-01-01",
                                                          "duty_start": "09:00", "duty_end": "22:00", **extra})
    assert r.status_code == 200, r.get_json()


def entry(emp_id, status="PRESENT", **kw):
    return {"employee_id": emp_id, "status": status, **kw}


def mark(admin, day, entries, confirm=False):
    body = {"day": day, "entries": entries}
    if confirm:
        body.update({"confirm_past_1": True, "confirm_past_2": True})
    return admin.post("/api/admin/attendance/day", json=body)


def sheet(admin, month="2026-11"):
    return data(admin.get(f"/api/admin/salary?month={month}"))


def row(admin, emp_id, month="2026-11"):
    return next(r for r in sheet(admin, month)["rows"] if r["employee_id"] == emp_id)


# ------------------------------------------------------------ privacy

def test_salary_is_only_in_the_hr_card(admin, emp1, seed):
    e = seed["employees"][0]
    put_salary(admin, e, 12345)
    listing = admin.get("/api/admin/employees").get_json()["data"]
    assert all("monthly_salary" not in x and "photo_file_id" not in x for x in listing)
    assert "monthly_salary" not in admin.get(f"/api/admin/employees/{e}").get_json()["data"]["employee"]
    brief = admin.get("/api/admin/employees?brief=1").get_json()["data"]
    assert {"id", "full_name", "employee_code"} <= set(brief[0]) and "mobile" not in brief[0] and "monthly_salary" not in brief[0]
    assert data(admin.get(f"/api/admin/hr/employees/{e}"))["monthly_salary"] == 12345
    # the best-person list used when giving deliveries
    sug = data(admin.post("/api/admin/suggest-employees", json={"delivery_date": TODAY, "delivery_time": "10:00", "cans": 2}))
    assert "monthly_salary" not in str(sug)
    # delivery staff cannot open any of it
    for url in (f"/api/admin/hr/employees/{e}", "/api/admin/salary", "/api/admin/attendance/day", "/api/admin/leaves"):
        assert emp1.get(url).status_code == 403


def test_create_employee_with_salary_and_photo(admin, seed, app):
    r = admin.post("/api/admin/employees", json={"full_name": "Naya Ram", "employee_code": "naya", "password": "1234", "monthly_salary": 15000,
                                                 "duty_start": "09:00", "duty_end": "22:00", "joining_date": "2026-12-01"})
    assert r.status_code == 201 and "monthly_salary" not in r.get_json()["data"]
    emp_id = r.get_json()["data"]["id"]
    card = data(admin.get(f"/api/admin/hr/employees/{emp_id}"))
    assert card["monthly_salary"] == 15000 and card["days_with_us"] == 12 and card["duty_hours"] == 13
    from .conftest import png_bytes

    r = admin.client.post(f"/api/admin/employees/{emp_id}/photo", data={"file": (png_bytes(), "me.png")},
                          headers={"Authorization": f"Bearer {admin.token}"}, content_type="multipart/form-data")
    assert r.status_code == 201
    fid = r.get_json()["data"]["photo_file_id"]
    assert data(admin.get(f"/api/admin/hr/employees/{emp_id}"))["photo_file_id"] == fid
    assert admin.get(f"/api/admin/files/{fid}").status_code == 200
    assert admin.client.get(f"/api/public/files/{fid}").status_code == 404      # private: not on the public site


# --------------------------------------------------------- attendance

def test_mark_everyone_on_one_page_and_late_arrival(admin, seed):
    sh = data(admin.get(f"/api/admin/attendance/day?date={TODAY}"))
    assert sh["can_mark"] and sh["grace_minutes"] == 60 and len(sh["rows"]) == 3
    assert all(r["state"] == "NOT_YET" and r["suggested"] == "PRESENT" for r in sh["rows"])
    e0, e1, e2 = seed["employees"]
    put_salary(admin, e1)
    r = mark(admin, TODAY, [entry(e0), entry(e1, "HALF_DAY", arrival_time="11:30"), entry(e2, "ABSENT", arrival_time="10:00")])
    assert r.status_code == 200 and data(r)["saved"] == 3
    rows = {x["employee_id"]: x for x in data(admin.get(f"/api/admin/attendance/day?date={TODAY}"))["rows"]}
    assert rows[e1]["state"] == "HALF_DAY" and rows[e1]["arrival_time"] == "11:30" and rows[e1]["late_minutes"] == 150
    assert rows[e2]["state"] == "ABSENT" and rows[e2]["arrival_time"] is None          # a time means nothing for an absent person
    assert data(admin.get(f"/api/admin/attendance/day?date={TODAY}"))["summary"]["PRESENT"] == 1
    # saving the same page again changes nothing
    again = data(mark(admin, TODAY, [entry(e0), entry(e1, "HALF_DAY", arrival_time="11:30")]))
    assert again["saved"] == 0 and again["unchanged"] == 2


def test_today_can_be_changed_freely_but_past_needs_two_confirmations(admin, seed):
    e0 = seed["employees"][0]
    assert mark(admin, TODAY, [entry(e0)]).status_code == 200
    assert mark(admin, TODAY, [entry(e0, "ABSENT")]).status_code == 200            # today: no questions
    r = mark(admin, "2026-12-10", [entry(e0)])
    assert r.status_code == 409 and r.get_json()["error"]["code"] == "CONFIRM_REQUIRED"
    r = admin.post("/api/admin/attendance/day", json={"day": "2026-12-10", "entries": [entry(e0)], "confirm_past_1": True})
    assert r.status_code == 409                                                  # one confirmation is not enough
    assert db().attendance.count_documents({"date": "2026-12-10"}) == 0
    assert mark(admin, "2026-12-10", [entry(e0)], confirm=True).status_code == 200
    rec = db().attendance.find_one({"date": "2026-12-10"})
    assert rec["status"] == "PRESENT" and rec["edited_after_day"] is True
    # changing it again later is audited with the old and new value
    assert mark(admin, "2026-12-10", [entry(e0, "ABSENT")], confirm=True).status_code == 200
    log = list(db().audit_logs.find({"action": "ATTENDANCE_PAST_CHANGED"}).sort("_id", 1))[-1]
    assert log["details"]["changes"][0]["from"] == "PRESENT" and log["details"]["changes"][0]["to"] == "ABSENT"
    assert mark(admin, "2026-12-13", [entry(e0)], confirm=True).status_code == 422   # tomorrow does not exist yet


def test_attendance_validation(admin, seed):
    e0 = seed["employees"][0]
    assert mark(admin, TODAY, [entry(e0), entry(e0, "ABSENT")]).status_code == 422                       # listed twice
    assert mark(admin, TODAY, [entry(e0, "SICK")]).status_code == 422
    assert mark(admin, TODAY, [entry(e0, arrival_time="25:99")]).status_code == 422
    assert mark(admin, TODAY, [entry("0" * 24)]).status_code == 404
    put_salary(admin, e0, joining_date="2026-12-11")
    assert mark(admin, "2026-12-01", [entry(e0)], confirm=True).status_code == 422                       # not working yet


# -------------------------------------------------------------- leave

def test_leave_needs_a_reason_and_shows_up_everywhere(admin, seed):
    e0 = seed["employees"][0]
    body = {"employee_id": e0, "from_date": "2026-12-14", "to_date": "2026-12-15", "reason": "Sister's wedding"}
    assert admin.post("/api/admin/leaves", json={**body, "reason": ""}).status_code == 422
    r = admin.post("/api/admin/leaves", json=body)
    assert r.status_code == 201 and data(r)["days"] == 2
    assert admin.post("/api/admin/leaves", json={**body, "from_date": "2026-12-15", "to_date": "2026-12-16"}).status_code == 409   # overlaps
    up = data(admin.get("/api/admin/leaves?scope=upcoming"))
    assert [x["reason"] for x in up] == ["Sister's wedding"] and up[0]["employee_name"] == "Ramesh"
    assert data(admin.get("/api/admin/leaves?scope=current")) == []
    # on the day the person is pre-selected as absent and the reason is shown
    row_ = next(x for x in data(admin.get("/api/admin/attendance/day?date=2026-12-14"))["rows"] if x["employee_id"] == e0)
    assert row_["suggested"] == "ABSENT" and row_["leave_reason"] == "Sister's wedding"
    # a leave that has not started can be cancelled without questions
    assert admin.post(f"/api/admin/leaves/{data(r)['id']}/cancel", json={}).status_code == 200
    assert data(admin.get("/api/admin/leaves?scope=upcoming")) == []


def test_past_leave_and_cancelling_it_need_two_confirmations(admin, seed):
    e0 = seed["employees"][0]
    body = {"employee_id": e0, "from_date": "2026-12-08", "to_date": "2026-12-09", "reason": "Fever"}
    assert admin.post("/api/admin/leaves", json=body).status_code == 409
    r = admin.post("/api/admin/leaves", json={**body, "confirm_past_1": True, "confirm_past_2": True})
    assert r.status_code == 201
    assert [x["reason"] for x in data(admin.get("/api/admin/leaves?scope=past"))] == ["Fever"]
    lid = data(r)["id"]
    assert admin.post(f"/api/admin/leaves/{lid}/cancel", json={"confirm_past_1": True}).status_code == 409
    assert admin.post(f"/api/admin/leaves/{lid}/cancel", json={"confirm_past_1": True, "confirm_past_2": True}).status_code == 200


def test_a_person_on_leave_today_is_a_current_absentee(admin, seed):
    e0 = seed["employees"][0]
    assert admin.post("/api/admin/leaves", json={"employee_id": e0, "from_date": TODAY, "to_date": "2026-12-13", "reason": "Village",
                                                 "confirm_past_1": False}).status_code == 201     # starts today: not the past
    assert [x["employee_name"] for x in data(admin.get("/api/admin/leaves?scope=current"))] == ["Ramesh"]
    assert data(admin.get(f"/api/admin/attendance/day?date={TODAY}"))["summary"]["ABSENT"] == 1


# ------------------------------------------------------ reports

def test_day_report_and_employee_month_report(admin, seed):
    e0, e1, e2 = seed["employees"]
    mark(admin, "2026-12-10", [entry(e0), entry(e1, "HALF_DAY", arrival_time="12:00"), entry(e2, "ABSENT")], confirm=True)
    admin.post("/api/admin/leaves", json={"employee_id": e2, "from_date": "2026-12-10", "reason": "Marriage", "confirm_past_1": True, "confirm_past_2": True})
    sh = data(admin.get("/api/admin/attendance/day?date=2026-12-10"))
    assert sh["summary"]["PRESENT"] == 1 and sh["summary"]["HALF_DAY"] == 1 and sh["summary"]["ABSENT"] == 1
    assert [r["name"] for r in sh["rows"] if r["state"] == "PRESENT"] == ["Ramesh"]
    rep = data(admin.get(f"/api/admin/attendance/employee?employee_id={e2}&month=2026-12&date=2026-12-10"))
    assert rep["day"]["state"] == "ABSENT" and rep["day"]["leave_reason"] == "Marriage"
    assert rep["summary"]["absent"] == 1 and rep["summary"]["leave_days"] == 1 and rep["leaves"][0]["reason"] == "Marriage"
    rep0 = data(admin.get(f"/api/admin/attendance/employee?employee_id={e1}&month=2026-12"))
    assert rep0["summary"]["half_days"] == 1 and len(rep0["days"]) == 31
    assert rep0["summary"]["unmarked"] == 10                      # 1-9 and 11 had nothing written (12th is today: not due yet)
    csv = admin.get("/api/admin/attendance/sheet?month=2026-12&format=csv")
    assert csv.status_code == 200 and b"Ramesh" in csv.data and csv.mimetype == "text/csv"


# ----------------------------------------------------------- salary

def test_salary_is_cut_for_absent_and_half_days_over_working_days(admin, seed):
    e0 = seed["employees"][0]
    put_salary(admin, e0, 30000)
    admin.put("/api/admin/hr/settings", json={"weekly_off_days": [6]})        # Sunday off: Nov 2026 has 5 Sundays -> 25 working days
    mark(admin, "2026-11-02", [entry(e0, "ABSENT")], confirm=True)
    mark(admin, "2026-11-03", [entry(e0, "HALF_DAY", arrival_time="13:00")], confirm=True)
    admin.post("/api/admin/leaves", json={"employee_id": e0, "from_date": "2026-11-04", "reason": "Fever", "confirm_past_1": True, "confirm_past_2": True})
    mark(admin, "2026-11-08", [entry(e0, "ABSENT")], confirm=True)            # a Sunday: no effect
    r = row(admin, e0)
    assert r["working_days_in_month"] == 25 and r["per_day"] == 1200
    assert (r["absent"], r["half_days"], r["leave_days"], r["unmarked"]) == (2, 1, 1, 22)
    assert r["deduction"] == 3 * 1200 - 600 and r["payable"] == 30000 - 2 * 1200 - 600
    assert r["status"] == "DUE" and r["complete"]


def test_holidays_are_paid_and_not_counted_as_working_days(admin, seed):
    e0 = seed["employees"][0]
    put_salary(admin, e0, 24000)
    assert admin.post("/api/admin/holidays", json={"holiday_date": "2026-11-09", "name": "Diwali"}).status_code == 201
    assert admin.post("/api/admin/holidays", json={"holiday_date": "2026-11-09", "name": "Again"}).status_code == 409
    mark(admin, "2026-11-09", [entry(e0, "ABSENT")], confirm=True)            # absent on a holiday: still paid
    mark(admin, "2026-11-10", [entry(e0, "ABSENT")], confirm=True)
    r = row(admin, e0)
    assert r["working_days_in_month"] == 29 and r["absent"] == 1
    assert r["payable"] == float(round(Decimal(24000) * 28 / 29, 2))
    hs = data(admin.get("/api/admin/hr/settings?year=2026"))
    assert hs["holidays"][0]["name"] == "Diwali" and hs["grace_minutes"] == 60
    assert admin.delete(f"/api/admin/holidays/{hs['holidays'][0]['id']}").status_code == 200
    assert row(admin, e0)["working_days_in_month"] == 30


def test_a_person_who_joined_mid_month_is_paid_only_from_then(admin, seed):
    e0 = seed["employees"][0]
    put_salary(admin, e0, 30000, joining_date="2026-11-16")
    r = row(admin, e0)
    assert r["working_days"] == 15 and r["payable"] == 15000 and r["from_date"] == "2026-11-16"
    put_salary(admin, e0, 30000, joining_date="2026-11-01", leaving_date="2026-11-10")
    assert row(admin, e0)["payable"] == 10000


def test_pay_once_with_mode_and_block_duplicates(admin, seed):
    e0 = seed["employees"][0]
    put_salary(admin, e0, 30000)
    mark(admin, "2026-11-02", [entry(e0, "ABSENT")], confirm=True)
    pay = {"employee_id": e0, "month": "2026-11", "mode": "UPI", "amount": 29000, "reference": "UTR123"}
    assert admin.post("/api/admin/salary/pay", json={**pay, "amount": 30000}).get_json()["error"]["code"] == "AMOUNT_CHANGED"
    assert admin.post("/api/admin/salary/pay", json={**pay, "mode": "GOLD"}).status_code == 422
    r = admin.post("/api/admin/salary/pay", json=pay)
    assert r.status_code == 201 and data(r)["amount"] == 29000 and data(r)["mode"] == "UPI"
    dup = admin.post("/api/admin/salary/pay", json={**pay, "mode": "CASH"})
    assert dup.status_code == 409 and dup.get_json()["error"]["code"] == "ALREADY_PAID" and dup.get_json()["error"]["details"]["mode"] == "UPI"
    assert db().salary_payments.count_documents({}) == 1
    got = row(admin, e0)
    assert got["status"] == "PAID" and got["payment"]["mode"] == "UPI" and got["payment"]["paid_on"] == TODAY
    assert sheet(admin)["totals"]["paid"] == 29000 and sheet(admin)["totals"]["to_pay"] == 0
    # changing the attendance afterwards warns, and does not rewrite what was paid
    r = mark(admin, "2026-11-02", [entry(e0)], confirm=True)
    assert data(r)["salary_already_paid"][0]["month"] == "2026-11"
    assert row(admin, e0)["payment"]["amount"] == 29000


def test_cannot_pay_before_month_ends_or_without_salary(admin, seed):
    e0, e1, _ = seed["employees"]
    put_salary(admin, e0, 30000)
    r = admin.post("/api/admin/salary/pay", json={"employee_id": e0, "month": "2026-12", "mode": "CASH", "amount": 30000})
    assert r.get_json()["error"]["code"] == "MONTH_NOT_FINISHED"
    assert row(admin, e0, "2026-12")["status"] == "NOT_READY"
    r = admin.post("/api/admin/salary/pay", json={"employee_id": e1, "month": "2026-11", "mode": "CASH", "amount": 1})
    assert r.get_json()["error"]["code"] in ("NO_SALARY", "NOT_EMPLOYED")
    assert row(admin, e1)["status"] == "NO_SALARY"


def test_due_overview_lists_who_is_owed_what(admin, seed):
    e0, e1, _ = seed["employees"]
    put_salary(admin, e0, 30000)
    put_salary(admin, e1, 20000)
    assert data(admin.get("/api/admin/salary/due"))["months"] == []          # tracking starts this month
    admin.put("/api/admin/hr/settings", json={"salary_start_month": "2026-10"})
    mark(admin, "2026-11-05", [entry(e1, "ABSENT")], confirm=True)
    admin.post("/api/admin/salary/pay", json={"employee_id": e0, "month": "2026-11", "mode": "CASH", "amount": 30000})
    due = data(admin.get("/api/admin/salary/due"))
    nov = next(m for m in due["months"] if m["month"] == "2026-11")
    assert [(r["name"], r["payable"]) for r in nov["rows"]] == [("Suresh", round(20000 - 20000 / 30, 2))]
    assert {m["month"] for m in due["months"]} == {"2026-10", "2026-11"}
    # October: nobody paid yet, both are due
    assert len(next(m for m in due["months"] if m["month"] == "2026-10")["rows"]) == 2


def test_a_wrong_payment_can_be_removed_only_with_two_confirmations(admin, seed):
    e0 = seed["employees"][0]
    put_salary(admin, e0, 30000)
    pid = data(admin.post("/api/admin/salary/pay", json={"employee_id": e0, "month": "2026-11", "mode": "CASH", "amount": 30000}))["id"]
    assert admin.post(f"/api/admin/salary/payments/{pid}/remove", json={"reason": "Wrong person", "confirm_past_1": True}).status_code == 409
    assert admin.post(f"/api/admin/salary/payments/{pid}/remove", json={"reason": "Wrong person", "confirm_past_1": True, "confirm_past_2": True}).status_code == 200
    assert row(admin, e0)["status"] == "DUE"
    assert db().audit_logs.find_one({"action": "SALARY_PAYMENT_REMOVED"})["details"]["reason"] == "Wrong person"


def test_salary_csv_and_validation(admin, seed):
    put_salary(admin, seed["employees"][0], 30000)
    csv = admin.get("/api/admin/salary?month=2026-11&format=csv")
    assert csv.status_code == 200 and b"To pay" in csv.data and b"30000" in csv.data
    assert admin.get("/api/admin/salary?month=nonsense").status_code == 422
    assert admin.put("/api/admin/hr/settings", json={"weekly_off_days": [7]}).status_code == 422
    assert admin.put("/api/admin/hr/settings", json={"weekly_off_days": [6, 6]}).status_code == 200
    assert data(admin.get("/api/admin/hr/settings"))["weekly_off_days"] == [6]


def test_database_itself_refuses_a_second_payment_or_a_second_record(app, seed):
    from pymongo.errors import DuplicateKeyError

    from bson import ObjectId

    e = ObjectId(seed["employees"][0])
    db().salary_payments.insert_one({"employee_id": e, "month": "2026-11", "amount": 1})
    with pytest.raises(DuplicateKeyError):
        db().salary_payments.insert_one({"employee_id": e, "month": "2026-11", "amount": 1})
    db().attendance.insert_one({"employee_id": e, "date": TODAY, "status": "PRESENT"})
    with pytest.raises(DuplicateKeyError):
        db().attendance.insert_one({"employee_id": e, "date": TODAY, "status": "ABSENT"})
