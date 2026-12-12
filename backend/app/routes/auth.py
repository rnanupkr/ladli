"""/api/auth/* - login, OTP, refresh, logout."""
from flask import Blueprint, current_app, g, request

from .. import limiter
from ..db import db
from ..middleware.auth import roles_required
from ..services import auth as auth_svc
from ..utils.http import ApiError, ok, parse_body
from ..validators.schemas import (ChangePasswordIn, CustomerLoginIn, CustomerRegisterIn, OtpRequestIn, OtpVerifyIn,
                                  StaffLoginIn)

bp = Blueprint("auth", __name__, url_prefix="/api/auth")
COOKIE = "le_refresh"


def user_payload(user):
    out = {
        "id": user["_id"],
        "role": user["role"],
        "name": user.get("name"),
        "mobile": user.get("mobile"),
        "email": user.get("email"),
        "username": user.get("username"),
    }
    if user["role"] == "employee":
        emp = db().employees.find_one({"user_id": user["_id"]})
        if emp:
            out["employee_code"] = emp["employee_code"]
            out["employee_id"] = emp["_id"]
    if user["role"] == "customer":
        out["customer_id"] = user.get("customer_id")
        out["mobile_verified"] = user.get("mobile_verified", True)
    return out


def _session_response(user, access, refresh):
    resp, status = ok({"access_token": access, "user": user_payload(user)})
    cfg = current_app.config
    resp.set_cookie(
        COOKIE,
        refresh,
        max_age=cfg["REFRESH_TOKEN_DAYS"] * 86400,
        httponly=True,
        secure=cfg["COOKIE_SECURE"],
        samesite=cfg["COOKIE_SAMESITE"],
        path="/api/auth",
    )
    return resp, status


@bp.post("/staff/login")
@limiter.limit("10 per minute; 60 per hour")
def staff_login():
    data = parse_body(StaffLoginIn)
    user = auth_svc.staff_login(data.identifier, data.password)
    access, refresh = auth_svc.issue_tokens(user)
    return _session_response(user, access, refresh)


@bp.post("/customer/register")
@limiter.limit("5 per minute; 20 per hour")
def customer_register():
    """Password registration - only available while no OTP/SMS provider is configured."""
    data = parse_body(CustomerRegisterIn)
    user = auth_svc.register_customer_with_password(data.name, data.mobile, data.email, data.password, data.username)
    access, refresh = auth_svc.issue_tokens(user)
    return _session_response(user, access, refresh)


@bp.post("/customer/login")
@limiter.limit("10 per minute; 60 per hour")
def customer_login():
    data = parse_body(CustomerLoginIn)
    user = auth_svc.customer_password_login(data.identifier, data.password)
    access, refresh = auth_svc.issue_tokens(user)
    return _session_response(user, access, refresh)


@bp.post("/customer/otp/request")
@limiter.limit("5 per minute; 20 per hour")
def otp_request():
    data = parse_body(OtpRequestIn)
    return ok(auth_svc.request_otp(data.mobile, data.purpose))


@bp.post("/customer/otp/verify")
@limiter.limit("10 per minute; 40 per hour")
def otp_verify():
    data = parse_body(OtpVerifyIn)
    if data.purpose == "register" and not data.name:
        raise ApiError("VALIDATION_ERROR", "Name is required to register", 422)
    auth_svc.verify_otp(data.mobile, data.otp, data.purpose)
    user = auth_svc.login_or_register_customer(data.mobile, data.purpose, data.name, data.email)
    access, refresh = auth_svc.issue_tokens(user)
    return _session_response(user, access, refresh)


@bp.post("/refresh")
@limiter.limit("60 per minute")
def refresh():
    # CSRF defence in depth: SameSite=Strict cookie + required custom header
    # (browsers will not add it to cross-site form posts).
    if request.headers.get("X-Requested-With") != "XMLHttpRequest":
        raise ApiError("CSRF", "Missing required header", 403)
    user, access, new_refresh = auth_svc.rotate_refresh_token(request.cookies.get(COOKIE))
    return _session_response(user, access, new_refresh)


@bp.post("/logout")
def logout():
    auth_svc.revoke_refresh_token(request.cookies.get(COOKIE))
    resp, status = ok({"logged_out": True})
    resp.delete_cookie(COOKIE, path="/api/auth")
    return resp, status


@bp.get("/me")
@roles_required("admin", "employee", "customer")
def me():
    return ok(user_payload(g.user))


@bp.post("/change-password")
@roles_required("admin", "employee", "customer")
@limiter.limit("10 per hour")
def change_password():
    data = parse_body(ChangePasswordIn)
    auth_svc.check_password_length(data.new_password, g.user["role"])
    auth_svc.change_password(g.user, data.current_password, data.new_password)
    # Every old session was just signed out; this device gets a fresh one so it stays logged in.
    access, refresh = auth_svc.issue_tokens(g.user)
    return _session_response(g.user, access, refresh)
