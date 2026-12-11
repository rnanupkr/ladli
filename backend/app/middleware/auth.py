"""Authentication / role based authorization decorators."""
from functools import wraps

from bson import ObjectId
from flask import g
from flask_jwt_extended import get_jwt, verify_jwt_in_request

from ..db import db
from ..utils.http import ApiError


def _load_user():
    verify_jwt_in_request()
    claims = get_jwt()
    try:
        user_id = ObjectId(claims["sub"])
    except Exception:
        raise ApiError("UNAUTHENTICATED", "Invalid session", 401)
    user = db().users.find_one({"_id": user_id})
    if not user or not user.get("active", True):
        raise ApiError("UNAUTHENTICATED", "Account is not active", 401)
    # The role comes from the database, never only from the token.
    if user["role"] != claims.get("role"):
        raise ApiError("UNAUTHENTICATED", "Session is no longer valid", 401)
    g.user = user
    return user


def roles_required(*roles):
    def decorator(fn):
        @wraps(fn)
        def wrapper(*args, **kwargs):
            user = _load_user()
            if user["role"] not in roles:
                raise ApiError("FORBIDDEN", "You do not have permission to access this resource", 403)
            return fn(*args, **kwargs)

        return wrapper

    return decorator


def optional_user():
    """Return the authenticated customer user when a valid token is supplied, else None."""
    from flask import request

    if not request.headers.get("Authorization"):
        return None
    return _load_user()


admin_required = roles_required("admin")
employee_required = roles_required("employee")
customer_required = roles_required("customer")
