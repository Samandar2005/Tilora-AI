#!/usr/bin/env bash
# The accounts of the live site:  sudo bash /opt/tilora/app/infra/server/accounts.sh <what> [login] [more]
#
#   list                    everybody: login, name, Pro or free, the day of the last practice
#   look <login>            one account, as the running API sees it
#   make <login> "<name>"   a new account with Pro for ever, and the link that opens it
#   pro  <login> [days]     Pro for so many days, or for ever
#   free <login>            takes Pro away
#   link <login>            a link to choose a new password: works once, for 30 days
#
# Whoever came by Telegram has no login: take the id from `list`. Passwords are not known to anybody, so
# there is nothing here that shows them. Deleting an account is left to its owner (in the profile).
set -euo pipefail

exec docker exec -i -w /app/apps/api tilora-api-1 node --input-type=module - "$@" \
  < "$(dirname "${BASH_SOURCE[0]}")/accounts.mjs"
