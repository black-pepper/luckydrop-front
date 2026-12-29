#!/bin/sh
set -eu
# One dedicated account per OS user, even across separate worktrees.
lock_dir="${XDG_CACHE_HOME:-$HOME/.cache}/luckydrop-dev-e2e"
mkdir -p "$lock_dir"
chmod 700 "$lock_dir"
exec flock -n -E 73 "$lock_dir/account.lock" sh -c '
  trap "rm -rf playwright/.auth" EXIT
  trap "exit 1" HUP INT TERM
  ./node_modules/.bin/playwright test --config playwright.dev.config.ts
'
