"""Regression tests for bugs found in the December 2026 audit."""
from datetime import timedelta

from bson import ObjectId

from app.db import db
from app.utils import timeutils
from app.utils.timeutils import today_local, utcnow

from .conftest import order_payload
from .test_orders import _confirmed_delivery, place
from .test_subscriptions import create_sub, deliveries_of


def _today():
    return today_local("Asia/Kolkata")


# ------------------------------------------------------------ subscriptions

def test_resume_after_long_pause_does_not_backfill_past_days(cust1, admin, seed):
    sub = create_sub(cust1, seed)
    admin.post(f"/api/admin/subscriptions/{sub['id']}/approve", json={})
    assert admin.post(f"/api/admin/subscriptions/{sub['id']}/pause", json={}).status_code == 200
    timeutils.set_now(utcnow() + timedelta(days=20))
    assert admin.post(f"/api/admin/subscriptions/{sub['id']}/resume", json={}).status_code == 200
    today = _today().isoformat()
    open_days = [d["delivery_date"] for d in deliveries_of(sub["id"]) if d["delivery_status"] == "PENDING"]
    assert open_days and min(open_days) == today
    assert len(open_days) == len(set(open_days)) == 8  # today .. today+7, nothing from the paused weeks


def test_resume_shortly_after_pause_reopens_future_days(cust1, admin, seed):
    sub = create_sub(cust1, seed)
    admin.post(f"/api/admin/subscriptions/{sub['id']}/approve", json={})
    admin.post(f"/api/admin/subscriptions/{sub['id']}/pause", json={})
    timeutils.set_now(utcnow() + timedelta(days=2))
    admin.post(f"/api/admin/subscriptions/{sub['id']}/resume", json={})
    days = [d["delivery_date"] for d in deliveries_of(sub["id"])]
    assert len(days) == len(set(days))
    pending = sorted(d["delivery_date"] for d in deliveries_of(sub["id"]) if d["delivery_status"] == "PENDING")
    assert pending[0] == _today().isoformat()


def test_shorter_end_date_cancels_later_deliveries(cust1, admin, seed):
    sub = create_sub(cust1, seed)
    admin.post(f"/api/admin/subscriptions/{sub['id']}/approve", json={})
    start = _today() + timedelta(days=1)
    bad = admin.put(f"/api/admin/subscriptions/{sub['id']}", json={"end_date": _today().isoformat()})
    assert bad.status_code == 422
    end = (start + timedelta(days=2)).isoformat()
    assert admin.put(f"/api/admin/subscriptions/{sub['id']}", json={"end_date": end}).status_code == 200
    states = {d["delivery_date"]: d["delivery_status"] for d in deliveries_of(sub["id"])}
    assert all(s == "PENDING" for day, s in states.items() if day <= end)
    assert all(s == "CANCELLED" for day, s in states.items() if day > end)
    assert sum(1 for s in states.values() if s == "PENDING") == 3


def test_skip_day_approval_fails_cleanly_when_already_delivered(cust1, admin, emp1, seed):
    sub = create_sub(cust1, seed)
    admin.post(f"/api/admin/subscriptions/{sub['id']}/approve", json={})
    d = deliveries_of(sub["id"])[0]
    assert cust1.post(f"/api/customer/deliveries/{d['_id']}/cancel", json={"reason": "Away that day"}).status_code == 200
    admin.post("/api/admin/deliveries/assign", json={"delivery_ids": [str(d["_id"])], "employee_id": seed["employees"][0]})
    emp1.post(f"/api/employee/deliveries/{d['_id']}/accept")
    emp1.post(f"/api/employee/deliveries/{d['_id']}/complete")
    r = admin.post(f"/api/admin/deliveries/{d['_id']}/cancellation", json={"approve": True})
    assert r.status_code == 409
    after = db().deliveries.find_one({"_id": d["_id"]})
    assert after["delivery_status"] == "DELIVERED" and after["cancellation"]["status"] == "REQUESTED"


