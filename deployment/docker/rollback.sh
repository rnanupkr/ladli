#!/usr/bin/env bash
# Go back to an earlier version of the app.
#   ./deployment/docker/rollback.sh            list restore points
#   ./deployment/docker/rollback.sh <name>     switch to that restore point (made by backup.sh, or a git tag)
#   ./deployment/docker/rollback.sh latest     return to the newest code from GitHub
# Only the app (code + images) is switched.  The database is NOT touched; a database export of each
# restore point is kept in ~/laadli-backups/<name>/database.tar.gz if you ever need old data back.
set -euo pipefail
# Run from a temporary copy: checking out an old version may change or remove this very file.
if [ -z "${LAADLI_ROLLBACK_COPY:-}" ]; then
  REPO="$(cd "$(dirname "$0")/../.." && pwd)"; TMP="$(mktemp)"; cp "$0" "$TMP"
  LAADLI_ROLLBACK_COPY=1 LAADLI_REPO="$REPO" exec bash "$TMP" "$@"
fi
cd "$LAADLI_REPO"
DOCKER="docker"; docker info >/dev/null 2>&1 || DOCKER="sudo docker"
PROFILE=(); grep -q '^MONGO_URI="\?mongodb://mongo:' .env && PROFILE=(--profile localdb)
BK="$HOME/laadli-backups"
TARGET="${1:-}"

if [ -z "$TARGET" ]; then
  echo "Restore points on this server:"
  if ls -1 "$BK" 2>/dev/null | grep -q .; then
    for d in "$BK"/*/; do n="$(basename "$d")"; echo "  $n  -  $(cat "$d/commit-info" 2>/dev/null)"; done
  else echo "  (none yet - make one with ./deployment/docker/backup.sh)"; fi
  git fetch -q --tags 2>/dev/null || true
  echo "Restore points on GitHub (git tags):"
  git tag -l 'backup-*' 'stage-*' | sed 's/^/  /'
  echo "Currently running: $(git log -1 --format='%h %s')"
  exit 0
fi

if [ "$TARGET" = "latest" ]; then
  git checkout -q main && git pull --ff-only
  $DOCKER compose "${PROFILE[@]}" up -d --build
  $DOCKER compose "${PROFILE[@]}" ps
  exit 0
fi

if [ -f "$BK/$TARGET/commit" ]; then
  COMMIT="$(cat "$BK/$TARGET/commit")"
  git fetch -q origin 2>/dev/null || true
  git checkout -q --detach "$COMMIT"
  if $DOCKER image inspect "laadli-backend:backup-$TARGET" >/dev/null 2>&1 && $DOCKER image inspect "laadli-web:backup-$TARGET" >/dev/null 2>&1; then
    $DOCKER tag "laadli-backend:backup-$TARGET" laadli-backend:latest
    $DOCKER tag "laadli-web:backup-$TARGET" laadli-web:latest
    $DOCKER compose "${PROFILE[@]}" up -d --no-build --force-recreate
  else
    $DOCKER compose "${PROFILE[@]}" up -d --build
  fi
else
  git fetch -q --tags
  git rev-parse -q --verify "refs/tags/$TARGET" >/dev/null || { echo "No restore point or git tag named '$TARGET'. Run without arguments to list them."; exit 1; }
  git checkout -q --detach "$TARGET"
  $DOCKER compose "${PROFILE[@]}" up -d --build
fi
$DOCKER compose "${PROFILE[@]}" ps
echo "Now running: $(git log -1 --format='%h %s')   (return to newest with: ./deployment/docker/rollback.sh latest)"
