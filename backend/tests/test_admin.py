"""Admin dashboard, employee/customer management, reports + CSV, settings, notifications."""
import threading
from datetime import timedelta

from bson import ObjectId

from app.db import db
from app.utils.timeutils import today_local

from .conftest import EMP_PW, customer_login, order_payload
from .test_orders import place, _confirmed_delivery


def test_dashboard_metrics_combine_orders_and_subscriptions(app, client, admin, cust1, seed):
    o, d = _confirmed_delivery(client, admin, seed, qty=(2, 1, 0))
    p2 = place(client, order_payload(seed["products"], qty=(0, 0, 3), mobile="9444444490")).get_json()["data"]  # pending
    dash = admin.get("/api/admin/dashboard").get_json()["data"]
    assert dash["pending_order_approvals"] == 1 and dash["pending_payment_verifications"] == 0
    # the confirmed order is for a slot ~5h ahead, which may fall on today or tomorrow in IST
    q = admin.get(f"/api/admin/deliveries?date={o['delivery_date']}").get_json()["data"]
    assert q["summary"]["total_cans"] == 3
    assert [r["quantity"] for r in q["summary"]["by_product"]] == [2, 1]
    assert q["deliveries"][0]["customer"]["name"] == "Guest Customer"
    assert "B-24" in q["deliveries"][0]["address_text"]


def test_delivery_queue_filters(client, admin, seed):
    a = _confirmed_delivery(client, admin, seed, mobile="9444444501", qty=(1, 0, 0))
    b = _confirmed_delivery(client, admin, seed, mobile="9444444502", qty=(0, 2, 0))
    date = a[0]["delivery_date"]
    base = f"/api/admin/deliveries?date={date}"
    count = lambda qs: len(admin.get(base + qs).get_json()["data"]["deliveries"])
    assert count("") == 2
    assert count("&mobile=9444444501") == 1
    assert count("&product_id=" + seed["products"][1]) == 1
    assert count("&colony=vaishali") == 2 and count("&colony=nowhere") == 0
    assert count("&assigned=no") == 2 and count("&assigned=yes") == 0
    assert count("&customer=guest") == 2 and count("&status=DELIVERED") == 0
    assert count("&type=SUBSCRIPTION") == 0
    admin.post("/api/admin/deliveries/assign", json={"delivery_ids": [a[1]["id"]], "employee_id": seed["employees"][0]})
    assert count("&assigned=yes") == 1 and count("&employee_id=" + seed["employees"][0]) == 1


