// 每個具名匯入在對方檔案都要存在：少一個，整頁就打不開，而且其他測試不會發現
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url)), SKIP = new Set(['vendor', '.git', 'node_modules', 'data', 'fixtures']);
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((f) => (SKIP.has(f.name) ? [] : f.isDirectory() ? walk(path.join(d, f.name)) : /\.m?js$/.test(f.name) ? [path.join(d, f.name)] : []));
const memo = new Map();
function exportsOf(f) {
  if (memo.has(f)) return memo.get(f);
  const s = fs.readFileSync(f, 'utf8'), out = new Set([...s.matchAll(/^export\s+(?:async\s+)?(?:function\*?|const|let|class)\s+([\w$]+)/gm)].map((m) => m[1]));
  for (const m of s.matchAll(/^export\s*\{([^}]*)\}/gm)) for (const x of m[1].split(',')) out.add(x.trim().split(/\s+as\s+/).pop());
  memo.set(f, out);
  return out;
}
test('匯入的檔案和名稱都存在', () => {
  const bad = [];
  let n = 0;
  for (const f of walk(root)) for (const m of fs.readFileSync(f, 'utf8').matchAll(/^import\s*\{([^}]*)\}\s*from\s*'(\.[^']+)'/gm)) {
    // 手機版（web/）發布時和 lib/ 放在同一層
    const to = [path.resolve(path.dirname(f), m[2]), path.join(root, m[2])].find((x) => fs.existsSync(x));
    if (!to) { bad.push(`${path.relative(root, f)} 找不到 ${m[2]}`); continue; }
    for (const x of m[1].split(',').map((y) => y.trim().split(/\s+as\s+/)[0]).filter(Boolean)) { n++; if (!exportsOf(to).has(x)) bad.push(`${path.relative(root, f)}：${m[2]} 沒有 ${x}`); }
  }
  assert.ok(n > 500, `只檢查到 ${n} 個`); assert.deepEqual(bad, []);
});
test('頁面用 $(…) 取的元素，網頁裡都有', () => {
  const pages = { 'dashboard.html': ['dashboard.js', 'lib/peers-ui.js'], 'radar.html': ['radar.js', 'lib/sectors-ui.js', 'lib/pick-ui.js'], 'easy.html': ['easy.js'], 'weekly.html': ['weekly.js'], 'intraday.html': ['intraday.js'], 'panel.html': ['panel.js'], 'plan.html': ['plan.js'] };
  for (const [page, files] of Object.entries(pages)) {
    const html = fs.readFileSync(path.join(root, page), 'utf8'), js = files.map((f) => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');
    const made = new Set([...js.matchAll(/id="([\w-]+)"/g)].map((m) => m[1])); // 程式自己產生的元素
    const miss = [...new Set([...js.matchAll(/\$\('([\w-]+)'\)/g)].map((m) => m[1]))].filter((id) => !html.includes(`id="${id}"`) && !made.has(id));
    assert.deepEqual(miss, [], page);
  }
});
