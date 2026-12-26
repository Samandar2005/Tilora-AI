#!/usr/bin/env bash
# Replaces a secret that this server made for itself, when somebody may have seen it:
#
#   sudo bash /opt/tilora/app/infra/server/new-secret.sh jwt        everybody signs in again, password links die
#   sudo bash /opt/tilora/app/infra/server/new-secret.sh gateway    the inner addresses of the API
#   sudo bash /opt/tilora/app/infra/server/new-secret.sh webhook    messages from Telegram
#   sudo bash /opt/tilora/app/infra/server/new-secret.sh database   the password of the database
#
# The new one is shown nowhere. Keys of the AI services and of the bot come from their own sites:
# `npm run server:keys` and `npm run server:paste`.
set -euo pipefail

ROOT=${TILORA_ROOT:-/opt/tilora}

main() {
  local name next fresh
  case ${1:-} in
    jwt) name=JWT_SECRET ;;
    gateway) name=INTERNAL_GATEWAY_SECRET ;;
    webhook) name=TELEGRAM_WEBHOOK_SECRET ;;
    database) name=POSTGRES_PASSWORD ;;
    *) echo "Usage: new-secret.sh jwt | gateway | webhook | database" && return 1 ;;
  esac
  grep -q "^$name=" "$ROOT/.env"

  umask 077
  fresh=$(openssl rand -hex 32)
  next=$(mktemp "$ROOT/.env.XXXX")
  # shellcheck disable=SC2064
  trap "rm -f '$next'" EXIT
  sed "s/^$name=.*/$name=$fresh/" "$ROOT/.env" > "$next"
  if [[ $name == POSTGRES_PASSWORD ]]; then
    # By way of its input: what stands in a command can be seen by others
    echo "ALTER USER CURRENT_USER PASSWORD '$fresh';" \
      | docker exec -i tilora-postgres-1 sh -c 'psql -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" "$POSTGRES_DB"'
  fi
  mv "$next" "$ROOT/.env"
  bash "$ROOT/app/infra/server/update.sh" --restart
  echo "$name is new, and the API runs with it."
}

main "$@"; exit
