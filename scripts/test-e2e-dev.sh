#!/bin/sh
set -eu
case "${1:-smoke}" in
  smoke) config=playwright.dev.config.ts ;;
  live)
    config=playwright.dev-live.config.ts
    unset DEBUG PWDEBUG
    ;;
  *) echo 'Choose smoke or live' >&2; exit 2 ;;
esac
# One dedicated account per OS user, even across separate worktrees.
lock_dir="${XDG_CACHE_HOME:-$HOME/.cache}/luckydrop-dev-e2e"
mkdir -p "$lock_dir"
chmod 700 "$lock_dir"
exec flock -n -E 73 "$lock_dir/account.lock" sh -c '
  trap "rm -rf playwright/.auth" EXIT
  trap "exit 1" HUP INT TERM
  ./node_modules/.bin/playwright test --config "$1"
' sh "$config"
