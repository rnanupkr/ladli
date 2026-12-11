"""Orders, pricing, scheduling, payments, approval and the end-to-end business scenarios."""
from datetime import timedelta

import pytest

from app.db import db
from app.utils import timeutils
from app.utils.timeutils import utcnow

from .conftest import customer_login, data, order_payload, png_bytes, slot


def place(client, payload, key=None, **kw):
    headers = {"Idempotency-Key": key} if key else {}
    r = client.post("/api/public/orders", json=payload, headers=headers, **kw)
    return r


# ----------------------------------------------------------- pricing & guest

def test_guest_order_calculates_price_on_server(client, seed):
    p = order_payload(seed["products"], qty=(2, 3, 1))
    p["items"][0]["price"] = 1  # client supplied price must be rejected/ignored
    r = place(client, p)
    assert r.status_code == 422  # extra fields forbidden
    del p["items"][0]["price"]
    r = place(client, p)
    assert r.status_code == 201, r.get_json()
    o = r.get_json()["data"]
    assert o["total_amount"] == 2 * 40 + 3 * 60 + 90
    assert o["total_cans"] == 6
    assert o["status"] == "PENDING_APPROVAL" and o["payment_status"] == "PENDING"
    assert o["order_ref"].startswith("LE-") and o["order_ref"].endswith("000001")
    assert o["tracking_token"] and o["tracking_url"].endswith(o["tracking_token"])
    assert [i["unit_price"] for i in o["items"]] == [40, 60, 90]
    assert "tracking_token_hash" not in o


def test_order_reference_sequence_unique(client, seed):
    refs = [place(client, order_payload(seed["products"], mobile=f"94444444{i:02d}")).get_json()["data"]["order_ref"] for i in range(3)]
    assert len(set(refs)) == 3 and refs[0] < refs[1] < refs[2]


@pytest.mark.parametrize("mutate,field", [
    (lambda p: p["customer"].update(mobile="12345"), "mobile"),
    (lambda p: p["customer"].update(name="A"), "name"),
    (lambda p: p["address"].pop("house_no"), "house_no"),
    (lambda p: p["address"].pop("colony"), "colony"),
    (lambda p: p["address"].pop("floor"), "floor"),
    (lambda p: p["address"].update(pincode="12"), "pincode"),
    (lambda p: p.update(items=[]), "items"),
    (lambda p: p["items"][0].update(quantity=0), "quantity"),
    (lambda p: p["items"][0].update(quantity=-2), "quantity"),
    (lambda p: p.update(delivery_time="25:99"), "delivery_time"),
])
def test_invalid_input_rejected(client, seed, mutate, field):
    p = order_payload(seed["products"])
    mutate(p)
    r = place(client, p)
    assert r.status_code == 422, r.get_json()
    assert r.get_json()["error"]["code"] == "VALIDATION_ERROR"
    assert any(field in d["field"] for d in r.get_json()["error"]["details"])


def test_unknown_or_unavailable_product(client, seed):
    p = order_payload(seed["products"])
    p["items"][0]["product_id"] = "a" * 24
    assert place(client, p).status_code == 422
    db().products.update_one({"name": "Quality 1"}, {"$set": {"available": False}})
    p = order_payload(seed["products"])
    r = place(client, p)
    assert r.status_code == 422 and r.get_json()["error"]["code"] == "PRODUCT_UNAVAILABLE"


def test_price_snapshot_survives_price_change(client, admin, seed):
    o = place(client, order_payload(seed["products"], qty=(1, 0, 0))).get_json()["data"]
    r = admin.put(f"/api/admin/products/{seed['products'][0]}", json={"price": 55})
    assert r.status_code == 200
    stored = admin.get(f"/api/admin/orders/{o['id']}").get_json()["data"]
    assert stored["items"][0]["unit_price"] == 40 and stored["total_amount"] == 40
    new = place(client, order_payload(seed["products"], qty=(1, 0, 0), mobile="9444444499")).get_json()["data"]
    assert new["total_amount"] == 55


def test_idempotency_prevents_duplicate_orders(client, seed):
    p = order_payload(seed["products"])
    r1 = place(client, p, key="idem-key-12345")
    r2 = place(client, p, key="idem-key-12345")
    assert r1.status_code == 201 and r2.status_code == 200
    assert r1.get_json()["data"]["id"] == r2.get_json()["data"]["id"]
    assert db().orders.count_documents({}) == 1


