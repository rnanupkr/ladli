"""DEVELOPMENT ONLY seed data (admin, employees, products, customers, sample orders).

Refuses to run when APP_ENV=production.   python -m scripts.seed_dev
"""
import sys
from datetime import timedelta

from app import create_app
from app.db import db, ensure_indexes
from app.services import core, orders as order_svc
from app.services.auth import hash_password
from app.utils.timeutils import to_local, utcnow
from app.validators.schemas import OrderCreateIn

DEV_PASSWORD = "Laadli@Dev123"


def main():
    app = create_app()
    if app.config["APP_ENV"] == "production":
        sys.exit("Refusing to seed demo data in production.")
    with app.app_context():
        ensure_indexes(db())
        now = utcnow()
        if not db().users.find_one({"role": "admin", "mobile": "9000000001"}):
            db().users.insert_one({"role": "admin", "name": "Dev Admin", "mobile": "9000000001", "email": "admin@example.com",
                                   "password_hash": hash_password(DEV_PASSWORD), "active": True, "created_at": now})
        core.update_settings({"upi_id": "laadli@upi", "whatsapp_number": "9000000009", "contact_number": "9000000009",
                              "business_address": "Plot 12, Vaishali Nagar, Jaipur, Rajasthan"}, None)
        for i, (name, mobile) in enumerate([("Ramesh Kumar", "9000000011"), ("Suresh Meena", "9000000012"),
                                            ("Mahesh Sharma", "9000000013")], start=1):
            code = f"EMP{i:03d}"
            if db().employees.find_one({"employee_code": code}):
                continue
            uid = db().users.insert_one({"role": "employee", "name": name, "mobile": mobile, "employee_code": code,
                                         "password_hash": hash_password(DEV_PASSWORD), "active": True, "created_at": now}).inserted_id
            db().employees.insert_one({"user_id": uid, "full_name": name, "mobile": mobile, "employee_code": code,
                                       "employment_status": "ACTIVE", "active": True, "joining_date": "2025-04-01",
                                       "vehicle": "Scooty" if i == 2 else "Auto", "capacity": 4 if i == 2 else 35,
                                       "duty_start": "07:00", "duty_end": "23:00", "created_at": now})
        if db().products.count_documents({}) == 0:
            for order, (name, desc, price) in enumerate([
                ("Quality 1 - Standard", "Filtered drinking water, 20 litre can", 40.0),
                ("Quality 2 - Premium", "RO purified and mineral enriched, 20 litre can", 60.0),
                ("Quality 3 - Alkaline", "Alkaline pH 8+ water, 20 litre can", 90.0)], start=1):
                db().products.insert_one({"name": name, "description": desc, "price": price, "available": True,
                                          "display_order": order, "unit": "can", "image_file_id": None,
                                          "created_at": now, "updated_at": now})
        for name, mobile in [("Anita Gupta", "9000000021"), ("Vikram Singh", "9000000022")]:
            if not db().customers.find_one({"mobile": mobile}):
                cid = db().customers.insert_one({"name": name, "mobile": mobile, "email": None, "active": True,
                                                 "created_at": now}).inserted_id
                uid = db().users.insert_one({"role": "customer", "name": name, "mobile": mobile, "active": True,
                                             "customer_id": cid, "created_at": now}).inserted_id
                db().customers.update_one({"_id": cid}, {"$set": {"user_id": uid}})
        if db().orders.count_documents({}) == 0:
            products = list(db().products.find().sort("display_order", 1))
            when = to_local(utcnow() + timedelta(hours=5), core.get_settings()["timezone"])
            for name, mobile, qty in [("Anita Gupta", "9000000021", [2, 1, 0]), ("Guest Customer", "9000000031", [3, 0, 1])]:
                payload = {
                    "customer": {"name": name, "mobile": mobile},
                    "address": {"house_no": "B-24", "colony": "Vaishali Nagar", "floor": "2", "landmark": "Near Sector Park"},
                    "items": [{"product_id": str(p["_id"]), "quantity": q} for p, q in zip(products, qty) if q],
                    "delivery_date": when.date(), "delivery_time": when.strftime("%H:%M"),
                }
                order_svc.create_order(OrderCreateIn.model_validate(payload))
        print("Development data ready.")
        print(f"  Admin:     mobile 9000000001  /  password {DEV_PASSWORD}")
        print(f"  Employees: EMP001, EMP002, EMP003  /  password {DEV_PASSWORD}")
        print("  Customers: log in via OTP (dev OTP appears on screen) e.g. 9000000021")


if __name__ == "__main__":
    main()
