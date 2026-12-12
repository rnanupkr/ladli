from datetime import timedelta

from app.db import db
from app.utils import timeutils
from app.utils.timeutils import utcnow

from .conftest import ADMIN_PW, EMP_PW, Api, customer_login, data


def test_staff_login_and_me(app, client, seed):
    r = client.post("/api/auth/staff/login", json={"identifier": "9111111111", "password": ADMIN_PW})
    assert r.status_code == 200
    body = r.get_json()["data"]
    assert body["user"]["role"] == "admin"
    assert "le_refresh" in r.headers.get("Set-Cookie", "")
    assert "HttpOnly" in r.headers["Set-Cookie"]
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {body['access_token']}"})
    assert me.status_code == 200 and me.get_json()["data"]["mobile"] == "9111111111"


def test_staff_login_by_email_and_employee_code(client, seed):
    assert client.post("/api/auth/staff/login", json={"identifier": "owner@laadli.test", "password": ADMIN_PW}).status_code == 200
    assert client.post("/api/auth/staff/login", json={"identifier": "e01", "password": EMP_PW}).status_code == 200


def test_wrong_password_rejected(client, seed):
    r = client.post("/api/auth/staff/login", json={"identifier": "9111111111", "password": "nope"})
    assert r.status_code == 401
    assert r.get_json()["error"]["code"] == "INVALID_CREDENTIALS"
    # unknown users get the same response
    r2 = client.post("/api/auth/staff/login", json={"identifier": "unknown@x.com", "password": "nope"})
    assert r2.status_code == 401 and r2.get_json()["error"]["message"] == r.get_json()["error"]["message"]


def test_deactivated_employee_cannot_login(client, seed):
    db().users.update_one({"employee_code": "E01"}, {"$set": {"active": False}})
    r = client.post("/api/auth/staff/login", json={"identifier": "E01", "password": EMP_PW})
    assert r.status_code == 403


def test_refresh_token_rotation_and_reuse_detection(app, seed):
    c = app.test_client()
    c.post("/api/auth/staff/login", json={"identifier": "9111111111", "password": ADMIN_PW})
    old_cookie = c.get_cookie("le_refresh", path="/api/auth").value
    # missing CSRF header is refused
    assert c.post("/api/auth/refresh").status_code == 403
    r = c.post("/api/auth/refresh", headers={"X-Requested-With": "XMLHttpRequest"})
    assert r.status_code == 200
    new_cookie = c.get_cookie("le_refresh", path="/api/auth").value
    assert new_cookie != old_cookie
    # replaying the rotated token (after the short two-tabs grace) fails and burns the whole family
    timeutils.set_now(utcnow() + timedelta(seconds=60))
    c2 = app.test_client()
    c2.set_cookie("le_refresh", old_cookie, path="/api/auth")
    assert c2.post("/api/auth/refresh", headers={"X-Requested-With": "XMLHttpRequest"}).status_code == 401
    assert c.post("/api/auth/refresh", headers={"X-Requested-With": "XMLHttpRequest"}).status_code == 401


def test_logout_revokes_refresh_token(app, seed):
    c = app.test_client()
    c.post("/api/auth/staff/login", json={"identifier": "9111111111", "password": ADMIN_PW})
    assert c.post("/api/auth/logout").status_code == 200
    assert c.post("/api/auth/refresh", headers={"X-Requested-With": "XMLHttpRequest"}).status_code == 401


