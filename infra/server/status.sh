#!/usr/bin/env bash
# How Tilora is doing, on one screen. It changes nothing, and shows no secrets.
#
#   sudo bash /opt/tilora/app/infra/server/status.sh
set -uo pipefail

ROOT=${TILORA_ROOT:-/opt/tilora}
APP=$ROOT/app
DOMAIN=$(sed -n 's/^SITE_DOMAIN=//p' "$ROOT/.env")

say() { printf '%-11s %s\n' "$1" "$2"; }
short() { git -C "$APP" log -1 --format='%h %s' "$1" 2> /dev/null | cut -c1-80; }
in_db() { docker exec tilora-postgres-1 sh -c "psql -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\" -tAc \"$1\"" 2> /dev/null; }

main() {
  local answer until live newest failed part health copy errors troubles name keys=() missing=() log=()

  answer=$(curl -s -o /dev/null -m 10 -w '%{http_code}, %{time_total} s' "https://$DOMAIN/")
  until=$(echo | timeout 10 openssl s_client -connect "$DOMAIN:443" -servername "$DOMAIN" 2> /dev/null \
    | openssl x509 -noout -enddate 2> /dev/null | cut -d= -f2)
  say 'Sayt' "https://$DOMAIN -> $answer; HTTPS $(date -d "$until" +%F 2> /dev/null || echo '?') gacha (o'zi yangilanadi)"

  live=$(cat "$ROOT/live" 2> /dev/null)
  git -C "$APP" fetch --quiet origin master 2> /dev/null
  newest=$(git -C "$APP" rev-parse origin/master 2> /dev/null)
  failed=$(cat "$ROOT/failed" 2> /dev/null)
  say 'Versiya' "$(short "$live")"
  if [[ -n $failed && $failed == "$newest" ]]; then
    say '' "DIQQAT: $(short "$newest") ishga tushmadi, eskisi qaytarilgan. Sababi: journalctl -u tilora-update"
  elif [[ $newest != "$live" ]]; then
    say '' "GitHub'da yangisi bor, bir necha daqiqada o'zi chiqadi: $(short "$newest")"
  else
    say '' "GitHub'dagi eng yangisi shu"
  fi

  for part in caddy api postgres redis kokoro-tts; do
    health=$(docker inspect -f '{{.State.Health.Status}}, {{.RestartCount}} marta qayta yongan' "tilora-$part-1" 2> /dev/null)
    say "$([[ $part == caddy ]] && echo Qismlar)" "$part: ${health:-YOQ}"
  done

  say 'Xotira' "$(free -m | awk '/^Mem/ {printf "%.1f / %.1f GB band", ($2 - $7) / 1024, $2 / 1024}'), disk $(df -h / | awk 'END {print $3 " / " $2 " band (" $5 ")"}')"
  say 'Yuklama' "$(cut -d' ' -f1-3 /proc/loadavg) ($(nproc) yadro), $(awk '{printf "%d kun %d soat", $1 / 86400, $1 % 86400 / 3600}' /proc/uptime)dan beri yoniq"

  copy=$(ls -1t "$ROOT"/backups/*.sql.gz 2> /dev/null | head -1)
  say 'Nusxa' "$(ls -1 "$ROOT"/backups/*.sql.gz 2> /dev/null | wc -l) ta, oxirgisi $(basename "${copy:-YOQ}") ($(du -h "${copy:-/dev/null}" | cut -f1))"
  say 'Akkaunt' "$(in_db 'select count(*) from \"User\"') ta, PRO $(in_db "select count(distinct \\\"userId\\\") from \\\"Subscription\\\" where status = 'ACTIVE' and \\\"expiresAt\\\" > now()") ta, bugun mashq qilgan $(in_db "select count(*) from \\\"User\\\" where \\\"lastActiveDate\\\" = '$(TZ=Asia/Tashkent date +%F)'") ta"

  # Only whether they are there
  for name in GEMINI_API_KEY_PROD AZURE_SPEECH_KEY GROQ_API_KEY TELEGRAM_BOT_TOKEN SMTP_URL; do
    if grep -q "^$name=." "$ROOT/.env"; then keys+=("$name"); else missing+=("$name"); fi
  done
  say 'Kalitlar' "bor: ${keys[*]:-hech biri}; yo'q: ${missing[*]:-hammasi bor}"
  say 'Bot' "$(docker exec -i tilora-api-1 node --input-type=module - <<'JS' 2> /dev/null || echo 'tekshirib bolmadi'
const ask = async (method) =>
  (await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/${method}`)).json();
const me = await ask('getMe');
if (!me.ok) console.log(`token ishlamayapti: ${me.description}`);
else {
  const { url, pending_update_count, last_error_message, last_error_date } = (await ask('getWebhookInfo')).result;
  const old = last_error_date && new Date(last_error_date * 1000).toISOString().slice(0, 16);
  console.log(
    `@${me.result.username}, webhook ${url ? 'bor' : "YO'Q"}, navbatda ${pending_update_count}, ` +
      (last_error_message ? `oxirgi xato (${old} UTC): ${last_error_message}` : "xato yo'q"),
  );
}
JS
)"

  # The journal keeps the log when a release replaces the container, so it really is the last day. Requests
  # that failed inside are lines with a level; what the AI services and the bot met is plain text
  log=(journalctl CONTAINER_NAME=tilora-api-1 --since -24h --no-pager -q)
  errors=$("${log[@]}" -o cat -p info..info | grep -cE '"level":(50|60)')
  troubles=$("${log[@]}" -o cat -p err | grep -cvE '^(\s|$)')
  say 'Xatolar' "24 soatda: ilova ichida ${errors:-0} ta, AI xizmatlari va botda ${troubles:-0} ta"
  if [[ ${troubles:-0} -gt 0 ]]; then
    "${log[@]}" -o cat -p err | grep -vE '^(\s|$)' | cut -c1-110 | sort | uniq -c | sort -rn | head -4 \
      | while read -r count line; do say '' "$count x $line"; done
  fi
  [[ ${errors:-0} -eq 0 ]] || say '' "Ko'rish: journalctl CONTAINER_NAME=tilora-api-1 --since -24h -o cat | grep -E 'level.:(50|60)'"
}

main; exit
