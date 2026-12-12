"""Create delivery staff accounts from a JSON list.  Safe to run twice: people that already exist are skipped.

    python -m scripts.import_employees employees.private.json
    python -m scripts.import_employees employees.private.json --update     (also refresh duty time, vehicle, salary of people who already exist)
    ssh laadli-ec2 'cd ~/ladli && docker compose run --rm -T api python -m scripts.import_employees -' < employees.private.json

The file is a list like  [{"full_name": "Raju", "employee_code": "raju", "password": "a-password", "vehicle": "Auto",
"capacity": 35, "duty_start": "09:00", "duty_end": "22:30", "contact_number": "9825878913",
"monthly_salary": 12000, "joining_date": "2026-01-01"}]   (monthly_salary and joining_date are optional; only the admin ever sees the salary)
Passwords are never printed.  Keep the file OUT of git (it is ignored when named *.private.json).
"""
import json
import sys

from pydantic import ValidationError

from app import create_app
from app.db import db, ensure_indexes
from app.utils.http import ApiError
from app.services import admin as admin_svc
from app.services.auth import code_variants
from app.validators.schemas import EmployeeCreateIn, EmployeeUpdateIn


UPDATABLE = ("duty_start", "duty_end", "vehicle", "capacity", "contact_number", "monthly_salary", "joining_date")


def import_rows(rows, update=False):
    """Create each person; returns (created, skipped, failed).  Needs an app context and one admin user.

    With ``update`` people who already exist get their duty time, vehicle, contact and salary refreshed from the sheet
    (never their password, login ID or name)."""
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
                if update and _refresh(row, data.employee_code, admin):
                    print(f"updated  {label}")
                else:
                    print(f"exists   {label}")
            else:
                failed += 1
                print(f"FAILED   {label}: {exc.message}")
        except ValidationError as exc:
            failed += 1
            bad = ", ".join(str(e["loc"][-1]) for e in exc.errors())
            print(f"FAILED   {label}: check {bad}")
    return made, skipped, failed


def _refresh(row, code, admin):
    emp = db().employees.find_one({"employee_code": {"$in": code_variants(code)}})
    if not emp:
        return False
    changes = {k: row[k] for k in UPDATABLE if row.get(k) is not None}
    if not changes:
        return False
    admin_svc.update_employee(str(emp["_id"]), EmployeeUpdateIn(**changes), admin)
    return True


def main():
    args = [a for a in sys.argv[1:] if a != "--update"]
    if len(args) != 1:
        sys.exit(__doc__)
    raw = sys.stdin.read() if args[0] == "-" else open(args[0], encoding="utf-8").read()
    rows = json.loads(raw)
    app = create_app()
    with app.app_context():
        ensure_indexes(db())
        made, skipped, failed = import_rows(rows, update="--update" in sys.argv)
        print(f"Done: {made} created, {skipped} already there, {failed} failed.")
        sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
