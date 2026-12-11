"""Delivery staff with vehicle / duty time / capacity, best-person suggestions, and the employee's own money view."""
from bson import ObjectId

from app.db import db

from .conftest import data, login_staff, order_payload

DUTY = {"duty_start": "08:00", "duty_end": "23:59"}


def add(admin, name, code, pw="7391", **extra):
    body = {"full_name": name, "employee_code": code, "password": pw, "contact_number": "9825878913", **extra}
    r = admin.post("/api/admin/employees", json=body)
    assert r.status_code == 201, r.get_json()
    return r.get_json()["data"]


def clear_seed_staff(seed):
    """Take the three sample employees out of the picture so only the ones made in the test are suggested."""
    db().employees.update_many({"_id": {"$in": [ObjectId(i) for i in seed["employees"]]}}, {"$set": {"active": False, "employment_status": "INACTIVE"}})


def place(client, seed, qty, mobile="9444444450", hours=5):
    r = client.post("/api/public/orders", json=order_payload(seed["products"], qty=qty, mobile=mobile, hours=hours))
    assert r.status_code == 201, r.get_json()
    return r.get_json()["data"]


def test_staff_have_vehicle_duty_capacity_and_a_shared_contact_number(client, admin, seed):
    a = add(admin, "Raju", "Raju", pw="7391", vehicle="Auto", capacity=35, duty_start="09:00", duty_end="22:30")
    b = add(admin, "Vishal", "vishal", pw="7392", vehicle="Scooty", capacity=4, duty_start="08:00", duty_end="21:30")
    assert a["employee_code"] == "raju"  # login IDs are small letters
    assert (a["vehicle"], a["capacity"], a["duty_start"], a["duty_end"]) == ("Auto", 35, "09:00", "22:30")
    assert a["contact_number"] == b["contact_number"] == "9825878913"
    assert a["mobile"] is None  # no private number kept
    # login works with any capital letters, and with a 4-letter password
    for who in ("Raju", "RAJU", "raju"):
        assert client.post("/api/auth/staff/login", json={"identifier": who, "password": "7391"}).status_code == 200
    assert client.post("/api/auth/staff/login", json={"identifier": "raju", "password": "9999"}).status_code == 401
    # two ids that only differ in capitals or spaces are the same id
    assert admin.post("/api/admin/employees", json={"full_name": "Same Id", "employee_code": "RAJU", "password": "7391"}).status_code == 409
    sp = add(admin, "Abhsihek 2", "Abhsihek 2", pw="7393", vehicle="Auto", capacity=35)
    assert sp["employee_code"] == "abhsihek2"
    assert client.post("/api/auth/staff/login", json={"identifier": "abhsihek 2", "password": "7393"}).status_code == 200
    # too weak is still refused
    assert admin.post("/api/admin/employees", json={"full_name": "Weak", "employee_code": "weak", "password": "123"}).status_code == 422
    # without its own number the owner's number from Settings is used
    c = add(admin, "Sahil", "sahil", pw="7394", vehicle="Scooty", capacity=4)
    db().employees.update_one({"_id": ObjectId(c["id"])}, {"$unset": {"contact_number": ""}})
    listing = {e["employee_code"]: e for e in admin.get("/api/admin/employees").get_json()["data"]}
    from app.services.core import get_settings
    db().settings.update_one({}, {"$set": {"contact_number": "9000011111"}}, upsert=True)
    listing = {e["employee_code"]: e for e in admin.get("/api/admin/employees").get_json()["data"]}
    assert listing["sahil"]["contact_number"] == get_settings()["contact_number"] == "9000011111"


def test_small_order_goes_to_the_scooty_big_order_to_the_auto(client, admin, seed):
    clear_seed_staff(seed)
    add(admin, "Raju", "raju", vehicle="Auto", capacity=35, **DUTY)
    add(admin, "Vishal", "vishal", vehicle="Scooty", capacity=4, **DUTY)
    small = place(client, seed, (1, 1, 0))                      # 2 cans
    r = admin.get(f"/api/admin/orders/{small['id']}/suggest-employees").get_json()["data"]
    assert [e["code"] for e in r["employees"]] == ["vishal", "raju"]
    assert r["recommended_id"] == r["employees"][0]["id"] and r["cans"] == 2
    big = place(client, seed, (6, 0, 0), mobile="9444444451")  # 6 cans: does not fit a scooty
    r = admin.get(f"/api/admin/orders/{big['id']}/suggest-employees").get_json()["data"]
    assert [e["code"] for e in r["employees"]] == ["raju", "vishal"]
    assert r["employees"][0]["fits"] and r["employees"][0]["recommended"]
    assert r["employees"][1]["fits"] is False and r["employees"][1]["recommended"] is False


