"""Instant orders: the owner takes an order himself for a saved customer."""
from datetime import timedelta

from bson import ObjectId

from app.db import db
from app.services.core import get_settings
from app.utils.timeutils import today_local

from .conftest import EMP_PW, data, login_staff
from .test_areas import make_area


def today():
    return today_local(get_settings()["timezone"])


def cust(admin, seed, area, name="Shubham", house="32/c", floor="1", **extra):
    body = {"name": name, "mobile": "9898989898", "area_id": area["id"], "house_no": house, "floor": floor,
            "colony": "Boring Road, Sardar Patel Path", **extra}
    r = admin.post("/api/admin/instant-customers", json=body)
    assert r.status_code == 201, r.get_json()
    return r.get_json()["data"]


def body(customer, **extra):
    base = {"customer_id": customer["id"], "items": [{"product_id": extra.pop("pid"), "quantity": 2}],
            "delivery_date": today().isoformat(), "delivery_time": "18:00"}
    base.update(extra)
    return base


def setup(admin, seed):
    area = make_area(admin, seed, name="Boring Road", prices=(45, 65, None))
    return area, cust(admin, seed, area)


def test_customers_can_share_a_number_and_are_found_by_typing(admin, seed, client, cust1):
    area, c1 = setup(admin, seed)
    cust(admin, seed, area, floor="Ground")
    cust(admin, seed, area, name="Hari Radha Apartment", house="Hari Radha Apartment", floor="2")
    assert c1["area_name"] == "Boring Road" and "32/c" in c1["address_text"] and "Floor 1" in c1["address_text"]
    # same name + same address twice is refused
    assert admin.post("/api/admin/instant-customers", json={"name": "shubham", "mobile": "9898989898", "area_id": area["id"],
                                                             "house_no": "32/C", "floor": "1"}).status_code == 409
    assert [c["name"] for c in data(admin.get("/api/admin/instant-customers?q=shub"))] == ["Shubham", "Shubham"]
    assert len(data(admin.get("/api/admin/instant-customers?q=hari"))) == 1
    assert len(data(admin.get("/api/admin/instant-customers"))) == 3
    # a region is needed and must exist
    assert admin.post("/api/admin/instant-customers", json={"name": "No Region", "mobile": "9898989898", "house_no": "1"}).status_code == 422
    assert admin.post("/api/admin/instant-customers", json={"name": "Bad Region", "mobile": "9898989898", "house_no": "1", "area_id": "a" * 24}).status_code == 422
    # only the owner
    assert cust1.get("/api/admin/instant-customers").status_code == 403
    assert client.get("/api/admin/instant-customers").status_code == 401


def test_edit_customer_and_change_region(admin, seed):
    area, c1 = setup(admin, seed)
    other = make_area(admin, seed, name="Gandhi Path", prices=(50, 70, None))
    r = admin.put(f"/api/admin/instant-customers/{c1['id']}", json={"area_id": other["id"], "note": "Gate is blue"})
    assert r.status_code == 200 and data(r)["area_name"] == "Gandhi Path" and data(r)["note"] == "Gate is blue"
    assert admin.put(f"/api/admin/instant-customers/{c1['id']}", json={}).status_code == 400
    assert data(admin.put(f"/api/admin/instant-customers/{c1['id']}", json={"active": False}))["active"] is False


def test_order_is_approved_at_the_region_price_and_paid_on_delivery(admin, seed, client):
    area, c1 = setup(admin, seed)
    r = admin.post("/api/admin/instant-orders", json=body(c1, pid=seed["products"][0]))
    assert r.status_code == 201, r.get_json()
    o = data(r)
    assert o["status"] == "CONFIRMED" and o["source"] == "ADMIN_INSTANT"
    assert o["items"][0]["unit_price"] == 45 and o["total_amount"] == 90          # Boring Road price, not the 40 default
    assert o["payment_status"] == "PENDING" and o["payment_mode"] == "CASH_ON_DELIVERY"
    assert o["customer"]["name"] == "Shubham" and "32/c" in o["address_text"]
    d = db().deliveries.find_one({"order_id": ObjectId(o["id"])})
    assert d["delivery_status"] == "PENDING" and d["payment_mode"] == "CASH_ON_DELIVERY" and d["address"]["area_name"] == "Boring Road"
    # shows in the customer's history
    hist = data(admin.get(f"/api/admin/instant-customers/{c1['id']}"))["recent_orders"]
    assert [h["order_ref"] for h in hist] == [o["order_ref"]]