# --------------------------------------------------------------- scheduling

def test_default_slot_is_exactly_lead_time(client, seed):
    frozen = utcnow().replace(second=0, microsecond=0)
    timeutils.set_now(frozen)
    s = data(client.get("/api/public/scheduling"))
    expected = timeutils.to_local(frozen + timedelta(hours=4), "Asia/Kolkata")
    assert s["default_date"] == expected.date().isoformat() and s["default_time"] == expected.strftime("%H:%M")
    assert s["lead_time_minutes"] == 240


def test_scenario6_slot_earlier_than_lead_time_is_rejected(client, seed):
    for hours in (0, 1, 3.5):
        r = place(client, order_payload(seed["products"], hours=hours))
        assert r.status_code == 422 and r.get_json()["error"]["code"] == "INVALID_DELIVERY_SLOT", hours
    past = order_payload(seed["products"])
    past["delivery_date"] = (utcnow() - timedelta(days=2)).date().isoformat()
    assert place(client, past).status_code == 422
    # exactly the lead time is accepted
    timeutils.set_now(utcnow().replace(second=0, microsecond=0))
    d, t = slot(4)
    p = order_payload(seed["products"])
    p["delivery_date"], p["delivery_time"] = d, t
    assert place(client, p).status_code == 201


def test_booking_horizon_enforced(client, seed):
    p = order_payload(seed["products"], hours=24 * 31)
    r = place(client, p)
    assert r.status_code == 422 and "ahead" in r.get_json()["error"]["message"]
    ok = place(client, order_payload(seed["products"], hours=24 * 29))
    assert ok.status_code == 201


def test_scheduling_settings_are_configurable(client, admin, seed):
    assert admin.put("/api/admin/settings", json={"lead_time_minutes": 60, "booking_horizon_days": 10}).status_code == 200
    assert place(client, order_payload(seed["products"], hours=1.5)).status_code == 201
    assert place(client, order_payload(seed["products"], hours=24 * 11, mobile="9444444452")).status_code == 422


def test_admin_can_override_schedule(client, admin, seed):
    o = place(client, order_payload(seed["products"])).get_json()["data"]
    d, t = slot(1)
    r = admin.put(f"/api/admin/orders/{o['id']}/schedule", json={"delivery_date": d, "delivery_time": t})
    assert r.status_code == 200 and r.get_json()["data"]["delivery_time"] == t


# ---------------------------------------------------------------- tracking

def test_guest_tracking_masks_personal_data(client, seed):
    o = place(client, order_payload(seed["products"])).get_json()["data"]
    t = client.get(f"/api/public/track/{o['tracking_token']}").get_json()["data"]
    assert t["order_ref"] == o["order_ref"]
    assert t["customer"]["mobile"] == "XXXXXX4441" and "email" not in t["customer"]
    assert "B-24" not in str(t["address"]) and "B-24" not in t["address_text"]
    assert client.get("/api/public/track/not-a-real-token").status_code == 404
    # an order number alone is not a credential
    assert client.get(f"/api/public/track/{o['order_ref']}").status_code == 404


# -------------------------------------------------------------- UPI payments

def test_upi_qr_has_exact_server_amount(client, seed):
    o = place(client, order_payload(seed["products"], qty=(2, 1, 0))).get_json()["data"]
    pay = o["payment"]
    assert pay["upi_uri"] == (f"upi://pay?pa=laadli@upi&pn=Laadli%20Enterprises&am=140.00&cu=INR&tn=Order%20{o['order_ref']}")
    assert pay["whatsapp_message"] == f"Hello Laadli Enterprises, I have made payment for Order {o['order_ref']}. Please verify my payment."
    assert pay["whatsapp_link"].startswith("https://wa.me/919876500000?text=Hello%20Laadli")
    qr = client.get(f"/api/public/track/{o['tracking_token']}/qr.png")
    assert qr.status_code == 200 and qr.mimetype == "image/png" and qr.data[:4] == b"\x89PNG"
    # QR differs per order (different amount / reference)
    o2 = place(client, order_payload(seed["products"], qty=(5, 0, 0), mobile="9444444460")).get_json()["data"]
    qr2 = client.get(f"/api/public/track/{o2['tracking_token']}/qr.png")
    assert qr2.data != qr.data


