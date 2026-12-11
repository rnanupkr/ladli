"""Customer password login - the sign-in method while no OTP/SMS provider is configured."""
import pytest

MOBILE = "9811122233"
PW = "Customer#Pass1"


@pytest.fixture()
def pw_app(app):
    app.config["OTP_PROVIDER"] = "none"
    return app


def register(client, mobile=MOBILE, password=PW, **extra):
    return client.post("/api/auth/customer/register", json={"name": "Asha Verma", "mobile": mobile, "password": password, **extra})


def login(client, mobile=MOBILE, password=PW):
    """``mobile`` may also be a username - the login field accepts either."""
    return client.post("/api/auth/customer/login", json={"identifier": mobile, "password": password})


def test_public_settings_tell_the_ui_which_login_to_show(app, client):
    assert client.get("/api/settings").get_json()["data"]["customer_login"] == "otp"      # test app uses the dev OTP provider
    app.config["OTP_PROVIDER"] = "none"
    assert client.get("/api/settings").get_json()["data"]["customer_login"] == "password"


def test_register_login_and_own_orders(pw_app, client, seed):
    r = register(client)
    assert r.status_code == 200 and r.get_json()["data"]["user"]["role"] == "customer"
    assert r.get_json()["data"]["user"]["mobile_verified"] is False
    assert login(client).status_code == 200
    token = login(client).get_json()["data"]["access_token"]
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200 and me.get_json()["data"]["mobile"] == MOBILE
    assert client.get("/api/customer/orders", headers={"Authorization": f"Bearer {token}"}).status_code == 200
    assert client.get("/api/admin/dashboard", headers={"Authorization": f"Bearer {token}"}).status_code == 403


def test_wrong_password_unknown_number_and_duplicates(pw_app, client):
    assert register(client).status_code == 200
    assert login(client, password="wrong-password").status_code == 401
    assert login(client, mobile="9000012345").status_code == 401
    assert register(client).status_code == 409                       # mobile already registered
    assert register(client, mobile="9811122244", password="short").status_code == 422


def test_password_never_stored_in_clear(pw_app, client, app):
    register(client)
    from app.db import db
    user = db().users.find_one({"mobile": MOBILE})
    assert PW not in str(user) and user["password_hash"].startswith("scrypt:")


def test_password_registration_unavailable_when_otp_is_configured(app, client):
    r = register(client)                                             # provider is "dev" here
    assert r.status_code == 403 and r.get_json()["error"]["code"] == "PASSWORD_REGISTRATION_DISABLED"


def test_otp_only_customer_cannot_use_password_login(pw_app, client):
    from app.db import db
    from app.services.auth import _create_customer
    _create_customer("Old Customer", "9811100000", None, mobile_verified=True)
    assert login(client, mobile="9811100000", password="anything-at-all").status_code == 401
    assert db().users.find_one({"mobile": "9811100000"}).get("password_hash") is None


