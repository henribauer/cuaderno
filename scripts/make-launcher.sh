#!/bin/sh
# Builds the Desktop app that runs scripts/start.sh: an AppleScript applet with the icon from scripts/icon.html.
# Pattern from topsim-copilot/scripts/make-launcher.sh (wiki: macos-applet-launcher-signing).
set -eu
APP_NAME="Cuaderno"
PROJ="$(cd "$(dirname "$0")/.." && pwd -P)"
APP="$HOME/Desktop/$APP_NAME.app"
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# Icon: headless Chrome renders icon.html with the real Literata, then sips + iconutil.
[ -x "$CHROME" ] || { echo "Google Chrome not found at $CHROME" >&2; exit 2; }
"$CHROME" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1 \
  --window-size=1024,1024 --default-background-color=00000000 --allow-file-access-from-files \
  --virtual-time-budget=3000 --user-data-dir="$TMP/chrome" --screenshot="$TMP/icon.png" \
  "file://$PROJ/scripts/icon.html" 2>/dev/null
mkdir "$TMP/icon.iconset"
for s in 16 32 128 256 512; do
  sips -z $s $s "$TMP/icon.png" --out "$TMP/icon.iconset/icon_${s}x${s}.png" >/dev/null
  sips -z $((s * 2)) $((s * 2)) "$TMP/icon.png" --out "$TMP/icon.iconset/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns -o "$TMP/icon.icns" "$TMP/icon.iconset"

# The applet only calls start.sh and shows an alert if it fails.
cat >"$TMP/launcher.applescript" <<EOF
on starten()
	try
		do shell script "/bin/sh " & quoted form of "$PROJ/scripts/start.sh"
	on error msg
		display alert "$APP_NAME" message msg as critical
	end try
end starten

on run
	starten()
end run

on reopen
	starten()
end reopen
EOF
rm -rf "$APP"
osacompile -o "$APP" "$TMP/launcher.applescript"
cp "$TMP/icon.icns" "$APP/Contents/Resources/applet.icns"
rm -f "$APP/Contents/Resources/Assets.car"   # else macOS shows the default script icon
/usr/libexec/PlistBuddy -c "Delete :CFBundleIconName" "$APP/Contents/Info.plist" 2>/dev/null || true
/usr/libexec/PlistBuddy -c "Set :CFBundleIdentifier de.henribauer.language-site" "$APP/Contents/Info.plist" 2>/dev/null \
  || /usr/libexec/PlistBuddy -c "Add :CFBundleIdentifier string de.henribauer.language-site" "$APP/Contents/Info.plist"
# Re-sign last: editing Info.plist or the icon breaks osacompile's signature, and macOS then
# silently denies the applet access to the iCloud folder ("Operation not permitted").
codesign --force --deep -s - "$APP"
codesign -v "$APP"
touch "$APP"
echo "built: $APP"
