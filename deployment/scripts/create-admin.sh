#!/usr/bin/env bash
# Create the first administrator.  Prompts for the password (or reads ADMIN_NAME / ADMIN_MOBILE /
# ADMIN_EMAIL / ADMIN_PASSWORD from the environment).  There are no default credentials.
set -euo pipefail
ENV_FILE="${ENV_FILE:-/etc/laadli/laadli.env}"
cd "${APP_DIR:-/opt/laadli}/backend"
set -a; source "$ENV_FILE"; set +a
.venv/bin/python -m scripts.create_admin