def test_qr_requires_upi_configuration(client, seed):
    db().settings.update_one({"_id": "business"}, {"$set": {"upi_id": ""}})
    o = place(client, order_payload(seed["products"])).get_json()["data"]
    assert o["payment"]["upi_configured"] is False and o["payment"]["upi_uri"] is None
    assert client.get(f"/api/public/track/{o['tracking_token']}/qr.png").status_code == 503


def test_payment_submission_never_marks_verified(client, admin, seed):
    o = place(client, order_payload(seed["products"])).get_json()["data"]
    tok = o["tracking_token"]
    assert client.post(f"/api/public/track/{tok}/payment", json={}).status_code == 422
    assert client.post(f"/api/public/track/{tok}/payment", json={"transaction_ref": "ab"}).status_code == 422
    r = client.post(f"/api/public/track/{tok}/payment", json={"transaction_ref": "UTR123456789"})
    assert r.status_code == 201
    up = client.post(f"/api/public/track/{tok}/payment/screenshot", data={"screenshot": (png_bytes(), "pay.png")},
                     content_type="multipart/form-data")
    assert up.status_code == 201
    order = admin.get(f"/api/admin/orders/{o['id']}").get_json()["data"]
    assert order["payment_status"] == "PAYMENT_SUBMITTED"
    assert len(order["payments"]) == 1 and order["payments"][0]["status"] == "SUBMITTED"
    assert order["payments"][0]["screenshot_file_id"] and order["payments"][0]["utr"] == "UTR123456789"


def test_screenshot_validation(client, seed):
    import io
    o = place(client, order_payload(seed["products"])).get_json()["data"]
    url = f"/api/public/track/{o['tracking_token']}/payment/screenshot"
    bad = client.post(url, data={"screenshot": (io.BytesIO(b"<?php echo 1;?>"), "x.php")}, content_type="multipart/form-data")
    assert bad.status_code == 400 and bad.get_json()["error"]["code"] == "INVALID_IMAGE"
    fake = client.post(url, data={"screenshot": (io.BytesIO(b"GIF89a not really"), "x.png")}, content_type="multipart/form-data")
    assert fake.status_code == 400
    none = client.post(url, data={}, content_type="multipart/form-data")
    assert none.status_code == 400
    big = io.BytesIO(b"\x89PNG\r\n\x1a\n" + b"0" * (5 * 1024 * 1024 + 10))
    assert client.post(url, data={"screenshot": (big, "big.png")}, content_type="multipart/form-data").status_code in (400, 413)


def test_screenshot_not_publicly_downloadable(client, admin, seed):
    o = place(client, order_payload(seed["products"])).get_json()["data"]
    client.post(f"/api/public/track/{o['tracking_token']}/payment/screenshot", data={"screenshot": (png_bytes(), "p.png")},
                content_type="multipart/form-data")
    fid = admin.get(f"/api/admin/orders/{o['id']}").get_json()["data"]["payments"][0]["screenshot_file_id"]
    assert client.get(f"/api/public/files/{fid}").status_code == 404
    assert client.get(f"/api/admin/files/{fid}").status_code == 401
    assert admin.get(f"/api/admin/files/{fid}").status_code == 200


# --------------------------------------------------------------- scenario 1

