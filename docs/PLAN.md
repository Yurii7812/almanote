# 作る順

Neovim 版は出来ている。ここから作るのは、GUI、Android 版、同期、AI とのつなぎ、練習、配り方。全部作る。

## 全体の形【仮】

```
core/      TypeScript。画面も OS も知らない。ファイルの形、週の計算、目印、目次、検索、改行、合わせ方、MCP
ui/        画面。PC とスマホで同じものを使い、幅で並びを変える
desktop/   Electron。ファイル、外で変わったことの見張り、同期の受け口、AI の入口、更新
android/   Capacitor。ファイル、共有、更新、（最後に）AI の入口
fixtures/  見本の vault と週の表。core の試験が使う
```

- 画面を2回作らないことと、合わせ方を1か所にすることが目的。Capacitor で足りなければ、WebView と Kotlin だけでもよい（buresuto がその形）
- 使う道具の版は、作る時に公式の説明で確かめる

使い回せるもの（どれも本人のリポジトリ）:

| 所 | 使えるもの |
|---|---|
| almanote.nvim | 決まりの元。`dates.lua`（週）、`doc.lua`（目次と目印）、`stamp.lua`（時刻）、`merge.lua`、`mcp.lua`、`tunnel.lua`（ngrok と Tailscale）、`connect.lua`（つなぐ案内）、`tutorial.lua`、`lang.lua`（日英露の訳） |
| ylog | Electron のチャット形式のジャーナル、1行で入れる `install.sh` |
| buresuto | APK の組み立て（`android/`）、USB のやりとり（`src/main/phone.ts`）、GitHub での自動公開（`.github/workflows/release.yml`）、Mac で警告を出さない入れ方 |

## 段階

### 0. 土台
- `docs/FORMAT.md`、`fixtures/`、試験を、almanote.nvim にも入れる（`docs/FORMAT.md`、`test/vault/`、`test/weeks.txt`、`test/format.lua` = `fixtures/format.nvim.lua`）。`.gitattributes` に `test/vault/** -text` と `test/weeks.txt text eol=lf` を足す。このリポジトリの `fixtures/` も同じ
- push のたびに試験が走るようにする

**終わり**：両方のリポジトリで、同じ見本の試験が通る

### 1. core
- FORMAT の読み書き、週、親へのリンク、目印、目次、検索、改行（`tools/linebreak.py` を TypeScript に）
- **終わり**：`fixtures/vault` の全部を、読んで書いて1文字も変わらない。`weeks.txt` の全部の行が合う。同じ操作をした結果が Neovim 版と同じになる（nvim を画面なしで動かして比べる。`fixtures/format.nvim.lua` が見本）

### 2. PC の GUI
- 日（チャット・ページ）、週・月・年・index、まとめる（左右・チャット）、検索、返事、添付、設定
- **終わり**：1日分を書く → まとめる → 週へ上がる → 週をまとめる、までを、実際に画面を動かして通せる。**Neovim 版と同時に同じ日を開き、両方で書いて、どちらの言葉も残る**

### 3. AI で目次を作る
- コピーして貼る形（`docs/AI.md` の1）。目次と書き方のマニュアルを、設定から見て直せる
- **終わり**：崩れた返事（番号違い、前後に説明、コードブロック無し）でも、目次が壊れない。前の目次に戻せる

### 4. Android 版
- 同じ画面を、スマホの並びで。置き場所、添付、音声入力した長い行の改行
- **終わり**：エミュレーターで、書く・まとめる・検索・返事が通る。書いている途中でアプリを落としても、言葉が残る

### 5. 同期
- `docs/SYNC.md`。同じ Wi-Fi、USB
- **終わり**：SYNC の「試すこと」が全部通る

### 6. AI とつなぐ（MCP）
- PC の GUI から。ngrok を自動で用意、上限に当たったら Tailscale へ。無料で使える AI の一覧（`docs/AI.md`）
- **Neovim 版も同じ段階で直す**：AI の一覧、ChatGPT の古い説明、上限の時の案内
- **終わり**：Claude から話した言葉が、今日のジャーナルに入る

### 7. 最初の起動と練習
- `docs/TUTORIAL.md`。PC とスマホの両方、日英露
- **終わり**：何も入っていないパソコンとスマホで、入れる → 練習 → 1日書く、まで説明なしで進める

### 8. 配り方
- 下の「配り方」
- **終わり**：1つ前の版から、更新で新しい版になる。言葉も設定も残る

### 9. スマホだけで AI とつなぐ
- スマホの中に AI の入口と ngrok を置く。**先に、これだけを小さく作って、動くか確かめる**。同じことをしている Android アプリは既にある
- 動かなければ、無理に作らない。スマホだけの人には段階3の「コピーして貼る」がある

## 配り方

- **PC**：GitHub の Releases に置き、1行の命令で入れる。exe を配るだけの形にはしない。入れるファイルは `install-app.sh` / `install-app.ps1` という名前にする（`install.sh` は使われている）
- 命令の名前は `almanote-app`【仮】。`almanote` は Neovim 版が使っている。設定の置き場所もぶつからないようにする。画面に出る名前は「almanote」
- **Android**：APK を Releases に置く。アプリの中の「新しい版を確かめる」で落として入れ替える
- 署名の鍵は専用に1つ作り、GitHub の Secrets に入れる。**鍵をなくすと更新できなくなる**ので、本人に控えを取ってもらう。試験用の鍵（debug）で配らない
- アイコンは `assets/`（黒地に白、日だけ赤）

## 本人にしかできないこと

まとめて、その段階の終わりに頼む。

- Android の実機で試す（音声入力、USB、同じ Wi-Fi、電池）
- Windows と Mac の実機で試す
- ngrok の登録と、スマホの Claude などからつなぐ
- 署名の鍵の控えを取る
- 目次のマニュアルを、自分の本物のジャーナルで試して直す

## 作らないと決めたもの

- PC の左の日付の欄、ふだんから出ている目次の欄
- 目次の「下書き」、マイクのボタン、字下げのボタン
- グループ・タグ・トピック（ylog の考え。almanote には無い）
- 週や月のまとめを AI が書くこと。目次以外を AI が書くこと
- 週の箇条書きに、もとの日の番号を付けること
- iPhone 版（いつかは作りたい。今は作らない）
