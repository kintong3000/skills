#!/usr/bin/env node
// 把 upstream.json 裡列出的第三方 skill 同步到 skills/<category>/<name>/
// 兩階段：先全部下載和檢查，全部通過才寫入，避免只同步了一半
// 用法：node scripts/sync-upstream.mjs
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync, existsSync, rmSync, cpSync, lstatSync, mkdtempSync, mkdirSync } from 'node:fs';
import { join, dirname, basename, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const config = JSON.parse(readFileSync(join(ROOT, 'upstream.json'), 'utf8'));
const LOCK = join(ROOT, 'upstream.lock.json');
const prevLock = existsSync(LOCK) ? JSON.parse(readFileSync(LOCK, 'utf8')) : { skills: {} };
const inside = (base, p) => resolve(p).startsWith(resolve(base) + sep);
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

// 找出目錄下所有 skill：有 SKILL.md 的目錄就是一個 skill（不再往下找），最多 4 層
function discover(dir, depth = 0) {
  if (existsSync(join(dir, 'SKILL.md'))) return [dir];
  if (depth >= 4) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules')
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((e) => discover(join(dir, e.name), depth + 1));
}
function frontmatter(file) {
  const m = readFileSync(file, 'utf8').match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const fm = m?.[1] ?? '';
  const name = fm.match(/^name:\s*(.+)$/m)?.[1].trim().replace(/^["']|["']$/g, '');
  const internal = /^\s+internal:\s*["']?(true|1)["']?\s*$/m.test(fm);
  return { name, internal };
}

const tmps = [];
const candidates = []; // 發現的第三方 skill（尚未決定最終名字）
const plan = [];       // { rel, name, from, tmp, entry }
const licenses = [];   // { from, to }
const errors = [];
try {
  // ── 階段 1：下載並檢查，不改動倉庫 ──
  for (const src of config.sources) {
    if (!/^[\w.-]+\/[\w.-]+$/.test(src.repo)) { errors.push(`repo 格式錯誤：${src.repo}`); continue; }
    const ref = src.ref ?? 'main';
    const tmp = mkdtempSync(join(tmpdir(), 'skill-sync-'));
    tmps.push(tmp);
    try {
      git('clone', '--depth', '1', '--branch', ref, `https://github.com/${src.repo}.git`, tmp);
    } catch (e) { errors.push(`clone 失敗 ${src.repo}@${ref}：${e.stderr?.trim() ?? e.message}`); continue; }
    const commit = git('-C', tmp, 'rev-parse', 'HEAD');

    // skills: "*" → 自動發現倉庫裡所有 skill；否則按列出的路徑
    const searchRoot = join(tmp, src.path ?? '.');
    if (!inside(tmp, searchRoot) && resolve(searchRoot) !== resolve(tmp)) { errors.push(`${src.repo}: path 越界 ${src.path}`); continue; }
    const skillPaths = src.skills === '*'
      ? discover(searchRoot).map((d) => d === tmp ? '.' : d.slice(tmp.length + 1))
      : src.skills;
    const excluded = (relPath, name) => (src.exclude ?? []).some((x) =>
      x.includes('/') ? relPath === x || relPath.startsWith(x.replace(/\/$/, '') + '/') : x === name);

    for (const skillPath of skillPaths) {
      const from = join(tmp, skillPath);
      if ((!inside(tmp, from) && skillPath !== '.') || !existsSync(join(from, 'SKILL.md'))) { errors.push(`${src.repo} 裡找不到 ${skillPath}/SKILL.md`); continue; }
      const fm = frontmatter(join(from, 'SKILL.md'));
      const name = fm.name ?? basename(skillPath);
      if (excluded(skillPath, name)) continue;
      if (src.skills === '*' && fm.internal) continue;   // 尊重上游的 metadata.internal
      if (!/^[a-z0-9][a-z0-9._-]*$/i.test(name)) { errors.push(`${src.repo}/${skillPath}: 非法的 skill 名 "${name}"`); continue; }
      candidates.push({ name, category: src.category, owner: src.repo.split('/')[0].toLowerCase(), from, tmp,
        entry: { repo: src.repo, ref, path: skillPath, commit } });
    }
    for (const lic of ['LICENSE', 'LICENSE.md', 'LICENSE.txt']) {
      if (existsSync(join(tmp, lic))) licenses.push({ from: join(tmp, lic), to: join(ROOT, 'licenses', src.repo.replace('/', '__'), lic) });
    }
  }
  // ── 重名處理：skill 名必須全倉庫唯一，否則 CLI 安裝時會互相覆蓋 ──
  // 自己的 skill 永遠保留原名。
  // 第三方 skill 只要和任何 skill 重名（自己的或其他第三方的），所有重名的第三方 skill
  // 都改名為 <倉庫作者>-<原名>，例如 mattpocock-prototype 和 emilkowalski-prototype
  const taken = new Map();   // name → 佔用者描述（自己的 skill）
  if (existsSync(join(ROOT, 'skills'))) {
    for (const cat of readdirSync(join(ROOT, 'skills'), { withFileTypes: true })) {
      if (!cat.isDirectory()) continue;
      for (const sk of readdirSync(join(ROOT, 'skills', cat.name), { withFileTypes: true })) {
        const rel = `skills/${cat.name}/${sk.name}`;
        // 自己的 skill：不是同步來的，並且確實有 SKILL.md
        if (sk.isDirectory() && !prevLock.skills[rel] && existsSync(join(ROOT, rel, 'SKILL.md'))) {
          if (taken.has(sk.name)) errors.push(`你自己的 skill 重名 "${sk.name}"：${taken.get(sk.name)} 和 ${rel}`);
          else taken.set(sk.name, rel);
        }
      }
    }
  }
  const countByName = new Map();
  for (const c of candidates) countByName.set(c.name, (countByName.get(c.name) ?? 0) + 1);
  for (const c of candidates) {
    const conflict = taken.has(c.name) || countByName.get(c.name) > 1;
    c.finalName = conflict ? `${c.owner}-${c.name}` : c.name;
    if (conflict) c.renamedFrom = c.name;
  }
  // 改名後再檢查一次：例如同一作者兩個同名 skill，或者改名後撞上別的 skill
  const finalCount = new Map();
  for (const c of candidates) finalCount.set(c.finalName, (finalCount.get(c.finalName) ?? 0) + 1);
  for (const c of candidates) {
    const finalName = c.finalName;
    if (taken.has(finalName) || finalCount.get(finalName) > 1) {
      const other = taken.get(finalName) ?? '另一個同名的第三方 skill';
      errors.push(`重名 skill "${finalName}"（${c.entry.repo}/${c.entry.path}）與 ${other} 衝突（用 exclude 排除其中一個）`);
      continue;
    }
    const rel = `skills/${c.category}/${finalName}`;
    taken.set(finalName, `${rel}（來自 ${c.entry.repo}）`);
    if (existsSync(join(ROOT, rel)) && !prevLock.skills[rel]) { errors.push(`${rel} 已存在且不是同步來的（你自己的 skill？），拒絕覆蓋`); continue; }
    plan.push({ rel, name: finalName, from: c.from, tmp: c.tmp,
      entry: c.renamedFrom ? { ...c.entry, renamedFrom: c.renamedFrom } : c.entry });
  }
  plan.sort((a, b) => a.rel.localeCompare(b.rel));

  if (errors.length) { console.error('同步中止，倉庫未改動：\n✗ ' + errors.join('\n✗ ')); process.exitCode = 1; }
  else {
    // ── 階段 2：寫入 ──
    const nextLock = { skills: {} };
    for (const { rel, name, from, tmp, entry } of plan) {
      const dest = join(ROOT, rel);
      rmSync(dest, { recursive: true, force: true });
      cpSync(from, dest, {
        recursive: true,
        filter: (p) => {
          if (lstatSync(p).isSymbolicLink()) { console.warn(`  跳過軟鏈接：${p.slice(tmp.length + 1)}`); return false; }
          return true;
        },
      });
      // 改了名的 skill：同步改寫 SKILL.md frontmatter 裡的 name，CLI 按它識別 skill
      if (entry.renamedFrom) {
        const md = join(dest, 'SKILL.md');
        writeFileSync(md, readFileSync(md, 'utf8').replace(
          /^(---\r?\n[\s\S]*?)^name:.*$/m, (_, head) => `${head}name: ${name}`));
      }
      nextLock.skills[rel] = entry;
      const changed = prevLock.skills[rel]?.commit !== entry.commit;
      const note = entry.renamedFrom ? `（重名，由 ${entry.renamedFrom} 改名）` : '';
      console.log(`${changed ? '↻' : '='} ${rel}  ←  ${entry.repo}@${entry.commit.slice(0, 7)}${note}`);
    }
    for (const { from, to } of licenses) { mkdirSync(dirname(to), { recursive: true }); cpSync(from, to); }
    for (const rel of Object.keys(prevLock.skills)) {
      if (!nextLock.skills[rel]) {
        rmSync(join(ROOT, rel), { recursive: true, force: true });
        console.log(`✗ 已移除 ${rel}`);
        // 分類目錄空了就一起刪掉（例如改了 category 之後的舊目錄）
        const categoryDir = dirname(join(ROOT, rel));
        if (existsSync(categoryDir) && readdirSync(categoryDir).filter((f) => f !== '.DS_Store').length === 0) {
          rmSync(categoryDir, { recursive: true, force: true });
        }
      }
    }
    writeFileSync(LOCK, JSON.stringify(nextLock, null, 2) + '\n');
    execFileSync('node', [join(ROOT, 'scripts/gen-marketplace.mjs')], { stdio: 'inherit' });
  }
} finally {
  for (const t of tmps) rmSync(t, { recursive: true, force: true });
}
