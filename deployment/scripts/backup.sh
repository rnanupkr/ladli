#!/usr/bin/env bash
# Logical backup of the database (mongodump) and uploaded files.  Intended for cron, e.g.
#   15 2 * * *  laadli  /opt/laadli/deployment/scripts/backup.sh >> /var/log/laadli-backup.log 2>&1
# Requires MongoDB Database Tools:  https://www.mongodb.com/docs/database-tools/installation/
# The connection string is read from the environment file - it is never written to the log.
set -euo pipefail
ENV_FILE="${ENV_FILE:-/etc/laadli/laadli.env}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/laadli}"
KEEP_DAYS="${KEEP_DAYS:-14}"
set -a; source "$ENV_FILE"; set +a

stamp="$(date +%Y%m%d-%H%M%S)"
mkdir -p "$BACKUP_DIR"
umask 077

echo "[$stamp] mongodump..."
mongodump --uri="$MONGO_URI" --db="$MONGO_DB_NAME" --gzip --archive="$BACKUP_DIR/db-$stamp.archive.gz" --quiet
echo "[$stamp] uploads..."
tar -czf "$BACKUP_DIR/uploads-$stamp.tar.gz" -C "$(dirname "${UPLOAD_DIR:-/var/lib/laadli/uploads}")" "$(basename "${UPLOAD_DIR:-/var/lib/laadli/uploads}")"

find "$BACKUP_DIR" -type f \( -name 'db-*.archive.gz' -o -name 'uploads-*.tar.gz' \) -mtime +"$KEEP_DAYS" -delete
echo "[$stamp] done. Copy $BACKUP_DIR off the server (S3 / another machine) - a backup on the same disk is not a backup."
