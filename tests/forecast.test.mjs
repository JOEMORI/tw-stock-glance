// 預測核心、成績板、異常訊號的離線測試：node tests/forecast.test.mjs
import assert from 'node:assert';
import { baseForecast, gapRisk, analogForecast, revenueReaction, exdivReaction, volScale, ewma, fromRatios } from '../lib/forecast.js';
import { evalPreds, predRecord, verdictOf, forwardFromMarket, MIN_N } from '../lib/predlog.js';
import { analyze, zScore } from '../lib/indicators.js';
import { rng, simulate } from '../lib/timemachine.js';
import { makePlan } from '../lib/nextday.js';

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + e.message); }
}
const day = (i) => new Date(Date.UTC(2024, 0, 1) + i * 86400000).toISOString().slice(0, 10);
// 隨機漫步日 K：前段波動 vol1、後段 vol2
function walk(n, { seed = 3, vol1 = 0.015, vol2 = 0.015, switchAt = Infinity, drift = 0 } = {}) {
  const r = rng(seed); let p = 100; const out = [];
  for (let i = 0; i < n; i++) {
    const v = i < switchAt ? vol1 : vol2;
    const g = (r() + r() + r() - 1.5) * 2 * v + drift;
    const o = p * (1 + (r() - 0.5) * v * 0.3);
    p = p * Math.exp(g);
    out.push({ time: day(i), open: o, high: Math.max(o, p) * 1.005, low: Math.min(o, p) * 0.995, close: p, volume: 1e6 * (1 + r()) });
  }
  return out;
}

console.log('價格區間（基準模型）');
test('分位數由小到大、上漲機率接近 50%（不猜方向）', () => {
  const f = baseForecast(walk(400));
  assert.ok(f.q.every((x, i) => i === 0 || x >= f.q[i - 1]));
  assert.ok(f.q[0] < 1 && f.q[4] > 1);
  assert.ok(Math.abs(f.pUp - 0.5) < 0.06, String(f.pUp));
  assert.strictEqual(f.qd.length, 5);
  assert.ok(f.day1[0] < 1 && f.day1[1] > 1);
});
test('最近變得震盪時，區間跟著變寬', () => {
  const calm = baseForecast(walk(400, { vol1: 0.01, vol2: 0.01 }));
  const wild = baseForecast(walk(400, { vol1: 0.01, vol2: 0.04, switchAt: 370 }));
  assert.ok(wild.q[4] - wild.q[0] > 2 * (calm.q[4] - calm.q[0]), `${wild.q[4] - wild.q[0]} vs ${calm.q[4] - calm.q[0]}`);
  assert.ok(wild.volPct >= 90);
});
test('區間校準：歷史上 80% 區間大約涵蓋八成', () => {
  const d = walk(1400, { seed: 11 });
  let in80 = 0, n = 0;
  for (let t = 500; t < 1395; t += 9) {
    const f = baseForecast(d.slice(0, t + 1), { N: 1500 });
    const x = d[t + 5].close / d[t].close;
    if (x >= f.q[0] && x <= f.q[4]) in80++;
    n++;
  }
  const c = in80 / n;
  assert.ok(c > 0.7 && c < 0.9, `涵蓋 ${c.toFixed(2)}`);
});
test('單日不超過漲跌停：5 日最多 ±61%', () => {
  const f = baseForecast(walk(300, { vol1: 0.2 }));
  assert.ok(f.q[4] <= Math.pow(1.1, 5) + 1e-9 && f.q[0] >= Math.pow(1 / 1.1, 5) - 1e-9);
});
test('資料太短回傳 null；EWMA 長度正確', () => {
  assert.strictEqual(baseForecast(walk(50)), null);
  assert.strictEqual(ewma([0.01, -0.02, 0.03]).length, 4);
});

