def register_blueprints(app):
    from . import admin, admin_manage, auth, customer, employee, public, shared

    for module in (auth, public, customer, employee, admin, admin_manage, shared):
        app.register_blueprint(module.bp)

    @app.get("/api/health")
    def health():
        from ..db import db
        from ..utils.http import ok

        if not app.config["MONGO_URI"].startswith("mongomock"):
            db().command("ping")
        return ok({"status": "ok"})
