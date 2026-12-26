#!/usr/bin/env bash
# Brings this server to the newest commit on GitHub. tilora-update.timer starts it every minute, so what
# is pushed goes live by itself some minutes later, and nobody has to sign in here.
#
#   update.sh             does nothing while there is no new commit
#   update.sh --restart   starts the API again with what is in .env now
#
# Only what a commit has changed is built and started again. A version that does not start is taken back,
# and is not tried again before there is a newer one.
set -euo pipefail

ROOT=${TILORA_ROOT:-/opt/tilora}
UNITS=${TILORA_UNITS:-/etc/systemd/system}
JOURNAL=${TILORA_JOURNAL:-/etc/systemd/journald.conf.d}
APP=$ROOT/app
BRANCH=${TILORA_BRANCH:-master}

compose() { docker compose --env-file "$ROOT/.env" -f "$APP/infra/docker-compose.server.yml" "$@"; }

# Images are named after what is in them, so a commit that leaves a part alone does not touch it
tag_of() {
  local commit=$1
  shift
  git -C "$APP" ls-tree "$commit" "$@" | sha256sum | cut -c1-12
}

choose() {
  git -C "$APP" checkout --quiet --force --detach "$1" || return 1
  API_TAG=$(tag_of "$1" apps/api package.json package-lock.json .dockerignore)
  SITE_TAG=$(tag_of "$1" apps/tma-web infra/caddy package.json package-lock.json .dockerignore)
  VOICE_TAG=$(tag_of "$1" apps/kokoro-tts)
  export API_TAG SITE_TAG VOICE_TAG
}

# One after another: a small server has no memory for all of them at once
build() {
  local part
  for part in "api $API_TAG" "caddy $SITE_TAG" "kokoro-tts $VOICE_TAG"; do
    # shellcheck disable=SC2086
    set -- $part
    docker image inspect "tilora-$1:$2" > /dev/null 2>&1 && continue
    echo "Building $1"
    compose build --quiet "$1" || return 1
  done
}

# Returns only when all of it is healthy
start() { compose up -d --quiet-pull --remove-orphans --wait --wait-timeout 300; }

main() {
  # systemd and a person may start it at the same time
  exec 9> "$ROOT/update.lock"
  if [[ ${1:-} == --restart ]]; then flock 9; else flock -n 9 || return 0; fi

  local new live failed
  live=$(cat "$ROOT/live" 2> /dev/null || true)

  if [[ ${1:-} == --restart ]]; then
    [[ -n $live ]] || return 0 # the first version is not there yet and will read .env itself
    choose "$live" && compose up -d --force-recreate --no-deps --wait --wait-timeout 300 api
    return
  fi

  git -C "$APP" fetch --quiet origin "$BRANCH"
  new=$(git -C "$APP" rev-parse "origin/$BRANCH")
  failed=$(cat "$ROOT/failed" 2> /dev/null || true)
  if [[ $new == "$live" || $new == "$failed" ]]; then return 0; fi

  echo "New version: $(git -C "$APP" log -1 --format='%h %s' "$new")"
  if [[ -n $live ]]; then
    bash "$APP/infra/server/backup.sh" before-update || echo "The database could not be copied"
  fi

  if choose "$new" && build && start; then
    echo "$new" > "$ROOT/live"
    rm -f "$ROOT/failed"
    git -C "$APP" log -1 --format='%H%n%cI%n%s' "$new" > "$ROOT/public/version.txt"
    echo "Live: $(git -C "$APP" log -1 --format='%h' "$new")"
    # The timers and this script itself may have changed
    install -m 644 "$APP"/infra/server/*.service "$APP"/infra/server/*.timer "$UNITS/"
    systemctl daemon-reload
    if ! cmp -s "$APP/infra/server/journal.conf" "$JOURNAL/tilora.conf"; then
      install -D -m 644 "$APP/infra/server/journal.conf" "$JOURNAL/tilora.conf"
      systemctl restart systemd-journald
    fi
    # The images of the last days stay, to go back to
    docker image prune -af --filter until=72h > /dev/null || true
    docker builder prune -f --filter until=168h > /dev/null || true
    return 0
  fi

  echo "$new" > "$ROOT/failed"
  compose logs --tail 40 api || true
  if [[ -n $live ]]; then
    echo "It does not start, going back to ${live:0:7}"
    choose "$live" && build && start
  fi
  return 1
}

# In one piece: this file is replaced while it runs
main "$@"; exit
