#!/bin/sh
# sh lite/build.sh の後に。PC に almanote-usb コマンドを置き、つないだら自動で合わせるようにする
# （自動は Linux の systemd。前に一度合わせたスマホだけ）
set -eu
cd "$(dirname "$0")"
to="$HOME/.local/share/almanote-usb"; mkdir -p "$to" "$HOME/.local/bin"
cp out/almanote-usb.mjs out/almanote-lite.apk "$to/"
node=$(command -v node)
printf '#!/bin/sh\nexec "%s" "%s/almanote-usb.mjs" "$@"\n' "$node" "$to" > "$HOME/.local/bin/almanote-usb"
chmod +x "$HOME/.local/bin/almanote-usb"
echo "almanote-usb を置きました"
if command -v systemctl >/dev/null && systemctl --user show-environment >/dev/null 2>&1; then
  units="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"; mkdir -p "$units"
  printf '[Unit]\nDescription=almanote: USB につないだスマホと合わせる\n\n[Service]\nExecStart="%s" "%s/almanote-usb.mjs" watch\nRestart=on-failure\nRestartSec=10\n\n[Install]\nWantedBy=default.target\n' "$node" "$to" > "$units/almanote-usb.service"
  systemctl --user daemon-reload
  systemctl --user enable -q almanote-usb.service
  systemctl --user restart almanote-usb.service
  echo "つないだら自動で合わせます（やめる: systemctl --user disable --now almanote-usb）"
fi
