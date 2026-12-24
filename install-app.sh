#!/bin/sh
# almanote の画面版（GUI）のインストールと更新（Linux / macOS）。
#   curl -fsSL https://raw.githubusercontent.com/Yurii7812/almanote/main/install-app.sh | sh
# ・Linux は ~/.local/share/almanote-app/、macOS は ~/Applications/almanote.app に置く（管理者権限は不要）
# ・起動コマンドは almanote-app。端末で使う almanote（Neovim 版）とは別で、両方入れてよい
# もう一度動かすと更新する。書いたものと設定には触らない。
set -eu
url=${ALMANOTE_APP_URL:-https://github.com/Yurii7812/almanote/releases/latest/download}
die() { printf 'almanote: %s\n' "$*" >&2; exit 1; }
case "$(uname -s)" in
  Linux) os=linux ext=tar.gz ;;
  Darwin) os=mac ext=zip ;;
  *) die "この OS には対応していません。" ;;
esac
case "$(uname -m)" in
  x86_64 | amd64) arch=x64 ;;
  aarch64 | arm64) arch=arm64 ;;
  *) die "この CPU（$(uname -m)）には対応していません。" ;;
esac
command -v curl >/dev/null 2>&1 || die "curl が必要です。"
if command -v sha256sum >/dev/null 2>&1; then sha256() { sha256sum "$1" | cut -d' ' -f1; }
else sha256() { shasum -a 256 "$1" | cut -d' ' -f1; }; fi

if [ $os = linux ]; then dir=${XDG_DATA_HOME:-$HOME/.local/share}/almanote-app dest=$dir/app
else dir=$HOME/Applications dest=$dir/almanote.app; fi
bindir=$HOME/.local/bin
mkdir -p "$dir" "$bindir"
tmp=$(mktemp -d "$dir/.new-XXXXXX") # 置き場所と同じ所に作り、入れ替えを一瞬で済ませる
trap 'rm -rf "$tmp"' EXIT
trap 'exit 1' INT TERM HUP

f=almanote-app-$os-$arch.$ext
echo "almanote を取得しています…"
curl -fsSL "$url/$f" -o "$tmp/$f" || die "取得できませんでした。"
curl -fsSL "$url/SHA256SUMS" -o "$tmp/sums" || die "取得できませんでした。"
[ "$(sha256 "$tmp/$f")" = "$(awk -v f="$f" '$2 == f { print $1 }' "$tmp/sums")" ] || die "ファイルが壊れています（sha256 が合いません）。"
if [ $os = linux ]; then
  mkdir "$tmp/app"
  tar -xzf "$tmp/$f" -C "$tmp/app" --strip-components=1
  new=$tmp/app
  [ -x "$new/almanote-app" ] || die "中身が足りません。"
else
  ditto -x -k "$tmp/$f" "$tmp"
  new=$tmp/almanote.app
  [ -d "$new/Contents" ] || die "中身が足りません。"
fi

# アプリの中からの更新：ここまで済んだら知らせて、アプリが閉じるのを待つ
if [ -n "${ALMANOTE_WAIT:-}" ]; then
  echo ready
  exec >/dev/null 2>&1
  i=0
  while kill -0 "$ALMANOTE_WAIT" 2>/dev/null; do i=$((i + 1)); [ $i -lt 150 ] || exit 1; sleep 0.2; done
fi
if [ -e "$dest" ]; then mv "$dest" "$tmp/old"; fi
mv "$new" "$dest" || { [ ! -e "$tmp/old" ] || mv "$tmp/old" "$dest"; die "入れ替えられませんでした。"; }

cmd=$bindir/almanote-app
if [ $os = linux ]; then
  cat >"$dir/start" <<'S'
#!/bin/sh
app=$(dirname "$(readlink -f "$0")")/app
# 窓なし：Vim・Neovim を開いている間、スマホと合わせる
if [ "${1:-}" = --sync ]; then ELECTRON_RUN_AS_NODE=1 exec "$app/almanote-app" "$app/resources/app.asar/dist/sync.mjs"; fi
# 囲い（sandbox）を作れない設定の Linux（Ubuntu 24.04 など）では、それ無しで動かす
if unshare -Ur true 2>/dev/null; then exec "$app/almanote-app" "$@"; else exec "$app/almanote-app" --no-sandbox "$@"; fi
S
  chmod +x "$dir/start"
  ln -sf "$dir/start" "$cmd"
  apps=${XDG_DATA_HOME:-$HOME/.local/share}/applications
  mkdir -p "$apps"
  cat >"$apps/almanote-app.desktop" <<D
[Desktop Entry]
Type=Application
Name=almanote
Exec="$dir/start"
Icon=$dest/resources/icon.png
Terminal=false
Categories=Office;
StartupWMClass=almanote-app
D
else
  xattr -dr com.apple.quarantine "$dest" 2>/dev/null || :
  cat >"$cmd" <<S
#!/bin/sh
app="$dest/Contents"
if [ "\${1:-}" = --sync ]; then ELECTRON_RUN_AS_NODE=1 exec "\$app/MacOS/almanote" "\$app/Resources/app.asar/dist/sync.mjs"; fi
exec "\$app/MacOS/almanote" "\$@"
S
  chmod +x "$cmd"
fi
if [ -n "${ALMANOTE_WAIT:-}" ]; then
  if [ $os = linux ]; then nohup "$dir/start" & else open "$dest"; fi
  exit 0
fi
echo
echo "できました。"
if [ $os = linux ]; then echo "  メニューの almanote から始まります。"; else echo "  Launchpad か、ホームの「アプリケーション」の almanote から始まります。"; fi
case ":$PATH:" in *":$bindir:"*) echo "  端末からは almanote-app でも開けます。" ;; esac
