"""Bootstrap the first administrator.

Usage (interactive):
    python -m scripts.create_admin

Usage (non-interactive, e.g. provisioning):
    ADMIN_NAME="Owner Name" ADMIN_MOBILE=9876543210 ADMIN_EMAIL=owner@example.com \
    ADMIN_PASSWORD='a-strong-password' python -m scripts.create_admin

No default credentials exist anywhere in the code base.
"""
import getpass
import os
import sys
from datetime import datetime, timezone

from app import create_app
from app.db import db, ensure_indexes
from app.services.auth import hash_password
from app.validators.schemas import normalize_mobile


def main():
    app = create_app()
    with app.app_context():
        ensure_indexes(db())
        name = os.getenv("ADMIN_NAME") or input("Administrator full name: ").strip()
        mobile = normalize_mobile(os.getenv("ADMIN_MOBILE") or input("Administrator mobile (10 digits): ").strip())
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
        db().users.insert_one({
            "role": "admin", "name": name, "mobile": mobile, "email": email.lower() if email else None,
            "password_hash": hash_password(password), "active": True,
            "created_at": datetime.now(timezone.utc).replace(tzinfo=None),
        })
        print(f"Administrator '{name}' created. Log in with mobile {mobile}" + (f" or email {email}." if email else "."))


if __name__ == "__main__":
    main()
