#!/usr/bin/env bash
# Tries how a server follows GitHub, without one: a small repository stands in for GitHub, and stand-ins
# for docker and systemd write down what they were asked for.   bash infra/server/test.sh
set -euo pipefail

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
export TILORA_ROOT=$WORK/server TILORA_UNITS=$WORK/units LOG=$WORK/log IMAGES=$WORK/images
mkdir -p "$TILORA_ROOT/public" "$TILORA_ROOT/backups" "$TILORA_UNITS" "$IMAGES" "$WORK/bin"
: > "$LOG"

cat > "$WORK/bin/docker" <<'FAKE'
#!/usr/bin/env bash
echo "docker $*" >> "$LOG"
case "$*" in
  "image inspect "*) [[ -e $IMAGES/${3/:/=} ]] ;;
  *" build --quiet api") touch "$IMAGES/tilora-api=$API_TAG" ;;
  *" build --quiet caddy") touch "$IMAGES/tilora-caddy=$SITE_TAG" ;;
  *" build --quiet kokoro-tts") touch "$IMAGES/tilora-kokoro-tts=$VOICE_TAG" ;;
  *" up "*) [[ ! -e $TILORA_ROOT/app/apps/api/broken ]] ;;
  "exec tilora-postgres-1 "*) echo "-- the database" ;;
esac
FAKE
printf '#!/usr/bin/env bash\necho "systemctl $*" >> "$LOG"\n' > "$WORK/bin/systemctl"
printf '#!/usr/bin/env bash\nexit 0\n' > "$WORK/bin/flock"
chmod +x "$WORK"/bin/*
export PATH=$WORK/bin:$PATH

git_quiet() { git -c user.name=test -c user.email=test@example.test -c core.autocrlf=false "$@" > /dev/null 2>&1; }
push() {
  (cd "$WORK/github" && git_quiet add -A && git_quiet commit -m "$1")
}
update() { bash "$TILORA_ROOT/app/infra/server/update.sh" "$@" > "$WORK/said" 2>&1; }
newest() { git -C "$WORK/github" rev-parse HEAD; }
built() { grep -c ' build ' "$LOG" || true; }

checks=0
is() { # what, got, expected
  checks=$((checks + 1))
  [[ $2 == "$3" ]] && return
  echo "FAILED: $1: got '$2', expected '$3'"
  cat "$LOG" "$WORK/said"
  exit 1
}

mkdir -p "$WORK"/github/{apps/api,apps/tma-web,apps/kokoro-tts,infra/caddy,infra/server}
cp "$HERE"/*.sh "$HERE"/*.service "$HERE"/*.timer "$WORK/github/infra/server/"
echo 'services: {}' > "$WORK/github/infra/docker-compose.server.yml"
for file in apps/api/a apps/tma-web/a apps/kokoro-tts/a infra/caddy/Caddyfile package.json package-lock.json .dockerignore; do
  echo 1 > "$WORK/github/$file"
done
git_quiet init -b master "$WORK/github"
push 'first'
git_quiet clone "$WORK/github" "$TILORA_ROOT/app"
printf 'JWT_SECRET=own\n' > "$TILORA_ROOT/.env"

update
is 'the first version is live' "$(cat "$TILORA_ROOT/live")" "$(newest)"
is 'all of it was built' "$(built)" 3
is 'the site tells the version' "$(head -1 "$TILORA_ROOT/public/version.txt")" "$(newest)"
is 'the timers are in place' "$(ls "$TILORA_UNITS" | wc -l | tr -d ' ')" 4

: > "$LOG"
update
is 'nothing happens without a new commit' "$(cat "$LOG")" ''

echo 2 > "$WORK/github/README.md"
push 'words only'
update
is 'a commit about something else goes live' "$(cat "$TILORA_ROOT/live")" "$(newest)"
is 'and nothing is built for it' "$(built)" 0
is 'the database was copied before' "$(ls "$TILORA_ROOT"/backups/before-update-* | wc -l | tr -d ' ')" 1
is 'without a complaint' "$(grep -c 'could not' "$WORK/said" || true)" 0

for i in $(seq 10 29); do touch -d "2026-12-01 00:$i" "$TILORA_ROOT/backups/daily-old-$i.sql.gz"; done
bash "$TILORA_ROOT/app/infra/server/backup.sh" && status=0 || status=$?
is 'a copy at night' "$status" 0
is 'two weeks of them stay' "$(ls "$TILORA_ROOT"/backups/daily-* | wc -l | tr -d ' ')" 14
is 'the newest is there, whole' "$(gunzip -c "$(ls -1t "$TILORA_ROOT"/backups/daily-2* | head -1)")" '-- the database'

: > "$LOG"
echo 2 > "$WORK/github/apps/tma-web/a"
push 'the site'
update
is 'only what has changed is built' "$(grep ' build ' "$LOG" | sed 's/.*--quiet //')" 'caddy'

good=$(newest)
touch "$WORK/github/apps/api/broken"
push 'does not start'
: > "$LOG"
update && status=0 || status=$?
is 'a version that does not start is told' "$status" 1
is 'the good one stays live' "$(cat "$TILORA_ROOT/live")" "$good"
is 'and runs again' "$(git -C "$TILORA_ROOT/app" rev-parse HEAD)" "$good"
is 'it was started twice: the new one, then the old one' "$(grep -c ' up ' "$LOG")" 2

: > "$LOG"
update
is 'it is not tried again' "$(cat "$LOG")" ''

rm "$WORK/github/apps/api/broken"
push 'repaired'
update
is 'the next version goes live' "$(cat "$TILORA_ROOT/live")" "$(newest)"
is 'nothing is remembered as failed' "$(ls "$TILORA_ROOT" | grep -c failed || true)" 0

: > "$LOG"
printf 'GEMINI_API_KEY_PROD=new\r\nJWT_SECRET=stolen\nnot a line\nAZURE_SPEECH_KEY=a=b\n' \
  | bash "$TILORA_ROOT/app/infra/server/take-keys.sh" > "$WORK/said" 2>&1
is 'keys arrive, the own secrets stay' "$(tr '\n' ' ' < "$TILORA_ROOT/.env")" 'JWT_SECRET=own GEMINI_API_KEY_PROD=new AZURE_SPEECH_KEY=a=b '
is 'no value is shown' "$(grep -c 'a=b\|new' "$WORK/said" || true)" 0
is 'the API starts again with them' "$(grep -c 'force-recreate' "$LOG")" 1

echo "The server follows GitHub: $checks checks passed"
