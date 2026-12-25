#!/usr/bin/env bash
# Takes NAME=value lines into the server's .env and starts the API again with them. The lines come from
# `npm run server:keys` on the owner's computer; only their names are shown.
set -euo pipefail

ROOT=${TILORA_ROOT:-/opt/tilora}
ENV_FILE=$ROOT/.env
# These belong to this server. Another value would lock everybody out, or lose the database
OWN='^(SITE_DOMAIN|TILORA_PUBLIC_DIR|POSTGRES_[A-Z]+|JWT_SECRET|INTERNAL_GATEWAY_SECRET|DATABASE_URL|REDIS_URL|PORT|HOST|APP_ENV)$'

main() {
  local line name next names=()
  umask 077
  next=$(mktemp "$ENV_FILE.XXXX")
  cp "$ENV_FILE" "$next"
  while IFS= read -r line || [[ -n $line ]]; do
    line=${line%$'\r'}
    [[ $line =~ ^([A-Z][A-Z0-9_]*)=.+$ ]] || continue
    name=${BASH_REMATCH[1]}
    [[ $name =~ $OWN ]] && continue
    sed -i "/^$name=/d" "$next"
    printf '%s\n' "$line" >> "$next"
    names+=("$name")
  done
  if [[ ${#names[@]} -eq 0 ]]; then
    rm -f "$next"
    echo "Nothing came."
    return 1
  fi
  mv "$next" "$ENV_FILE"
  echo "Taken: ${names[*]}"
  bash "$ROOT/app/infra/server/update.sh" --restart
  echo "The API runs with them now."
}

main; exit