def test_scenario1_full_guest_upi_flow(app, client, admin, emp1, seed):
    o = place(client, order_payload(seed["products"], qty=(2, 1, 0))).get_json()["data"]
    tok, oid = o["tracking_token"], o["id"]
    # customer pays and submits the reference
    assert client.post(f"/api/public/track/{tok}/payment", json={"transaction_ref": "UPI9988776655"}).status_code == 201
    # not in delivery queue yet
    today_q = admin.get(f"/api/admin/deliveries?date={o['delivery_date']}").get_json()["data"]
    assert today_q["deliveries"] == []
    # confirming without verified payment is refused
    r = admin.post(f"/api/admin/orders/{oid}/confirm", json={})
    assert r.status_code == 409 and r.get_json()["error"]["code"] == "PAYMENT_NOT_VERIFIED"
    # verify: wrong amount rejected, right amount accepted
    pay = admin.get(f"/api/admin/orders/{oid}").get_json()["data"]["payments"][0]
    assert admin.post(f"/api/admin/payments/{pay['id']}/verify", json={"verified_amount": 100}).status_code == 422
    v = admin.post(f"/api/admin/payments/{pay['id']}/verify", json={"verified_amount": 140.0})
    assert v.status_code == 200
    vp = v.get_json()["data"]
    assert vp["status"] == "VERIFIED" and vp["verified_amount"] == 140 and vp["verified_by"] == seed["admin_id"] and vp["verified_at"]
    c = admin.post(f"/api/admin/orders/{oid}/confirm", json={})
    assert c.status_code == 200 and c.get_json()["data"]["status"] == "CONFIRMED"
    assert c.get_json()["data"]["payment_status"] == "VERIFIED"
    # delivery enters the queue, assign to employee
    q = admin.get(f"/api/admin/deliveries?date={o['delivery_date']}").get_json()["data"]
    assert len(q["deliveries"]) == 1
    d = q["deliveries"][0]
    assert d["delivery_status"] == "PENDING" and d["payment_status"] == "VERIFIED"
    a = admin.post("/api/admin/deliveries/assign", json={"delivery_ids": [d["id"]], "employee_id": seed["employees"][0]})
    assert a.status_code == 200 and a.get_json()["data"]["assigned"] == [d["id"]]
    # employee sees, accepts, completes
    mine = emp1.get("/api/employee/deliveries").get_json()["data"]
    assert [x["id"] for x in mine] == [d["id"]]
    assert mine[0]["maps_link"].startswith("https://www.google.com/maps")
    # cannot complete before accepting
    assert emp1.post(f"/api/employee/deliveries/{d['id']}/complete").status_code == 409
    assert emp1.post(f"/api/employee/deliveries/{d['id']}/accept").status_code == 200
    done = emp1.post(f"/api/employee/deliveries/{d['id']}/complete")
    assert done.status_code == 200 and done.get_json()["data"]["delivery_status"] == "DELIVERED"
    # order tracking now shows the delivered state and cannot be cancelled
    t = client.get(f"/api/public/track/{tok}").get_json()["data"]
    assert t["delivery_status"] == "DELIVERED" and t["status"] == "CONFIRMED" and t["payment_status"] == "VERIFIED"
    assert client.post(f"/api/public/track/{tok}/cancel", json={"reason": "changed mind"}).status_code == 409
    hist = emp1.get("/api/employee/completed").get_json()["data"]
    assert hist["summary"]["total_deliveries"] == 1 and hist["summary"]["total_cans"] == 3 and hist["summary"]["order_value"] == 140
    assert "not salary" in hist["summary"]["note"]


# --------------------------------------------------------------- scenario 2

def test_scenario2_credit_order_stays_unpaid(client, admin, emp1, seed):
    o = place(client, order_payload(seed["products"], qty=(0, 2, 0))).get_json()["data"]
    oid = o["id"]
    no_reason = admin.post(f"/api/admin/orders/{oid}/confirm", json={"authorization": "CREDIT"})
    assert no_reason.status_code == 422
    r = admin.post(f"/api/admin/orders/{oid}/confirm", json={"authorization": "CREDIT", "reason": "Regular customer, pays monthly"})
    assert r.status_code == 200
    order = r.get_json()["data"]
    assert order["status"] == "CONFIRMED" and order["payment_status"] == "CREDIT_APPROVED"
    d = admin.get(f"/api/admin/deliveries?date={o['delivery_date']}").get_json()["data"]["deliveries"][0]
    assert d["payment_status"] == "CREDIT_APPROVED"
    admin.post("/api/admin/deliveries/assign", json={"delivery_ids": [d["id"]], "employee_id": seed["employees"][0]})
    emp1.post(f"/api/employee/deliveries/{d['id']}/accept")
    assert emp1.post(f"/api/employee/deliveries/{d['id']}/complete").status_code == 200
    # payment must remain outstanding
    dash = admin.get("/api/admin/dashboard").get_json()["data"]
    assert dash["outstanding_payments"] == 120
    out = admin.get("/api/reports/admin/outstanding_payments").get_json()["data"]
    assert out["totals"]["amount"] == 120
    assert db().orders.find_one({"_id": __import__("bson").ObjectId(oid)})["payment_status"] == "CREDIT_APPROVED"
    # audit trail recorded the credit authorisation
    logs = admin.get("/api/admin/audit-logs?action=ORDER_CONFIRMED_WITHOUT_PAYMENT").get_json()["data"]
    assert len(logs) == 1 and logs[0]["details"]["reason"].startswith("Regular")
    # later the admin records the cash settlement
    rec = admin.post("/api/admin/payments/record", json={"ref_type": "ORDER", "ref_id": oid, "amount": 120, "method": "CASH"})
    assert rec.status_code == 201
    assert admin.get("/api/admin/dashboard").get_json()["data"]["outstanding_payments"] == 0


