#!/bin/sh
# Start the language site if it is not running, then open it in the browser. A running server is never
# restarted. Called by the Desktop app (make-launcher.sh); also works from a terminal. NO_OPEN=1 skips the browser.
set -u
URL="http://127.0.0.1:4848/"
PROJ="$(cd "$(dirname "$0")/.." && pwd)"
LOG="${TMPDIR:-/tmp}/language-site.log"

if ! /usr/bin/curl -s -o /dev/null --max-time 1 "$URL"; then
  # Finder-started apps get a minimal PATH, so look for node in the known places.
  NODE=""
  for n in "$HOME/.local/bin/node" /opt/homebrew/bin/node /usr/local/bin/node "$(command -v node 2>/dev/null)"; do
    if [ -n "$n" ] && [ -x "$n" ]; then NODE="$n"; break; fi
  done
  [ -z "$NODE" ] && { echo "node not found" >&2; exit 2; }
  [ -f "$PROJ/node_modules/ts-fsrs/package.json" ] || { echo "node_modules missing in $PROJ - run ~/claude/link-local-deps.sh" >&2; exit 3; }
  cd "$PROJ" || exit 4
  # Detach stdin/stdout, otherwise AppleScript's "do shell script" never returns.
  nohup "$NODE" server.js >"$LOG" 2>&1 </dev/null &
  end=$(($(date +%s) + 20))
  until /usr/bin/curl -s -o /dev/null --max-time 1 "$URL"; do
    [ "$(date +%s)" -ge "$end" ] && { echo "server did not start within 20 s, see $LOG" >&2; exit 5; }
    sleep 0.5
  done
fi
[ "${NO_OPEN:-}" = 1 ] || /usr/bin/open "$URL" || exit 6
echo "running: $URL"
