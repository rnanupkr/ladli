"""Bootstrap the first administrator.

Usage (interactive):
    python -m scripts.create_admin

Usage (non-interactive, e.g. provisioning):
    ADMIN_NAME="Owner Name" ADMIN_MOBILE=9876543210 ADMIN_EMAIL=owner@example.com \
    ADMIN_USERNAME=owner ADMIN_PASSWORD='a-strong-password' python -m scripts.create_admin

No default credentials exist anywhere in the code base.
"""
import getpass
import os
import sys
from datetime import datetime, timezone

from app import create_app
from app.db import db, ensure_indexes
from app.services.auth import hash_password
from app.services.auth import ensure_username_available
from app.validators.schemas import normalize_mobile, normalize_username


def main():
    app = create_app()
    with app.app_context():
        ensure_indexes(db())
        name = os.getenv("ADMIN_NAME") or input("Administrator full name: ").strip()
        mobile = normalize_mobile(os.getenv("ADMIN_MOBILE") or input("Administrator mobile (10 digits): ").strip())
        raw_username = (os.environ["ADMIN_USERNAME"] if "ADMIN_USERNAME" in os.environ
                        else input("Username for login (optional, e.g. admin): ")).strip()
        try:
            username = normalize_username(raw_username) if raw_username else None
        except ValueError as exc:
            sys.exit(str(exc))
        email = (os.environ["ADMIN_EMAIL"].strip() if "ADMIN_EMAIL" in os.environ
                 else input("Administrator email (optional): ").strip()) or None
        password = os.getenv("ADMIN_PASSWORD")
        if not password:
            password = getpass.getpass("Password (min 10 characters): ")
            if password != getpass.getpass("Repeat password: "):
                sys.exit("Passwords do not match")
        if len(password) < 10:
            sys.exit("Password must be at least 10 characters")
        if db().users.find_one({"role": "admin", "mobile": mobile}):
            sys.exit("An administrator with this mobile number already exists")
        if username:
            ensure_username_available(username)
        doc = {
            "role": "admin", "name": name, "mobile": mobile, "email": email.lower() if email else None,
            "password_hash": hash_password(password), "active": True,
            "created_at": datetime.now(timezone.utc).replace(tzinfo=None),
        }
        if username:
            doc["username"] = username
        db().users.insert_one(doc)
        ways = [f"mobile {mobile}"] + ([f"username {username}"] if username else []) + ([f"email {email}"] if email else [])
        print(f"Administrator '{name}' created. Log in (same password) with " + " or ".join(ways) + ".")


if __name__ == "__main__":
    main()
