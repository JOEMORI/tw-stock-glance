// 盈餘品質與策略研究室。node tests/quality-lab.test.mjs
// fixtures/finmind_quality.json：2026-12-16 從 FinMind 存下的真實財報欄位（2330、6127 的資產負債表當時查詢上限，沒有存到）
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { installChrome } from '../scripts/chrome-shim.mjs';
installChrome(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tsg-')), 'store.json'));
const { compact, earningsQuality, loadQuality } = await import('../lib/quality.js');
const { tradeAt, runLab, judge } = await import('../lib/strategy-lab.js');
const fx = JSON.parse(fs.readFileSync(new URL('./fixtures/finmind_quality.json', import.meta.url), 'utf8'));
const FREE = { feeRate: 0, discount: 1, minFee: 0, taxRate: 0 };

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + (e.stack || e.message)); }
}
const near = (a, b, d = 1e-6) => assert.ok(Math.abs(a - b) < d, `${a} ≠ ${b}`);

await test('台積電近四季：累計現金流換算、單季淨利加總', () => {
  const q = earningsQuality(compact(fx[2330]));
  // 營業現金流 24,021.2 + 22,749.8 − 15,494.7 億
  near(q.ocf / 1e8, 31276.3, 0.1); near(q.cashRatio, 1.227, 0.001);
  assert.equal(q.label, '2026 Q3'); assert.equal(q.arYoy, null); // 缺資料不補零
});
await test('虧損公司不算現金比率，會提示現金在流失', () => {
  const q = earningsQuality(compact(fx[6127]));
  assert.equal(q.cashRatio, null); assert.equal(q.flags.length, 1);
});
await test('應收帳款含票據與關係人；建設業只加說明；金融業不適用', () => {
  const rows = compact(fx[2348]);
  assert.equal(rows.at(-1).ar, 32956000 + 1193092000 + 8819000);
  const q = earningsQuality(rows, { industry: '建材營造' });
  assert.equal(q.flags.length, 0); assert.ok(q.note);
  assert.equal(earningsQuality(rows, { industry: '金融保險' }).status, 'na');
});
await test('應收、存貨比營收快很多才提示；占比很小不提示', () => {
  const E = ['03-31', '06-30', '09-30', '12-31'];
  const mk = (ar1, inv1) => ['2025', '2026'].flatMap((y) => E.slice(0, y === '2025' ? 4 : 3).map((e, i) => ({ date: `${y}-${e}`, rev: 1000, ni: 100, ocfY: 100 * (i + 1), capexY: -10 * (i + 1), ar: y === '2025' ? 500 : ar1, inv: y === '2025' ? 500 : inv1 })));
  assert.equal(earningsQuality(mk(700, 700)).flags.length, 2);
  assert.equal(earningsQuality(mk(550, 550)).status, 'ok');
  assert.equal(earningsQuality(mk(500, 500).map((r) => ({ ...r, ar: r.ar / 100 * (r.date > '2026' ? 3 : 1) }))).flags.length, 0);
});
await test('查詢：缺資產負債表先顯示、之後補；上限時不重查', async () => {
  const real = globalThis.fetch; let calls = 0, limit = true;
  globalThis.fetch = async (u) => {
    calls++;
    const ds = new URL(u).searchParams.get('dataset');
    if (limit && /Balance/.test(ds)) return { ok: false, status: 402, json: async () => ({ status: 402 }) };
    return { ok: true, status: 200, json: async () => ({ status: 200, data: fx[2348][/Cash/.test(ds) ? 'cash' : /Balance/.test(ds) ? 'balance' : 'income'] }) };
  };
  try {
    const now = Date.UTC(2026, 11, 16);
    assert.equal((await loadQuality('2348', { now })).at(-1).ar, undefined); assert.equal(calls, 3);
    await loadQuality('2348', { now: now + 60000 }); assert.equal(calls, 3);
    await assert.rejects(loadQuality('6127', { now: now + 60000 }), /1 小時/);
    limit = false;
    assert.ok((await loadQuality('2348', { now: now + 3700e3 })).at(-1).ar > 0); assert.equal(calls, 6);
    await loadQuality('2348', { now: now + 30 * 86400e3 }); assert.equal(calls, 6); // 已是最新一季
  } finally { globalThis.fetch = real; }
});

