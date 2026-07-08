---
description: 現在のブランチと、そこで開発中の機能（紐づくPRタイトル）を1行で表示する
---

現在の git ブランチと「そこで開発している機能」を、**コンパクトに1行だけ**で報告してください。
ブラウザ版（クラウドセッション）でもローカルでも動くよう、以下の手順で判定します。

## 手順

1. `git rev-parse --abbrev-ref HEAD` で現在のブランチ名を取得する。
   - 取得できない（git 管理外）なら `⎎ （git 管理外）` とだけ出力して終了。
   - `HEAD`（detached）なら `git rev-parse --short HEAD` の短縮ハッシュを使う。
2. `git remote get-url origin` から owner/repo を割り出す。
3. **そのブランチに紐づく open な PR** を探す（＝開発中の機能名の出所）。
   - GitHub MCP ツールが使えるなら `list_pull_requests`（state=open, head=<owner>:<branch>）で取得する（ブラウザ版はこちら）。
   - MCP が無い環境では `gh pr list --head <branch> --state open --json number,title,url --limit 1` を試す。
   - 見つかれば PR タイトルが機能名。番号と URL も控える。
4. **PR が見つからない／取得できない**場合は、ブランチ名から機能名を整形する:
   - 接頭辞 `claude/` `feature/` `feat/` `fix/` `bugfix/` `hotfix/` `chore/` `docs/` `refactor/` `release/` を除去。
   - 末尾のランダムID（`-y7xbyx` のような 5〜8 文字英数字）を除去。
   - 区切り `- _ /` を半角スペースに置換。
5. 未コミットの変更があるか `git status --porcelain` で確認（非空なら印を付ける）。

## 出力フォーマット（この1行だけ・余計な説明は付けない）

- PR あり: `⎎ <branch><*if dirty> · <PRタイトル> #<番号>`
- PR なし: `⎎ <branch><*if dirty> · <ブランチ名整形> (PRなし)`

例:
```
⎎ claude/github-branch-feature-gui-y7xbyx* · Add branch/feature status line GUI #42
⎎ claude/github-branch-feature-gui-y7xbyx · github branch feature gui (PRなし)
```

PR の URL が取れている場合のみ、1行出力の**次の行**に `↳ <URL>` を添えてよい（無ければ省略）。
それ以外の前置き・後置き・箇条書きの解説は不要です。
