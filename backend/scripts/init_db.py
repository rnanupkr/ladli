"""Create / verify all MongoDB indexes and default settings.  Safe to run repeatedly."""
from app import create_app
from app.db import db, ensure_indexes
from app.services.core import DEFAULT_SETTINGS, SETTINGS_ID


def main():
    app = create_app({"AUTO_CREATE_INDEXES": False})
    with app.app_context():
        created = ensure_indexes(db())
        db().settings.update_one({"_id": SETTINGS_ID}, {"$setOnInsert": DEFAULT_SETTINGS}, upsert=True)
        print(f"Ensured {len(created)} indexes and default settings.")
        for name in created:
            print("  -", name)


if __name__ == "__main__":
    main()