def test_pay_on_delivery_keeps_pending(client, admin, seed):
    o = place(client, order_payload(seed["products"])).get_json()["data"]
    r = admin.post(f"/api/admin/orders/{o['id']}/confirm", json={"authorization": "PAY_ON_DELIVERY", "reason": "Pays cash on arrival"})
    assert r.status_code == 200 and r.get_json()["data"]["payment_status"] == "PENDING"


def test_reject_order_never_enters_queue(client, admin, seed):
    o = place(client, order_payload(seed["products"])).get_json()["data"]
    assert admin.post(f"/api/admin/orders/{o['id']}/reject", json={"reason": "x"}).status_code == 422
    r = admin.post(f"/api/admin/orders/{o['id']}/reject", json={"reason": "Outside service area"})
    assert r.status_code == 200 and r.get_json()["data"]["status"] == "REJECTED"
    assert admin.get(f"/api/admin/deliveries?date={o['delivery_date']}&include_cancelled=1").get_json()["data"]["deliveries"] == []
    # cannot confirm after rejection, nor reject twice
    assert admin.post(f"/api/admin/orders/{o['id']}/confirm", json={"authorization": "CREDIT", "reason": "abc"}).status_code == 409
    assert admin.post(f"/api/admin/orders/{o['id']}/reject", json={"reason": "again"}).status_code == 409


def test_rejected_payment_allows_resubmission(client, admin, seed):
    o = place(client, order_payload(seed["products"])).get_json()["data"]
    client.post(f"/api/public/track/{o['tracking_token']}/payment", json={"transaction_ref": "FAKE123456"})
    pay = admin.get(f"/api/admin/orders/{o['id']}").get_json()["data"]["payments"][0]
    assert admin.post(f"/api/admin/payments/{pay['id']}/reject", json={"reason": "Amount not received"}).status_code == 200
    assert admin.get(f"/api/admin/orders/{o['id']}").get_json()["data"]["payment_status"] == "FAILED"
    assert client.post(f"/api/public/track/{o['tracking_token']}/payment", json={"transaction_ref": "REAL9999999"}).status_code == 201


def test_duplicate_transaction_reference_blocked(client, admin, seed):
    o1 = place(client, order_payload(seed["products"])).get_json()["data"]
    o2 = place(client, order_payload(seed["products"], mobile="9444444470")).get_json()["data"]
    client.post(f"/api/public/track/{o1['tracking_token']}/payment", json={"transaction_ref": "SAMEUTR12345"})
    pay = admin.get(f"/api/admin/orders/{o1['id']}").get_json()["data"]["payments"][0]
    admin.post(f"/api/admin/payments/{pay['id']}/verify", json={"verified_amount": 140})
    r = client.post(f"/api/public/track/{o2['tracking_token']}/payment", json={"transaction_ref": "SAMEUTR12345"})
    assert r.status_code == 409


# ------------------------------------------------------------ cancellation

def test_guest_cancels_pending_order_directly(client, admin, seed):
    o = place(client, order_payload(seed["products"])).get_json()["data"]
    r = client.post(f"/api/public/track/{o['tracking_token']}/cancel", json={"reason": "Ordered by mistake"})
    assert r.status_code == 200 and r.get_json()["data"]["outcome"] == "CANCELLED"
    assert admin.get(f"/api/admin/orders/{o['id']}").get_json()["data"]["status"] == "CANCELLED"


