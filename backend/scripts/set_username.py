"""Give an existing account a login username (login then works with the mobile number OR the username, same password).

Usage:
    python -m scripts.set_username <role: admin|employee|customer> <mobile> <username>
    python -m scripts.set_username admin 9876543210 owner
"""
import sys

from app import create_app
from app.db import db, ensure_indexes
from app.services.auth import ensure_username_available
from app.validators.schemas import normalize_mobile, normalize_username


def main():
    if len(sys.argv) != 4 or sys.argv[1] not in ("admin", "employee", "customer"):
        sys.exit(__doc__)
    role, mobile_raw, username_raw = sys.argv[1:]
    try:
        mobile, username = normalize_mobile(mobile_raw), normalize_username(username_raw)
    except ValueError as exc:
        sys.exit(str(exc))
    app = create_app()
    with app.app_context():
        ensure_indexes(db())
        user = db().users.find_one({"role": role, "mobile": mobile})
        if not user:
            sys.exit(f"No {role} account with mobile {mobile}")
        ensure_username_available(username, exclude_user_id=user["_id"])
        db().users.update_one({"_id": user["_id"]}, {"$set": {"username": username}})
        print(f"{role} {user.get('name')!r} ({mobile}) can now log in with username '{username}' or the mobile number.")


if __name__ == "__main__":
    main()