def test_customer_dashboard_upcoming_skips_past_days(cust1, admin, seed):
    sub = create_sub(cust1, seed)
    admin.post(f"/api/admin/subscriptions/{sub['id']}/approve", json={})
    timeutils.set_now(utcnow() + timedelta(days=4))
    upcoming = cust1.get("/api/customer/dashboard").get_json()["data"]["upcoming_subscription_deliveries"]
    assert upcoming and min(d["delivery_date"] for d in upcoming) >= _today().isoformat()


# ------------------------------------------------------------------ orders

def test_admin_cancelling_one_time_delivery_cancels_the_order(client, admin, seed):
    o, d = _confirmed_delivery(client, admin, seed)
    r = admin.post(f"/api/admin/deliveries/{d['id']}/cancel", json={"reason": "Customer not reachable"})
    assert r.status_code == 200 and r.get_json()["data"]["delivery_status"] == "CANCELLED"
    order = admin.get(f"/api/admin/orders/{o['id']}").get_json()["data"]
    assert order["status"] == "CANCELLED" and order["delivery_status"] == "CANCELLED"
    assert admin.post(f"/api/admin/deliveries/{d['id']}/cancel", json={"reason": "again please"}).status_code == 409


def test_rejecting_an_order_with_verified_payment_marks_refund_due(client, admin, seed):
    o = place(client, order_payload(seed["products"])).get_json()["data"]
    client.post(f"/api/public/track/{o['tracking_token']}/payment", json={"transaction_ref": "UPI5544332211"})
    pay = admin.get(f"/api/admin/orders/{o['id']}").get_json()["data"]["payments"][0]
    assert admin.post(f"/api/admin/payments/{pay['id']}/verify", json={"verified_amount": 140}).status_code == 200
    r = admin.post(f"/api/admin/orders/{o['id']}/reject", json={"reason": "Outside service area"})
    assert r.status_code == 200 and r.get_json()["data"]["refund_due"] is True


def test_reschedule_tells_the_assigned_employee(client, admin, emp1, seed):
    o, d = _confirmed_delivery(client, admin, seed)
    admin.post("/api/admin/deliveries/assign", json={"delivery_ids": [d["id"]], "employee_id": seed["employees"][0]})
    new_day = (_today() + timedelta(days=2)).isoformat()
    assert admin.put(f"/api/admin/orders/{o['id']}/schedule", json={"delivery_date": new_day, "delivery_time": "10:30"}).status_code == 200
    titles = [n["title"] for n in emp1.get("/api/notifications").get_json()["data"]]
    assert "Delivery time changed" in titles
    assert emp1.get(f"/api/employee/deliveries/{d['id']}").get_json()["data"]["delivery_date"] == new_day


# --------------------------------------------------------------- employees

def test_switching_off_an_employee_returns_open_deliveries_to_the_queue(client, admin, emp1, seed):
    o1, d1 = _confirmed_delivery(client, admin, seed, mobile="9444444481")
    o2, d2 = _confirmed_delivery(client, admin, seed, mobile="9444444482")
    admin.post("/api/admin/deliveries/assign", json={"delivery_ids": [d1["id"], d2["id"]], "employee_id": seed["employees"][0]})
    emp1.post(f"/api/employee/deliveries/{d2['id']}/accept")
    assert admin.post(f"/api/admin/employees/{seed['employees'][0]}/deactivate").status_code == 200
    for d, o in ((d1, o1), (d2, o2)):
        doc = db().deliveries.find_one({"_id": ObjectId(d["id"])})
        assert doc["delivery_status"] == "PENDING" and doc["employee_id"] is None
        assert db().orders.find_one({"_id": ObjectId(o["id"])})["delivery_status"] == "PENDING"
    assert admin.post("/api/admin/deliveries/assign",
                      json={"delivery_ids": [d1["id"]], "employee_id": seed["employees"][1]}).status_code == 200
    assert any(n["kind"] == "DELIVERIES_RELEASED" for n in admin.get("/api/notifications").get_json()["data"])