def test_confirmed_order_cancellation_needs_admin_approval(client, admin, seed):
    o = place(client, order_payload(seed["products"], hours=30)).get_json()["data"]
    admin.post(f"/api/admin/orders/{o['id']}/confirm", json={"authorization": "CREDIT", "reason": "Trusted"})
    r = client.post(f"/api/public/track/{o['tracking_token']}/cancel", json={"reason": "Travelling"})
    assert r.status_code == 200 and r.get_json()["data"]["outcome"] == "REQUESTED"
    assert client.post(f"/api/public/track/{o['tracking_token']}/cancel", json={"reason": "again"}).status_code == 409
    reqs = admin.get("/api/admin/cancellation-requests").get_json()["data"]
    assert len(reqs) == 1 and reqs[0]["kind"] == "ORDER"
    rejected = admin.post(f"/api/admin/orders/{o['id']}/cancellation", json={"approve": False, "note": "Already dispatched"})
    assert rejected.get_json()["data"]["cancellation"]["status"] == "REJECTED"
    # request again then approve
    client.post(f"/api/public/track/{o['tracking_token']}/cancel", json={"reason": "Travelling again"})
    ap = admin.post(f"/api/admin/orders/{o['id']}/cancellation", json={"approve": True})
    data_ = ap.get_json()["data"]
    assert data_["status"] == "CANCELLED" and data_["delivery_status"] == "CANCELLED"
    assert data_["cancellation"]["requested_at"] and data_["cancellation"]["resolved_by"] and data_["cancellation"]["cancelled_at"]
    # the delivery is gone from the default queue
    assert admin.get(f"/api/admin/deliveries?date={o['delivery_date']}").get_json()["data"]["deliveries"] == []


def test_cancellation_blocked_close_to_delivery(client, admin, seed):
    admin.put("/api/admin/settings", json={"customer_cancel_cutoff_minutes": 360})
    o = place(client, order_payload(seed["products"], hours=4.2)).get_json()["data"]
    admin.post(f"/api/admin/orders/{o['id']}/confirm", json={"authorization": "CREDIT", "reason": "Trusted"})
    r = client.post(f"/api/public/track/{o['tracking_token']}/cancel", json={"reason": "late"})
    assert r.status_code == 409


# ------------------------------------------------------- scenario 4, 7, 8

def _confirmed_delivery(client, admin, seed, mobile="9444444480", qty=(1, 0, 0)):
    o = place(client, order_payload(seed["products"], qty=qty, mobile=mobile)).get_json()["data"]
    admin.post(f"/api/admin/orders/{o['id']}/confirm", json={"authorization": "CREDIT", "reason": "Trusted customer"})
    d = admin.get(f"/api/admin/deliveries?date={o['delivery_date']}&q={o['order_ref']}").get_json()["data"]["deliveries"][0]
    return o, d


