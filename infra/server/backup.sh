#!/usr/bin/env bash
# A copy of the database in /opt/tilora/backups: every night, and before each new version.
#
#   backup.sh manual   one more, by hand
#   restore.sh         puts one back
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
  # Two weeks of nights, and the last ones of each other kind, so that none pushes out another
  keep daily 14
  keep before-update 10
  keep before-restore 5
  keep manual 10
}

# The newest copies of a kind; there may be none of it yet
keep() {
  { ls -1t "$ROOT/backups/$1"-* 2> /dev/null || true; } | tail -n "+$(($2 + 1))" | xargs -r rm -f
}

main; exit
