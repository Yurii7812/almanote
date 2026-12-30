#!/bin/sh
# sh lite/build.sh の後に。PC に almanote-usb コマンドを置く
set -eu
cd "$(dirname "$0")"
to="$HOME/.local/share/almanote-usb"; mkdir -p "$to" "$HOME/.local/bin"
cp out/almanote-usb.mjs out/almanote-lite.apk "$to/"
printf '#!/bin/sh\nexec "%s" "%s/almanote-usb.mjs" "$@"\n' "$(command -v node)" "$to" > "$HOME/.local/bin/almanote-usb"
chmod +x "$HOME/.local/bin/almanote-usb"
echo "almanote-usb を置きました"
