#!/bin/sh
# Renders the site's PNG icons in web/icons/ from their SVGs (20261206): headless Chrome, as make-launcher.sh does.
# favicon.svg -> favicon-32.png (tab fallback); home.svg -> apple-touch-icon.png (180), icon-192.png, icon-512.png (manifest).
set -eu
PROJ="$(cd "$(dirname "$0")/.." && pwd -P)"
DIR="$PROJ/web/icons"
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
[ -x "$CHROME" ] || { echo "Google Chrome not found at $CHROME (set CHROME=...)" >&2; exit 2; }
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
render() {   # svg size out
  "$CHROME" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1 \
    --window-size="$2,$2" --default-background-color=00000000 --user-data-dir="$TMP/chrome" \
    --screenshot="$DIR/$3" "file://$DIR/$1" 2>/dev/null
}
render favicon.svg 32 favicon-32.png
render home.svg 180 apple-touch-icon.png
render home.svg 192 icon-192.png
render home.svg 512 icon-512.png
echo "Icons written to $DIR"
