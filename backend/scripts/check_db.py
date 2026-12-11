"""Fail fast (with a readable message) if the database is unreachable.  Used by the Docker 'init' step."""
import sys

from pymongo import MongoClient
from pymongo.errors import PyMongoError

from app.config import build_config


def main():
    cfg = build_config()
    client = MongoClient(cfg["MONGO_URI"], serverSelectionTimeoutMS=15000)
    try:
        client.admin.command("ping")
        names = client.list_database_names()
    except PyMongoError as exc:
        sys.exit(f"Cannot connect to MongoDB: {type(exc).__name__}: {str(exc)[:300]}\n"
                 "Check MONGO_URI (user/password) and, for Atlas, Network Access (allow this server's IP).")
    wanted = cfg["MONGO_DB_NAME"]
    print(f"Connected to MongoDB. Databases visible to this user: {', '.join(sorted(names)) or '(none)'}")
    if wanted not in names:
        similar = [n for n in names if n.lower() == wanted.lower()]
        if similar:
            sys.exit(f"MONGO_DB_NAME='{wanted}' differs only in letter case from existing database '{similar[0]}'. "
                     f"Database names are case-sensitive - set MONGO_DB_NAME={similar[0]}")
        print(f"Database '{wanted}' does not exist yet - it will be created on first write.")
    else:
        print(f"Using existing database '{wanted}'.")


if __name__ == "__main__":
    main()
