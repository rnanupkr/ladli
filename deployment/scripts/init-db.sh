#!/usr/bin/env bash
# Create all MongoDB indexes and default settings (idempotent) - run after provisioning Atlas.
set -euo pipefail
ENV_FILE="${ENV_FILE:-/etc/laadli/laadli.env}"
cd "${APP_DIR:-/opt/laadli}/backend"
set -a; source "$ENV_FILE"; set +a
.venv/bin/python -m scripts.init_db
