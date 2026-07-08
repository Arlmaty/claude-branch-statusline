# claude-branch-statusline

Claude Code で、**どのプロジェクト（リポジトリ）でも**「今いる git ブランチ」と
「そこで開発している機能」をすぐ確認するための横断ツールです。使い方が2系統あります。

| 使う場所 | 手段 | 見え方 |
|----------|------|--------|
| **ターミナル版**（デスクトップ版・VSCode/JetBrains のターミナル・CLI） | ステータスライン `statusline-branch-feature.js` | 画面下部に**常時 1 行**表示 |
| **ブラウザ版**（claude.ai/code のクラウドセッション） | スラッシュコマンド `/branch` | チャットで打つと**その場で** 1 行表示 |

```
⎎ claude/github-branch-feature-gui* · Add branch/feature status line GUI #42
  └ ブランチ    └ 未コミット有り   └ 機能名（= 紐づく PR タイトル）        └ PR番号
```

- 機能名は **そのブランチに紐づく GitHub PR のタイトル**を表示します。
- PR が無い／取得できないときは、**ブランチ名を可読な文字列に整形**して表示します
  （例: `claude/github-branch-feature-gui-y7xbyx` → `github branch feature gui`）。

> **なぜ2系統あるか:** ステータスラインはターミナル版の画面下部バー専用の機能で、
> ブラウザ版（Web のチャット画面）には下部バーが無く、自PCの `~/.claude/` も
> クラウドセッションには反映されません。そのためブラウザ版では、リポジトリに
> commit した `/branch` コマンドで同じ情報を出せるようにしています。

---

## A. ターミナル版：ステータスライン

### 仕組み

- ステータスラインは高頻度で再描画されるため、**前景ではネットワークを叩きません**。
  PR タイトルは一時ディレクトリのキャッシュ（既定 10 分）から即読みし、古い場合のみ
  バックグラウンドで `gh` を呼んでキャッシュだけ更新します（描画は待ちません）。
- git も `gh` も無い環境では静かに縮退します（何も壊しません）。

### 前提

- **Node.js**（Claude Code の動作に必要なので通常は導入済み）。
- **GitHub CLI（`gh`）** … PR タイトルを機能名に使う場合に必要。**未導入でもブランチ名整形で動作します**。

### GitHub CLI（`gh`）の導入と認証

PR タイトルを機能名として表示するために、裏側で GitHub 公式の CLI `gh` を使います
（内部で `gh pr list --head <ブランチ> --state open ...` を実行）。

`gh` は**あなたのアカウントとして** GitHub に問い合わせるため、一度だけ認証が要ります
（`gh auth login`・初回 1 回だけ）。プライベートリポジトリの PR は未認証だと見えません。

**① インストール（Windows）**
```powershell
winget install --id GitHub.cli
```
（`winget` が無い場合は https://cli.github.com/ のインストーラでも可）
インストール後、PowerShell を開き直して `gh --version` で確認。
macOS は `brew install gh`、Linux は https://github.com/cli/cli#installation を参照。

**② 認証（初回だけ）**
```powershell
gh auth login
```
対話式で選ぶ目安：

| 質問 | 選ぶもの |
|------|----------|
| What account do you want to log into? | **GitHub.com** |
| What is your preferred protocol...? | **HTTPS** |
| Authenticate Git with your GitHub credentials? | **Yes** |
| How would you like to authenticate? | **Login with a web browser**（最も簡単） |

画面の 8 桁コード（例 `A1B2-C3D4`）を、Enter で開くブラウザに貼って Authorize。

> GitHub Enterprise（独自ドメイン）の場合は最初の質問でそのホストを選択。個人の `github.com` なら不要。

**③ 確認**
```powershell
gh auth status
```
`Logged in to github.com as <ユーザー名>` と出れば成功。

**`gh` は必須ではない** — 未導入／未認証でもステータスライン自体は動き、PR タイトルの代わりに
ブランチ名整形を表示します。

### 導入手順

**1) スクリプトを安定した場所へ置く**（全プロジェクト共通で使うため `~/.claude/` 配下が安全）

Windows (PowerShell):
```powershell
Copy-Item statusline-branch-feature.js "$env:USERPROFILE\.claude\statusline-branch-feature.js"
```
macOS / Linux:
```bash
mkdir -p ~/.claude
cp statusline-branch-feature.js ~/.claude/statusline-branch-feature.js
```

**2) `~/.claude/settings.json` に登録**（最上位に `statusLine` を追記。Windows もパスは `/` でOK）

Windows 例:
```json
{
  "statusLine": {
    "type": "command",
    "command": "node C:/Users/<あなたのユーザー名>/.claude/statusline-branch-feature.js"
  }
}
```
macOS / Linux 例:
```json
{
  "statusLine": {
    "type": "command",
    "command": "node ~/.claude/statusline-branch-feature.js"
  }
}
```
> 既存の設定がある場合は、そのオブジェクトへ `statusLine` キーを追記してください（丸ごと置換しない）。

**3) 反映** — Claude Code を開き直すと画面下部に表示されます。

### 表示の見方

| 表示 | 意味 |
|------|------|
| `⎎ <branch>` | 現在のブランチ（detached HEAD のときは短縮ハッシュ） |
| `*`（ブランチ直後） | 未コミットの変更あり（`git status` が非空） |
| `· <text>` | 機能名。PR があればそのタイトル、無ければブランチ名整形 |
| `#<n>` | 紐づく PR 番号 |
| `…`（機能名の後） | PR 情報をバックグラウンド取得中（次の描画で確定） |
| `（git 管理外）` | git リポジトリ外にいる |

### カスタマイズ（環境変数）

- `NO_COLOR=1` または `CLAUDE_STATUSLINE_NO_COLOR=1` … 色を無効化。
- キャッシュ有効期限（既定 10 分）はスクリプト冒頭の `CACHE_TTL_MS` で調整。

### トラブルシュート

- PR タイトルが出ない: `gh auth status` で認証確認／対象ブランチに **open な PR** があるか確認／初回は `…` のまま数秒後に確定。
- 更新されない: キャッシュ（`<一時ディレクトリ>/claude-branch-feature/`）を削除して再描画。
- 手動確認:
  ```bash
  echo '{"cwd":"'"$PWD"'"}' | node ~/.claude/statusline-branch-feature.js
  ```

---

## B. ブラウザ版：スラッシュコマンド `/branch`

`.claude/commands/branch.md` を、**確認したいリポジトリの `.claude/commands/` に置いて commit** すると、
そのリポジトリのクラウドセッション（ブラウザ版）でチャットに `/branch` と打つだけで
「ブランチ＋開発中の機能」を 1 行表示できます。

- ブラウザ版は `gh` の代わりに **GitHub MCP** で PR タイトルを取得します（ローカルでは `gh` を使用）。
- PR が無ければブランチ名整形にフォールバック、未コミットは `*` 表示。
- 導入は「リポジトリに `.claude/commands/branch.md` を置く」だけ。自PC側の設定は不要です。

出力例:
```
⎎ claude/github-branch-feature-gui-y7xbyx* · Add branch/feature status line GUI #42
⎎ claude/github-branch-feature-gui-y7xbyx · github branch feature gui (PRなし)
```

---

## 収録ファイル

| ファイル | 用途 |
|----------|------|
| `statusline-branch-feature.js` | ターミナル版ステータスライン本体（Node.js 単一実装・Win/Mac/Linux 共通） |
| `.claude/commands/branch.md` | ブラウザ版スラッシュコマンド `/branch` |
| `README.md` | 本書 |
