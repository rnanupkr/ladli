#!/usr/bin/env bash
# Pull the latest code and rebuild/restart.  Data (MongoDB, uploads volume) is untouched.
set -euo pipefail
cd "$(dirname "$0")/../.."
DOCKER="docker"; docker info >/dev/null 2>&1 || DOCKER="sudo docker"
git pull --ff-only
PROFILE=(); grep -q '^MONGO_URI="\?mongodb://mongo:' .env && PROFILE=(--profile localdb)
$DOCKER compose "${PROFILE[@]}" up -d --build
$DOCKER image prune -f >/dev/null
$DOCKER compose "${PROFILE[@]}" ps