def test_off_duty_and_busy_people_are_not_recommended(client, admin, seed):
    clear_seed_staff(seed)
    add(admin, "Night", "night", vehicle="Auto", capacity=35, duty_start="00:00", duty_end="00:01")
    only = add(admin, "Vishal", "vishal", vehicle="Scooty", capacity=4, **DUTY)
    o1 = place(client, seed, (1, 1, 1))  # 3 cans for the scooty
    r = admin.get(f"/api/admin/orders/{o1['id']}/suggest-employees").get_json()["data"]
    assert r["recommended_id"] == only["id"]
    night = next(e for e in r["employees"] if e["code"] == "night")
    assert night["on_duty"] is False and night["recommended"] is False
    # give it to the scooty; a second 3-can order at the same time no longer fits (4 - 3 = 1 can free)
    assert admin.post(f"/api/admin/orders/{o1['id']}/confirm", json={"authorization": "CREDIT", "reason": "regular customer", "employee_id": only["id"]}).status_code == 200
    d = db().deliveries.find_one({"order_id": ObjectId(o1["id"])})
    assert d["delivery_status"] == "ASSIGNED" and str(d["employee_id"]) == only["id"]
    o2 = place(client, seed, (1, 1, 1), mobile="9444444452")
    r = admin.get(f"/api/admin/orders/{o2['id']}/suggest-employees").get_json()["data"]
    scooty = next(e for e in r["employees"] if e["code"] == "vishal")
    assert scooty["load"] == 3 and scooty["free"] == 1 and scooty["fits"] is False
    assert r["recommended_id"] is None  # nobody on duty has space


def test_suggest_for_several_deliveries_and_confirm_with_unknown_person(client, admin, seed):
    clear_seed_staff(seed)
    add(admin, "Raju", "raju", vehicle="Auto", capacity=35, **DUTY)
    o = place(client, seed, (2, 0, 0))
    admin.post(f"/api/admin/orders/{o['id']}/confirm", json={"authorization": "CREDIT", "reason": "regular customer"})
    did = str(db().deliveries.find_one({"order_id": ObjectId(o["id"])})["_id"])
    r = admin.post("/api/admin/deliveries/suggest-employees", json={"delivery_ids": [did]}).get_json()["data"]
    assert r["cans"] == 2 and r["employees"][0]["code"] == "raju"
    # an inactive / unknown person is refused BEFORE the order is approved
    o2 = place(client, seed, (1, 0, 0), mobile="9444444453")
    bad = admin.post(f"/api/admin/orders/{o2['id']}/confirm", json={"authorization": "CREDIT", "reason": "regular customer", "employee_id": seed["employees"][0]})
    assert bad.status_code == 409
    assert db().orders.find_one({"_id": ObjectId(o2["id"])})["status"] == "PENDING_APPROVAL"


def test_employee_sees_only_own_money_by_day(client, admin, seed):
    clear_seed_staff(seed)
    a = add(admin, "Raju", "raju", pw="7391", vehicle="Auto", capacity=35, **DUTY)
    add(admin, "Vishal", "vishal", pw="7392", vehicle="Scooty", capacity=4, **DUTY)
    o1, o2, o3 = place(client, seed, (2, 0, 0)), place(client, seed, (1, 0, 0), mobile="9444444454"), place(client, seed, (0, 0, 1), mobile="9444444455")
    for o in (o1, o2, o3):
        admin.post(f"/api/admin/orders/{o['id']}/confirm", json={"authorization": "CREDIT", "reason": "regular customer"})
    ids = [str(db().deliveries.find_one({"order_id": ObjectId(o["id"])})["_id"]) for o in (o1, o2, o3)]
    admin.post("/api/admin/deliveries/assign", json={"delivery_ids": ids[:2], "employee_id": a["id"]})
    other = [e for e in admin.get("/api/admin/employees").get_json()["data"] if e["employee_code"] == "vishal"][0]
    admin.post("/api/admin/deliveries/assign", json={"delivery_ids": [ids[2]], "employee_id": other["id"]})
    raju = login_staff(client, "raju", "7391")
    day = db().deliveries.find_one({"_id": ObjectId(ids[0])})["delivery_date"]
    m = data(raju.get(f"/api/employee/amounts?date={day}"))
    assert m["pending"]["count"] == 2 and m["pending"]["amount"] == o1["total_amount"] + o2["total_amount"]
    assert m["delivered"]["count"] == 0 and len(m["deliveries"]) == 2   # not the other person's order
    raju.post(f"/api/employee/deliveries/{ids[0]}/accept")
    assert raju.post(f"/api/employee/deliveries/{ids[0]}/complete").status_code == 200
    m = data(raju.get(f"/api/employee/amounts?date={day}"))
    assert m["delivered"] == {"count": 1, "cans": 2, "amount": o1["total_amount"]}
    assert m["pending"]["amount"] == o2["total_amount"] and m["total_so_far"]["amount"] == o1["total_amount"]
    assert data(raju.get("/api/employee/amounts?date=2020-01-01"))["deliveries"] == []
    dash = data(raju.get("/api/employee/dashboard"))
    assert dash["delivered_amount_today"] + dash["pending_amount_today"] in (o1["total_amount"] + o2["total_amount"], 0)
    # the other person's delivery is invisible
    assert raju.get(f"/api/employee/deliveries/{ids[2]}").status_code == 404
    prof = data(raju.get("/api/employee/profile"))
    assert prof["contact_number"] == "9825878913" and prof["vehicle"] == "Auto" and "mobile" not in prof


