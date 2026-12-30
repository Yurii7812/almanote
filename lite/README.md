# almanote lite

スマホ用の小さい版。Neovim 版の動きを、ボタンにしたもの。PC とは USB で合わせる。

- 書く（日・週・月・年）、区切り、返信（元へのリンクを上に付けて、今日の一番下に書く）
- `←` `[ ]`/`{ }` `→`：区切りの話へ／まだ目次に入れていない話へ
- 目次に（`ga`）・書き出しで目次（`gA`）・リンク（`gr`）・探す（`gs`）・名前変更（`gy`）・名前ファイル（`gn`）・写真・ファイル
- 週から上は、上の段に下の段の中身。目次の「貼る」でリンクを入れる

## 作る・入れる

    sh lite/build.sh          # lite/out/almanote-lite.apk と almanote-usb.mjs
    sh lite/install.sh        # PC に almanote-usb コマンドを置く

スマホを USB でつないで `almanote-usb`（Neovim 版・Vim 版では、設定 `gT` の「スマホ（USB）」からも）。アプリが無ければ入れて、文章と添付を両方向に合わせる。
両方で直した所は両方残る。消した操作は伝わらない。合わせる前の PC の文章は `~/.local/share/almanote-usb/backup/` に残る。
