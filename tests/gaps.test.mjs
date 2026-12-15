// 題材清單沒有的強勢族群、細分類族群、資安題材：node tests/gaps.test.mjs
import assert from 'node:assert';
import fs from 'node:fs';
import { themeGaps } from '../lib/pulse.js';
import { THEMES, fineGroups } from '../lib/sectors.js';
import { THEME_DEFS } from '../lib/themes.js';
import { setBuiltin, fineAll, builtinInfo } from '../lib/classify.js';

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + e.message); }
}
setBuiltin(JSON.parse(fs.readFileSync(new URL('../data/companies.json', import.meta.url), 'utf8')));
const fine = fineAll();

// 假的全市場：200 檔一般股每天 ±0.5%；資安 5 檔最近 5 天每天 +6%；另 2 檔強勢但各自不同類；1 檔強勢但量太小
function market() {
  const n = 25, prices = [];
  const ids = Array.from({ length: 200 }, (_, i) => String(1100 + i));
  const hot = ['6690', '7765', '7714', '3564', '6214'];
  for (let d = 0; d < n; d++) {
    const p = {};
    ids.forEach((id, i) => (p[id] = [50, 1000, ((i + d) % 2 ? 1 : -1) * 0.005]));
    for (const id of hot) p[id] = [100, 2000, d >= n - 5 ? 0.06 : 0.001];
    p['2330'] = [1000, 30000, d >= n - 5 ? 0.05 : 0];
    p['2603'] = [200, 5000, d >= n - 5 ? 0.05 : 0];
    p['9999'] = [10, 50, d >= n - 5 ? 0.09 : 0];
    prices.push(p);
  }
  return { dates: Array.from({ length: n }, (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`), prices };
}

await test('資安在題材清單裡，成分股都是真的公司', () => {
  const t = THEMES.find((x) => x.name === '資安');
  assert.ok(t && t.ids.length >= 15);
  for (const id of t.ids) assert.ok(builtinInfo(id), id + ' 不在內建公司資料');
  assert.deepEqual(THEME_DEFS.find((x) => x.name === '資安').ids, t.ids);
});
await test('細分類有「資安」：安碁、中華資安、創泓、其陽；大世科、東捷仍是資訊服務', () => {
  for (const id of ['6690', '7765', '7714', '3564']) assert.equal(fine[id], '資安', id);
  assert.equal(fine['8099'], '軟體與資訊服務');
  assert.equal(fine['6697'], '軟體與資訊服務');
});
await test('題材清單沒有的強勢族群：資安沒列進題材時會被找出來，列進去就不會；量太小、單獨一檔的不算', () => {
  const m = market();
  const g = themeGaps(m, new Set(), (id) => fine[id]);
  const cats = g.map((x) => x.cat);
  assert.ok(cats.includes('資安'), cats.join());
  const sec = g.find((x) => x.cat === '資安');
  assert.equal(sec.members.length, 4); // 精誠是軟體與資訊服務，不在同一類
  assert.ok(sec.avg5 > 0.3);
  assert.ok(!g.some((x) => x.members.some((r) => r.id === '9999')));
  const covered = new Set(THEMES.flatMap((t) => t.ids));
  assert.ok(!themeGaps(m, covered, (id) => fine[id]).some((x) => x.cat === '資安'));
  assert.deepEqual(themeGaps({ dates: [], prices: [] }, new Set(), () => 'x'), []);
});
await test('細分類族群：4 檔以上成一組，其他、ETF 不成組', () => {
  const g = fineGroups(fine, Object.keys(fine));
  const sec = g.find((x) => x.name === '資安');
  assert.ok(sec && sec.ids.length >= 4);
  assert.ok(!g.some((x) => x.name === '其他' || x.name === 'ETF'));
  assert.ok(g.some((x) => x.name === '聲學'));
});

console.log(`\n${passed} 通過，${failed} 失敗`);
process.exit(failed ? 1 : 0);
