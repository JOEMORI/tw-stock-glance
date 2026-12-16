// 產業鏈、同環節排名、變好變差的原因、資金擴散、今日異常、負債與 ROIC、預測鎖定。node tests/chain.test.mjs
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { installChrome } from '../scripts/chrome-shim.mjs';
installChrome(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tsg-')), 'store.json'));
const C = await import('../lib/chain.js');
const A = await import('../lib/anomaly.js');
const Q = await import('../lib/quality.js');
const PL = await import('../lib/predlog.js');
const read = (f) => JSON.parse(fs.readFileSync(new URL(f, import.meta.url), 'utf8'));

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + (e.stack || e.message)); }
}
const near = (a, b, d = 1e-6) => assert.ok(Math.abs(a - b) < d, `${a} ≠ ${b}`);

// ---------- 產業鏈 ----------
const chains = read('../data/chains.json');
await test('內建分類：產業、環節數量正常，台積電在半導體中游、瑞鼎在驅動 IC', () => {
  assert.ok(chains.list.length >= 40);
  assert.ok(C.positions(chains, '2330').some((p) => p.chain === '半導體' && p.stage === '中游'));
  assert.ok(C.positions(chains, '3592').some((p) => p.sub === '平面顯示器驅動IC' && p.stage === '上游'));
  for (const c of chains.list) for (const g of c.segs) for (const id of g.ids) assert.match(id, /^[1-9]\d{3}$/);
});
// 累計數字：每季營收 rev、毛利率 gm、費用 exp，換算成 fq 格式
const mkFq = (cos) => {
  const fq = {};
  for (const [id, f] of Object.entries(cos)) for (const y of [2024, 2025, 2026]) { let c = [0, 0, 0]; for (let s = 1; s <= 4; s++) { const q = f(y, s); c = [c[0] + q.rev, c[1] + q.rev * q.gm, c[2] + q.rev * q.gm - q.exp]; (fq[`fq:${y}Q${s}`] ||= {})[id] = [...c, 1]; } }
  return fq;
};
await test('累計換單季；少一季累計就不硬算', () => {
  const fq = mkFq({ 1001: (y, s) => ({ rev: 100 * s, gm: 0.3, exp: 10 }) });
  assert.deepEqual(C.singles(fq, '1001').slice(0, 4).map((x) => Math.round(x.rev)), [100, 200, 300, 400]);
  delete fq['fq:2025Q2'];
  const k = C.singles(fq, '1001').map((x) => x.label);
  assert.ok(!k.includes('2025 Q2') && !k.includes('2025 Q3') && k.includes('2025 Q4'));
  delete fq['fq:2026Q1'];
  assert.equal(C.finOf(fq, '9999'), null);
});
await test('排名、中位數、占比變化、進步退步', () => {
  const cos = {};
  for (let i = 0; i < 6; i++) cos[1001 + i] = (y) => ({ rev: 100 * (i + 1) * (i === 5 && y === 2026 ? 2 : 1), gm: 0.1 * (i + 1) - (i === 0 && y === 2026 ? 0.05 : 0), exp: 5 });
  const fq = mkFq(cos), fins = (id) => C.finOf(fq, id);
  const g = { ids: Object.keys(cos), us: [] };
  const top = C.rankIn(g, '1006', fins), low = C.rankIn(g, '1001', fins);
  assert.deepEqual(top.items.map((x) => x.rank), [1, 1, 1, 1]);
  near(top.me.growth, 100); assert.ok(top.up.includes('營收占比'));
  assert.ok(low.down.includes('毛利率')); near(low.me.gmChg, -5, 1e-9);
  near(low.items[0].median, 35, 1e-9);
});
await test('比較範圍：不到 5 家、「其他」類不排名；官方分類不行時用細分類', () => {
  const f = { list: [{ code: 'X', name: '測試', segs: [{ code: 'a', name: '其他', stage: '', ids: ['1001', '1002', '1003', '1004', '1005', '1006'] }, { code: 'b', name: '小環節', stage: '上游', ids: ['1001', '1002'] }] }] };
  const fins = () => ({ rev: 1 });
  assert.equal(C.peerGroups(f, '1001', fins).length, 0);
  const fine = Object.fromEntries(['1001', '1002', '1003', '1004', '1005'].map((x) => [x, '散熱']));
  assert.equal(C.peerGroups(f, '1001', fins, fine)[0].src, 'plugin');
});
await test('變好變差的原因：三項加總等於營業利益變化', () => {
  const fq = mkFq({ 1001: (y) => (y === 2026 ? { rev: 120, gm: 0.25, exp: 12 } : { rev: 100, gm: 0.3, exp: 10 }) });
  const d = C.drivers(fq, '1001');
  near(d.parts.reduce((s, p) => s + p.v, 0), d.diff);
  near(d.diff, -2); assert.equal(d.main.label, '毛利率下降'); assert.equal(d.drag.label, '營收增加');
  assert.equal(C.drivers({}, '1001'), null);
});
await test('資金擴散的判斷', () => {
  const s = (o) => C.spreadState({ n: 10, ex5: 0, up: 0.5, leadEx: 0, restEx: 0, ...o });
  assert.equal(s({ ex5: 2, up: 0.7 }), 'wide');
  assert.equal(s({ ex5: 0.5, up: 0.3, leadEx: 3, restEx: -0.5 }), 'lead');
  assert.equal(s({ ex5: 0.8, up: 0.5, leadEx: -1, restEx: 1.5 }), 'second');
  assert.equal(s({ ex5: -2, up: 0.2, leadEx: -1 }), 'weak');
  assert.equal(s({ n: 4, ex5: 5, up: 1 }), null);
});

