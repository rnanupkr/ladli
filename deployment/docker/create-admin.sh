#!/usr/bin/env bash
# Interactively create an administrator inside the running stack.  Use:  ssh -t laadli-ec2 'cd ~/ladli && ./deployment/docker/create-admin.sh'
set -euo pipefail
cd "$(dirname "$0")/../.."
DOCKER="docker"; docker info >/dev/null 2>&1 || DOCKER="sudo docker"
$DOCKER compose run --rm --no-deps -it api python -m scripts.create_admin
