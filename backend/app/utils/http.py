"""Response envelope, error types, serialization and pagination helpers."""
import re
from datetime import date, datetime
from decimal import Decimal

from bson import ObjectId
from flask import jsonify, request
from pydantic import ValidationError


class ApiError(Exception):
    def __init__(self, code, message, status=400, details=None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status
        self.details = details


def not_found(what="Resource"):
    return ApiError("NOT_FOUND", f"{what} not found", 404)


def forbidden(message="You do not have permission to perform this action"):
    return ApiError("FORBIDDEN", message, 403)


def conflict(code, message):
    return ApiError(code, message, 409)


# Fields that must never leave the server.
SENSITIVE_KEYS = {"password_hash", "tracking_token_hash", "code_hash", "token_hash", "stored_name", "path"}


def serialize(value):
    """Recursively convert Mongo documents into JSON friendly structures."""
    if isinstance(value, dict):
        out = {}
        for k, v in value.items():
            if k in SENSITIVE_KEYS:
                continue
            key = "id" if k == "_id" else k
            out[key] = serialize(v)
        return out
    if isinstance(value, (list, tuple)):
        return [serialize(v) for v in value]
    if isinstance(value, ObjectId):
        return str(value)
    if isinstance(value, datetime):
        return value.replace(microsecond=0).isoformat() + "Z"
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, Decimal):
        return float(value)
    return value


def ok(data=None, status=200, meta=None):
    body = {"success": True, "data": serialize(data)}
    if meta is not None:
        body["meta"] = meta
    return jsonify(body), status


def fail(code, message, status=400, details=None):
    body = {"success": False, "error": {"code": code, "message": message}}
    if details is not None:
        body["error"]["details"] = details
    return jsonify(body), status


def format_validation_error(exc: ValidationError):
    details = []
    for err in exc.errors():
        loc = ".".join(str(p) for p in err.get("loc", ()) if p != "body")
        msg = err.get("msg", "Invalid value")
        msg = re.sub(r"^Value error, ", "", msg)
        details.append({"field": loc, "message": msg})
    return details


def parse_body(model, data=None):
    """Validate a JSON body with a pydantic model; raises ApiError(422)."""
    payload = data if data is not None else request.get_json(silent=True)
    if payload is None or not isinstance(payload, dict):
        raise ApiError("INVALID_JSON", "Request body must be a JSON object", 400)
    try:
        return model.model_validate(payload)
    except ValidationError as exc:
        details = format_validation_error(exc)
        first = details[0] if details else {"message": "Invalid input", "field": ""}
        msg = f"{first['field']}: {first['message']}" if first["field"] else first["message"]
        raise ApiError("VALIDATION_ERROR", msg, 422, details)


def oid(value, what="Resource"):
    try:
        return ObjectId(str(value))
    except Exception:
        raise ApiError("NOT_FOUND", f"{what} not found", 404)


def page_params(default_per_page=25, max_per_page=200):
    try:
        page = max(1, int(request.args.get("page", 1)))
    except ValueError:
        page = 1
    try:
        per_page = int(request.args.get("per_page", default_per_page))
    except ValueError:
        per_page = default_per_page
    per_page = max(1, min(per_page, max_per_page))
    return page, per_page


def paginate(collection, query, sort, default_per_page=25, projection=None, max_per_page=200):
    """Run a paginated find.  ``sort`` is a list of (field, direction)."""
    page, per_page = page_params(default_per_page, max_per_page)
    total = collection.count_documents(query)
    cursor = collection.find(query, projection).sort(sort).skip((page - 1) * per_page).limit(per_page)
    items = list(cursor)
    meta = {
        "page": page,
        "per_page": per_page,
        "total": total,
        "pages": max(1, -(-total // per_page)),
    }
    return items, meta


def sort_param(allowed, default):
    """Parse ?sort=field&order=asc|desc against an allow-list."""
    field = request.args.get("sort", default[0])
    if field not in allowed:
        field = default[0]
    direction = 1 if request.args.get("order", "").lower() == "asc" else -1
    if "order" not in request.args:
        direction = default[1]
    return [(field, direction), ("_id", -1)]


def regex_contains(text):
    return {"$regex": re.escape(text.strip()), "$options": "i"}
