"""Save the owner's regular customers for instant orders.  Safe to run twice: people already saved are skipped.

    python -m scripts.import_instant_customers
    ssh laadli-ec2 'cd ~/ladli && docker compose run --rm -T --no-deps api python -m scripts.import_instant_customers'

Everyone is put in the "Boring Road" region.  If that region does not exist yet it is created and every water
type gets its normal price there (the owner can change them on the "Areas and their prices" page).
"""
import re
import sys

from app import create_app
from app.db import db, ensure_indexes
from app.services import areas as area_svc
from app.services import instant as instant_svc
from app.utils.http import ApiError
from app.validators.schemas import AreaIn, InstantCustomerIn

REGION = "Boring Road"
MOBILE = "9898989898"
STREET = "Boring Road, Sardar Patel Path"

# (name, house / shop, floor, colony)
ROWS = [
    ("Shubham", "32/c", "1", STREET),
    ("Shubham", "32/c", "Ground", STREET),
    ("Shubham", "32/c", "2", STREET),
    ("Subham ke bagal", "32/b", "1", "Boring Road"),
    ("Subham ke bagal", "32/b", "2", "Boring Road"),
    ("Malakhiya resort", "Malakhiya Resort", None, "Boring Road"),
    ("Library, Nala Par", "Nala Par", None, "Boring Road"),
    ("Langdi Blue Gate", "Langdi Blue Gate", None, "Boring Road"),
    ("Mandir Marg", "Last", None, "Boring Road"),
    ("Hari Radha Apartment", "Hari Radha Apartment", "1", "Sardar Patel Path"),
    ("Hari Radha Apartment", "Hari Radha Apartment", "2", "Sardar Patel Path"),
    ("Hari Radha Apartment", "Hari Radha Apartment", "3", "Sardar Patel Path"),
]


def region_id(admin):
    area = db().areas.find_one({"name": {"$regex": f"^{re.escape(REGION)}$", "$options": "i"}})
    if area:
        print(f"region   {area['name']} (already there)")
        return str(area["_id"])
    prices = {str(p["_id"]): p["price"] for p in db().products.find({})}
    area = area_svc.create_area(AreaIn(name=REGION, prices=prices), admin)
    print(f"region   {REGION} created with the normal price of {len(prices)} water type(s)")
    return str(area["_id"])


def import_all(rows=ROWS):
    admin = db().users.find_one({"role": "admin", "active": True})
    if not admin:
        sys.exit("Create an administrator first (scripts.create_admin).")
    area_id = region_id(admin)
    made = skipped = 0
    for name, house, floor, colony in rows:
        try:
            instant_svc.create_customer(
                InstantCustomerIn(name=name, mobile=MOBILE, area_id=area_id, house_no=house, floor=floor, colony=colony), admin)
            made += 1
            print(f"saved    {name} - {house}{', floor ' + floor if floor else ''}")
        except ApiError as exc:
            if exc.code != "DUPLICATE":
                raise
            skipped += 1
            print(f"exists   {name} - {house}{', floor ' + floor if floor else ''}")
    return made, skipped


def main():
    app = create_app()
    with app.app_context():
        ensure_indexes(db())
        made, skipped = import_all()
        print(f"Done: {made} saved, {skipped} already there.")


if __name__ == "__main__":
    main()