def test_employee_completed_list_only_shows_delivered(client, admin, emp1, seed):
    o, d = _confirmed_delivery(client, admin, seed)
    admin.post("/api/admin/deliveries/assign", json={"delivery_ids": [d["id"]], "employee_id": seed["employees"][0]})
    r = emp1.get("/api/employee/completed?status=ASSIGNED").get_json()["data"]
    assert r["deliveries"] == [] and r["summary"]["total_deliveries"] == 0


# ------------------------------------------------------------- validation

def test_bad_date_in_query_is_a_clear_422_not_a_server_error(admin, emp1, seed):
    for url in ("/api/admin/deliveries?date=12-12-2026", "/api/admin/deliveries?date_from=abc",
                "/api/admin/orders?date_to=2026-13-45", "/api/admin/employee-summary?date=x",
                "/api/reports/admin/daily_orders?start_date=nope"):
        r = admin.get(url)
        assert r.status_code == 422, (url, r.get_json())
        assert r.get_json()["error"]["message"] == "Date must look like 2026-12-31"
    assert emp1.get("/api/employee/amounts?date=yesterday").status_code == 422
    assert emp1.get("/api/employee/history?date_from=1/1/2026").status_code == 422


def test_null_in_a_partial_update_never_wipes_a_required_value(admin, seed):
    pid = seed["products"][0]
    assert admin.put(f"/api/admin/products/{pid}", json={"price": None}).status_code == 400
    r = admin.put(f"/api/admin/products/{pid}", json={"price": None, "name": "Quality One", "available": None})
    assert r.status_code == 200
    p = r.get_json()["data"]
    assert p["price"] == 40 and p["name"] == "Quality One" and p["available"] is True
    eid = seed["employees"][0]
    r = admin.put(f"/api/admin/employees/{eid}", json={"full_name": None, "employment_status": None, "vehicle": "Auto"})
    assert r.status_code == 200
    e = r.get_json()["data"]
    assert e["full_name"] == "Ramesh" and e["employment_status"] == "ACTIVE" and e["vehicle"] == "Auto"
    area = admin.post("/api/admin/areas", json={"name": "Mansarovar"}).get_json()["data"]
    r = admin.put(f"/api/admin/areas/{area['id']}", json={"name": None, "active": None, "display_order": 3})
    assert r.status_code == 200 and r.get_json()["data"]["name"] == "Mansarovar" and r.get_json()["data"]["active"] is True


def test_cancellation_requests_list_survives_missing_dates(client, admin, seed):
    o = place(client, order_payload(seed["products"], hours=30)).get_json()["data"]
    admin.post(f"/api/admin/orders/{o['id']}/confirm", json={"authorization": "CREDIT", "reason": "Trusted"})
    client.post(f"/api/public/track/{o['tracking_token']}/cancel", json={"reason": "Travelling"})
    o2 = place(client, order_payload(seed["products"], hours=30, mobile="9444444499")).get_json()["data"]
    db().orders.update_one({"_id": ObjectId(o2["id"])}, {"$set": {"cancellation": {"status": "REQUESTED", "reason": "old record"}}})
    r = admin.get("/api/admin/cancellation-requests")
    assert r.status_code == 200 and len(r.get_json()["data"]) == 2


# ------------------------------------------------------------ second round

def test_employee_can_send_back_a_delivery_after_accepting_it(client, admin, emp1, seed):
    o, d = _confirmed_delivery(client, admin, seed)
    admin.post("/api/admin/deliveries/assign", json={"delivery_ids": [d["id"]], "employee_id": seed["employees"][0]})
    assert emp1.post(f"/api/employee/deliveries/{d['id']}/accept").status_code == 200
    r = emp1.post(f"/api/employee/deliveries/{d['id']}/reject", json={"reason": "Vehicle broke down"})
    assert r.status_code == 200, r.get_json()
    doc = db().deliveries.find_one({"_id": ObjectId(d["id"])})
    assert doc["delivery_status"] == "REJECTED" and doc.get("accepted_at") is None


