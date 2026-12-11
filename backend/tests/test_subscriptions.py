"""Monthly subscriptions: approval, daily generation, idempotency, catch-up, cancellation."""
from datetime import timedelta

from bson import ObjectId

from app.db import db
from app.scheduler.runner import run_cycle
from app.services import subscriptions as sub_svc
from app.utils import timeutils
from app.utils.timeutils import to_local, today_local, utcnow

from .conftest import customer_login


def tomorrow():
    return (today_local("Asia/Kolkata") + timedelta(days=1)).isoformat()


def sub_payload(products, qty=(1, 2, 0), start=None, time="07:30"):
    return {
        "address": {"house_no": "C-9", "colony": "Malviya Nagar", "floor": "1", "landmark": "Temple"},
        "items": [{"product_id": p, "quantity": q} for p, q in zip(products, qty)],
        "start_date": start or tomorrow(), "preferred_time": time, "instructions": "Ring the bell",
    }


def create_sub(cust, seed, **kw):
    r = cust.post("/api/customer/subscriptions", json=sub_payload(seed["products"], **kw))
    assert r.status_code == 201, r.get_json()
    return r.get_json()["data"]


def deliveries_of(sub_id):
    return list(db().deliveries.find({"subscription_id": ObjectId(sub_id)}).sort("delivery_date", 1))


def test_subscription_creation_validation(cust1, client, seed):
    assert cust1.post("/api/customer/subscriptions", json=sub_payload(seed["products"], qty=(0, 0, 0))).status_code == 422
    assert cust1.post("/api/customer/subscriptions", json=sub_payload(seed["products"], start="2020-01-01")).status_code == 422
    far = (today_local("Asia/Kolkata") + timedelta(days=60)).isoformat()
    assert cust1.post("/api/customer/subscriptions", json=sub_payload(seed["products"], start=far)).status_code == 422
    assert cust1.post("/api/customer/subscriptions", json=sub_payload(seed["products"], time="7:3")).status_code == 422
    # subscriptions need an account
    assert client.post("/api/customer/subscriptions", json=sub_payload(seed["products"])).status_code == 401


def test_scenario3_subscription_to_completed_deliveries(app, cust1, admin, emp1, emp2, seed):
    sub = create_sub(cust1, seed)
    assert sub["status"] == "PENDING_APPROVAL" and sub["sub_ref"].startswith("SUB-")
    assert deliveries_of(sub["id"]) == []  # nothing generated before approval
    assert any(n["kind"] == "NEW_SUBSCRIPTION" for n in admin.get("/api/notifications").get_json()["data"])

    ap = admin.post(f"/api/admin/subscriptions/{sub['id']}/approve", json={})
    assert ap.status_code == 200 and ap.get_json()["data"]["status"] == "ACTIVE"
    ds = deliveries_of(sub["id"])
    # tomorrow .. today+7  => 7 days
    assert [d["delivery_date"] for d in ds] == [(today_local("Asia/Kolkata") + timedelta(days=i)).isoformat() for i in range(1, 8)]
    d0 = ds[0]
    assert d0["type"] == "SUBSCRIPTION" and d0["order_id"] is None
    assert d0["total_cans"] == 3 and d0["total_amount"] == 1 * 40 + 2 * 60
    assert d0["address"]["colony"] == "Malviya Nagar" and d0["customer"]["name"] == "Anita Gupta"
    assert d0["delivery_time"] == "07:30" and d0["payment_status"] == "PENDING" and d0["delivery_status"] == "PENDING"
    assert d0["items"][0]["unit_price"] == 40

    # they appear in the admin's delivery queue alongside one-time orders
    q = admin.get(f"/api/admin/deliveries?date={tomorrow()}").get_json()["data"]
    assert len(q["deliveries"]) == 1 and q["deliveries"][0]["type"] == "SUBSCRIPTION"
    assert admin.get(f"/api/admin/deliveries?date={tomorrow()}&type=ONE_TIME").get_json()["data"]["deliveries"] == []

    # day 1 -> employee 1, day 2 -> employee 2
    ids = [str(d["_id"]) for d in ds[:2]]
    admin.post("/api/admin/deliveries/assign", json={"delivery_ids": [ids[0]], "employee_id": seed["employees"][0]})
    admin.post("/api/admin/deliveries/assign", json={"delivery_ids": [ids[1]], "employee_id": seed["employees"][1]})
    emp1.post(f"/api/employee/deliveries/{ids[0]}/accept")
    assert emp1.post(f"/api/employee/deliveries/{ids[0]}/complete").status_code == 200
    emp2.post(f"/api/employee/deliveries/{ids[1]}/accept")
    assert emp2.post(f"/api/employee/deliveries/{ids[1]}/complete").status_code == 200
    states = [d["delivery_status"] for d in deliveries_of(sub["id"])]
    assert states[:2] == ["DELIVERED", "DELIVERED"] and set(states[2:]) == {"PENDING"}
    # per-delivery billing: each day has its own payable amount and can be settled independently
    rec = admin.post("/api/admin/payments/record", json={"ref_type": "DELIVERY", "ref_id": ids[0], "amount": 160, "method": "CASH"})
    assert rec.status_code == 201
    dd = deliveries_of(sub["id"])
    assert dd[0]["payment_status"] == "VERIFIED" and dd[1]["payment_status"] == "PENDING"
    assert admin.get("/api/admin/dashboard").get_json()["data"]["outstanding_payments"] == 160  # day 2 delivered but unpaid
    # customer view
    detail = cust1.get(f"/api/customer/subscriptions/{sub['id']}").get_json()["data"]
    assert detail["totals"]["delivered"] == 2 and len(detail["deliveries"]) == 7


