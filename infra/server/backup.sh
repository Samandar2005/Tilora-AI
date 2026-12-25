#!/usr/bin/env bash
# A copy of the database in /opt/tilora/backups: every night, and before each new version.
#
#   Put one back:  gunzip -c <file> | docker exec -i tilora-postgres-1 psql -U tilora tilora
set -euo pipefail

ROOT=${TILORA_ROOT:-/opt/tilora}
KIND=${1:-daily}

main() {
  local file
  umask 077
  rm -f "$ROOT"/backups/*.part
  file=$ROOT/backups/$KIND-$(date -u +%Y-%m-%d-%H%M).sql.gz
  # Under another name until it is whole
  docker exec tilora-postgres-1 sh -c 'pg_dump --clean --if-exists -U "$POSTGRES_USER" "$POSTGRES_DB"' \
    | gzip > "$file.part"
  mv "$file.part" "$file"
  # Two weeks of nights, and the last ten versions
  ls -1t "$ROOT"/backups/daily-* 2> /dev/null | tail -n +15 | xargs -r rm -f
  ls -1t "$ROOT"/backups/before-update-* 2> /dev/null | tail -n +11 | xargs -r rm -f
}

main; exit
