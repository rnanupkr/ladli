import io
import os
import shutil
import tempfile
from datetime import datetime, timedelta

import pytest
from PIL import Image

from app import create_app
from app.db import db
from app.services.auth import hash_password
from app.utils import timeutils
from app.utils.timeutils import to_local, utcnow

ADMIN_PW = "AdminPass#2026"
EMP_PW = "EmployeePass#1"


@pytest.fixture()
def app():
    upload_dir = tempfile.mkdtemp()
    app = create_app({
        "TESTING": True, "APP_ENV": "testing", "MONGO_URI": os.getenv("TEST_MONGO_URI", "mongomock://"), "MONGO_DB_NAME": f"t_{os.getpid()}_{abs(id(upload_dir))}",
        "RATELIMIT_ENABLED": False, "OTP_PROVIDER": "dev", "UPLOAD_DIR": upload_dir,
        "COOKIE_SECURE": False, "SECRET_KEY": "x" * 40, "JWT_SECRET_KEY": "y" * 40,
    })
    with app.app_context():
        from app.services.core import update_settings
        update_settings({"upi_id": "laadli@upi", "whatsapp_number": "9876500000", "upi_payee_name": "Laadli Enterprises"}, None)
        yield app
    timeutils.clear_now()
    if not app.config["MONGO_URI"].startswith("mongomock"):
        app.extensions["mongo_client"].drop_database(app.config["MONGO_DB_NAME"])
    shutil.rmtree(upload_dir, ignore_errors=True)


@pytest.fixture()
def client(app):
    return app.test_client()


class Api:
    """Tiny helper around the Flask test client."""

    def __init__(self, client):
        self.client = client
        self.token = None

    def _h(self, extra=None):
        h = {}
        if self.token:
            h["Authorization"] = f"Bearer {self.token}"
        h.update(extra or {})
        return h

    def get(self, url, **kw):
        return self.client.get(url, headers=self._h(kw.pop("headers", None)), **kw)

    def post(self, url, json=None, **kw):
        return self.client.post(url, json=json, headers=self._h(kw.pop("headers", None)), **kw)

    def put(self, url, json=None, **kw):
        return self.client.put(url, json=json, headers=self._h(kw.pop("headers", None)), **kw)

    def delete(self, url, **kw):
        return self.client.delete(url, headers=self._h(kw.pop("headers", None)), **kw)


def data(resp):
    body = resp.get_json()
    return body.get("data") if body and body.get("success") else body


@pytest.fixture()
def seed(app):
    now = utcnow()
    admin_id = db().users.insert_one({"role": "admin", "name": "Owner", "mobile": "9111111111", "email": "owner@laadli.test",
                                      "password_hash": hash_password(ADMIN_PW), "active": True, "created_at": now}).inserted_id
    emps = []
    for i, name in enumerate(["Ramesh", "Suresh", "Mahesh"], start=1):
        uid = db().users.insert_one({"role": "employee", "name": name, "mobile": f"922222222{i}", "employee_code": f"E{i:02d}",
                                     "password_hash": hash_password(EMP_PW), "active": True, "created_at": now}).inserted_id
        eid = db().employees.insert_one({"user_id": uid, "full_name": name, "mobile": f"922222222{i}", "employee_code": f"E{i:02d}",
                                         "employment_status": "ACTIVE", "active": True, "created_at": now}).inserted_id
        emps.append(str(eid))
    prods = []
    for i, (n, p) in enumerate([("Quality 1", 40), ("Quality 2", 60), ("Quality 3", 90)], start=1):
        prods.append(str(db().products.insert_one({"name": n, "description": "", "price": float(p), "available": True,
                                                    "display_order": i, "unit": "can", "created_at": now,
                                                    "updated_at": now}).inserted_id))
    return {"admin_id": str(admin_id), "employees": emps, "products": prods}


def login_staff(client, identifier, password):
    r = client.post("/api/auth/staff/login", json={"identifier": identifier, "password": password})
    assert r.status_code == 200, r.get_json()
    api = Api(client)
    api.token = r.get_json()["data"]["access_token"]
    return api


@pytest.fixture()
def admin(app, client, seed):
    return login_staff(app.test_client(), "9111111111", ADMIN_PW)


@pytest.fixture()
def emp1(app, seed):
    return login_staff(app.test_client(), "E01", EMP_PW)


@pytest.fixture()
def emp2(app, seed):
    return login_staff(app.test_client(), "E02", EMP_PW)


def customer_login(app, mobile, name="Test Customer"):
    c = app.test_client()
    r = c.post("/api/auth/customer/otp/request", json={"mobile": mobile, "purpose": "register"})
    if r.status_code == 409:
        r = c.post("/api/auth/customer/otp/request", json={"mobile": mobile, "purpose": "login"})
        otp = r.get_json()["data"]["dev_otp"]
        r = c.post("/api/auth/customer/otp/verify", json={"mobile": mobile, "otp": otp, "purpose": "login"})
    else:
        otp = r.get_json()["data"]["dev_otp"]
        r = c.post("/api/auth/customer/otp/verify", json={"mobile": mobile, "otp": otp, "purpose": "register", "name": name})
    assert r.status_code == 200, r.get_json()
    api = Api(c)
    api.token = r.get_json()["data"]["access_token"]
    return api


@pytest.fixture()
def cust1(app, seed):
    return customer_login(app, "9333333331", "Anita Gupta")


@pytest.fixture()
def cust2(app, seed):
    return customer_login(app, "9333333332", "Vikram Singh")


def slot(hours_ahead=5):
    """A valid delivery slot in business time."""
    t = to_local(utcnow() + timedelta(hours=hours_ahead), "Asia/Kolkata")
    return t.date().isoformat(), t.strftime("%H:%M")


def order_payload(products, qty=(2, 1, 0), hours=5, mobile="9444444441", name="Guest Customer"):
    d, t = slot(hours)
    return {
        "customer": {"name": name, "mobile": mobile},
        "address": {"house_no": "B-24", "colony": "Vaishali Nagar", "floor": "2", "landmark": "Near Park"},
        "items": [{"product_id": p, "quantity": q} for p, q in zip(products, qty) if q],
        "delivery_date": d, "delivery_time": t,
    }


def png_bytes():
    buf = io.BytesIO()
    Image.new("RGB", (20, 20), "white").save(buf, format="PNG")
    buf.seek(0)
    return buf
