#!/bin/sh
# Neovim 版は almanote.nvim に移った。前の版の almanote --update がここへ取りに来るので、新しい所へ送る
set -e
f=$(mktemp)
trap 'rm -f "$f"' EXIT
curl -fsSL https://raw.githubusercontent.com/Yurii7812/almanote.nvim/main/install.sh -o "$f"
sh "$f"