def test_customer_registration_and_login_with_dev_otp(app, seed):
    c = app.test_client()
    r = c.post("/api/auth/customer/otp/request", json={"mobile": "+91 98765 43210", "purpose": "register"})
    assert r.status_code == 200
    d = r.get_json()["data"]
    assert d["dev_otp"] and "DEVELOPMENT" in d["dev_notice"]
    bad = c.post("/api/auth/customer/otp/verify", json={"mobile": "9876543210", "otp": "000000" if d["dev_otp"] != "000000" else "111111",
                                                         "purpose": "register", "name": "Priya"})
    assert bad.status_code == 400
    ok = c.post("/api/auth/customer/otp/verify", json={"mobile": "9876543210", "otp": d["dev_otp"], "purpose": "register",
                                                        "name": "Priya Sharma"})
    assert ok.status_code == 200 and ok.get_json()["data"]["user"]["role"] == "customer"
    # registering again conflicts, logging in works; OTP is single use
    assert c.post("/api/auth/customer/otp/request", json={"mobile": "9876543210", "purpose": "register"}).status_code == 409
    assert c.post("/api/auth/customer/otp/verify", json={"mobile": "9876543210", "otp": d["dev_otp"], "purpose": "register",
                                                         "name": "X Y"}).status_code == 400
    login = customer_login(app, "9876543210")
    assert login.get("/api/auth/me").get_json()["data"]["name"] == "Priya Sharma"


def test_otp_unknown_account_and_invalid_mobile(client, seed):
    assert client.post("/api/auth/customer/otp/request", json={"mobile": "9876543299", "purpose": "login"}).status_code == 404
    r = client.post("/api/auth/customer/otp/request", json={"mobile": "12345", "purpose": "login"})
    assert r.status_code == 422


def test_otp_attempt_limit(app, seed):
    c = app.test_client()
    d = c.post("/api/auth/customer/otp/request", json={"mobile": "9876543211", "purpose": "register"}).get_json()["data"]
    wrong = "000000" if d["dev_otp"] != "000000" else "111111"
    codes = [c.post("/api/auth/customer/otp/verify", json={"mobile": "9876543211", "otp": wrong, "purpose": "register",
                                                            "name": "Test Name"}).status_code for _ in range(7)]
    assert codes[:5] == [400] * 5 and 429 in codes
    # even the right code no longer works once locked
    r = c.post("/api/auth/customer/otp/verify", json={"mobile": "9876543211", "otp": d["dev_otp"], "purpose": "register", "name": "Test Name"})
    assert r.status_code in (400, 429)


def test_otp_resend_cooldown(app, seed):
    c = app.test_client()
    assert c.post("/api/auth/customer/otp/request", json={"mobile": "9876543212", "purpose": "register"}).status_code == 200
    assert c.post("/api/auth/customer/otp/request", json={"mobile": "9876543212", "purpose": "register"}).status_code == 429


def test_otp_provider_none_is_honest(app, seed):
    app.config["OTP_PROVIDER"] = "none"
    r = app.test_client().post("/api/auth/customer/otp/request", json={"mobile": "9876543213", "purpose": "register"})
    assert r.status_code == 503 and r.get_json()["error"]["code"] == "OTP_NOT_CONFIGURED"


def test_production_config_rejects_dev_otp_and_default_secrets():
    import pytest
    from app.config import build_config

    with pytest.raises(RuntimeError):
        build_config({"APP_ENV": "production"})
    with pytest.raises(RuntimeError):
        build_config({"APP_ENV": "production", "SECRET_KEY": "a" * 40, "JWT_SECRET_KEY": "b" * 40, "OTP_PROVIDER": "dev",
                      "COOKIE_SECURE": True})
    cfg = build_config({"APP_ENV": "production", "SECRET_KEY": "a" * 40, "JWT_SECRET_KEY": "b" * 40, "OTP_PROVIDER": "none",
                        "COOKIE_SECURE": True, "MONGO_URI": "mongodb+srv://x"})
    assert cfg["OTP_PROVIDER"] == "none"


def test_unauthenticated_and_wrong_role(client, seed, cust1, emp1):
    assert client.get("/api/admin/dashboard").status_code == 401
    assert client.get("/api/employee/dashboard").status_code == 401
    assert client.get("/api/customer/orders").status_code == 401
    assert cust1.get("/api/admin/dashboard").status_code == 403
    assert emp1.get("/api/admin/dashboard").status_code == 403
    assert emp1.get("/api/customer/orders").status_code == 403
    assert cust1.get("/api/employee/deliveries").status_code == 403
    bad = client.get("/api/admin/dashboard", headers={"Authorization": "Bearer garbage"})
    assert bad.status_code == 401
