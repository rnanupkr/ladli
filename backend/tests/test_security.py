"""Security-relevant behaviour: reverse-proxy awareness, rate limiting, production config guard."""
import shutil
import tempfile

import pytest
from flask import request

from app import create_app


def _app(**over):
    d = tempfile.mkdtemp()
    cfg = {"TESTING": True, "APP_ENV": "testing", "MONGO_URI": "mongomock://", "MONGO_DB_NAME": "sec", "UPLOAD_DIR": d,
           "SECRET_KEY": "x" * 40, "JWT_SECRET_KEY": "y" * 40, "COOKIE_SECURE": False}
    cfg.update(over)
    app = create_app(cfg)
    app.add_url_rule("/__ip", "ip", lambda: request.remote_addr)
    return app, d


def test_real_client_ip_is_used_behind_one_trusted_proxy():
    app, d = _app(TRUSTED_PROXY_COUNT=1, RATELIMIT_ENABLED=False)
    # Nginx appends the real address as the LAST entry; anything the client sent earlier is ignored.
    r = app.test_client().get("/__ip", headers={"X-Forwarded-For": "6.6.6.6, 203.0.113.7"})
    assert r.get_data(as_text=True) == "203.0.113.7"
    shutil.rmtree(d, ignore_errors=True)


def test_forwarded_header_is_ignored_without_a_trusted_proxy():
    app, d = _app(TRUSTED_PROXY_COUNT=0, RATELIMIT_ENABLED=False)
    r = app.test_client().get("/__ip", headers={"X-Forwarded-For": "6.6.6.6"})
    assert r.get_data(as_text=True) == "127.0.0.1"
    shutil.rmtree(d, ignore_errors=True)


def test_rate_limits_are_per_client_not_global_behind_proxy():
    app, d = _app(TRUSTED_PROXY_COUNT=1, RATELIMIT_ENABLED=True)
    c = app.test_client()
    body = {"identifier": "nobody", "password": "wrong-password"}

    def attempt(ip):
        return c.post("/api/auth/staff/login", json=body, headers={"X-Forwarded-For": ip}).status_code

    codes = [attempt("198.51.100.1") for _ in range(12)]
    assert 429 in codes                      # the noisy client is throttled ...
    assert attempt("198.51.100.2") == 401    # ... a different client is not
    shutil.rmtree(d, ignore_errors=True)


@pytest.mark.parametrize("override,fragment", [
    ({"SECRET_KEY": "dev-only-insecure-secret-change-me"}, "SECRET_KEY"),
    ({"OTP_PROVIDER": "dev"}, "OTP_PROVIDER"),
    ({"COOKIE_SECURE": False}, "COOKIE_SECURE"),
    ({"MONGO_URI": "mongomock://"}, "MONGO_URI"),
])
def test_production_refuses_insecure_configuration(override, fragment):
    good = {"APP_ENV": "production", "SECRET_KEY": "s" * 40, "JWT_SECRET_KEY": "j" * 40, "OTP_PROVIDER": "none",
            "COOKIE_SECURE": True, "MONGO_URI": "mongodb+srv://u:p@cluster.example.mongodb.net/db"}
    good.update(override)
    from app.config import validate_config

    with pytest.raises(RuntimeError, match=fragment):
        validate_config(good)


def test_insecure_http_requires_explicit_opt_in():
    from app.config import validate_config

    cfg = {"APP_ENV": "production", "SECRET_KEY": "s" * 40, "JWT_SECRET_KEY": "j" * 40, "OTP_PROVIDER": "none",
           "COOKIE_SECURE": False, "MONGO_URI": "mongodb+srv://u:p@cluster.example.mongodb.net/db"}
    with pytest.raises(RuntimeError, match="ALLOW_INSECURE_HTTP"):
        validate_config(cfg)
    validate_config({**cfg, "ALLOW_INSECURE_HTTP": True})      # explicit opt-in is accepted
    with pytest.raises(RuntimeError, match="SECRET_KEY"):      # ... but never relaxes the other checks
        validate_config({**cfg, "ALLOW_INSECURE_HTTP": True, "SECRET_KEY": "short"})