def test_import_script_is_repeatable_and_keeps_passwords_private(app, seed, client, capsys):
    from scripts.import_employees import import_rows

    rows = [
        {"full_name": "Raju", "employee_code": "raju", "password": "7391", "vehicle": "Auto", "capacity": 35},
        {"full_name": "Abhsihek 2", "employee_code": "Abhsihek 2", "password": "7393", "vehicle": "Auto", "capacity": 35},
        {"full_name": "Bad", "employee_code": "bad", "password": "1"}]
    with app.app_context():
        first = import_rows(rows)
        again = import_rows(rows)
    out = capsys.readouterr().out
    assert again[0] == 0 and again[1] == first[0]  # nothing new the second time
    assert all(r["password"] not in out.split() for r in rows)
    assert client.post("/api/auth/staff/login", json={"identifier": "raju", "password": "7391"}).status_code == 200


def test_one_password_for_everyone_and_old_sessions_end(app, seed, client, admin):
    from scripts.set_employee_passwords import set_all

    add(admin, "Raju", "raju", pw="7391", vehicle="Auto", capacity=35)
    add(admin, "Vishal", "vishal", pw="7392", vehicle="Scooty", capacity=4)
    with app.app_context():
        assert set_all("4455") >= 2
    for who in ("raju", "vishal", "E01"):
        assert client.post("/api/auth/staff/login", json={"identifier": who, "password": "4455"}).status_code == 200
    assert client.post("/api/auth/staff/login", json={"identifier": "raju", "password": "7391"}).status_code == 401


def test_admin_lists_filter_by_several_statuses_and_money_not_received(client, admin, seed):
    clear_seed_staff(seed)
    p = add(admin, "Raju", "raju", vehicle="Auto", capacity=35, **DUTY)
    o1, o2 = place(client, seed, (1, 0, 0)), place(client, seed, (1, 0, 0), mobile="9444444460")
    for o in (o1, o2):
        admin.post(f"/api/admin/orders/{o['id']}/confirm", json={"authorization": "CREDIT", "reason": "regular customer"})
    ids = [str(db().deliveries.find_one({"order_id": ObjectId(o["id"])})["_id"]) for o in (o1, o2)]
    admin.post("/api/admin/deliveries/assign", json={"delivery_ids": ids[:1], "employee_id": p["id"]})
    day = db().deliveries.find_one({"_id": ObjectId(ids[0])})["delivery_date"]
    got = data(admin.get(f"/api/admin/deliveries?date={day}&status=ASSIGNED,ACCEPTED"))["deliveries"]
    assert [d["id"] for d in got] == ids[:1]
    got = data(admin.get(f"/api/admin/deliveries?date={day}&assigned=no"))["deliveries"]
    assert [d["id"] for d in got] == ids[1:]
    got = data(admin.get(f"/api/admin/deliveries?date={day}&payment_status=UNPAID"))["deliveries"]
    assert len(got) == 2
    # the person's page lists what is in their hand, so it can be opened one by one
    detail = data(admin.get(f"/api/admin/employees/{p['id']}"))
    assert [d["id"] for d in detail["open_deliveries"]] == ids[:1]
