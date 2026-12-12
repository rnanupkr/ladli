"""Authentication: staff passwords, customer OTP login, refresh token rotation."""
import base64
import hashlib
import hmac
import json
import secrets
import urllib.error
import urllib.parse
import urllib.request
from datetime import timedelta

from flask import current_app
from flask_jwt_extended import create_access_token
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError
from werkzeug.security import check_password_hash, generate_password_hash

from ..db import db
from ..utils.http import ApiError
from ..utils.timeutils import utcnow
from ..validators.schemas import normalize_mobile
from .core import audit

PASSWORD_METHOD = "scrypt"
REUSE_GRACE_SECONDS = 30
# Constant-time dummy hash so unknown identifiers cost the same as wrong passwords.
_DUMMY_HASH = generate_password_hash("not-a-real-password", method=PASSWORD_METHOD)


def hash_password(password):
    return generate_password_hash(password, method=PASSWORD_METHOD)


# --------------------------------------------------------------------- staff

def code_variants(text):
    """Login IDs are matched ignoring capital letters and spaces (older codes like EMP001 are stored in capitals)."""
    t = "".join(str(text).split())
    return list({t, t.lower(), t.upper()})


def staff_login(identifier, password):
    ident = identifier.strip()
    users = db().users
    query = {"role": {"$in": ["admin", "employee"]},
             "$or": [{"mobile": ident}, {"username": ident.lower()}, {"email": ident.lower()},
                     {"employee_code": {"$in": code_variants(ident)}}]}
    user = users.find_one(query)
    if not user:
        check_password_hash(_DUMMY_HASH, password)
        raise ApiError("INVALID_CREDENTIALS", "Incorrect login details", 401)
    if not check_password_hash(user.get("password_hash", _DUMMY_HASH), password):
        audit(None, "LOGIN_FAILED", "user", user["_id"], {"role": user["role"]})
        raise ApiError("INVALID_CREDENTIALS", "Incorrect login details", 401)
    if not user.get("active", True):
        raise ApiError("ACCOUNT_DISABLED", "This account has been deactivated. Contact the administrator.", 403)
    users.update_one({"_id": user["_id"]}, {"$set": {"last_login_at": utcnow()}})
    return user


def ensure_username_available(username, exclude_user_id=None):
    """Usernames are unique across all accounts and may not collide with an employee code (both are login names)."""
    query = {"username": username}
    if exclude_user_id is not None:
        query["_id"] = {"$ne": exclude_user_id}
    if db().users.find_one(query) or db().employees.find_one({"employee_code": {"$in": code_variants(username)}}):
        raise ApiError("USERNAME_TAKEN", "That username is already taken. Please choose another.", 409)


def change_password(user, current, new):
    if not check_password_hash(user.get("password_hash", _DUMMY_HASH), current):
        # Not 401: the session itself is fine, and a 401 would make the app try to refresh it.
        raise ApiError("INVALID_CREDENTIALS", "Current password is incorrect", 400)
    db().users.update_one({"_id": user["_id"]}, {"$set": {"password_hash": hash_password(new)}})
    revoke_all_refresh_tokens(user["_id"])
    audit(user, "PASSWORD_CHANGED", "user", user["_id"])


# -------------------------------------------------------------- refresh tokens

def _hash(token):
    return hashlib.sha256(token.encode()).hexdigest()


def issue_tokens(user, family=None):
    access = create_access_token(identity=str(user["_id"]), additional_claims={"role": user["role"]})
    refresh = secrets.token_urlsafe(48)
    days = current_app.config["REFRESH_TOKEN_DAYS"]
    db().refresh_tokens.insert_one(
        {
            "token_hash": _hash(refresh),
            "user_id": user["_id"],
            "family": family or secrets.token_hex(8),
            "revoked": False,
            "created_at": utcnow(),
            "expires_at": utcnow() + timedelta(days=days),
        }
    )
    return access, refresh


