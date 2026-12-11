"""MongoDB connection and index management."""
from flask import current_app
from pymongo import ASCENDING, DESCENDING, MongoClient
from pymongo.errors import OperationFailure


def init_db(app):
    uri = app.config["MONGO_URI"]
    if uri.startswith("mongomock"):
        import mongomock  # development / test only

        client = mongomock.MongoClient()
    else:
        client = MongoClient(uri, serverSelectionTimeoutMS=8000, appname="laadli-enterprises")
    app.extensions["mongo_client"] = client
    app.extensions["mongo_db"] = client[app.config["MONGO_DB_NAME"]]


def db():
    return current_app.extensions["mongo_db"]


INDEXES = {
    "users": [
        ([("role", ASCENDING), ("mobile", ASCENDING)], {"unique": True}),
        ([("email", ASCENDING)], {}),
        ([("employee_code", ASCENDING)], {}),
        # Optional login name; only documents that actually have one take part in the uniqueness check.
        ([("username", ASCENDING)], {"unique": True, "partialFilterExpression": {"username": {"$type": "string"}}}),
    ],
    "customers": [
        ([("mobile", ASCENDING)], {"unique": True}),
        ([("user_id", ASCENDING)], {}),
        ([("name", ASCENDING)], {}),
    ],
    "employees": [
        ([("employee_code", ASCENDING)], {"unique": True}),
        ([("user_id", ASCENDING)], {"unique": True}),
        ([("employment_status", ASCENDING)], {}),
    ],
    "addresses": [([("customer_id", ASCENDING)], {})],
    "products": [([("display_order", ASCENDING)], {}), ([("active", ASCENDING)], {})],
    "areas": [([("active", ASCENDING), ("display_order", ASCENDING)], {})],
    "orders": [
        ([("order_ref", ASCENDING)], {"unique": True}),
        ([("status", ASCENDING), ("created_at", DESCENDING)], {}),
        ([("customer_id", ASCENDING), ("created_at", DESCENDING)], {}),
        ([("customer.mobile", ASCENDING)], {}),
        ([("payment_status", ASCENDING)], {}),
        ([("delivery_date", ASCENDING)], {}),
        ([("tracking_token_hash", ASCENDING)], {"unique": True}),
    ],
    "subscriptions": [
        ([("sub_ref", ASCENDING)], {"unique": True}),
        ([("status", ASCENDING)], {}),
        ([("customer_id", ASCENDING), ("created_at", DESCENDING)], {}),
    ],
    "deliveries": [
        # One delivery per subscription/day, and one delivery per one-time order.
        ([("subscription_id", ASCENDING), ("delivery_date", ASCENDING), ("order_id", ASCENDING)], {"unique": True}),
        ([("delivery_date", ASCENDING), ("delivery_status", ASCENDING)], {}),
        ([("employee_id", ASCENDING), ("delivery_date", ASCENDING)], {}),
        ([("customer_id", ASCENDING), ("delivery_date", DESCENDING)], {}),
        ([("payment_status", ASCENDING)], {}),
        ([("order_id", ASCENDING)], {}),
    ],
    "payments": [
        ([("status", ASCENDING), ("submitted_at", DESCENDING)], {}),
        ([("order_id", ASCENDING)], {}),
        ([("delivery_id", ASCENDING)], {}),
        ([("utr", ASCENDING)], {}),
    ],
    "assignments": [
        ([("delivery_id", ASCENDING), ("assigned_at", DESCENDING)], {}),
        ([("employee_id", ASCENDING), ("status", ASCENDING)], {}),
    ],
    "audit_logs": [([("created_at", DESCENDING)], {}), ([("entity_type", ASCENDING), ("entity_id", ASCENDING)], {})],
    "uploaded_files": [([("purpose", ASCENDING)], {})],
    "notifications": [([("recipient_role", ASCENDING), ("recipient_id", ASCENDING), ("created_at", DESCENDING)], {})],
    "otps": [
        ([("mobile", ASCENDING), ("purpose", ASCENDING)], {}),
        ([("expires_at", ASCENDING)], {"expireAfterSeconds": 3600}),
    ],
    "otp_requests": [([("mobile", ASCENDING), ("at", DESCENDING)], {}), ([("at", ASCENDING)], {"expireAfterSeconds": 7200})],
    "refresh_tokens": [
        ([("token_hash", ASCENDING)], {"unique": True}),
        ([("user_id", ASCENDING)], {}),
        ([("expires_at", ASCENDING)], {"expireAfterSeconds": 0}),
    ],
    "idempotency_keys": [([("created_at", ASCENDING)], {"expireAfterSeconds": 24 * 3600})],
    "locks": [([("expires_at", ASCENDING)], {"expireAfterSeconds": 0})],
}


def ensure_indexes(database):
    """Idempotently create all indexes.  Safe to run on every deployment."""
    created = []
    for coll, specs in INDEXES.items():
        for keys, opts in specs:
            try:
                name = database[coll].create_index(keys, **opts)
                created.append(f"{coll}.{name}")
            except OperationFailure as exc:  # index exists with different options
                raise RuntimeError(f"Index creation failed for {coll} {keys}: {exc}") from exc
    return created