def test_subscription_requires_ownership(cust1, cust2, seed):
    sub = create_sub(cust1, seed)
    assert cust2.get(f"/api/customer/subscriptions/{sub['id']}").status_code == 404
    assert cust2.post(f"/api/customer/subscriptions/{sub['id']}/cancel", json={"reason": "no no"}).status_code == 404
    assert cust2.get("/api/customer/subscriptions").get_json()["data"] == []


def test_generation_is_idempotent_no_duplicates(app, cust1, admin, seed):
    sub = create_sub(cust1, seed)
    admin.post(f"/api/admin/subscriptions/{sub['id']}/approve", json={})
    before = len(deliveries_of(sub["id"]))
    for _ in range(3):
        run_cycle()
        sub_svc.generate_all()
    assert len(deliveries_of(sub["id"])) == before == 7
    # the database itself refuses duplicates even if the cursor is reset
    db().subscriptions.update_one({"_id": ObjectId(sub["id"])}, {"$set": {"generated_through": None}})
    assert sub_svc.generate_all()["created"] == 0
    assert len(deliveries_of(sub["id"])) == 7
    from pymongo.errors import DuplicateKeyError
    import pytest
    d = deliveries_of(sub["id"])[0]
    clone = {k: v for k, v in d.items() if k != "_id"}
    with pytest.raises(DuplicateKeyError):
        db().deliveries.insert_one(clone)


def test_scheduler_catches_up_after_downtime(app, cust1, admin, seed):
    sub = create_sub(cust1, seed)
    admin.post(f"/api/admin/subscriptions/{sub['id']}/approve", json={})
    assert len(deliveries_of(sub["id"])) == 7
    # scheduler is down for 5 days
    timeutils.set_now(utcnow() + timedelta(days=5))
    summary = run_cycle()
    assert summary["created"] == 5 and not summary["errors"]
    days = [d["delivery_date"] for d in deliveries_of(sub["id"])]
    start = today_local("Asia/Kolkata") - timedelta(days=5) + timedelta(days=1)
    assert days == [(start + timedelta(days=i)).isoformat() for i in range(12)]  # contiguous, unique
    assert len(days) == len(set(days))
    assert run_cycle()["created"] == 0
    status = db().settings.find_one({"_id": "scheduler_status"})
    assert status["last_run_at"] and status["last_summary"]["created"] == 0


def test_scheduler_lease_prevents_parallel_runs(app, seed):
    from app.scheduler import runner
    assert runner._acquire_lock(60) is True
    assert run_cycle() == {"skipped": True}
    runner._release_lock()
    assert "skipped" not in run_cycle()


