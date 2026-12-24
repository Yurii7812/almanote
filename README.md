# almanote

日 → 週 → 月 → 年と縮めていくジャーナル（暦ノート法）のアプリです。パソコンの画面版（GUI）と Android 版を、ここで作ります。**まだ準備中で、入れられるものはありません。**

今すぐ使えるのは、端末で動く Neovim 版です → [almanote.nvim](https://github.com/Yurii7812/almanote.nvim)

どちらも同じファイルを読み書きするので、あとから行き来できます。

`install.sh` と `install.ps1` は、名前が変わる前の Neovim 版が `almanote --update` で取りに来るファイルです。消すと、更新が止まる人が出ます。

## 作っている人向け

```
npm ci
npm start            # パソコンの画面版を動かす
npm test             # core の試験
npm run test:e2e     # 画面の試験（Linux、xvfb の中）
```

`NVIM`（Neovim の場所）と `ALMANOTE_NVIM`（almanote.nvim の場所）を渡すと、Neovim 版と結果を比べる試験も走ります。