const iso = (i) => new Date(Date.UTC(2025, 0, 1) + i * 86400000).toISOString().slice(0, 10);
const flat = (n) => Array.from({ length: n }, (_, i) => ({ time: iso(i), open: 100, high: 100, low: 99, close: 100 }));
await test('隔夜跳空不算獲利：隔天開盤價買進', () => {
  const b = flat(10);
  b[3] = { ...b[3], close: 102, high: 102 };
  for (let i = 4; i < 10; i++) b[i] = { ...b[i], open: 105, close: 105, high: 105, low: 104 };
  near(tradeAt(b, 3, 5, FREE, 0), 0); // 外部版會算成 +2.9%
});
await test('一價鎖漲停買不到；減資那種跳動不採用', () => {
  const b = flat(10);
  for (let i = 4; i < 10; i++) b[i] = { time: iso(i), open: 110, high: 110, low: 110, close: 110 };
  assert.equal(tradeAt(b, 3, 5, FREE, 0), null);
  const c = flat(10); for (let i = 5; i < 10; i++) c[i] = { time: iso(i), open: 200, high: 201, low: 199, close: 200 };
  assert.equal(tradeAt(c, 3, 5, FREE, 0), null);
});
await test('成本：手續費 6 折、證交稅、滑價約 0.67%', () => near(tradeAt(flat(10), 3, 5), -0.671, 0.01));
await test('持有期間不重複進場', () => {
  const b = Array.from({ length: 200 }, (_, i) => { const c = 100 * 1.002 ** i; return { time: iso(i), open: c, high: c, low: c * 0.99, close: c }; });
  const r = runLab([{ id: '1', bars: b }], { rules: [[20, 5]] }).rows[0];
  assert.equal(r.n, Math.ceil((200 - 5 - 20) / 5));
});
await test('判定：樣本不足、沒有比較好、不穩定、有效', () => {
  const b = { weeks: 50, ret: 1, excess: 1, t: 3, older: { n: 50, excess: 1 }, newer: { n: 50, excess: 1 } };
  assert.equal(judge(b).key, 'ok');
  assert.equal(judge({ ...b, newer: { n: 10, excess: 1 } }).key, 'few');
  assert.equal(judge({ ...b, excess: -1 }).key, 'bad');
  assert.equal(judge({ ...b, newer: { n: 50, excess: -1 } }).key, 'weak');
  assert.equal(judge({ ...b, t: 2 }).key, 'weak');
});
await test('純隨機走勢幾乎不會被判成有效', () => {
  let s = 11; const u = () => { s = (s * 1664525 + 1013904223) % 4294967296; return (s + 0.5) / 4294967296; };
  const g = () => Math.sqrt(-2 * Math.log(u())) * Math.cos(6.283185 * u());
  let ok = 0, all = 0;
  for (let k = 0; k < 25; k++) {
    const stocks = Array.from({ length: 20 }, (_, j) => { let c = 100; return { id: String(j), bars: Array.from({ length: 480 }, (_, i) => { const o = c * (1 + g() * 0.005); c = o * (1 + Math.max(-0.08, Math.min(0.08, g() * 0.018))); return { time: iso(i), open: o, high: Math.max(o, c) * 1.004, low: Math.min(o, c) * 0.996, close: c }; }) }; });
    for (const r of runLab(stocks, { costs: FREE, slip: 0 }).rows) { all++; if (r.verdict.key === 'ok') ok++; }
  }
  assert.ok(ok / all <= 0.04, `${ok}/${all}`);
});
console.log(`\n${passed} 通過，${failed} 失敗`);
process.exit(failed ? 1 : 0);