def test_price_snapshot_per_generated_day(app, cust1, admin, seed):
    sub = create_sub(cust1, seed, qty=(1, 0, 0))
    admin.post(f"/api/admin/subscriptions/{sub['id']}/approve", json={})
    admin.put(f"/api/admin/products/{seed['products'][0]}", json={"price": 50})
    timeutils.set_now(utcnow() + timedelta(days=3))
    run_cycle()
    prices = {d["delivery_date"]: d["total_amount"] for d in deliveries_of(sub["id"])}
    ordered = [prices[k] for k in sorted(prices)]
    assert ordered[:7] == [40.0] * 7 and ordered[7:] == [50.0] * (len(ordered) - 7)


def test_scenario5_cancellation_request_approved(app, cust1, admin, emp1, seed):
    sub = create_sub(cust1, seed)
    admin.post(f"/api/admin/subscriptions/{sub['id']}/approve", json={})
    ds = deliveries_of(sub["id"])
    first = str(ds[0]["_id"])
    admin.post("/api/admin/deliveries/assign", json={"delivery_ids": [first], "employee_id": seed["employees"][0]})
    emp1.post(f"/api/employee/deliveries/{first}/accept")
    emp1.post(f"/api/employee/deliveries/{first}/complete")
    # customer requests cancellation; nothing changes until approved
    r = cust1.post(f"/api/customer/subscriptions/{sub['id']}/cancel", json={"reason": "Moving to another city"})
    assert r.status_code == 200 and r.get_json()["data"]["outcome"] == "REQUESTED"
    assert db().subscriptions.find_one({"_id": ObjectId(sub["id"])})["status"] == "ACTIVE"
    assert cust1.post(f"/api/customer/subscriptions/{sub['id']}/cancel", json={"reason": "again please"}).status_code == 409
    reqs = admin.get("/api/admin/cancellation-requests").get_json()["data"]
    assert reqs[0]["kind"] == "SUBSCRIPTION" and reqs[0]["reason"] == "Moving to another city"
    # simulate time passing: day 1 delivery is "today" and already completed
    timeutils.set_now(utcnow() + timedelta(days=1))
    ap = admin.post(f"/api/admin/subscriptions/{sub['id']}/cancellation", json={"approve": True})
    assert ap.status_code == 200 and ap.get_json()["data"]["status"] == "CANCELLED"
    states = {d["delivery_date"]: d["delivery_status"] for d in deliveries_of(sub["id"])}
    ordered = [states[k] for k in sorted(states)]
    assert ordered[0] == "DELIVERED"        # completed delivery untouched
    assert set(ordered[1:]) == {"CANCELLED"}  # NEXT_DAY policy: everything after "today" is cancelled
    # future generation stops
    timeutils.set_now(utcnow() + timedelta(days=10))
    assert run_cycle()["created"] == 0
    assert len(deliveries_of(sub["id"])) == 7
    hist = [h["event"] for h in db().subscriptions.find_one({"_id": ObjectId(sub["id"])})["history"]]
    assert hist == ["CREATED", "APPROVED", "CANCELLATION_REQUESTED", "CANCELLED"]
    assert admin.get("/api/admin/audit-logs?action=SUBSCRIPTION_CANCELLED").get_json()["data"]


def test_cancellation_request_rejected_keeps_subscription(cust1, admin, seed):
    sub = create_sub(cust1, seed)
    admin.post(f"/api/admin/subscriptions/{sub['id']}/approve", json={})
    cust1.post(f"/api/customer/subscriptions/{sub['id']}/cancel", json={"reason": "Too expensive"})
    r = admin.post(f"/api/admin/subscriptions/{sub['id']}/cancellation", json={"approve": False, "note": "Discount offered"})
    assert r.get_json()["data"]["status"] == "ACTIVE" and r.get_json()["data"]["cancellation"]["status"] == "REJECTED"
    assert len([d for d in deliveries_of(sub["id"]) if d["delivery_status"] == "CANCELLED"]) == 0


