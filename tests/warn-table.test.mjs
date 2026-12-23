import test from 'node:test';
import assert from 'node:assert/strict';
import { warnRow, lowInfo, EVIDENCE } from '../lib/warn-table.js';
import { dayStats, decompose, reason } from '../lib/decompose.js';

const day = (i) => new Date(Date.UTC(2026, 6, 1) + i * 864e5).toISOString().slice(0, 10);
const mkt = (rets) => ({ dates: rets.map((_, i) => day(i)), prices: rets.map((r) => ({ 2330: [100, 1000, r] })) });
test('60 日新低：只看近 5 天，之後反彈一點仍算；更早的不算；資料不夠不判斷', () => {
  const flat = Array(70).fill(0);
  assert.equal(lowInfo(mkt([...flat.slice(1).map((_, i) => (i % 2 ? 0.01 : -0.009)), 0.01]), '2330').low, false);
  const dn = flat.map((_, i) => (i === 66 ? -0.1 : i === 68 ? 0.02 : 0.001)); const r = lowInfo(mkt(dn), '2330');
  assert.equal(r.low, true); assert.ok([day(66), day(67)].includes(r.date)); // 反彈前最後一個新低
  assert.equal(lowInfo(mkt(flat.map((_, i) => (i === 50 ? -0.05 : 0.001))), '2330').low, false);
  assert.equal(lowInfo(mkt(Array(50).fill(0)), '2330'), null); assert.equal(lowInfo(mkt(flat), '9999'), null);
});
const rev = (v) => v.flatMap((g, i) => { const m = 11 - i; return [{ y: 2026, m, revenue: 100 * (1 + g) }, { y: 2025, m, revenue: 100 }]; });
const q = (now, ago) => [{ k: 2025 * 4 + 2, op: ago, label: '2025Q3' }, { k: 2026 * 4 + 2, op: now, label: '2026Q3' }];
test('四格：有、沒有、沒有資料分開；金融股不看營收', () => {
  const T = '2026-12-23';
  const a = warnRow({ revenue: rev([-0.1, -0.2, 0.1]), quarters: q(-5, 8), cond: { score: 12 }, low: { low: true, date: '2026-12-22' } }, T);
  assert.equal(a.n, 4); assert.equal(a.known, 4); assert.deepEqual(a.cells.map((c) => c.t), ['連 2 月衰退', '由賺轉虧', '12', '12/22 新低']);
  const b = warnRow({ revenue: rev([-0.1, 0.2]), quarters: q(5, 8), cond: { score: 21 }, low: { low: false } }, T);
  assert.equal(b.n, 0); assert.equal(b.known, 4);
  assert.equal(warnRow({ revenue: rev([0.1]), quarters: q(-5, -8), cond: { score: 50 } }, T).cells[1].on, false); // 去年就虧，不算轉虧
  const f = warnRow({ revenue: rev([-0.5, -0.5]), quarters: [], financial: true, low: { low: false } }, T);
  assert.equal(f.n, 0); assert.equal(f.known, 1); assert.equal(f.cells[0].t, '不適用');
  assert.equal(warnRow({}, T).known, 0);
});
test('實測數字：警訊越多越差', () => { const e = EVIDENCE.by; assert.ok(e[0].ex > e[1].ex && e[1].ex > e[2].ex && e[2].ex > e[3].ex); });
test('漲跌拆解：三項相加等於當天漲跌，同業不含自己', () => {
  const P = {}, fine = {};
  for (let i = 0; i < 400; i++) P[1101 + i] = [100, 1000, -0.01];
  for (const [id, r] of [['2408', -0.05], ['2344', -0.03], ['2337', -0.03], ['3260', -0.03], ['8299', -0.03]]) { P[id] = [100, 1000, r]; fine[id] = '記憶體'; }
  P['0050'] = [100, 9e9, 0.5]; P['9999'] = [1, 1, 0.09];
  const st = dayStats({ dates: ['2026-12-22'], prices: [P] }, fine), x = decompose(st, '2408');
  assert.ok(Math.abs(x.mkt + x.peer + x.own - x.r) < 1e-9); assert.equal(x.n, 4); assert.ok(Math.abs(x.own + 2) < 1e-9); assert.equal(x.cat, '記憶體');
  const y = decompose(st, '1101'); assert.equal(y.peer, null); assert.ok(Math.abs(y.mkt + y.own - y.r) < 1e-9);
  assert.equal(decompose(st, '1234567'), null); assert.equal(dayStats({ dates: ['a'], prices: [{ 2330: [1, 1, 0] }] }, {}), null); assert.equal(dayStats(null), null);
});
test('主因：同方向而且占一半以上才算', () => {
  assert.equal(reason({ r: -4, mkt: -3, peer: -0.5, own: -0.5 }).k, 'mkt'); assert.equal(reason({ r: -4, mkt: 1, peer: -1, own: -4 }).k, 'own');
  assert.equal(reason({ r: 5, mkt: 0, peer: 3, own: 2 }).t, '主要是同業一起漲'); assert.equal(reason({ r: -3, mkt: -1, peer: -1, own: -1 }).k, 'mix'); assert.equal(reason({ r: -2.1, mkt: -1.3, peer: 0.4, own: -1.2 }).k, 'mix'); assert.equal(reason({ r: 0.5, mkt: 3, peer: 0, own: -2.5 }).k, 'flat');
});
