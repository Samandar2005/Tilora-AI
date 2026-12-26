#!/usr/bin/env bash
# Puts a copy of the database back. All that is in it now is replaced:
#
#   sudo bash /opt/tilora/app/infra/server/restore.sh /opt/tilora/backups/<file>.sql.gz tiklash
#
# What is there now is copied first (before-restore-*). The copy goes in as a whole or not at all: after
# an error the database is what it was. The site is away for about a minute.
set -euo pipefail

ROOT=${TILORA_ROOT:-/opt/tilora}

main() {
  local file=${1:-} state=
  if [[ ! -f $file || ${2:-} != tiklash ]]; then
    echo "Usage: restore.sh <copy.sql.gz> tiklash"
    echo "The word is there because everything in the database now is replaced. Copies, the newest first (UTC):"
    ls -1t "$ROOT"/backups/*.sql.gz 2> /dev/null | head -12
    return 1
  fi
  gzip -t "$file"

  # No new version meanwhile: update.sh takes the same lock
  exec 9> "$ROOT/update.lock"
  flock 9
  bash "$ROOT/app/infra/server/backup.sh" before-restore

  docker stop tilora-api-1 > /dev/null
  # Whatever happens, the site comes back. On its start the API brings an older copy up to date
  trap 'docker start tilora-api-1 > /dev/null' EXIT
  {
    # A copy knows nothing of the tables that came after it, and could not remove what they hold on to
    echo 'DROP SCHEMA public CASCADE; CREATE SCHEMA public;'
    gunzip -c "$file"
  } | docker exec -i tilora-postgres-1 \
    sh -c 'psql -q -o /dev/null -v ON_ERROR_STOP=1 --single-transaction -U "$POSTGRES_USER" "$POSTGRES_DB"'
  echo "Put back: $(basename "$file")"

  docker start tilora-api-1 > /dev/null
  trap - EXIT
  for _ in $(seq 1 60); do
    state=$(docker inspect -f '{{.State.Health.Status}}' tilora-api-1)
    [[ $state == healthy ]] && break
    sleep 2
  done
  echo "The API is ${state:-gone}."
  [[ $state == healthy ]]
}

main "$@"; exit