def test_admin_direct_cancel_immediate(cust1, admin, seed):
    sub = create_sub(cust1, seed, start=(today_local("Asia/Kolkata") + timedelta(days=1)).isoformat())
    admin.post(f"/api/admin/subscriptions/{sub['id']}/approve", json={})
    r = admin.post(f"/api/admin/subscriptions/{sub['id']}/cancel", json={"reason": "Non payment", "effective": "IMMEDIATE"})
    assert r.status_code == 200
    assert {d["delivery_status"] for d in deliveries_of(sub["id"])} == {"CANCELLED"}
    assert admin.post(f"/api/admin/subscriptions/{sub['id']}/cancel", json={"reason": "again please"}).status_code == 409


def test_pending_subscription_cancel_and_reject(cust1, admin, seed):
    s1 = create_sub(cust1, seed)
    r = cust1.post(f"/api/customer/subscriptions/{s1['id']}/cancel", json={"reason": "Created by mistake"})
    assert r.get_json()["data"]["outcome"] == "CANCELLED"
    s2 = create_sub(cust1, seed)
    assert admin.post(f"/api/admin/subscriptions/{s2['id']}/reject", json={"reason": "Outside area"}).status_code == 200
    assert admin.post(f"/api/admin/subscriptions/{s2['id']}/approve", json={}).status_code == 409


def test_pause_and_resume(cust1, admin, seed):
    sub = create_sub(cust1, seed)
    admin.post(f"/api/admin/subscriptions/{sub['id']}/approve", json={})
    assert admin.post(f"/api/admin/subscriptions/{sub['id']}/pause", json={"reason": "Customer travelling"}).status_code == 200
    assert {d["delivery_status"] for d in deliveries_of(sub["id"])} == {"CANCELLED"}
    assert run_cycle()["created"] == 0  # paused subscriptions generate nothing
    assert admin.post(f"/api/admin/subscriptions/{sub['id']}/resume", json={}).status_code == 200
    assert {d["delivery_status"] for d in deliveries_of(sub["id"])} == {"PENDING"}
    assert len(deliveries_of(sub["id"])) == 7


def test_individual_delivery_cancellation_is_independent(cust1, admin, seed):
    sub = create_sub(cust1, seed)
    admin.post(f"/api/admin/subscriptions/{sub['id']}/approve", json={})
    d = deliveries_of(sub["id"])[3]
    r = cust1.post(f"/api/customer/deliveries/{d['_id']}/cancel", json={"reason": "Out of town that day"})
    assert r.status_code == 200
    assert db().deliveries.find_one({"_id": d["_id"]})["delivery_status"] == "PENDING"  # needs admin approval
    ap = admin.post(f"/api/admin/deliveries/{d['_id']}/cancellation", json={"approve": True})
    assert ap.status_code == 200
    states = [x["delivery_status"] for x in deliveries_of(sub["id"])]
    assert states.count("CANCELLED") == 1 and db().subscriptions.find_one({"_id": ObjectId(sub["id"])})["status"] == "ACTIVE"
    # a different customer cannot touch it
    other = customer_login(admin.client.application, "9555555551", "Other Person")
    assert other.post(f"/api/customer/deliveries/{d['_id']}/cancel", json={"reason": "not mine"}).status_code == 404


def test_admin_edit_updates_future_deliveries_only(cust1, admin, emp1, seed):
    sub = create_sub(cust1, seed, qty=(1, 0, 0))
    admin.post(f"/api/admin/subscriptions/{sub['id']}/approve", json={})
    ds = deliveries_of(sub["id"])
    first = str(ds[0]["_id"])
    admin.post("/api/admin/deliveries/assign", json={"delivery_ids": [first], "employee_id": seed["employees"][0]})
    emp1.post(f"/api/employee/deliveries/{first}/accept")
    emp1.post(f"/api/employee/deliveries/{first}/complete")
    r = admin.put(f"/api/admin/subscriptions/{sub['id']}", json={"items": [{"product_id": seed["products"][0], "quantity": 3}]})
    assert r.status_code == 200
    after = deliveries_of(sub["id"])
    assert after[0]["total_cans"] == 1 and after[0]["delivery_status"] == "DELIVERED"  # completed untouched
    assert all(d["total_cans"] == 3 for d in after[1:])
