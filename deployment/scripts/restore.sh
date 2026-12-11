#!/usr/bin/env bash
# Restore a mongodump archive created by backup.sh.  DESTRUCTIVE: replaces collections in the target DB.
#   restore.sh /var/backups/laadli/db-20261211-021500.archive.gz
set -euo pipefail
ARCHIVE="${1:?usage: restore.sh <db-archive.gz>}"
ENV_FILE="${ENV_FILE:-/etc/laadli/laadli.env}"
set -a; source "$ENV_FILE"; set +a
read -r -p "This will OVERWRITE database '$MONGO_DB_NAME'. Type the database name to continue: " confirm
[[ "$confirm" == "$MONGO_DB_NAME" ]] || { echo "Aborted"; exit 1; }
mongorestore --uri="$MONGO_URI" --gzip --archive="$ARCHIVE" --drop --nsInclude="$MONGO_DB_NAME.*"
echo "Restore finished. Restart services: sudo systemctl restart laadli-api laadli-scheduler"