def rotate_refresh_token(raw):
    """Exchange a refresh token for a new pair.  Re-use of a rotated token revokes the family."""
    if not raw:
        raise ApiError("UNAUTHENTICATED", "Not signed in", 401)
    rec = db().refresh_tokens.find_one_and_update(
        {"token_hash": _hash(raw), "revoked": False, "expires_at": {"$gt": utcnow()}},
        {"$set": {"revoked": True, "rotated_at": utcnow()}},
        return_document=ReturnDocument.BEFORE,
    )
    if not rec:
        stale = db().refresh_tokens.find_one({"token_hash": _hash(raw)})
        # Two tabs (or a lost reply) can send the same token twice within seconds.  While its successor is
        # still live, that is not theft: hand out another pair in the same family instead of logging out.
        just_rotated = stale and stale.get("rotated_at") and db().refresh_tokens.find_one(
            {"token_hash": stale["token_hash"], "rotated_at": {"$gt": utcnow() - timedelta(seconds=REUSE_GRACE_SECONDS)}})
        if just_rotated and db().refresh_tokens.find_one({"family": stale["family"], "revoked": False, "expires_at": {"$gt": utcnow()}}):
            rec = stale
        else:
            if stale and stale.get("revoked"):
                db().refresh_tokens.update_many({"family": stale["family"]}, {"$set": {"revoked": True}})
            raise ApiError("UNAUTHENTICATED", "Session expired. Please sign in again.", 401)
    user = db().users.find_one({"_id": rec["user_id"]})
    if not user or not user.get("active", True):
        raise ApiError("UNAUTHENTICATED", "Session expired. Please sign in again.", 401)
    access, refresh = issue_tokens(user, family=rec["family"])
    return user, access, refresh


def revoke_refresh_token(raw):
    if raw:
        db().refresh_tokens.update_one({"token_hash": _hash(raw)}, {"$set": {"revoked": True}})


def revoke_all_refresh_tokens(user_id):
    db().refresh_tokens.update_many({"user_id": user_id}, {"$set": {"revoked": True}})


# ------------------------------------------------------------- OTP providers

class OtpProvider:
    name = "base"
    exposes_code = False

    def send(self, mobile, code):  # pragma: no cover - interface
        raise NotImplementedError


class DevOtpProvider(OtpProvider):
    """DEVELOPMENT ONLY.  No SMS is sent; the OTP is returned in the API response."""

    name = "dev"
    exposes_code = True

    def send(self, mobile, code):
        current_app.logger.warning("DEV OTP for %s is %s (OTP_PROVIDER=dev - never use in production)", mobile, code)


class UnconfiguredOtpProvider(OtpProvider):
    name = "none"

    def send(self, mobile, code):
        raise ApiError(
            "OTP_NOT_CONFIGURED",
            "OTP login is not available because no SMS provider has been configured.",
            503,
        )


class TwilioOtpProvider(OtpProvider):
    """Sends the OTP using the Twilio Messages REST API (no SDK dependency)."""

    name = "twilio"

    def send(self, mobile, code):
        cfg = current_app.config
        sid, token, sender = cfg["TWILIO_ACCOUNT_SID"], cfg["TWILIO_AUTH_TOKEN"], cfg["TWILIO_FROM_NUMBER"]
        if not (sid and token and sender):
            raise ApiError("OTP_NOT_CONFIGURED", "Twilio credentials are not configured", 503)
        body = urllib.parse.urlencode(
            {"To": f"+91{mobile}", "From": sender,
             "Body": f"{code} is your Laadli Enterprises verification code. Valid for 5 minutes."}
        ).encode()
        req = urllib.request.Request(
            f"https://api.twilio.com/2010-04-01/Accounts/{sid}/Messages.json", data=body, method="POST"
        )
        auth = base64.b64encode(f"{sid}:{token}".encode()).decode()
        req.add_header("Authorization", f"Basic {auth}")
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                json.loads(resp.read().decode() or "{}")
        except (urllib.error.URLError, TimeoutError) as exc:
            current_app.logger.error("Twilio OTP send failed: %s", exc)
            raise ApiError("OTP_SEND_FAILED", "Could not send the OTP right now. Please try again.", 502)


PROVIDERS = {"dev": DevOtpProvider, "none": UnconfiguredOtpProvider, "twilio": TwilioOtpProvider}


def get_otp_provider():
    name = current_app.config["OTP_PROVIDER"]
    if name == "dev" and current_app.config["APP_ENV"] == "production":
        raise RuntimeError("Dev OTP provider is forbidden in production")
    cls = PROVIDERS.get(name)
    if not cls:
        raise RuntimeError(f"Unknown OTP_PROVIDER '{name}'")
    return cls()


