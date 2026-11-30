#!/usr/bin/env node
// 根據 skills/<分類>/<skill>/SKILL.md 自動生成 .claude-plugin/marketplace.json
// 用法：node scripts/gen-marketplace.mjs          生成/更新
//       node scripts/gen-marketplace.mjs --check  只檢查是否最新（CI / pre-commit 用）
import { readdirSync, readFileSync, writeFileSync, existsSync, lstatSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SKILLS_DIR = join(ROOT, 'skills');
const OUT = join(ROOT, '.claude-plugin', 'marketplace.json');
const EXCLUDE = new Set(['experimental', 'deprecated']); // 不進清單的分類 → 列表裡歸到 Other
const check = process.argv.includes('--check');

const dirs = (p) => readdirSync(p, { withFileTypes: true })
  .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !e.name.startsWith('_'))
  .map((e) => e.name).sort();

function frontmatter(file) {
  const m = readFileSync(file, 'utf8').match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const get = (k) => m?.[1].match(new RegExp(`^${k}:\\s*(.+)$`, 'm'))?.[1].trim().replace(/^["']|["']$/g, '');
  return { name: get('name'), description: get('description') };
}

const errors = [];
const seen = new Map();
const plugins = [];

for (const category of dirs(SKILLS_DIR)) {
  if (EXCLUDE.has(category)) continue;
  const skills = [];
  for (const skill of dirs(join(SKILLS_DIR, category))) {
    const rel = `skills/${category}/${skill}`;
    const md = join(ROOT, rel, 'SKILL.md');
    if (!existsSync(md)) continue;
    if (lstatSync(md).isSymbolicLink()) errors.push(`${rel}/SKILL.md 是軟鏈接`);
    const fm = frontmatter(md);
    if (!fm.name || !fm.description) errors.push(`${rel}/SKILL.md 缺少 name 或 description`);
    if (fm.name && fm.name !== skill) errors.push(`${rel}: name "${fm.name}" 與目錄名不一致`);
    if (seen.has(fm.name)) errors.push(`重名 skill "${fm.name}"：${seen.get(fm.name)} 和 ${rel}`);
    seen.set(fm.name, rel);
    skills.push(`./${rel}`);
  }
  if (skills.length) plugins.push({ name: category, source: './', skills });
}

// 保留手寫的頂層字段（name/owner/metadata）和每個分類的 description 等額外字段
const prev = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : {};
const prevByName = Object.fromEntries((prev.plugins ?? []).map((p) => [p.name, p]));
const next = {
  name: prev.name ?? 'my-skills',
  owner: prev.owner ?? { name: 'your-name' },
  ...prev,
  plugins: plugins.map((p) => ({ ...prevByName[p.name], ...p })),
};
const text = JSON.stringify(next, null, 2) + '\n';

if (errors.length) { console.error('✗ ' + errors.join('\n✗ ')); process.exit(1); }
if (check) {
  const cur = existsSync(OUT) ? readFileSync(OUT, 'utf8') : '';
  if (cur !== text) { console.error('✗ marketplace.json 不是最新，請運行 node scripts/gen-marketplace.mjs'); process.exit(1); }
  console.log('✓ marketplace.json 是最新的');
} else {
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, text);
  console.log(`✓ 已生成 ${plugins.length} 個分類，${seen.size} 個 skill`);
}
