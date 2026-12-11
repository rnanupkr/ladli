#!/usr/bin/env bash
# One-time server preparation for Ubuntu 22.04 / 24.04.  Run as a sudo-capable user:
#   sudo bash bootstrap-server.sh
# It installs packages and creates the service account and directories.  It does NOT create
# any secrets - you write /etc/laadli/laadli.env yourself (see .env.example).
set -euo pipefail

if [[ $EUID -ne 0 ]]; then echo "Run with sudo" >&2; exit 1; fi

apt-get update
apt-get install -y --no-install-recommends \
  nginx git curl ca-certificates ufw \
  python3 python3-venv python3-pip build-essential libjpeg-dev zlib1g-dev \
  certbot python3-certbot-nginx logrotate

# Node.js 20 LTS (needed only to build the frontend)
if ! command -v node >/dev/null 2>&1 || [[ "$(node -v | cut -d. -f1 | tr -d v)" -lt 20 ]]; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y nodejs
fi

id -u laadli >/dev/null 2>&1 || useradd --system --create-home --home-dir /var/lib/laadli --shell /usr/sbin/nologin laadli
install -d -o laadli -g laadli -m 750 /var/lib/laadli/uploads
install -d -o root   -g laadli -m 750 /etc/laadli
install -d -o laadli -g laadli -m 700 /var/backups/laadli
install -d -o laadli -g laadli -m 755 /opt/laadli
install -d -m 755 /var/www/certbot

# Firewall: SSH + web only.  MongoDB is Atlas (outbound only) so nothing else is exposed.
ufw allow OpenSSH
ufw allow 'Nginx Full'
ufw --force enable

echo
echo "Next:"
echo "  1. sudo -u laadli git clone <your-repo-url> /opt/laadli      (or copy the project there)"
echo "  2. create /etc/laadli/laadli.env from .env.example (chmod 640, owner root:laadli)"
echo "  3. bash /opt/laadli/deployment/scripts/deploy.sh"