# ----------------------------------------------------------------------- OTP

def _otp_hash(mobile, code):
    key = current_app.config["SECRET_KEY"].encode()
    return hmac.new(key, f"{mobile}:{code}".encode(), hashlib.sha256).hexdigest()


def request_otp(mobile, purpose):
    cfg = current_app.config
    existing = db().customers.find_one({"mobile": mobile})
    if purpose == "login" and not existing:
        raise ApiError("ACCOUNT_NOT_FOUND", "No account found for this mobile number. Please register first.", 404)
    if purpose == "register" and existing:
        raise ApiError("ACCOUNT_EXISTS", "An account already exists for this mobile number. Please log in.", 409)
    if existing and not existing.get("active", True):
        raise ApiError("ACCOUNT_DISABLED", "This account has been deactivated. Please contact us.", 403)

    now = utcnow()
    recent = db().otps.find_one({"mobile": mobile, "purpose": purpose}, sort=[("created_at", -1)])
    if recent and (now - recent["created_at"]).total_seconds() < cfg["OTP_RESEND_COOLDOWN_SECONDS"]:
        raise ApiError("OTP_TOO_SOON", "Please wait a moment before requesting another OTP.", 429)
    hour_count = db().otp_requests.count_documents({"mobile": mobile, "at": {"$gt": now - timedelta(hours=1)}})
    if hour_count >= cfg["OTP_MAX_REQUESTS_PER_HOUR"]:
        raise ApiError("OTP_LIMIT", "Too many OTP requests. Please try again later.", 429)

    provider = get_otp_provider()
    code = f"{secrets.randbelow(1_000_000):06d}"
    provider.send(mobile, code)  # may raise if not configured
    db().otps.delete_many({"mobile": mobile, "purpose": purpose})
    db().otps.insert_one(
        {"mobile": mobile, "purpose": purpose, "code_hash": _otp_hash(mobile, code), "attempts": 0,
         "created_at": now, "expires_at": now + timedelta(seconds=cfg["OTP_TTL_SECONDS"])}
    )
    db().otp_requests.insert_one({"mobile": mobile, "at": now})
    result = {"sent": True, "expires_in": cfg["OTP_TTL_SECONDS"], "provider": provider.name}
    if provider.exposes_code:
        result["dev_otp"] = code
        result["dev_notice"] = "DEVELOPMENT MODE: OTP is shown here because no SMS provider is configured."
    return result


def verify_otp(mobile, code, purpose):
    cfg = current_app.config
    rec = db().otps.find_one({"mobile": mobile, "purpose": purpose})
    if not rec or rec["expires_at"] < utcnow():
        raise ApiError("OTP_INVALID", "OTP has expired. Please request a new one.", 400)
    if rec["attempts"] >= cfg["OTP_MAX_ATTEMPTS"]:
        db().otps.delete_one({"_id": rec["_id"]})
        raise ApiError("OTP_LOCKED", "Too many incorrect attempts. Please request a new OTP.", 429)
    rec = db().otps.find_one_and_update({"_id": rec["_id"]}, {"$inc": {"attempts": 1}},
                                        return_document=ReturnDocument.AFTER)
    if rec is None or not hmac.compare_digest(rec["code_hash"], _otp_hash(mobile, code)):
        raise ApiError("OTP_INVALID", "Incorrect OTP", 400)
    # One time use.
    if db().otps.delete_one({"_id": rec["_id"]}).deleted_count != 1:
        raise ApiError("OTP_INVALID", "OTP has already been used", 400)
    return True


def _create_customer(name, mobile, email, **user_extra):
    """Insert the customer profile + login user pair.  Raises ACCOUNT_EXISTS on a duplicate mobile."""
    customers = db().customers
    now = utcnow()
    if customers.find_one({"mobile": mobile}) or db().users.find_one({"role": "customer", "mobile": mobile}):
        raise ApiError("ACCOUNT_EXISTS", "An account already exists for this mobile number.", 409)
    try:
        customer_id = customers.insert_one(
            {"name": name, "mobile": mobile, "email": email, "active": True, "created_at": now}
        ).inserted_id
        user_id = db().users.insert_one(
            {"role": "customer", "name": name, "mobile": mobile, "email": email, "active": True,
             "customer_id": customer_id, "created_at": now, **user_extra}
        ).inserted_id
    except DuplicateKeyError:
        raise ApiError("ACCOUNT_EXISTS", "An account already exists for this mobile number.", 409)
    customers.update_one({"_id": customer_id}, {"$set": {"user_id": user_id}})
    return user_id


