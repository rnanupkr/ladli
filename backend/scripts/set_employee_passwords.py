"""Give every delivery person the same new password (the owner decides it).  Everyone is logged out.

    NEW_PASSWORD=1234 python -m scripts.set_employee_passwords
    ssh laadli-ec2 'cd ~/ladli && docker compose run --rm -T --no-deps -e NEW_PASSWORD=1234 api python -m scripts.set_employee_passwords'

The password is never printed.  Staff can change it themselves from their profile page.
"""
import os
import sys

from app import create_app
from app.db import db
from app.services import admin as admin_svc


def set_all(new_password):
    admin = db().users.find_one({"role": "admin", "active": True})
    if not admin:
        sys.exit("Create an administrator first (scripts.create_admin).")
    done = 0
    for emp in db().employees.find({}):
        admin_svc.reset_employee_password(str(emp["_id"]), new_password, admin)
        done += 1
        print(f"updated  {emp['employee_code']}")
    return done


def main():
    pw = os.environ.get("NEW_PASSWORD", "")
    if not pw:
        sys.exit("Set NEW_PASSWORD first.")
    app = create_app()
    with app.app_context():
        print(f"Done: {set_all(pw)} password(s) changed.")


if __name__ == "__main__":
    main()
