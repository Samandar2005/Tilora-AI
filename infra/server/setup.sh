#!/usr/bin/env bash
# Turns a new Ubuntu server into Tilora's:  sudo bash setup.sh <domain>
# Azure starts it by itself on the first boot (infra/azure/server.json). Running it again is harmless:
# what is there already stays, above all the secrets and the database.
set -euo pipefail

DOMAIN=${1:?Usage: setup.sh <domain>}
REPO=${TILORA_REPO:-https://github.com/Samandar2005/Tilora-AI.git}
ROOT=/opt/tilora

main() {
  export DEBIAN_FRONTEND=noninteractive
  # On the first boot the system may still be installing its own updates
  apt-get -o DPkg::Lock::Timeout=600 update -q
  apt-get -o DPkg::Lock::Timeout=600 install -yq \
    docker.io docker-buildx docker-compose-v2 git curl openssl unattended-upgrades

  # Building the site and the API needs more memory for a moment than running them
  if [[ ! -f /swapfile ]]; then
    fallocate -l 4G /swapfile
    chmod 600 /swapfile
    mkswap /swapfile > /dev/null
    swapon /swapfile
    echo '/swapfile none swap sw 0 0' >> /etc/fstab
    echo 'vm.swappiness=10' > /etc/sysctl.d/90-tilora.conf
    sysctl -q -p /etc/sysctl.d/90-tilora.conf
  fi

  # Logs must not fill the disk
  if [[ ! -f /etc/docker/daemon.json ]]; then
    mkdir -p /etc/docker
    echo '{ "log-driver": "local", "log-opts": { "max-size": "20m", "max-file": "3" } }' > /etc/docker/daemon.json
    systemctl restart docker
  fi
  systemctl enable -q docker

  # Security updates install themselves; a restart they need happens at night in Tashkent
  cat > /etc/apt/apt.conf.d/52tilora <<'CONF'
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "22:30";
CONF

  mkdir -p "$ROOT/public"
  install -d -m 700 "$ROOT/backups"
  [[ -d $ROOT/app/.git ]] || git clone --quiet "$REPO" "$ROOT/app"

  # Made here and seen by nobody. The keys of the AI services come later: npm run server:keys
  if [[ ! -f $ROOT/.env ]]; then
    umask 077
    cat > "$ROOT/.env" <<CONF
SITE_DOMAIN=$DOMAIN
TILORA_PUBLIC_DIR=$ROOT/public
POSTGRES_PASSWORD=$(openssl rand -hex 32)
JWT_SECRET=$(openssl rand -hex 32)
INTERNAL_GATEWAY_SECRET=$(openssl rand -hex 32)
TELEGRAM_WEBHOOK_SECRET=$(openssl rand -hex 32)
CONF
    umask 022
  fi
  ln -sfn "$ROOT/.env" "$ROOT/app/.env"

  install -m 644 "$ROOT"/app/infra/server/*.service "$ROOT"/app/infra/server/*.timer /etc/systemd/system/
  systemctl daemon-reload
  systemctl enable -q --now tilora-update.timer tilora-backup.timer
  echo "Ready. The first version is being built now, watch it with: journalctl -fu tilora-update"
}

main; exit