// ---------- 今日異常 ----------
let seed = 5; const u = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return (seed + 0.5) / 4294967296; };
const g = () => Math.sqrt(-2 * Math.log(u())) * Math.cos(6.283185 * u());
const iso = (i) => new Date(Date.UTC(2026, 0, 1) + i * 86400000).toISOString().slice(0, 10);
function rnd(D, N, tweak = () => ({})) {
  const ids = Array.from({ length: N }, (_, i) => String(1001 + i)), px = Object.fromEntries(ids.map((x) => [x, 100]));
  const dates = [], prices = [];
  for (let t = 0; t < D; t++) { dates.push(iso(t)); const p = {}; for (const id of ids) { const w = tweak(id, t); const r = w.r ?? Math.max(-0.09, Math.min(0.09, g() * 0.018)); px[id] *= 1 + r; p[id] = [px[id], w.v ?? Math.round(1000 * Math.exp(g() * 0.3)), r]; } prices.push(p); }
  return { dates, prices };
}
await test('爆量、突破沒跟上、價跌法人連買都抓得到', () => {
  const D = 60, L = D - 1;
  const m = rnd(D, 40, (id, t) => {
    if (id === '1001' && t === L) return { v: 9000, r: 0.06 };
    if (id === '1002' && t === L) return { v: 9000, r: -0.06 };
    if (id === '1003') return { r: t >= L - 4 ? 0.05 : 0 };          // 突破
    if (['1004', '1005', '1006', '1007', '1008'].includes(id)) return { r: t >= L - 4 ? -0.02 : 0 }; // 同類股下跌
    if (id === '1009' && t >= L - 4) return { r: -0.02, v: 1000 };
    return {};
  });
  const days = m.dates.slice(-10).map((date) => ({ date, i: { 1009: [80, 20, 0] }, ok: { twI: true, otcI: true } }));
  const r = A.scanAnomalies(m, { catOf: (id) => (Number(id) >= 1003 && Number(id) <= 1008 ? '甲類' : '乙類'), days });
  const has = (k, id) => r.today[k].some((x) => x.id === id);
  assert.ok(has('volUp', '1001') && has('volDown', '1002') && has('lone', '1003') && has('accum', '1009'));
  assert.ok(!has('accum', '1004'));
});
await test('沒有法人資料時不會誤報，過去表現寫紀錄不夠', () => {
  const r = A.scanAnomalies(rnd(60, 30), {});
  assert.equal(r.today.accum.length, 0); assert.equal(r.stats.accum.verdict.key, 'few');
});
await test('隨機行情很少被判成有影響', () => {
  let hit = 0, all = 0;
  for (let k = 0; k < 12; k++) { const r = A.scanAnomalies(rnd(180, 150), { catOf: (id) => '類' + (Number(id) % 10) }); for (const x of ['volUp', 'volDown', 'lone']) { all++; if (['up', 'down'].includes(r.stats[x].verdict.key)) hit++; } }
  assert.ok(hit <= 3, `${hit}/${all}`);
});
await test('成交集中度與均線比例', () => {
  const m = rnd(70, 60, (id) => (id === '1001' ? { v: 59000 } : { v: 1000 }));
  const d = A.marketDepth(m);
  assert.ok(d.top10 > 45 && d.top50 > d.top10 && d.above5 != null && d.above60 != null);
});

