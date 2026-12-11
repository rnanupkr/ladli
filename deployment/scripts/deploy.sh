#!/usr/bin/env bash
# Deploy / update Laadli Enterprises.  Run as a sudo-capable user from anywhere:
#   bash /opt/laadli/deployment/scripts/deploy.sh
# Safe to run repeatedly.  No credentials are stored in this script; configuration is read from
# /etc/laadli/laadli.env by the services themselves.
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/laadli}"
ENV_FILE="${ENV_FILE:-/etc/laadli/laadli.env}"
BRANCH="${BRANCH:-main}"
RUN="sudo -u laadli"

[[ -f "$ENV_FILE" ]] || { echo "Missing $ENV_FILE - create it from .env.example first" >&2; exit 1; }
cd "$APP_DIR"

echo "==> Fetching code ($BRANCH)"
if [[ -d .git ]]; then $RUN git fetch --all --prune && $RUN git checkout "$BRANCH" && $RUN git pull --ff-only; fi

echo "==> Backend dependencies"
cd "$APP_DIR/backend"
[[ -d .venv ]] || $RUN python3 -m venv .venv
$RUN .venv/bin/pip install --quiet --upgrade pip
$RUN .venv/bin/pip install --quiet -r requirements.txt

echo "==> Backend tests (mongomock - never touches production data)"
if [[ -f requirements-dev.txt && "${SKIP_TESTS:-0}" != "1" ]]; then
  $RUN .venv/bin/pip install --quiet -r requirements-dev.txt
  # Production secrets must not leak into the test process.
  $RUN env -i PATH="$PATH" HOME=/var/lib/laadli .venv/bin/python -m pytest -q
fi

echo "==> Database indexes and default settings (idempotent)"
$RUN bash -c "set -a; source '$ENV_FILE'; set +a; .venv/bin/python -m scripts.init_db"

echo "==> Frontend build"
cd "$APP_DIR/frontend"
$RUN npm ci --no-audit --no-fund
$RUN npm test --silent
$RUN npm run build

echo "==> systemd units"
sudo install -m 644 "$APP_DIR/deployment/systemd/laadli-api.service" /etc/systemd/system/laadli-api.service
sudo install -m 644 "$APP_DIR/deployment/systemd/laadli-scheduler.service" /etc/systemd/system/laadli-scheduler.service
sudo systemctl daemon-reload
sudo systemctl enable laadli-api laadli-scheduler
sudo systemctl restart laadli-api laadli-scheduler

echo "==> Waiting for the API"
for i in {1..20}; do
  if curl -fsS http://127.0.0.1:8000/api/health >/dev/null; then echo "API is healthy"; break; fi
  sleep 1
  [[ $i -eq 20 ]] && { echo "API did not become healthy - check: journalctl -u laadli-api -n 100" >&2; exit 1; }
done

if [[ -f /etc/nginx/sites-enabled/laadli ]]; then sudo nginx -t && sudo systemctl reload nginx; fi

echo
echo "Deployed.  First installation? Create the administrator once with:"
echo "  cd $APP_DIR/backend && sudo -u laadli bash -c 'set -a; source $ENV_FILE; set +a; .venv/bin/python -m scripts.create_admin'"