def test_price_can_be_changed_and_a_future_day_chosen(admin, seed):
    area, c1 = setup(admin, seed)
    day = (today() + timedelta(days=3)).isoformat()
    p = body(c1, pid=seed["products"][0], delivery_date=day, payment_mode="UPI_ON_DELIVERY")
    p["items"][0]["unit_price"] = 30
    o = data(admin.post("/api/admin/instant-orders", json=p))
    assert o["items"][0]["unit_price"] == 30 and o["total_amount"] == 60 and o["price_edited"] is True
    assert o["delivery_date"] == day and o["payment_mode"] == "UPI_ON_DELIVERY" and o["payment_status"] == "PENDING"
    # the normal price list did not change
    assert db().products.find_one({"_id": ObjectId(seed["products"][0])})["price"] == 40
    # past days are refused; absurd prices too
    past = body(c1, pid=seed["products"][0], delivery_date=(today() - timedelta(days=1)).isoformat())
    assert admin.post("/api/admin/instant-orders", json=past).status_code == 422
    bad = body(c1, pid=seed["products"][0]); bad["items"][0]["unit_price"] = -5
    assert admin.post("/api/admin/instant-orders", json=bad).status_code == 422


def test_already_paid_orders_are_settled_straight_away(admin, seed):
    area, c1 = setup(admin, seed)
    o = data(admin.post("/api/admin/instant-orders", json=body(c1, pid=seed["products"][0], payment_mode="PAID_UPI")))
    assert o["status"] == "CONFIRMED" and o["payment_status"] == "VERIFIED"
    pay = db().payments.find_one({"order_id": ObjectId(o["id"])})
    assert pay["status"] == "VERIFIED" and pay["method"] == "UPI" and pay["verified_amount"] == 90
    assert db().deliveries.find_one({"order_id": ObjectId(o["id"])})["payment_status"] == "VERIFIED"


def test_order_can_be_given_to_a_person_at_once_and_the_employee_sees_how_to_collect(admin, seed, client):
    area, c1 = setup(admin, seed)
    e = seed["employees"][0]
    o = data(admin.post("/api/admin/instant-orders", json=body(c1, pid=seed["products"][0], employee_id=e)))
    d = db().deliveries.find_one({"order_id": ObjectId(o["id"])})
    assert d["delivery_status"] == "ASSIGNED" and str(d["employee_id"]) == e
    emp = login_staff(client, "E01", EMP_PW)
    mine = data(emp.get("/api/employee/deliveries"))
    assert mine[0]["payment_mode"] == "CASH_ON_DELIVERY" and mine[0]["total_amount"] == 90
    # an unknown / switched-off person is refused before anything is created
    before = db().orders.count_documents({})
    db().employees.update_one({"_id": ObjectId(seed["employees"][1])}, {"$set": {"active": False}})
    assert admin.post("/api/admin/instant-orders", json=body(c1, pid=seed["products"][0], employee_id=seed["employees"][1])).status_code == 409
    assert db().orders.count_documents({}) == before


def test_switched_off_customer_and_suggestions_for_a_new_order(admin, seed):
    area, c1 = setup(admin, seed)
    r = admin.post("/api/admin/suggest-employees", json={"delivery_date": today().isoformat(), "delivery_time": "12:00", "cans": 2})
    assert r.status_code == 200 and data(r)["cans"] == 2 and len(data(r)["employees"]) == 3
    admin.put(f"/api/admin/instant-customers/{c1['id']}", json={"active": False})
    assert admin.post("/api/admin/instant-orders", json=body(c1, pid=seed["products"][0])).status_code == 409


def test_the_saved_list_can_be_imported_twice(app, seed, admin):
    from scripts.import_instant_customers import import_all

    with app.app_context():
        first = import_all()
        again = import_all()
    assert first == (12, 0) and again == (0, 12)
    rows = data(admin.get("/api/admin/instant-customers?per_page=50"))
    assert len(rows) == 12 and {r["area_name"] for r in rows} == {"Boring Road"}
    assert sum(1 for r in rows if r["name"] == "Hari Radha Apartment") == 3
    area = db().areas.find_one({"name": "Boring Road"})
    assert db().products.find_one({"_id": ObjectId(seed["products"][0])})["area_prices"][str(area["_id"])] == 40
