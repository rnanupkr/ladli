#!/usr/bin/env bash
# Save a restore point of the running app:  ./deployment/docker/backup.sh [name]
#   - the exact code version (git commit)
#   - the built Docker images (so going back needs no rebuild)
#   - .env (secrets - kept chmod 600, never leaves this server)
#   - a database export (one JSON file per collection, importable with Compass)
#   - the uploaded payment screenshots
# Go back with:  ./deployment/docker/rollback.sh <name>
set -euo pipefail
cd "$(dirname "$0")/../.."
DOCKER="docker"; docker info >/dev/null 2>&1 || DOCKER="sudo docker"
PROFILE=(); grep -q '^MONGO_URI="\?mongodb://mongo:' .env && PROFILE=(--profile localdb)
NAME="${1:-$(date +%Y%m%d-%H%M%S)}"
[[ "$NAME" =~ ^[A-Za-z0-9._-]+$ ]] || { echo "Name may only contain letters, digits, . _ -"; exit 1; }
DIR="$HOME/laadli-backups/$NAME"
[ -e "$DIR/commit-info" ] && [ -s "$DIR/database.tar.gz" ] && { echo "Restore point '$NAME' already exists: $DIR"; exit 1; }
mkdir -p "$DIR"; chmod 700 "$HOME/laadli-backups" "$DIR"

git rev-parse HEAD > "$DIR/commit"
git log -1 --format='%h %s (%ci)' > "$DIR/commit-info"
install -m 600 .env "$DIR/env"
for img in laadli-backend laadli-web; do
  $DOCKER image inspect "$img:latest" >/dev/null 2>&1 && $DOCKER tag "$img:latest" "$img:backup-$NAME"
done
echo "Exporting database..."
# fed through stdin so it works even when the running image predates the script
$DOCKER compose "${PROFILE[@]}" run --rm --no-deps -T api python - < backend/scripts/backup_db.py > "$DIR/database.tar.gz"
VOL="$($DOCKER volume ls -q | grep -E '(^|_)uploads$' | head -1 || true)"
if [ -n "$VOL" ]; then
  echo "Saving uploaded files..."
  $DOCKER run --rm -v "$VOL":/u:ro alpine tar czf - -C /u . > "$DIR/uploads.tar.gz"
fi
chmod 600 "$DIR"/*
echo
echo "Restore point saved: $NAME  ($(cat "$DIR/commit-info"))"
echo "  folder: $DIR"
echo "  go back: ./deployment/docker/rollback.sh $NAME"