def login_or_register_customer(mobile, purpose, name=None, email=None):
    """Called after the OTP proved ownership of ``mobile``."""
    customers = db().customers
    now = utcnow()
    if purpose == "register":
        if not name:
            raise ApiError("VALIDATION_ERROR", "Name is required to register", 422)
        _create_customer(name, mobile, email, mobile_verified=True)
    customer = customers.find_one({"mobile": mobile})
    user = db().users.find_one({"role": "customer", "mobile": mobile})
    if not customer or not user:
        raise ApiError("ACCOUNT_NOT_FOUND", "No account found for this mobile number.", 404)
    if not customer.get("active", True) or not user.get("active", True):
        raise ApiError("ACCOUNT_DISABLED", "This account has been deactivated. Please contact us.", 403)
    changes = {"last_login_at": now}
    unset = {}
    if user.get("mobile_verified") is False:
        # The account was created with a password while no SMS service existed, so nobody had proven they own
        # this number.  The OTP just did: take it over for the verified owner and invalidate the old password.
        changes["mobile_verified"] = True
        unset["password_hash"] = ""
        revoke_all_refresh_tokens(user["_id"])
    update = {"$set": changes}
    if unset:
        update["$unset"] = unset
    db().users.update_one({"_id": user["_id"]}, update)
    return db().users.find_one({"_id": user["_id"]})


# ------------------------------------------------- customer password login (used while no SMS/OTP service exists)

def password_auth_enabled():
    return current_app.config["OTP_PROVIDER"] == "none"


STAFF_MIN_PASSWORD = 8
EMPLOYEE_MIN_PASSWORD = 4


def min_password_length(role):
    if role == "customer":
        return current_app.config["CUSTOMER_PASSWORD_MIN_LENGTH"]
    return EMPLOYEE_MIN_PASSWORD if role == "employee" else STAFF_MIN_PASSWORD


def check_password_length(password, role):
    n = min_password_length(role)
    if len(password) < n:
        raise ApiError("VALIDATION_ERROR", f"Password must be at least {n} characters", 422)


def register_customer_with_password(name, mobile, email, password, username=None):
    if not password_auth_enabled():
        raise ApiError("PASSWORD_REGISTRATION_DISABLED", "Please register with your mobile number and OTP.", 403)
    check_password_length(password, "customer")
    # mobile_verified=False: without an OTP nobody has proven they own this number, so the account
    # must never be allowed to claim guest orders that were placed with it (see /customer/link-guest-orders).
    extra = {}
    if username:
        ensure_username_available(username)
        extra["username"] = username
    user_id = _create_customer(name, mobile, email, password_hash=hash_password(password), mobile_verified=False, **extra)
    return db().users.find_one({"_id": user_id})


def _customer_by_identifier(identifier):
    """Find a customer account by mobile number or username."""
    ident = identifier.strip()
    try:
        return db().users.find_one({"role": "customer", "mobile": normalize_mobile(ident)})
    except ValueError:
        return db().users.find_one({"role": "customer", "username": ident.lower()})


def customer_password_login(identifier, password):
    users = db().users
    user = _customer_by_identifier(identifier)
    stored = user.get("password_hash") if user else None
    matches = check_password_hash(stored or _DUMMY_HASH, password)     # constant work for unknown / password-less accounts
    if not user or not stored or not matches:
        if user:
            audit(None, "LOGIN_FAILED", "user", user["_id"], {"role": "customer"})
        raise ApiError("INVALID_CREDENTIALS", "Incorrect mobile number, username or password", 401)
    customer = db().customers.find_one({"mobile": user["mobile"]})
    if not user.get("active", True) or (customer and not customer.get("active", True)):
        raise ApiError("ACCOUNT_DISABLED", "This account has been deactivated. Please contact us.", 403)
    users.update_one({"_id": user["_id"]}, {"$set": {"last_login_at": utcnow()}})
    return user