def test_concurrent_assignment_is_atomic(client, admin, seed):
    o, d = _confirmed_delivery(client, admin, seed)
    app = admin.client.application
    results = []

    def worker(i):
        api = admin.client.application.test_client()
        r = api.post("/api/admin/deliveries/assign", json={"delivery_ids": [d["id"]], "employee_id": seed["employees"][i % 3]},
                     headers={"Authorization": f"Bearer {admin.token}"})
        results.append(r.status_code)

    threads = [threading.Thread(target=worker, args=(i,)) for i in range(6)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    doc = db().deliveries.find_one({"_id": ObjectId(d["id"])})
    active = list(db().assignments.find({"delivery_id": doc["_id"], "status": "ASSIGNED"}))
    assert len(active) == 1 and active[0]["_id"] == doc["assignment_id"]


def test_employee_management(client, admin, seed):
    r = admin.post("/api/admin/employees", json={"full_name": "New Boy", "mobile": "9777777771", "employee_code": "e77",
                                                 "password": "Password#123", "address": "Jaipur", "joining_date": "2026-01-05"})
    assert r.status_code == 201 and r.get_json()["data"]["employee_code"] == "E77"
    dup = admin.post("/api/admin/employees", json={"full_name": "Dup", "mobile": "9777777772", "employee_code": "E77", "password": "Password#123"})
    assert dup.status_code == 409
    weak = admin.post("/api/admin/employees", json={"full_name": "Weak", "mobile": "9777777773", "employee_code": "E78", "password": "short"})
    assert weak.status_code == 422
    same_mobile = admin.post("/api/admin/employees", json={"full_name": "Same", "mobile": "9777777771", "employee_code": "E79", "password": "Password#123"})
    assert same_mobile.status_code == 409
    eid = r.get_json()["data"]["id"]
    # the new employee can log in, then gets deactivated and locked out
    assert client.post("/api/auth/staff/login", json={"identifier": "E77", "password": "Password#123"}).status_code == 200
    assert admin.post(f"/api/admin/employees/{eid}/deactivate").status_code == 200
    assert client.post("/api/auth/staff/login", json={"identifier": "E77", "password": "Password#123"}).status_code == 403
    admin.post(f"/api/admin/employees/{eid}/activate")
    admin.post(f"/api/admin/employees/{eid}/reset-password", json={"new_password": "BrandNew#456"})
    assert client.post("/api/auth/staff/login", json={"identifier": "E77", "password": "Password#123"}).status_code == 401
    assert client.post("/api/auth/staff/login", json={"identifier": "E77", "password": "BrandNew#456"}).status_code == 200
    assert admin.put(f"/api/admin/employees/{eid}", json={"full_name": "Renamed", "employment_status": "ON_LEAVE"}).status_code == 200
    listing = admin.get("/api/admin/employees").get_json()["data"]
    assert len(listing) == 4  # no hardcoded employee count
    detail = admin.get(f"/api/admin/employees/{eid}").get_json()["data"]
    assert detail["employee"]["full_name"] == "Renamed" and detail["open_assignments"] == 0
    # an employee on leave cannot be assigned
    o, d = _confirmed_delivery(client, admin, seed)
    assert admin.post("/api/admin/deliveries/assign", json={"delivery_ids": [d["id"]], "employee_id": eid}).status_code == 409


def test_deactivated_employee_session_is_invalidated(app, client, admin, emp1, seed):
    assert emp1.get("/api/employee/dashboard").status_code == 200
    admin.post(f"/api/admin/employees/{seed['employees'][0]}/deactivate")
    assert emp1.get("/api/employee/dashboard").status_code == 401


def test_customer_management(app, client, admin, cust1, seed):
    o = cust1.post("/api/public/orders", json=order_payload(seed["products"], mobile="9333333331", name="Anita Gupta")).get_json()["data"]
    place(client, order_payload(seed["products"], mobile="9888888881", name="Walk In"))
    lst = admin.get("/api/admin/customers?q=anita").get_json()["data"]
    assert len(lst) == 1 and lst[0]["orders"] == 1
    detail = admin.get(f"/api/admin/customers/{lst[0]['id']}").get_json()["data"]
    assert detail["orders"][0]["order_ref"] == o["order_ref"] and detail["outstanding_amount"] == 0
    guests = admin.get("/api/admin/customers?type=guest").get_json()["data"]
    assert [g["mobile"] for g in guests] == ["9888888881"]
    assert admin.get("/api/admin/customers/guest/9888888881").status_code == 200
    # deactivating blocks login
    assert admin.post(f"/api/admin/customers/{lst[0]['id']}/deactivate").status_code == 200
    r = app.test_client().post("/api/auth/customer/otp/request", json={"mobile": "9333333331", "purpose": "login"})
    assert r.status_code == 403
    assert cust1.get("/api/customer/orders").status_code == 401


def test_settings_validation_and_audit(client, admin):
    assert admin.put("/api/admin/settings", json={"upi_id": "not a upi"}).status_code == 422
    assert admin.put("/api/admin/settings", json={"timezone": "Mars/Base"}).status_code == 422
    assert admin.put("/api/admin/settings", json={"lead_time_minutes": -5}).status_code == 422
    r = admin.put("/api/admin/settings", json={"upi_id": "shop@okbank", "business_name": "Laadli Enterprises", "whatsapp_number": "+91 98765 43210"})
    assert r.status_code == 200
    pub = client.get("/api/settings").get_json()["data"]
    assert pub["business_name"] == "Laadli Enterprises" and "upi_id" not in pub and pub["upi_configured"] is True
    logs = admin.get("/api/admin/audit-logs?action=SETTINGS_UPDATED").get_json()["data"]
    assert logs and logs[0]["actor_name"] == "Owner"
    assert client.put("/api/admin/settings", json={}).status_code == 401


def test_notifications_flow(client, admin, emp1, seed):
    place(client, order_payload(seed["products"]))
    n = admin.get("/api/notifications").get_json()
    assert n["meta"]["unread"] >= 1 and n["data"][0]["kind"] == "NEW_ORDER"
    assert admin.post("/api/notifications/read-all").status_code == 200
    assert admin.get("/api/notifications/unread-count").get_json()["data"]["unread"] == 0
    o, d = _confirmed_delivery(client, admin, seed, mobile="9444444555")
    admin.post("/api/admin/deliveries/assign", json={"delivery_ids": [d["id"]], "employee_id": seed["employees"][0]})
    mine = emp1.get("/api/notifications").get_json()["data"]
    assert mine[0]["kind"] == "ASSIGNED"
    # employees never see admin notifications
    assert all(x["recipient_role"] == "employee" for x in mine)


def test_reports_and_csv_export(client, admin, emp1, seed):
    o, d = _confirmed_delivery(client, admin, seed, qty=(2, 1, 0))
    admin.post("/api/admin/deliveries/assign", json={"delivery_ids": [d["id"]], "employee_id": seed["employees"][0]})
    emp1.post(f"/api/employee/deliveries/{d['id']}/accept")
    emp1.post(f"/api/employee/deliveries/{d['id']}/complete")
    keys = [r["key"] for r in admin.get("/api/reports").get_json()["data"]]
    assert len(keys) == 14
    for key in keys:
        r = admin.get(f"/api/reports/admin/{key}")
        assert r.status_code == 200, key
        body = r.get_json()["data"]
        assert {"columns", "rows", "totals", "title"} <= set(body)
        csv = admin.get(f"/api/reports/admin/{key}?format=csv")
        assert csv.status_code == 200 and csv.mimetype == "text/csv"
    sales = admin.get("/api/reports/admin/product_sales?end_date=" + (today_local("Asia/Kolkata") + timedelta(days=2)).isoformat()).get_json()["data"]
    assert sales["totals"]["cans"] == 3 and sales["totals"]["revenue"] == 140
    assert [r["product"] for r in sales["rows"]] == ["Quality 1", "Quality 2"]
    emp_rep = admin.get("/api/reports/admin/employee_deliveries?end_date=" + (today_local("Asia/Kolkata") + timedelta(days=2)).isoformat()).get_json()["data"]
    assert emp_rep["rows"][0]["employee"] == "Ramesh" and emp_rep["rows"][0]["delivered"] == 1
    assert admin.get("/api/reports/admin/nonsense").status_code == 404
    assert admin.get("/api/reports/admin/daily_orders?start_date=2026-02-01&end_date=2026-01-01").status_code == 422
    csv = admin.get("/api/reports/admin/customer_orders?format=csv&end_date=" + (today_local("Asia/Kolkata") + timedelta(days=2)).isoformat())
    assert "Guest Customer" in csv.get_data(as_text=True) and "TOTAL" in csv.get_data(as_text=True)


def test_csv_neutralises_formula_injection():
    from app.services.reports import to_csv
    out = to_csv({"columns": [{"key": "n", "label": "N"}], "rows": [{"n": "=HYPERLINK(\"http://evil\")"}], "totals": {}})
    assert "'=HYPERLINK" in out


def test_report_access_control(client, admin, emp1, emp2, cust1, cust2, seed):
    assert emp1.get("/api/reports/admin/daily_orders").status_code == 403
    assert cust1.get("/api/reports/admin/daily_orders").status_code == 403
    assert client.get("/api/reports/admin/daily_orders").status_code == 401
    assert admin.get("/api/reports/employee/my-deliveries").status_code == 403
    assert emp1.get("/api/reports/customer/my-orders").status_code == 403
    # employee report only contains own deliveries
    o, d = _confirmed_delivery(client, admin, seed)
    admin.post("/api/admin/deliveries/assign", json={"delivery_ids": [d["id"]], "employee_id": seed["employees"][0]})
    end = (today_local("Asia/Kolkata") + timedelta(days=2)).isoformat()
    mine = emp1.get(f"/api/reports/employee/my-deliveries?end_date={end}").get_json()["data"]
    assert len(mine["rows"]) == 1
    other = emp2.get(f"/api/reports/employee/my-deliveries?end_date={end}&employee_id={seed['employees'][0]}").get_json()["data"]
    assert other["rows"] == []
    # customers only see their own orders
    cust1.post("/api/public/orders", json=order_payload(seed["products"], mobile="9333333331", name="Anita Gupta"))
    r1 = cust1.get("/api/reports/customer/my-orders").get_json()["data"]
    assert r1["rows"] == []  # not confirmed yet, so no delivery record
    assert cust2.get("/api/reports/customer/my-orders").get_json()["data"]["rows"] == []


def test_payment_listing_and_refund(client, admin, seed):
    o = place(client, order_payload(seed["products"])).get_json()["data"]
    client.post(f"/api/public/track/{o['tracking_token']}/payment", json={"transaction_ref": "UTR777888999"})
    pays = admin.get("/api/admin/payments?status=SUBMITTED").get_json()["data"]
    assert len(pays) == 1 and pays[0]["expected_amount"] == 140
    admin.post(f"/api/admin/payments/{pays[0]['id']}/verify", json={"verified_amount": 140, "note": "checked bank"})
    assert admin.post(f"/api/admin/payments/{pays[0]['id']}/verify", json={"verified_amount": 140}).status_code == 409
    admin.post(f"/api/admin/orders/{o['id']}/cancel", json={"reason": "Customer asked"})
    stored = db().orders.find_one({"_id": ObjectId(o["id"])})
    assert stored["status"] == "CANCELLED" and stored["refund_due"] is True
    ref = admin.post(f"/api/admin/payments/{pays[0]['id']}/refund", json={"reason": "Refunded via UPI"})
    assert ref.status_code == 200
    assert db().orders.find_one({"_id": ObjectId(o["id"])})["payment_status"] == "REFUNDED"
    actions = [l["action"] for l in admin.get("/api/admin/audit-logs").get_json()["data"]]
    assert {"PAYMENT_VERIFIED", "PAYMENT_REFUNDED", "ORDER_CANCELLED"} <= set(actions)
