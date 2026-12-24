# almanote

日 → 週 → 月 → 年と縮めていくジャーナル（暦ノート法）のアプリ、almanote の画面版（パソコン用）です。

端末で動く Neovim 版は [almanote.nvim](https://github.com/Yurii7812/almanote.nvim) です。どちらも同じファイルを読み書きするので、両方入れて、同時に開いても使えます。

## 入れ方

Linux・Mac は、端末に貼ります。

```sh
curl -fsSL https://raw.githubusercontent.com/Yurii7812/almanote/main/install-app.sh | sh
```

Windows は、PowerShell に貼ります。

```powershell
irm https://raw.githubusercontent.com/Yurii7812/almanote/main/install-app.ps1 | iex
```

管理者権限は要りません。メニュー（Windows は「almanote (GUI)」）か、`almanote-app` で開きます。更新は、設定の「新しい版」からできます。同じ命令をもう一度貼っても更新できます。

書いたものは `~/almanote` に、ただの md で入ります。Neovim 版を使っていれば、その置き場所をそのまま開きます。設定で変えられます。更新しても、書いたものと設定には触りません。

消す時は、Linux は `~/.local/share/almanote-app`、Mac は `~/Applications/almanote.app`、Windows は `%LOCALAPPDATA%\almanote-app-data` を消します。

Android 版は、作っている途中です。

`install.sh` と `install.ps1` は、名前が変わる前の Neovim 版が `almanote --update` で取りに来るファイルです。消すと、更新が止まる人が出ます。

## 作っている人向け

```
npm ci
npm start            # パソコンの画面版を動かす
npm test             # core の試験
npm run dist         # 配る形に組み立てる（v* のタグを push すると、GitHub が3つの OS で作って配る）
npm run test:e2e     # 画面の試験（Linux、xvfb の中）
```

`NVIM`（Neovim の場所）と `ALMANOTE_NVIM`（almanote.nvim の場所）を渡すと、Neovim 版と結果を比べる試験も走ります。