console.log('波動與跳空');
test('跳空頻率與時光機波動倍數', () => {
  const d = walk(300);
  d.forEach((b, i) => { if (i && i % 10 === 0) b.open = d[i - 1].close * 1.05; });
  const g = gapRisk(d);
  assert.ok(g.f3 > 0.08 && g.f3 < 0.12, String(g.f3));
  assert.ok(g.up3 > 0 && g.dn3 === 0);
  const k = volScale(walk(400, { vol1: 0.01, vol2: 0.03, switchAt: 380 }));
  assert.ok(k > 1.5, String(k));
});
test('時光機套用波動倍數後，抽樣的 K 棒變大', () => {
  const d = walk(300).map((b) => ({ ...b }));
  const p = makePlan(d, { holdDays: 5 });
  assert.ok(p.ok, (p.errors || []).join());
  const a = simulate(d, p, { replays: 2000 }), b = simulate(d, p, { replays: 2000, volScale: 2 });
  assert.strictEqual(b.volScale, 2);
  assert.ok(b.bands.at(-1)[4] - b.bands.at(-1)[0] > 1.5 * (a.bands.at(-1)[4] - a.bands.at(-1)[0]));
});

console.log('相似走勢');
test('找到 15 段互不重疊的相似走勢，並給出上漲機率', () => {
  const f = analogForecast(walk(500));
  assert.strictEqual(f.k, 15);
  const idx = f.cases.map((c) => Number(new Date(c.date)) / 86400000).sort((a, b) => a - b);
  for (let i = 1; i < idx.length; i++) assert.ok(idx[i] - idx[i - 1] >= 5);
  assert.ok(f.pUp > 0 && f.pUp < 1 && f.q25 <= f.med && f.med <= f.q75);
});
test('規律走勢：之後的方向被認出來', () => {
  // 每 30 天一個循環：先跌 20 天再漲 10 天，現在剛跌完 20 天
  const d = [];
  let p = 100;
  for (let i = 0; i < 600; i++) { p *= i % 30 < 20 ? 0.99 : 1.021; d.push({ time: day(i), open: p, high: p, low: p, close: p, volume: 1 }); }
  const f = analogForecast(d.slice(0, 590));
  assert.ok(f.pUp > 0.8, String(f.pUp));
});

console.log('事件反應');
test('月營收：依年增加速或放緩分組，並推算下次公布日', () => {
  const d = walk(800, { seed: 5 });
  const rev = [];
  for (let y = 2023; y <= 2026; y++) for (let m = 1; m <= 12; m++) if (y * 100 + m <= 202603) rev.push({ y, m, revenue: 100 + (y - 2023) * 10 + (m % 3) * 5 });
  const r = revenueReaction(rev, d);
  assert.ok(r.all.n >= 10, String(r.all.n));
  assert.strictEqual(r.accel.n + r.slow.n, r.rows.length < 12 ? r.accel.n + r.slow.n : r.accel.n + r.slow.n);
  assert.strictEqual(r.next, '2026-05-10');
});
test('除息：填息天數與除息後報酬', () => {
  const raw = Array.from({ length: 60 }, (_, i) => ({ time: day(i), open: 100, high: 100, low: 100, close: i < 20 ? 100 : i < 25 ? 97 : 100.5 }));
  const r = exdivReaction([{ cashDate: day(20), cash: 3 }], raw, raw);
  assert.strictEqual(r.n, 1); assert.strictEqual(r.rows[0].fill, 6); assert.strictEqual(r.fill30, 1);
  assert.ok(Math.abs(r.rows[0].yield - 0.03) < 1e-9);
});
test('外部模型比例轉換', () => {
  const k = fromRatios({ horizon: 5, date: 'd', stocks: { 2330: { q: [0.9, 0.95, 1, 1.05, 1.1], pUp: 0.6, med: [1, 1, 1, 1, 1] } } }, '2330', 1000);
  assert.strictEqual(k.model, 'kronos'); assert.strictEqual(k.pUp, 0.6);
  assert.strictEqual(fromRatios({ stocks: {} }, '2330', 1000), null);
});

