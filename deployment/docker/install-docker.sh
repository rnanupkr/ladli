#!/usr/bin/env bash
# Installs Docker Engine + Compose + Buildx + git on Amazon Linux 2023 / Ubuntu / Debian and enables Docker at boot.
# Safe to re-run.   Usage:  ./deployment/docker/install-docker.sh
set -euo pipefail
SUDO=""; [[ $EUID -ne 0 ]] && SUDO="sudo"

arch="$(uname -m)"; case "$arch" in x86_64) carch=x86_64; barch=amd64;; aarch64|arm64) carch=aarch64; barch=arm64;; *) echo "unsupported arch $arch"; exit 1;; esac

if ! command -v docker >/dev/null 2>&1; then
  . /etc/os-release
  case "${ID:-}" in
    amzn)          $SUDO dnf install -y docker git ;;
    ubuntu|debian) $SUDO apt-get update -y && $SUDO apt-get install -y docker.io git curl ;;
    *) echo "Unsupported OS '${ID:-?}'. Install Docker manually: https://docs.docker.com/engine/install/"; exit 1 ;;
  esac
fi
command -v git >/dev/null 2>&1 || { . /etc/os-release; [[ "${ID:-}" == amzn ]] && $SUDO dnf install -y git || $SUDO apt-get install -y git; }

$SUDO systemctl enable --now docker
$SUDO usermod -aG docker "${SUDO_USER:-$USER}" || true

plugins=/usr/local/lib/docker/cli-plugins
$SUDO mkdir -p "$plugins"
if ! docker compose version >/dev/null 2>&1 && ! $SUDO docker compose version >/dev/null 2>&1; then
  $SUDO curl -fsSL "https://github.com/docker/compose/releases/latest/download/docker-compose-linux-${carch}" -o "$plugins/docker-compose"
  $SUDO chmod +x "$plugins/docker-compose"
fi
bx="$($SUDO docker buildx version 2>/dev/null | awk '{print $2}' | tr -d v | cut -d- -f1 || true)"
if [[ -z "$bx" || "$(printf '%s\n0.17.0\n' "$bx" | sort -V | head -1)" != "0.17.0" ]]; then   # Compose needs buildx >= 0.17
  rel="$(curl -fsSL https://api.github.com/repos/docker/buildx/releases/latest)"
  ver="$(printf '%s' "$rel" | python3 -c 'import sys,json;print(json.load(sys.stdin)["tag_name"])')"
  $SUDO curl -fsSL "https://github.com/docker/buildx/releases/download/${ver}/buildx-${ver}.linux-${barch}" -o "$plugins/docker-buildx"
  $SUDO chmod +x "$plugins/docker-buildx"
fi

# Small servers (2 GB RAM) need swap to build the React app.
if [[ "$(awk '/MemTotal/{print int($2/1024)}' /proc/meminfo)" -lt 3500 ]] && ! swapon --show | grep -q .; then
  echo "Creating 2 GB swap file..."
  $SUDO dd if=/dev/zero of=/swapfile bs=1M count=2048 status=none
  $SUDO chmod 600 /swapfile && $SUDO mkswap /swapfile >/dev/null && $SUDO swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' | $SUDO tee -a /etc/fstab >/dev/null
fi

$SUDO docker --version
$SUDO docker compose version
