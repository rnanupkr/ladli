"""Products (the water qualities) and uploaded files."""
import os
import uuid
from io import BytesIO

from bson import ObjectId
from PIL import Image, ImageOps, UnidentifiedImageError

from ..db import db
from ..utils.http import ApiError, not_found, oid
from ..utils.money import money
from ..utils.timeutils import utcnow
from .core import audit

ALLOWED_FORMATS = {"JPEG": ".jpg", "PNG": ".png", "WEBP": ".webp"}
MIME = {"JPEG": "image/jpeg", "PNG": "image/png", "WEBP": "image/webp"}
PUBLIC_PURPOSES = {"product_image", "logo"}


# ----------------------------------------------------------------- products

def list_products(only_available=False):
    query = {"available": True} if only_available else {}
    return list(db().products.find(query).sort([("display_order", 1), ("_id", 1)]))


def public_product(p):
    return {
        "_id": p["_id"],
        "name": p["name"],
        "description": p.get("description", ""),
        "price": p["price"],
        "area_prices": p.get("area_prices") or {},
        "unit": p.get("unit", "can"),
        "available": p.get("available", True),
        "display_order": p.get("display_order", 0),
        "image_file_id": p.get("image_file_id"),
    }


def _area_prices(prices):
    """Validate {area_id: price} against existing areas."""
    if not prices:
        return {}
    ids = [ObjectId(a) for a in prices]
    known = {str(a["_id"]) for a in db().areas.find({"_id": {"$in": ids}}, {"_id": 1})}
    if any(a not in known for a in prices):
        raise ApiError("INVALID_AREA", "One of the areas does not exist", 422)
    return {a: money(p) for a, p in prices.items()}


def create_product(data, admin):
    now = utcnow()
    doc = {
        "name": data.name,
        "description": data.description,
        "price": money(data.price),
        "area_prices": _area_prices(data.area_prices),
        "available": data.available,
        "display_order": data.display_order,
        "image_file_id": ObjectId(data.image_file_id) if data.image_file_id else None,
        "unit": data.unit,
        "created_at": now,
        "updated_at": now,
    }
    res = db().products.insert_one(doc)
    audit(admin, "PRODUCT_CREATED", "product", res.inserted_id, {"name": data.name, "price": doc["price"]})
    return db().products.find_one({"_id": res.inserted_id})


def update_product(product_id, data, admin):
    # Only the image may be cleared with null; a null name / price / etc. means "unchanged".
    changes = {k: v for k, v in data.model_dump(exclude_unset=True).items() if v is not None or k == "image_file_id"}
    if not changes:
        raise ApiError("NO_CHANGES", "Nothing to update", 400)
    if "price" in changes:
        changes["price"] = money(changes["price"])
    if "area_prices" in changes:
        for area_id, price in _area_prices(changes.pop("area_prices")).items():
            changes[f"area_prices.{area_id}"] = price
    if "image_file_id" in changes and changes["image_file_id"]:
        changes["image_file_id"] = ObjectId(changes["image_file_id"])
    changes["updated_at"] = utcnow()
    before = db().products.find_one({"_id": oid(product_id)})
    if not before:
        raise not_found("Product")
    db().products.update_one({"_id": before["_id"]}, {"$set": changes})
    audit(admin, "PRODUCT_UPDATED", "product", before["_id"],
          {"before": {k: before.get(k) for k in changes if k != "updated_at"},
           "after": {k: v for k, v in changes.items() if k != "updated_at"}})
    return db().products.find_one({"_id": before["_id"]})


# -------------------------------------------------------------------- files

def save_image(file_storage, purpose, owner=None):
    """Validate (type, size, real image content) and store an uploaded image.

    Files are re-encoded with Pillow (dropping metadata / any appended payload)
    and written outside the web root under random names.
    """
    from flask import current_app

    if file_storage is None or not file_storage.filename:
        raise ApiError("FILE_REQUIRED", "No file uploaded", 400)
    max_bytes = current_app.config["MAX_UPLOAD_MB"] * 1024 * 1024
    raw = file_storage.stream.read(max_bytes + 1)
    if len(raw) > max_bytes:
        raise ApiError("FILE_TOO_LARGE", f"File is larger than {current_app.config['MAX_UPLOAD_MB']} MB", 413)
    if not raw:
        raise ApiError("FILE_EMPTY", "Uploaded file is empty", 400)
    try:
        img = Image.open(BytesIO(raw))
        img.verify()
        img = Image.open(BytesIO(raw))
        fmt = img.format
    except (UnidentifiedImageError, Exception):
        raise ApiError("INVALID_IMAGE", "Only JPEG, PNG or WEBP images are allowed", 400)
    if fmt not in ALLOWED_FORMATS:
        raise ApiError("INVALID_IMAGE", "Only JPEG, PNG or WEBP images are allowed", 400)
    if img.width * img.height > 40_000_000:
        raise ApiError("IMAGE_TOO_LARGE", "Image dimensions are too large", 400)

    if purpose == "employee_photo":  # a phone photo can be many MB: keep a small, upright copy
        img = ImageOps.exif_transpose(img)
        img.thumbnail((640, 640))
    out = BytesIO()
    save_img = img
    if fmt == "JPEG" and img.mode not in ("RGB", "L"):
        save_img = img.convert("RGB")
    save_img.save(out, format=fmt)
    data = out.getvalue()

    folder = os.path.join(current_app.config["UPLOAD_DIR"], purpose)
    os.makedirs(folder, exist_ok=True)
    stored_name = uuid.uuid4().hex + ALLOWED_FORMATS[fmt]
    path = os.path.join(folder, stored_name)
    with open(path, "wb") as fh:
        fh.write(data)
    doc = {
        "purpose": purpose,
        "original_name": os.path.basename(file_storage.filename)[:120],
        "stored_name": stored_name,
        "path": path,
        "mime": MIME[fmt],
        "size": len(data),
        "owner": owner,
        "created_at": utcnow(),
    }
    res = db().uploaded_files.insert_one(doc)
    doc["_id"] = res.inserted_id
    return doc


def get_file(file_id, public_only=False):
    doc = db().uploaded_files.find_one({"_id": oid(file_id, "File")})
    if not doc:
        raise not_found("File")
    if public_only and doc["purpose"] not in PUBLIC_PURPOSES:
        raise not_found("File")
    if not os.path.exists(doc["path"]):
        raise not_found("File")
    return doc