def test_all_days_flag_lists_deliveries_beyond_today(client, admin, seed):
    o = place(client, order_payload(seed["products"], hours=30)).get_json()["data"]
    admin.post(f"/api/admin/orders/{o['id']}/confirm", json={"authorization": "CREDIT", "reason": "Trusted"})
    today_ids = {x["id"] for x in admin.get("/api/admin/deliveries").get_json()["data"]["deliveries"]}
    all_ids = {x["id"] for x in admin.get("/api/admin/deliveries?all=1").get_json()["data"]["deliveries"]}
    assert len(all_ids - today_ids) == 1


def test_end_date_can_be_removed_again(cust1, admin, seed):
    sub = create_sub(cust1, seed)
    admin.post(f"/api/admin/subscriptions/{sub['id']}/approve", json={})
    end = (_today() + timedelta(days=3)).isoformat()
    assert admin.put(f"/api/admin/subscriptions/{sub['id']}", json={"end_date": end}).status_code == 200
    r = admin.put(f"/api/admin/subscriptions/{sub['id']}", json={"end_date": None})
    assert r.status_code == 200 and db().subscriptions.find_one({"_id": ObjectId(sub["id"])})["end_date"] is None


def test_customer_sees_why_daily_water_was_rejected(cust1, admin, seed):
    sub = create_sub(cust1, seed)
    admin.post(f"/api/admin/subscriptions/{sub['id']}/reject", json={"reason": "No service in that lane"})
    s = cust1.get(f"/api/customer/subscriptions/{sub['id']}").get_json()["data"]
    assert s["rejection_reason"] == "No service in that lane"


# ---------------------------------------------------------------- sessions

XHR = {"X-Requested-With": "XMLHttpRequest"}


def test_two_tabs_refreshing_together_stay_signed_in(app, seed):
    from .conftest import ADMIN_PW
    a = app.test_client()
    a.post("/api/auth/staff/login", json={"identifier": "9111111111", "password": ADMIN_PW})
    cookie = a.get_cookie("le_refresh", path="/api/auth").value
    b = app.test_client()
    b.set_cookie("le_refresh", cookie, path="/api/auth")
    assert a.post("/api/auth/refresh", headers=XHR).status_code == 200
    assert b.post("/api/auth/refresh", headers=XHR).status_code == 200  # same old token, seconds later
    assert a.post("/api/auth/refresh", headers=XHR).status_code == 200
    assert b.post("/api/auth/refresh", headers=XHR).status_code == 200
    # long after, the old token is a stolen one: the whole family is signed out
    timeutils.set_now(utcnow() + timedelta(minutes=5))
    c = app.test_client()
    c.set_cookie("le_refresh", cookie, path="/api/auth")
    assert c.post("/api/auth/refresh", headers=XHR).status_code == 401
    assert a.post("/api/auth/refresh", headers=XHR).status_code == 401


def test_changing_password_keeps_this_device_signed_in(app, seed):
    from .conftest import ADMIN_PW
    c = app.test_client()
    tok = c.post("/api/auth/staff/login", json={"identifier": "9111111111", "password": ADMIN_PW}).get_json()["data"]["access_token"]
    other = app.test_client()
    other.post("/api/auth/staff/login", json={"identifier": "9111111111", "password": ADMIN_PW})
    h = {"Authorization": f"Bearer {tok}"}
    assert c.post("/api/auth/change-password", json={"current_password": "wrong", "new_password": "NewPass#2027"}, headers=h).status_code == 400
    r = c.post("/api/auth/change-password", json={"current_password": ADMIN_PW, "new_password": "NewPass#2027"}, headers=h)
    assert r.status_code == 200 and r.get_json()["data"]["access_token"]
    assert c.post("/api/auth/refresh", headers=XHR).status_code == 200
    assert other.post("/api/auth/refresh", headers=XHR).status_code == 401


def test_two_letter_login_id_can_log_in(client, seed):
    from .conftest import EMP_PW
    emp = db().employees.find_one({"_id": ObjectId(seed["employees"][0])})
    db().employees.update_one({"_id": emp["_id"]}, {"$set": {"employee_code": "rk"}})
    db().users.update_one({"_id": emp["user_id"]}, {"$set": {"employee_code": "rk"}})
    assert client.post("/api/auth/staff/login", json={"identifier": "rk", "password": EMP_PW}).status_code == 200