def test_unverified_account_cannot_claim_guest_orders(pw_app, client, seed):
    """Otherwise anyone could register a victim's mobile number and read their guest orders."""
    from app.db import db
    db().orders.insert_one({"customer_id": None, "customer": {"mobile": MOBILE, "name": "Someone else"}, "order_ref": "X1"})
    token = register(client).get_json()["data"]["access_token"]
    r = client.post("/api/customer/link-guest-orders", headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 403 and r.get_json()["error"]["code"] == "MOBILE_NOT_VERIFIED"
    assert db().orders.find_one({"order_ref": "X1"})["customer_id"] is None


def test_otp_login_takes_over_an_unverified_password_account(pw_app, client):
    """If OTP is enabled later, the real owner of the number wins and the old password stops working."""
    from app.db import db
    register(client)
    pw_app.config["OTP_PROVIDER"] = "dev"
    otp = client.post("/api/auth/customer/otp/request", json={"mobile": MOBILE, "purpose": "login"}).get_json()["data"]["dev_otp"]
    r = client.post("/api/auth/customer/otp/verify", json={"mobile": MOBILE, "otp": otp, "purpose": "login"})
    assert r.status_code == 200 and r.get_json()["data"]["user"]["mobile_verified"] is True
    assert db().users.find_one({"mobile": MOBILE}).get("password_hash") is None
    assert login(client).status_code == 401


def test_customer_can_change_password(pw_app, client):
    token = register(client).get_json()["data"]["access_token"]
    h = {"Authorization": f"Bearer {token}"}
    assert client.post("/api/auth/change-password", json={"current_password": "nope", "new_password": "New#Passw0rd"}, headers=h).status_code == 401
    assert client.post("/api/auth/change-password", json={"current_password": PW, "new_password": "New#Passw0rd"}, headers=h).status_code == 200
    assert login(client).status_code == 401
    assert login(client, password="New#Passw0rd").status_code == 200


def test_login_with_username_or_mobile_uses_the_same_password(pw_app, client):
    assert register(client, username="Asha.V").status_code == 200           # stored lower-case
    assert login(client, "asha.v").status_code == 200
    assert login(client, "ASHA.V").status_code == 200                       # case-insensitive
    assert login(client, MOBILE).status_code == 200
    assert login(client, "+91 98111-22233").status_code == 200              # any accepted mobile format
    assert login(client, "asha.v", "wrong-password").status_code == 401
    assert login(client, "nobody.here").status_code == 401


def test_username_is_unique_and_validated(pw_app, client):
    assert register(client, username="asha").status_code == 200
    r = register(client, mobile="9811122244", username="ASHA")
    assert r.status_code == 409 and r.get_json()["error"]["code"] == "USERNAME_TAKEN"
    for bad in ("ab", "9811122255", "has space", "a@b.com", "x" * 31):
        assert register(client, mobile="9811122255", username=bad).status_code == 422, bad
    assert register(client, mobile="9811122255").status_code == 200          # username stays optional
    assert register(client, mobile="9811122266").status_code == 200          # several accounts without one are fine


def test_username_cannot_shadow_an_employee_code(pw_app, client, seed):
    r = register(client, username="e01")                                     # E01 is a seeded employee code
    assert r.status_code == 409 and r.get_json()["error"]["code"] == "USERNAME_TAKEN"


def test_admin_logs_in_with_mobile_username_or_email(client, app):
    from app.db import db
    from app.services.auth import hash_password
    db().users.insert_one({"role": "admin", "name": "Owner", "mobile": "9818898580", "username": "admin", "email": "o@example.com",
                           "password_hash": hash_password("Admin#Pass12345"), "active": True})
    for ident in ("9818898580", "admin", "ADMIN", "o@example.com"):
        r = client.post("/api/auth/staff/login", json={"identifier": ident, "password": "Admin#Pass12345"})
        assert r.status_code == 200 and r.get_json()["data"]["user"]["username"] == "admin", ident
    assert client.post("/api/auth/staff/login", json={"identifier": "admin", "password": "nope"}).status_code == 401
    # a customer username never opens a staff account and vice versa
    assert client.post("/api/auth/customer/login", json={"identifier": "admin", "password": "Admin#Pass12345"}).status_code == 401


def test_customer_password_minimum_is_configurable(pw_app, client):
    assert client.get("/api/settings").get_json()["data"]["customer_password_min_length"] == 8
    assert register(client, password="1234").status_code == 422
    pw_app.config["CUSTOMER_PASSWORD_MIN_LENGTH"] = 4
    assert client.get("/api/settings").get_json()["data"]["customer_password_min_length"] == 4
    assert register(client, password="123").status_code == 422                 # still has a floor
    r = register(client, password="1234")
    assert r.status_code == 200
    assert login(client, password="1234").status_code == 200
    token = r.get_json()["data"]["access_token"]
    h = {"Authorization": f"Bearer {token}"}
    assert client.post("/api/auth/change-password", json={"current_password": "1234", "new_password": "abcd"}, headers=h).status_code == 200


def test_staff_passwords_keep_their_minimum(pw_app, admin):
    pw_app.config["CUSTOMER_PASSWORD_MIN_LENGTH"] = 4
    r = admin.post("/api/auth/change-password", json={"current_password": "AdminPass#2026", "new_password": "1234"})
    assert r.status_code == 422 and "8 characters" in r.get_json()["error"]["message"]
