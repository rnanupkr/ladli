"""Export every collection of the app database as a .tar.gz of Extended-JSON files (one file per collection).

    docker compose run --rm -T api python -m scripts.backup_db > db.tar.gz

Each `<collection>.json` is a JSON array that MongoDB Compass can import directly
(Compass > collection > Add data > Import JSON), so restoring needs no extra tools.
"""
import io
import sys
import tarfile
import time

from bson import json_util
from pymongo import MongoClient

from app.config import build_config


def main():
    cfg = build_config()
    db = MongoClient(cfg["MONGO_URI"], serverSelectionTimeoutMS=15000)[cfg["MONGO_DB_NAME"]]
    out = io.BytesIO()
    total = 0
    with tarfile.open(fileobj=out, mode="w:gz") as tar:
        for name in sorted(db.list_collection_names()):
            docs = list(db[name].find())
            total += len(docs)
            data = json_util.dumps(docs, json_options=json_util.CANONICAL_JSON_OPTIONS, indent=1).encode()
            info = tarfile.TarInfo(f"{name}.json")
            info.size, info.mtime = len(data), int(time.time())
            tar.addfile(info, io.BytesIO(data))
    sys.stdout.buffer.write(out.getvalue())
    print(f"Exported {total} documents from '{cfg['MONGO_DB_NAME']}'.", file=sys.stderr)


if __name__ == "__main__":
    main()