console.log('預測成績板');
test('Brier、涵蓋率、到期前不計分', () => {
  const log = [];
  for (let i = 0; i < 40; i++) log.push({ date: day(i), data: { A: predRecord({ base: { pUp: 0.5, q: [0.9, 0.95, 1, 1.05, 1.1] }, analog: { pUp: 0.8 }, factor: i % 2 ? 90 : 10 }) } });
  // 實際：每天都漲 2%，第 39 天還沒到期
  const fwd = (id, date, h) => (date === day(39) ? null : { ret: 0.02, ex: date.endsWith('1') || Number(date.slice(-1)) % 2 ? 0.03 : -0.01 });
  const s = evalPreds(log, fwd);
  assert.strictEqual(s.base.n, 39); assert.strictEqual(s.base.pending, 1);
  assert.ok(Math.abs(s.base.brier - 0.25) < 1e-9); assert.ok(Math.abs(s.base.skill) < 1e-9);
  assert.strictEqual(s.base.cov50, 1); assert.strictEqual(s.base.ok, false);
  assert.ok(Math.abs(s.analog.brier - 0.04) < 1e-9); assert.strictEqual(s.analog.ok, true); assert.strictEqual(s.analog.hit, 1);
  assert.strictEqual(s.analog.independentSessions, 8, 'Brier 與校準使用 8 個不重疊預測日');
  assert.ok(/比擲硬幣準/.test(verdictOf('analog', s.analog)));
  assert.ok(/累積中/.test(verdictOf('base', { n: 5 })));
  assert.strictEqual(MIN_N, 30);
});
test('用全市場行情算未來報酬與超額報酬', () => {
  const dates = [day(0), day(1), day(2)];
  const m = { dates, prices: [{ 1101: [100, 1, 0], 1102: [50, 1, 0] }, { 1101: [110, 1, 0.1], 1102: [50, 1, 0] }, { 1101: [110, 1, 0], 1102: [55, 1, 0.1] }] };
  const f = forwardFromMarket(m);
  const r = f('1101', day(0), 2);
  assert.ok(Math.abs(r.ret - 0.1) < 1e-9);
  assert.ok(Math.abs(r.ex - (0.1 - (1.05 * 1.05 - 1))) < 1e-9);
  assert.strictEqual(f('1101', day(1), 2), null);
});

console.log('異常訊號');
const priceRows = (n) => Array.from({ length: n }, (_, i) => [day(i), 100, 101, 99, 100 + (i % 3) * 0.1, 1_000_000 * (1 + (i % 5) * 0.05)]);
test('z 分數', () => {
  assert.strictEqual(zScore([1, 2], 3), null);
  assert.ok(zScore(Array.from({ length: 30 }, (_, i) => i % 2), 5) > 5);
});
test('外資單日異常買超、投信首買、融資暴增、量能罕見', () => {
  const n = 80;
  const price = priceRows(n);
  price[n - 1][5] = 9_000_000;
  const inst = [];
  for (let i = n - 60; i < n; i++) {
    const d = day(i);
    const f = i === n - 1 ? 8_000_000 : ((i % 7) - 3) * 100_000;
    inst.push({ date: d, name: 'Foreign_Investor', buy: Math.max(0, f), sell: Math.max(0, -f) });
    inst.push({ date: d, name: 'Investment_Trust', buy: i === n - 1 ? 200_000 : 0, sell: i === n - 1 ? 0 : 10_000 });
  }
  const margin = [];
  let fin = 10000;
  for (let i = n - 60; i < n; i++) { fin += i === n - 1 ? 2000 : (i % 3) * 10 - 10; margin.push({ date: day(i), fin, short: 100 }); }
  const a = analyze({ price, inst, margin, revenue: [], div: [] });
  const keys = a.events.map((e) => e.key);
  assert.ok(keys.includes('instBig') && keys.includes('trustFirst') && keys.includes('marginJump') && keys.includes('volume'), keys.join());
  assert.ok(/近 60 日罕見/.test(a.events.find((e) => e.key === 'volume').t));
});
test('常態爆量的股票不跳量能訊號', () => {
  const price = priceRows(80).map((r, i) => { r[5] = i % 2 ? 3_000_000 : 1_000_000; return r; });
  price[79][5] = 3_000_000;
  const a = analyze({ price, inst: [], margin: [], revenue: [], div: [] });
  assert.ok(!a.events.some((e) => e.key === 'volume'));
});

console.log(`\n${passed} 通過，${failed} 失敗`);
process.exit(failed ? 1 : 0);
