#!/usr/bin/env node
/* ============================================================
 *  statusline-branch-feature.js
 *  Claude Code 用ステータスライン。どのプロジェクト（リポジトリ）でも、
 *  「現在いる git ブランチ」と「そこで開発している機能」を1行で表示する。
 *
 *  機能名の取得元（優先順）:
 *    1. そのブランチに紐づく GitHub PR のタイトル（`gh` CLI 経由・キャッシュ）
 *    2. PR が無い／`gh` 未導入時は、ブランチ名を可読な機能名に整形して表示
 *
 *  設計上の要点:
 *    - ステータスラインは高頻度で再描画されるため、前景では絶対にネットワークを
 *      叩かない。PR タイトルはキャッシュから即読みし、キャッシュが古ければ
 *      デタッチした子プロセスで `gh` を呼びキャッシュだけ更新する（非ブロッキング）。
 *    - git も `gh` も無い環境では静かに縮退（何も壊さない）。
 *
 *  Claude Code は stdin に JSON を渡し、標準出力の1行目をステータスラインに使う。
 *  （公式スキーマ: workspace.current_dir / cwd / model.display_name など）
 *
 *  導入方法は README.md を参照。
 * ============================================================ */
'use strict';

const { execSync, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

// ---- 表示チューニング -------------------------------------------------
const CACHE_TTL_MS = 10 * 60 * 1000; // PR 情報キャッシュの有効期限（10分）
const CACHE_DIR = path.join(os.tmpdir(), 'claude-branch-feature');
const REFRESH_LOCK_MS = 30 * 1000;   // 二重リフレッシュ抑止（30秒）
const NO_COLOR = !!process.env.NO_COLOR || process.env.CLAUDE_STATUSLINE_NO_COLOR === '1';

// ---- ANSI カラー ------------------------------------------------------
const c = (code, s) => (NO_COLOR ? s : `\x1b[${code}m${s}\x1b[0m`);
const cyan = (s) => c('36', s);
const green = (s) => c('32', s);
const yellow = (s) => c('33', s);
const dim = (s) => c('2', s);
const magenta = (s) => c('35', s);

// ---- ユーティリティ ---------------------------------------------------
function readStdin() {
  try {
    return fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

function git(cwd, args) {
  try {
    return execSync(`git ${args}`, {
      cwd,
      stdio: ['ignore', 'pipe', 'ignore'],
      encoding: 'utf8',
      timeout: 800,
    }).trim();
  } catch {
    return '';
  }
}

// ブランチ名を可読な機能名へ整形（PR が無いときのフォールバック）
//   claude/github-branch-feature-gui-y7xbyx -> "github branch feature gui"
function humanizeBranch(branch) {
  if (!branch) return '';
  let s = branch;
  // よくある接頭辞を除去
  s = s.replace(/^(claude|feature|feat|fix|bugfix|hotfix|chore|docs|refactor|release)\//i, '');
  // 末尾のランダム ID（-y7xbyx 等）を除去
  s = s.replace(/-[a-z0-9]{5,8}$/i, '');
  // 先頭のチケット番号（ABC-123- 等）は残しつつ区切りを空白へ
  s = s.replace(/[-_/]+/g, ' ').trim();
  return s;
}

function cacheKey(repoId, branch) {
  return crypto.createHash('sha1').update(`${repoId}\n${branch}`).digest('hex').slice(0, 16);
}

function readCache(key) {
  try {
    const raw = fs.readFileSync(path.join(CACHE_DIR, `${key}.json`), 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

// デタッチした Node 子プロセスで `gh` を叩き、キャッシュだけ更新する。
// 出力は捨て、親（ステータスライン）は待たない。
function triggerBackgroundRefresh(cwd, repoId, branch, key) {
  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    const lockPath = path.join(CACHE_DIR, `${key}.lock`);
    // 短時間の二重起動を抑止
    try {
      const st = fs.statSync(lockPath);
      if (Date.now() - st.mtimeMs < REFRESH_LOCK_MS) return;
    } catch { /* ロック無し=続行 */ }
    fs.writeFileSync(lockPath, String(Date.now()));

    const child = spawn(
      process.execPath,
      [__filename, '--refresh', cwd, repoId, branch, key],
      { detached: true, stdio: 'ignore' }
    );
    child.unref();
  } catch { /* リフレッシュ失敗は無視 */ }
}

// 子プロセス側：`gh` で PR を取得しキャッシュへ書く
function runRefresh(cwd, repoId, branch, key) {
  let pr = null;
  try {
    const out = execSync(
      `gh pr list --head ${JSON.stringify(branch)} --state open ` +
      `--json number,title,url --limit 1`,
      { cwd, stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8', timeout: 8000 }
    ).trim();
    const arr = JSON.parse(out || '[]');
    if (Array.isArray(arr) && arr.length > 0) {
      pr = { number: arr[0].number, title: arr[0].title, url: arr[0].url };
    }
  } catch {
    pr = null; // gh 無し／未認証／PR 無し
  }
  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    const payload = { branch, repoId, pr, fetchedAt: Date.now() };
    fs.writeFileSync(path.join(CACHE_DIR, `${key}.json`), JSON.stringify(payload));
  } catch { /* 書けなくても無視 */ }
}

// ---- メイン -----------------------------------------------------------
function main() {
  // --refresh モード（バックグラウンド子プロセス）
  if (process.argv[2] === '--refresh') {
    const [, , , cwd, repoId, branch, key] = process.argv;
    runRefresh(cwd, repoId, branch, key);
    return;
  }

  // 通常モード（ステータスライン描画）
  let info = {};
  try {
    info = JSON.parse(readStdin() || '{}');
  } catch {
    info = {};
  }
  const cwd =
    (info.workspace && info.workspace.current_dir) ||
    info.cwd ||
    process.cwd();

  const branch = git(cwd, 'rev-parse --abbrev-ref HEAD');
  if (!branch) {
    // git リポジトリ外：静かに縮退
    process.stdout.write(dim('（git 管理外）'));
    return;
  }

  // detached HEAD 表示対策
  const branchLabel = branch === 'HEAD'
    ? (git(cwd, 'rev-parse --short HEAD') || 'HEAD')
    : branch;

  // リポジトリ識別子（キャッシュキー用）。remote 優先、無ければトップ階層パス
  const repoId =
    git(cwd, 'config --get remote.origin.url') ||
    git(cwd, 'rev-parse --show-toplevel') ||
    cwd;

  const key = cacheKey(repoId, branch);
  const cached = readCache(key);
  const fresh = cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS;

  // キャッシュが無い／古ければ非ブロッキングで更新を仕込む
  if (!fresh && branch !== 'HEAD') {
    triggerBackgroundRefresh(cwd, repoId, branch, key);
  }

  // 機能名の決定：PR タイトル > ブランチ名整形
  let feature = '';
  let prNo = '';
  if (cached && cached.pr && cached.pr.title) {
    feature = cached.pr.title;
    prNo = cached.pr.number ? `#${cached.pr.number}` : '';
  } else {
    feature = humanizeBranch(branch);
  }

  // dirty マーカー
  const dirty = git(cwd, 'status --porcelain') ? green('*') : '';

  // 組み立て： ⎇ branch* · feature #PR
  const parts = [];
  parts.push(cyan(`⎎ ${branchLabel}`) + dirty);
  if (feature) {
    const featTxt = prNo
      ? `${feature} ${magenta(prNo)}`
      : `${dim(feature)}${cached ? '' : dim(' …')}`;
    parts.push(dim('·') + ' ' + (prNo ? yellow(featTxt) : featTxt));
  }
  process.stdout.write(parts.join(' '));
}

main();
