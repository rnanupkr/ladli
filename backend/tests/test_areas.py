"""Delivery areas and per-area prices."""
from bson import ObjectId

from app.db import db

from .conftest import order_payload
from .test_subscriptions import deliveries_of, sub_payload


def make_area(admin, seed, name="Shastri Nagar", prices=(45, 65, None), **extra):
    body = {"name": name, "prices": {p: v for p, v in zip(seed["products"], prices) if v is not None}, **extra}
    r = admin.post("/api/admin/areas", json=body)
    assert r.status_code == 201, r.get_json()
    return r.get_json()["data"]


def test_admin_creates_area_with_prices(client, admin, seed):
    area = make_area(admin, seed)
    p1 = db().products.find_one({"_id": ObjectId(seed["products"][0])})
    assert p1["area_prices"][area["id"]] == 45
    assert admin.post("/api/admin/areas", json={"name": "shastri nagar"}).status_code == 409
    assert admin.post("/api/admin/areas", json={"name": "X"}).status_code == 422
    assert admin.post("/api/admin/areas", json={"name": "Bad", "prices": {seed["products"][0]: 0}}).status_code == 422
    assert admin.post("/api/admin/areas", json={"name": "Bad", "prices": {"a" * 24: 10}}).status_code == 422
    pub = client.get("/api/public/areas").get_json()["data"]
    assert [a["name"] for a in pub] == ["Shastri Nagar"]
    assert client.get("/api/areas").get_json()["data"] == pub
    prods = client.get("/api/public/products").get_json()["data"]
    assert prods[0]["area_prices"] == {area["id"]: 45}


def test_areas_need_admin(client, cust1, seed):
    assert client.post("/api/admin/areas", json={"name": "Gaon"}).status_code == 401
    assert cust1.post("/api/admin/areas", json={"name": "Gaon"}).status_code == 403


def test_order_uses_area_price_and_requires_area(client, admin, seed):
    # Without any area the old flow keeps working.
    assert client.post("/api/public/orders", json=order_payload(seed["products"], qty=(1, 0, 0))).status_code == 201
    area = make_area(admin, seed)
    p = order_payload(seed["products"], qty=(2, 1, 1), mobile="9444444450")
    r = client.post("/api/public/orders", json=p)
    assert r.status_code == 422 and r.get_json()["error"]["code"] == "AREA_REQUIRED"
    p["address"]["area_id"] = area["id"]
    r = client.post("/api/public/orders", json=p)
    assert r.status_code == 201, r.get_json()
    o = r.get_json()["data"]
    # Quality 3 has no price for this area, so it uses its normal price.
    assert [i["unit_price"] for i in o["items"]] == [45, 65, 90]
    assert o["total_amount"] == 2 * 45 + 65 + 90
    saved = db().orders.find_one({"order_ref": o["order_ref"]})
    assert saved["address"]["area_name"] == "Shastri Nagar"
    assert "Shastri Nagar" in admin.get(f"/api/admin/orders/{o['id']}").get_json()["data"]["address_text"]


def test_inactive_area_cannot_be_ordered(client, admin, seed):
    area = make_area(admin, seed)
    make_area(admin, seed, name="Gaon Rampura", prices=(35, None, None))
    assert admin.put(f"/api/admin/areas/{area['id']}", json={"active": False}).status_code == 200
    assert [a["name"] for a in client.get("/api/public/areas").get_json()["data"]] == ["Gaon Rampura"]
    p = order_payload(seed["products"], qty=(1, 0, 0))
    p["address"]["area_id"] = area["id"]
    r = client.post("/api/public/orders", json=p)
    assert r.status_code == 422 and r.get_json()["error"]["code"] == "INVALID_AREA"


def test_area_update_changes_only_given_prices(admin, seed):
    area = make_area(admin, seed)
    r = admin.put(f"/api/admin/areas/{area['id']}", json={"name": "Shastri Nagar East", "prices": {seed["products"][1]: 70}})
    assert r.status_code == 200 and r.get_json()["data"]["name"] == "Shastri Nagar East"
    p1, p2 = (db().products.find_one({"_id": ObjectId(i)}) for i in seed["products"][:2])
    assert p1["area_prices"][area["id"]] == 45 and p2["area_prices"][area["id"]] == 70
    assert admin.put(f"/api/admin/areas/{area['id']}", json={}).status_code == 400


def test_product_form_sets_area_prices(admin, seed):
    a1 = make_area(admin, seed, prices=(None, None, None))
    a2 = make_area(admin, seed, name="Gaon", prices=(None, None, None))
    r = admin.post("/api/admin/products", json={"name": "Quality 4", "price": 50, "area_prices": {a1["id"]: 50, a2["id"]: 55}})
    assert r.status_code == 201, r.get_json()
    pid = r.get_json()["data"]["id"]
    assert admin.put(f"/api/admin/products/{pid}", json={"area_prices": {a2["id"]: 58}}).status_code == 200
    prod = db().products.find_one({"_id": ObjectId(pid)})
    assert prod["area_prices"] == {a1["id"]: 50, a2["id"]: 58}
    assert admin.post("/api/admin/products", json={"name": "Quality 5", "price": 50, "area_prices": {"b" * 24: 50}}).status_code == 422


def test_saved_address_keeps_area(cust1, admin, seed):
    area = make_area(admin, seed)
    r = cust1.post("/api/customer/addresses", json={"house_no": "1", "colony": "Main road", "floor": "Ground", "area_id": area["id"]})
    assert r.status_code == 201, r.get_json()
    assert r.get_json()["data"]["area_name"] == "Shastri Nagar"
    r = cust1.post("/api/customer/addresses", json={"house_no": "1", "colony": "Main road", "floor": "Ground", "area_id": "c" * 24})
    assert r.status_code == 422


def test_daily_water_uses_area_price(cust1, admin, seed):
    area = make_area(admin, seed)
    body = sub_payload(seed["products"], qty=(1, 2, 0))
    assert cust1.post("/api/customer/subscriptions", json=body).status_code == 422
    body["address"]["area_id"] = area["id"]
    r = cust1.post("/api/customer/subscriptions", json=body)
    assert r.status_code == 201, r.get_json()
    sub = r.get_json()["data"]
    assert sub["indicative_daily_amount"] == 45 + 2 * 65
    assert admin.post(f"/api/admin/subscriptions/{sub['id']}/approve", json={}).status_code == 200
    days = deliveries_of(sub["id"])
    assert days and all(d["total_amount"] == 45 + 2 * 65 for d in days)