def test_scenario4_rejection_and_reassignment(client, admin, emp1, emp2, seed):
    o, d = _confirmed_delivery(client, admin, seed)
    admin.post("/api/admin/deliveries/assign", json={"delivery_ids": [d["id"]], "employee_id": seed["employees"][0]})
    # rejection requires a reason
    assert emp1.post(f"/api/employee/deliveries/{d['id']}/reject", json={}).status_code == 422
    assert emp1.post(f"/api/employee/deliveries/{d['id']}/reject", json={"reason": "ab"}).status_code == 422
    r = emp1.post(f"/api/employee/deliveries/{d['id']}/reject", json={"reason": "Vehicle breakdown"})
    assert r.status_code == 200
    # returned to unassigned queue, history preserved, admin notified
    q = admin.get(f"/api/admin/deliveries?date={o['delivery_date']}&assigned=no").get_json()["data"]["deliveries"]
    assert len(q) == 1 and q[0]["delivery_status"] == "REJECTED" and q[0]["employee_id"] is None
    assert q[0]["last_rejection"]["reason"] == "Vehicle breakdown" and q[0]["last_rejection"]["at"]
    notes = admin.get("/api/notifications").get_json()["data"]
    assert any(n["kind"] == "DELIVERY_REJECTED" and "Vehicle breakdown" in n["message"] for n in notes)
    detail = admin.get(f"/api/admin/deliveries/{d['id']}").get_json()["data"]
    assert detail["assignments"][0]["status"] == "REJECTED" and detail["assignments"][0]["rejection_reason"] == "Vehicle breakdown"
    # the rejecting employee no longer sees it and cannot act on it
    assert emp1.get("/api/employee/deliveries").get_json()["data"] == []
    assert emp1.post(f"/api/employee/deliveries/{d['id']}/accept").status_code == 404
    rej = emp1.get("/api/employee/rejected").get_json()["data"]
    assert len(rej) == 1 and rej[0]["reason"] == "Vehicle breakdown"
    # only admin reassigns; second employee completes
    assert emp1.post("/api/admin/deliveries/assign", json={"delivery_ids": [d["id"]], "employee_id": seed["employees"][1]}).status_code == 403
    assert admin.post("/api/admin/deliveries/assign", json={"delivery_ids": [d["id"]], "employee_id": seed["employees"][1]}).status_code == 200
    assert emp2.post(f"/api/employee/deliveries/{d['id']}/accept").status_code == 200
    assert emp2.post(f"/api/employee/deliveries/{d['id']}/complete").status_code == 200
    detail = admin.get(f"/api/admin/deliveries/{d['id']}").get_json()["data"]
    assert [a["status"] for a in detail["assignments"]] == ["COMPLETED", "REJECTED"]
    assert detail["delivery_status"] == "DELIVERED" and detail["employee_name"] == "Suresh"
    # completed deliveries cannot be reassigned
    assert admin.post("/api/admin/deliveries/assign", json={"delivery_ids": [d["id"]], "employee_id": seed["employees"][0]}).status_code == 409


def test_reassign_between_employees_and_bulk_assign(client, admin, emp1, emp2, seed):
    ds = [_confirmed_delivery(client, admin, seed, mobile=f"94444445{i:02d}")[1] for i in range(3)]
    ids = [d["id"] for d in ds]
    res = admin.post("/api/admin/deliveries/assign", json={"delivery_ids": ids, "employee_id": seed["employees"][0]}).get_json()["data"]
    assert len(res["assigned"]) == 3
    assert len(emp1.get("/api/employee/deliveries").get_json()["data"]) == 3
    admin.post("/api/admin/deliveries/assign", json={"delivery_ids": [ids[0]], "employee_id": seed["employees"][1]})
    assert len(emp1.get("/api/employee/deliveries").get_json()["data"]) == 2
    assert len(emp2.get("/api/employee/deliveries").get_json()["data"]) == 1
    summary = admin.get(f"/api/admin/deliveries?date={ds[0]['delivery_date']}").get_json()["data"]["summary"]
    assert {e["employee_name"]: e["deliveries"] for e in summary["by_employee"]} == {"Ramesh": 2, "Suresh": 1}
    # inactive employees can't be assigned
    admin.post(f"/api/admin/employees/{seed['employees'][2]}/deactivate")
    assert admin.post("/api/admin/deliveries/assign", json={"delivery_ids": ids, "employee_id": seed["employees"][2]}).status_code == 409


def test_scenario7_customer_cannot_access_other_customers_order(app, client, seed, cust1, cust2):
    r = cust1.post("/api/public/orders", json=order_payload(seed["products"], mobile="9333333331", name="Anita Gupta"))
    assert r.status_code == 201
    oid = r.get_json()["data"]["id"]
    assert cust1.get(f"/api/customer/orders/{oid}").status_code == 200
    for method, url, kw in [("get", f"/api/customer/orders/{oid}", {}), ("get", f"/api/customer/orders/{oid}/qr.png", {}),
                            ("post", f"/api/customer/orders/{oid}/cancel", {"json": {"reason": "mean"}}),
                            ("post", f"/api/customer/orders/{oid}/payment", {"json": {"transaction_ref": "ABCDEF123"}})]:
        resp = getattr(cust2, method)(url, **kw)
        assert resp.status_code == 404, (url, resp.status_code)
    assert cust2.get("/api/customer/orders").get_json()["data"] == []
    assert len(cust1.get("/api/customer/orders").get_json()["data"]) == 1
    # sequential / guessed ids do not leak either
    assert cust2.get("/api/customer/orders/000000000000000000000000").status_code == 404
    assert cust2.get("/api/customer/orders/not-an-id").status_code == 404