// ---------- 財報品質 ----------
await test('瑞鼎：負債比、借款、ROIC 用真實財報', () => {
  const q = Q.earningsQuality(Q.compact(read('./fixtures/finmind_quality.json')['3592']));
  near(q.debtRatio, 93.4 / 210.3 * 100, 0.1); near(q.debt / 1e8, 10.8, 0.1);
  assert.ok(q.roic > 0 && q.roic < 60, String(q.roic));
});
await test('短期借款遠多於現金會提示；舊存檔沒有負債欄位不會算錯', () => {
  const E = ['03-31', '06-30', '09-30', '12-31'];
  const rows = ['2025', '2026'].flatMap((y) => E.slice(0, y === '2025' ? 4 : 3).map((e, i) => ({ date: `${y}-${e}`, rev: 1e9, ni: 1e8, op: 1e8, pre: 1.2e8, tax: 2e7, ocfY: 1e8 * (i + 1), capexY: -1e7, ta: 1e10, tl: 5e9, eq: 5e9, cash: 5e8, sd: 2e9, ld: 0 })));
  const q = Q.earningsQuality(rows);
  assert.ok(q.flags.some((f) => f.includes('一年內要還')));
  near(q.roic, (4e8 * (1 - 8e7 / 4.8e8)) / 6.5e9 * 100, 1e-6);
  const old = Q.earningsQuality(rows.map(({ ta, tl, eq, cash, sd, ld, op, pre, tax, ...r }) => r));
  assert.equal(old.debtRatio, null); assert.equal(old.roic, null); assert.equal(old.debt, null);
});

// ---------- 預測鎖定 ----------
await test('同一天重算不會蓋掉舊預測，只補當時還沒有的模型', async () => {
  await PL.recordPreds('2026-12-15', { 2330: { base: { p: 0.5, q: [1, 1, 1, 1, 1] }, analog: { p: 0.61 } } }, { version: '3.6.0' });
  await PL.recordPreds('2026-12-15', { 2330: { analog: { p: 0.2 }, kronos: { p: 0.7 } }, 2454: { analog: { p: 0.4 } } }, { version: '3.7.0' });
  const [d] = await PL.loadPredLog();
  assert.equal(d.data[2330].analog.p, 0.61); assert.equal(d.data[2330].kronos.p, 0.7); assert.equal(d.data[2454].analog.p, 0.4);
  assert.equal(d.data[2330]._v, '3.6.0；3.7.0');
  const ev = PL.evalPreds([d], () => ({ ret: 0.01, ex: 0 }));
  assert.ok(ev.analog.n === 2 && !ev._v);
});
await test('到期後存下實際結果；早於 150 天的紀錄不再刪', async () => {
  for (let i = 0; i < 160; i++) await chrome.storage.local.set({ ['pl:' + iso(i)]: { 2330: { analog: { p: 0.5 } } } });
  const log = await PL.loadPredLog({ days: 999 });
  assert.equal(log.length, 161);
  const n = await PL.settlePreds(log, (id, date, h) => (date < iso(100) ? { ret: 0.02, ex: 0.01 } : null));
  assert.equal(n, 100); assert.equal(await PL.settlePreds(log, () => null), 0);
  assert.deepEqual((await chrome.storage.local.get('plr:' + iso(3)))['plr:' + iso(3)], { 2330: { r5: 0.02, r20: 0.02, ex20: 0.01 } });
});

console.log(`\n${passed} 通過，${failed} 失敗`);
process.exit(failed ? 1 : 0);
