"""Laadli Enterprises - water can distribution management API."""
import logging
import os
import time

from flask import Flask, g, request
from flask_cors import CORS
from flask_jwt_extended import JWTManager
from flask_limiter import Limiter
from flask_limiter.util import get_remote_address
from werkzeug.exceptions import HTTPException
from werkzeug.middleware.proxy_fix import ProxyFix

from .config import build_config
from .db import db, ensure_indexes, init_db
from .utils.http import ApiError, fail

jwt = JWTManager()
limiter = Limiter(key_func=get_remote_address, default_limits=[])


def create_app(overrides=None):
    app = Flask(__name__)
    app.config.update(build_config(overrides))
    app.url_map.strict_slashes = False

    # Behind Nginx every request arrives from 127.0.0.1.  Trust exactly N proxy hops so that
    # rate limiting and audit logs see the real client address (not spoofable beyond that).
    hops = app.config["TRUSTED_PROXY_COUNT"]
    if hops:
        app.wsgi_app = ProxyFix(app.wsgi_app, x_for=hops, x_proto=hops, x_host=hops)

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    os.makedirs(app.config["UPLOAD_DIR"], exist_ok=True)
    if app.config["APP_ENV"] == "production" and app.config["ALLOW_INSECURE_HTTP"]:
        logging.getLogger(__name__).warning(
            "ALLOW_INSECURE_HTTP is enabled: logins and tokens are NOT encrypted in transit. Put TLS in front of this server.")

    init_db(app)
    if app.config.get("AUTO_CREATE_INDEXES", app.config["APP_ENV"] != "production"):
        with app.app_context():
            ensure_indexes(db())

    CORS(
        app,
        resources={r"/api/*": {"origins": app.config["CORS_ORIGINS"]}},
        supports_credentials=True,
        allow_headers=["Content-Type", "Authorization", "Idempotency-Key", "X-Requested-With"],
    )
    jwt.init_app(app)
    limiter.init_app(app)
    limiter.enabled = app.config["RATELIMIT_ENABLED"]

    register_error_handlers(app)
    register_hooks(app)

    from .routes import register_blueprints

    register_blueprints(app)
    return app


def register_hooks(app):
    log = logging.getLogger("api")

    @app.before_request
    def _start():
        g.started = time.time()

    @app.after_request
    def _after(resp):
        resp.headers.setdefault("X-Content-Type-Options", "nosniff")
        resp.headers.setdefault("X-Frame-Options", "DENY")
        resp.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        if request.path.startswith("/api/"):
            resp.headers.setdefault("Cache-Control", "no-store")
            ms = int((time.time() - getattr(g, "started", time.time())) * 1000)
            user = getattr(g, "user", None)
            log.info("%s %s %s %dms user=%s", request.method, request.path, resp.status_code, ms,
                     str(user["_id"]) if user else "-")
        return resp


def register_error_handlers(app):
    @app.errorhandler(ApiError)
    def api_error(e):
        return fail(e.code, e.message, e.status, e.details)

    @app.errorhandler(HTTPException)
    def http_error(e):
        codes = {400: "BAD_REQUEST", 401: "UNAUTHENTICATED", 403: "FORBIDDEN", 404: "NOT_FOUND",
                 405: "METHOD_NOT_ALLOWED", 413: "PAYLOAD_TOO_LARGE", 429: "RATE_LIMITED"}
        msg = e.description
        if e.code == 429:
            msg = "Too many requests. Please slow down and try again shortly."
        if e.code == 413:
            msg = "The uploaded file is too large"
        return fail(codes.get(e.code, "HTTP_ERROR"), msg, e.code or 500)

    @app.errorhandler(Exception)
    def unhandled(e):
        app.logger.exception("Unhandled error: %s", e)
        return fail("SERVER_ERROR", "Something went wrong on our side. Please try again.", 500)

    from flask_jwt_extended.exceptions import JWTExtendedException
    from jwt.exceptions import PyJWTError

    @jwt.invalid_token_loader
    def _invalid(reason):
        return fail("UNAUTHENTICATED", "Invalid session. Please sign in again.", 401)

    @jwt.unauthorized_loader
    def _missing(reason):
        return fail("UNAUTHENTICATED", "Please sign in to continue", 401)

    @jwt.expired_token_loader
    def _expired(header, payload):
        return fail("TOKEN_EXPIRED", "Your session has expired", 401)

    @jwt.revoked_token_loader
    def _revoked(header, payload):
        return fail("UNAUTHENTICATED", "Session revoked", 401)

    @app.errorhandler(JWTExtendedException)
    def jwt_error(e):
        return fail("UNAUTHENTICATED", "Please sign in to continue", 401)

    @app.errorhandler(PyJWTError)
    def pyjwt_error(e):
        return fail("UNAUTHENTICATED", "Your session has expired. Please sign in again.", 401)