def test_scenario8_employee_cannot_access_other_employees_delivery(client, admin, emp1, emp2, seed):
    o, d = _confirmed_delivery(client, admin, seed)
    admin.post("/api/admin/deliveries/assign", json={"delivery_ids": [d["id"]], "employee_id": seed["employees"][0]})
    assert emp1.get(f"/api/employee/deliveries/{d['id']}").status_code == 200
    for method, url, kw in [("get", f"/api/employee/deliveries/{d['id']}", {}),
                            ("post", f"/api/employee/deliveries/{d['id']}/accept", {}),
                            ("post", f"/api/employee/deliveries/{d['id']}/reject", {"json": {"reason": "not mine"}}),
                            ("post", f"/api/employee/deliveries/{d['id']}/complete", {})]:
        assert getattr(emp2, method)(url, **kw).status_code == 404, url
    assert emp2.get("/api/employee/deliveries").get_json()["data"] == []
    assert emp2.get("/api/employee/completed").get_json()["data"]["deliveries"] == []
    # employees cannot hit admin actions
    assert emp2.post("/api/admin/deliveries/assign", json={"delivery_ids": [d["id"]], "employee_id": seed["employees"][1]}).status_code == 403
    assert emp2.get("/api/admin/payments").status_code == 403
    # the employee view does not expose payment records / other customers
    view = emp1.get(f"/api/employee/deliveries/{d['id']}").get_json()["data"]
    assert "payments" not in view and view["customer"]["mobile"] == "9444444480"


def test_logged_in_customer_sees_orders_and_links_guest_orders(app, client, seed, cust1):
    guest = place(client, order_payload(seed["products"], mobile="9333333331")).get_json()["data"]
    assert cust1.get("/api/customer/orders").get_json()["data"] == []
    linked = cust1.post("/api/customer/link-guest-orders", json={}).get_json()["data"]["linked"]
    assert linked == 1
    assert [o["id"] for o in cust1.get("/api/customer/orders").get_json()["data"]] == [guest["id"]]


def test_customer_addresses_crud_and_isolation(client, seed, cust1, cust2):
    addr = {"label": "Home", "house_no": "12", "colony": "Mansarovar", "floor": "1"}
    a = cust1.post("/api/customer/addresses", json=addr)
    assert a.status_code == 201 and a.get_json()["data"]["is_default"] is True
    aid = a.get_json()["data"]["id"]
    assert cust2.put(f"/api/customer/addresses/{aid}", json=addr).status_code == 404
    assert cust2.delete(f"/api/customer/addresses/{aid}").status_code == 404
    assert cust1.delete(f"/api/customer/addresses/{aid}").status_code == 200
    assert cust1.post("/api/customer/addresses", json={**addr, "floor": ""}).status_code == 422


def test_products_admin_configuration(client, admin, seed):
    pub = client.get("/api/public/products").get_json()["data"]
    assert [p["name"] for p in pub] == ["Quality 1", "Quality 2", "Quality 3"]
    r = admin.put(f"/api/admin/products/{seed['products'][1]}", json={"name": "Quality 2 Premium", "price": 65.5, "display_order": 9,
                                                                    "description": "RO"})
    assert r.status_code == 200
    pub = client.get("/api/public/products").get_json()["data"]
    assert pub[-1]["name"] == "Quality 2 Premium" and pub[-1]["price"] == 65.5
    assert admin.put(f"/api/admin/products/{seed['products'][1]}", json={"price": -5}).status_code == 422
    up = admin.post("/api/admin/uploads", data={"file": (png_bytes(), "bottle.png"), "purpose": "product_image"},
                    content_type="multipart/form-data")
    assert up.status_code == 201
    fid = up.get_json()["data"]["file_id"]
    admin.put(f"/api/admin/products/{seed['products'][0]}", json={"image_file_id": fid})
    assert client.get(f"/api/public/files/{fid}").status_code == 200
    log = admin.get("/api/admin/audit-logs?action=PRODUCT_UPDATED").get_json()["data"]
    assert len(log) >= 2
