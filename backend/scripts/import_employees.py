"""Create delivery staff accounts from a JSON list.  Safe to run twice: people that already exist are skipped.

    python -m scripts.import_employees employees.private.json
    ssh laadli-ec2 'cd ~/ladli && docker compose run --rm -T api python -m scripts.import_employees -' < employees.private.json

The file is a list like  [{"full_name": "Raju", "employee_code": "raju", "password": "a-password", "vehicle": "Auto",
"capacity": 35, "duty_start": "09:00", "duty_end": "22:30", "contact_number": "9825878913"}]
Passwords are never printed.  Keep the file OUT of git (it is ignored when named *.private.json).
"""
import json
import sys

from pydantic import ValidationError

from app import create_app
from app.db import db, ensure_indexes
from app.utils.http import ApiError
from app.services import admin as admin_svc
from app.validators.schemas import EmployeeCreateIn


def import_rows(rows):
    """Create each person; returns (created, skipped, failed).  Needs an app context and one admin user."""
    admin = db().users.find_one({"role": "admin", "active": True})
    if not admin:
        sys.exit("Create an administrator first (scripts.create_admin).")
    made = skipped = failed = 0
    for row in rows:
        label = row.get("employee_code") or row.get("full_name")
        try:
            data = EmployeeCreateIn(**row)
            admin_svc.create_employee(data, admin)
            made += 1
            print(f"created  {data.employee_code}")
        except ApiError as exc:
            if exc.code == "DUPLICATE":
                skipped += 1
                print(f"exists   {label}")
            else:
                failed += 1
                print(f"FAILED   {label}: {exc.message}")
        except ValidationError as exc:
            failed += 1
            bad = ", ".join(str(e["loc"][-1]) for e in exc.errors())
            print(f"FAILED   {label}: check {bad}")
    return made, skipped, failed


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    raw = sys.stdin.read() if sys.argv[1] == "-" else open(sys.argv[1], encoding="utf-8").read()
    rows = json.loads(raw)
    app = create_app()
    with app.app_context():
        ensure_indexes(db())
        made, skipped, failed = import_rows(rows)
        print(f"Done: {made} created, {skipped} already there, {failed} failed.")
        sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
