"""Small cross-cutting services: settings, audit log, notifications, counters."""
import re
from urllib.parse import quote

from flask import current_app, g, has_request_context, request

from ..db import db
from ..utils.timeutils import utcnow

SETTINGS_ID = "business"

DEFAULT_SETTINGS = {
    "business_name": "Laadli Enterprises",
    "business_address": "Jaipur, Rajasthan, India",
    "contact_number": "",
    "whatsapp_number": "",
    "upi_id": "",
    "upi_payee_name": "Laadli Enterprises",
    "payment_instructions": "Scan the QR with any UPI app and pay the exact amount. "
    "Then share the payment screenshot with us on WhatsApp.",
    "logo_file_id": None,
    "timezone": "Asia/Kolkata",
    "lead_time_minutes": 240,
    "booking_horizon_days": 30,
    "max_quantity_per_item": 100,
    "customer_cancel_cutoff_minutes": 120,
    "allow_customer_cancel_pending": True,
    "subscription_cancel_effective": "NEXT_DAY",
}

PUBLIC_SETTING_KEYS = [
    "business_name",
    "business_address",
    "contact_number",
    "whatsapp_number",
    "payment_instructions",
    "logo_file_id",
    "timezone",
    "lead_time_minutes",
    "booking_horizon_days",
    "max_quantity_per_item",
]


def get_settings():
    doc = db().settings.find_one({"_id": SETTINGS_ID}) or {}
    merged = dict(DEFAULT_SETTINGS)
    merged.update({k: v for k, v in doc.items() if k != "_id"})
    return merged


def update_settings(changes, admin_id):
    changes = {k: v for k, v in changes.items() if v is not None or k == "logo_file_id"}
    changes["updated_at"] = utcnow()
    changes["updated_by"] = admin_id
    db().settings.update_one({"_id": SETTINGS_ID}, {"$set": changes}, upsert=True)
    return get_settings()


def public_settings():
    s = get_settings()
    out = {k: s[k] for k in PUBLIC_SETTING_KEYS}
    out["upi_configured"] = bool(s.get("upi_id"))
    # How customers sign in: "otp" (SMS provider configured) or "password" (no SMS service available).
    out["customer_login"] = "password" if current_app.config.get("OTP_PROVIDER") == "none" else "otp"
    out["customer_password_min_length"] = current_app.config.get("CUSTOMER_PASSWORD_MIN_LENGTH", 8)
    return out


def whatsapp_number_digits(number):
    digits = re.sub(r"\D", "", number or "")
    if len(digits) == 10:
        digits = "91" + digits
    return digits


def whatsapp_link(number, message):
    digits = whatsapp_number_digits(number)
    if not digits:
        return None
    return f"https://wa.me/{digits}?text={quote(message)}"


# ------------------------------------------------------------------ audit

def audit(actor, action, entity_type, entity_id=None, details=None):
    """Record a sensitive action.  ``actor`` is a user document or None."""
    entry = {
        "created_at": utcnow(),
        "actor_id": actor["_id"] if actor else None,
        "actor_role": actor.get("role") if actor else None,
        "actor_name": actor.get("name") if actor else None,
        "action": action,
        "entity_type": entity_type,
        "entity_id": str(entity_id) if entity_id is not None else None,
        "details": details or {},
    }
    if has_request_context():
        entry["ip"] = request.remote_addr  # real client IP when TRUSTED_PROXY_COUNT is set (ProxyFix)
    db().audit_logs.insert_one(entry)


# ----------------------------------------------------------- notifications

def notify(recipient_role, title, message, recipient_id=None, kind="INFO", data=None):
    db().notifications.insert_one(
        {
            "recipient_role": recipient_role,
            "recipient_id": recipient_id,
            "kind": kind,
            "title": title,
            "message": message,
            "data": data or {},
            "read": False,
            "created_at": utcnow(),
        }
    )


def notify_admins(title, message, kind="INFO", data=None):
    notify("admin", title, message, None, kind, data)
    from .whatsapp import send_admin_alert  # also to the owner's WhatsApp, when that is set up

    send_admin_alert(title, message, kind)


# ---------------------------------------------------------------- counters

def next_sequence(name):
    """Atomic, gap-tolerant counter."""
    from pymongo import ReturnDocument

    doc = db().counters.find_one_and_update(
        {"_id": name}, {"$inc": {"seq": 1}}, upsert=True, return_document=ReturnDocument.AFTER
    )
    return doc["seq"]


def make_reference(prefix, tzname=None):
    from ..utils.timeutils import to_local

    year = to_local(utcnow(), tzname).year
    seq = next_sequence(f"{prefix}-{year}")
    return f"{prefix}-{year}-{seq:06d}"
