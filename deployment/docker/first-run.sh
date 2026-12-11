#!/usr/bin/env bash
# One-time (and re-runnable) setup on the server.  Run from the repository root:
#     ssh -t laadli-ec2 'cd ~/ladli && ./deployment/docker/first-run.sh'
# It installs Docker if needed, writes .env (secrets are generated here and never leave this machine),
# asks for the MongoDB password (hidden), builds and starts everything, creates the first administrator
# and installs a boot-time systemd service.
set -euo pipefail
cd "$(dirname "$0")/../.."
APP_DIR="$(pwd)"

if ! command -v docker >/dev/null 2>&1 || ! (docker compose version >/dev/null 2>&1 || sudo docker compose version >/dev/null 2>&1); then
  ./deployment/docker/install-docker.sh
fi
DOCKER="docker"; docker info >/dev/null 2>&1 || DOCKER="sudo docker"
dc() { $DOCKER compose "$@"; }

set_env() {   # set_env KEY VALUE  - rewrites or appends KEY="VALUE" in .env without shell/sed escaping problems
  KEY="$1" VAL="$2" python3 - <<'PY'
import os, re
key, val = os.environ["KEY"], os.environ["VAL"]
lines = open(".env").read().splitlines() if os.path.exists(".env") else []
new = f'{key}="{val}"'
for i, l in enumerate(lines):
    if re.match(rf"^{re.escape(key)}=", l):
        lines[i] = new; break
else:
    lines.append(new)
open(".env", "w").write("\n".join(lines) + "\n")
PY
}
get_env() { grep -E "^$1=" .env 2>/dev/null | head -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//'; }

umask 077
[[ -f .env ]] || cp docker.env.example .env
chmod 600 .env

# ---- public address ------------------------------------------------------------------------------------
if [[ -z "${PUBLIC_URL:-}" ]]; then
  token="$(curl -fsS -m 3 -X PUT http://169.254.169.254/latest/api/token -H 'X-aws-ec2-metadata-token-ttl-seconds: 60' 2>/dev/null || true)"
  ip="$(curl -fsS -m 3 -H "X-aws-ec2-metadata-token: $token" http://169.254.169.254/latest/meta-data/public-ipv4 2>/dev/null || true)"
  port="$(get_env HOST_PORT)"; port="${port:-5173}"
  [[ -n "$ip" ]] && PUBLIC_URL="http://$ip:$port"
fi
if [[ -z "${PUBLIC_URL:-}" ]]; then read -r -p "Public URL of this site (e.g. http://1.2.3.4:5173 or https://example.com): " PUBLIC_URL; fi
set_env PUBLIC_BASE_URL "$PUBLIC_URL"; set_env CORS_ORIGINS "$PUBLIC_URL"
if [[ "$PUBLIC_URL" == https://* ]]; then set_env COOKIE_SECURE true; set_env ALLOW_INSECURE_HTTP false; fi

# ---- secrets ---------------------------------------------------------------------------------------------
for k in SECRET_KEY JWT_SECRET_KEY; do
  [[ -n "$(get_env $k)" ]] || set_env $k "$(python3 -c 'import secrets;print(secrets.token_urlsafe(48))')"
done

# ---- database --------------------------------------------------------------------------------------------
if [[ -z "$(get_env MONGO_URI)" ]]; then
  echo
  echo "MongoDB connection (Atlas).  In Atlas: Database Access -> a user;  Network Access -> allow this server's IP ($(curl -fsS -m 3 https://checkip.amazonaws.com 2>/dev/null || echo '?'))."
  read -r -p "Atlas cluster host (e.g. anuptestcluster.mugsvg6.mongodb.net) or 'local' for a MongoDB container: " host
  if [[ "$host" == "local" ]]; then
    set_env MONGO_URI "mongodb://mongo:27017"; LOCAL_DB=1
  else
    read -r -p "Database user: " muser
    read -r -s -p "Database password (hidden): " mpass; echo
    enc="$(printf %s "$mpass" | python3 -c 'import sys,urllib.parse;print(urllib.parse.quote(sys.stdin.read(),safe=""))')"
    euser="$(printf %s "$muser" | python3 -c 'import sys,urllib.parse;print(urllib.parse.quote(sys.stdin.read(),safe=""))')"
    set_env MONGO_URI "mongodb+srv://${euser}:${enc}@${host}/?retryWrites=true&w=majority"
    unset mpass enc
  fi
  read -r -p "Database name [$(get_env MONGO_DB_NAME)]: " dbn; [[ -n "${dbn:-}" ]] && set_env MONGO_DB_NAME "$dbn"
fi
[[ "$(get_env MONGO_URI)" == mongodb://mongo:* ]] && LOCAL_DB=1
PROFILE=(); [[ "${LOCAL_DB:-0}" == 1 ]] && PROFILE=(--profile localdb)

# ---- build and start ---------------------------------------------------------------------------------------
echo "==> Building images (first build takes a few minutes)"
dc "${PROFILE[@]}" build
echo "==> Starting"
dc "${PROFILE[@]}" up -d

# ---- first administrator -----------------------------------------------------------------------------------------
if ! dc run --rm --no-deps -T api python - <<'PY' 2>/dev/null
import sys
from app import create_app
from app.db import db
app = create_app()
with app.app_context():
    sys.exit(0 if db().users.find_one({"role": "admin"}) else 1)
PY
then
  if [[ -t 0 ]]; then
    echo; echo "==> Create the first administrator"
    dc run --rm --no-deps -it api python -m scripts.create_admin || true
  else
    echo "No administrator yet. Run:  ssh -t <server> 'cd $APP_DIR && ./deployment/docker/create-admin.sh'"
  fi
fi

# ---- start at boot ----------------------------------------------------------------------------------------------
sed -e "s#@APP_DIR@#$APP_DIR#g" -e "s#@USER@#$USER#g" deployment/docker/laadli.service | sudo tee /etc/systemd/system/laadli.service >/dev/null
sudo systemctl daemon-reload && sudo systemctl enable laadli.service >/dev/null

echo; dc ps
echo; echo "Open: $PUBLIC_URL"
