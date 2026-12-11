"""Environment based configuration.

All secrets come from environment variables (see ``.env.example``).  In
production the application refuses to start with missing / default secrets.
"""
import os
from datetime import timedelta

from dotenv import load_dotenv

load_dotenv()

DEV_SECRET_PLACEHOLDER = "dev-only-insecure-secret-change-me"


def _bool(value, default=False):
    if value is None:
        return default
    return str(value).strip().lower() in ("1", "true", "yes", "on")


def _int(value, default):
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def build_config(overrides=None):
    env = os.getenv
    app_env = env("APP_ENV", "development").lower()
    cfg = {
        "APP_ENV": app_env,
        "SECRET_KEY": env("SECRET_KEY", DEV_SECRET_PLACEHOLDER),
        "JWT_SECRET_KEY": env("JWT_SECRET_KEY", DEV_SECRET_PLACEHOLDER),
        "MONGO_URI": env("MONGO_URI", "mongodb://127.0.0.1:27017"),
        "MONGO_DB_NAME": env("MONGO_DB_NAME", "laadli_enterprises"),
        "CORS_ORIGINS": [o.strip() for o in env("CORS_ORIGINS", "http://localhost:5173").split(",") if o.strip()],
        "UPLOAD_DIR": env("UPLOAD_DIR", os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "uploads"))),
        "MAX_UPLOAD_MB": _int(env("MAX_UPLOAD_MB"), 5),
        "MAX_CONTENT_LENGTH": _int(env("MAX_UPLOAD_MB"), 5) * 1024 * 1024 + 512 * 1024,
        "PUBLIC_BASE_URL": env("PUBLIC_BASE_URL", "http://localhost:5173").rstrip("/"),
        # Auth
        "JWT_ACCESS_TOKEN_EXPIRES": timedelta(minutes=_int(env("ACCESS_TOKEN_MINUTES"), 15)),
        "REFRESH_TOKEN_DAYS": _int(env("REFRESH_TOKEN_DAYS"), 14),
        # Minimum length of a customer's password (staff always need 8+).  Lower it only for testing.
        "CUSTOMER_PASSWORD_MIN_LENGTH": max(1, _int(env("CUSTOMER_PASSWORD_MIN_LENGTH"), 8)),
        "COOKIE_SECURE": _bool(env("COOKIE_SECURE"), app_env == "production"),
        "COOKIE_SAMESITE": env("COOKIE_SAMESITE", "Strict"),
        # Explicit, loud opt-out of the HTTPS requirement for a server that has no TLS certificate yet
        # (e.g. an IP-address-only demo).  Passwords and tokens then travel unencrypted - get a domain + TLS.
        "ALLOW_INSECURE_HTTP": _bool(env("ALLOW_INSECURE_HTTP"), False),
        "JWT_TOKEN_LOCATION": ["headers"],
        "JWT_ERROR_MESSAGE_KEY": "message",
        # OTP
        "OTP_PROVIDER": env("OTP_PROVIDER", "dev").lower(),  # dev | twilio | none
        "OTP_TTL_SECONDS": _int(env("OTP_TTL_SECONDS"), 300),
        "OTP_MAX_ATTEMPTS": _int(env("OTP_MAX_ATTEMPTS"), 5),
        "OTP_RESEND_COOLDOWN_SECONDS": _int(env("OTP_RESEND_COOLDOWN_SECONDS"), 30),
        "OTP_MAX_REQUESTS_PER_HOUR": _int(env("OTP_MAX_REQUESTS_PER_HOUR"), 5),
        "TWILIO_ACCOUNT_SID": env("TWILIO_ACCOUNT_SID", ""),
        "TWILIO_AUTH_TOKEN": env("TWILIO_AUTH_TOKEN", ""),
        "TWILIO_FROM_NUMBER": env("TWILIO_FROM_NUMBER", ""),
        # WhatsApp alerts to the owner (Meta WhatsApp Cloud API).  Off unless WHATSAPP_PROVIDER=meta.
        "WHATSAPP_PROVIDER": env("WHATSAPP_PROVIDER", "none").lower(),  # none | meta
        "WHATSAPP_PHONE_NUMBER_ID": env("WHATSAPP_PHONE_NUMBER_ID", ""),
        "WHATSAPP_ACCESS_TOKEN": env("WHATSAPP_ACCESS_TOKEN", ""),
        "WHATSAPP_ADMIN_NUMBERS": env("WHATSAPP_ADMIN_NUMBERS", ""),  # owner's number(s), comma separated
        "WHATSAPP_TEMPLATE_NAME": env("WHATSAPP_TEMPLATE_NAME", ""),  # approved template with ONE body variable {{1}}
        "WHATSAPP_TEMPLATE_LANG": env("WHATSAPP_TEMPLATE_LANG", "en"),
        "WHATSAPP_API_VERSION": env("WHATSAPP_API_VERSION", "v21.0"),
        # Rate limiting
        "RATELIMIT_ENABLED": _bool(env("RATELIMIT_ENABLED"), True),
        "RATELIMIT_STORAGE_URI": env("RATELIMIT_STORAGE_URI", "memory://"),
        # Scheduler
        "SCHEDULER_INTERVAL_SECONDS": _int(env("SCHEDULER_INTERVAL_SECONDS"), 900),
        "SUBSCRIPTION_LOOKAHEAD_DAYS": _int(env("SUBSCRIPTION_LOOKAHEAD_DAYS"), 7),
        # Number of reverse proxies in front of the app (Nginx = 1).  0 for local development.
        "TRUSTED_PROXY_COUNT": _int(env("TRUSTED_PROXY_COUNT"), 1 if app_env == "production" else 0),
        "TESTING": False,
    }
    if overrides:
        cfg.update(overrides)
    validate_config(cfg)
    return cfg


def validate_config(cfg):
    if cfg["APP_ENV"] != "production":
        return
    problems = []
    for key in ("SECRET_KEY", "JWT_SECRET_KEY"):
        if cfg[key] == DEV_SECRET_PLACEHOLDER or len(cfg[key]) < 32:
            problems.append(f"{key} must be set to a random string of at least 32 characters")
    if cfg["OTP_PROVIDER"] == "dev":
        problems.append("OTP_PROVIDER=dev is not allowed in production (use 'twilio' or 'none')")
    if not cfg["COOKIE_SECURE"] and not cfg.get("ALLOW_INSECURE_HTTP"):
        problems.append("COOKIE_SECURE must be true in production (or set ALLOW_INSECURE_HTTP=true for an HTTP-only server)")
    if cfg["MONGO_URI"].startswith("mongomock"):
        problems.append("MONGO_URI must point to MongoDB Atlas in production")
    if problems:
        raise RuntimeError("Invalid production configuration:\n - " + "\n - ".join(problems))
