import test from 'node:test';
import assert from 'node:assert/strict';
import { marketVols, dropRisk, COEF } from '../lib/risk.js';
import { conditionScores, rankPct } from '../lib/condition.js';
import { kronosLine } from '../lib/predict.js';
const wave = (n, a) => { let c = 100; return Array.from({ length: n }, (_, i) => { c *= Math.exp(i % 2 ? a : -a); return { time: new Date(Date.UTC(2026, 0, 1) + i * 864e5).toISOString().slice(0, 10), close: c }; }); };
const market = { dates: Array.from({ length: 60 }, (_, i) => String(i)), prices: Array.from({ length: 60 }, (_, t) => Object.fromEntries(Array.from({ length: 400 }, (_, i) => [String(1000 + i), [100, 1000, (t % 2 ? 1 : -1) * (0.005 + i / 20000)]]))) };
test('跌幅風險：波動越大，估的跌幅與機率越大；停損越近越容易碰到', () => {
  const mv = marketVols(market); assert.equal(mv.list.length, 400);
  const lo = dropRisk(wave(130, 0.01), mv, { stop: 60 }), hi = dropRisk(wave(130, 0.03), mv, { stop: 60 });
  assert.ok(hi.half > lo.half && hi.bad > lo.bad && hi.p10 > lo.p10 && hi.rank > lo.rank); assert.ok(lo.half < lo.bad);
  assert.ok(dropRisk(wave(130, 0.02), mv, { stop: hi.close * 0.98 }).pStop > dropRisk(wave(130, 0.02), mv, { stop: hi.close * 0.8 }).pStop);
  assert.equal(dropRisk(wave(100, 0.02), mv), null); assert.equal(dropRisk(wave(130, 0.02), null), null);
  assert.ok(COEF.q.every((x, i) => !i || x >= COEF.q[i - 1]) && COEF.q.length === COEF.p.length);
});
test('體質分：四項都有資料才排名，變差的排後面', () => {
  const ids = Array.from({ length: 1200 }, (_, i) => String(1000 + i)), rev = {}, fq = {};
  for (const m of ['2026-08', '2026-09', '2026-10', '2026-11']) rev['rev:' + m] = Object.fromEntries(ids.map((id, i) => [id, [100 + (i - 600) / 10, 0, 100, 0, 0]]));
  for (const y of [2025, 2026]) for (const s of [2, 3]) fq[`fq:${y}Q${s}`] = Object.fromEntries(ids.map((id, i) => [id, [100 * s, (30 + (y - 2025) * (i - 600) / 100) * s, (10 + (y - 2025) * (i - 600) / 100) * s, 1]]));
  fq['fq:2026Q3']['1005'] = [300, null, null, 1];
  const r = conditionScores(rev, fq);
  assert.equal(r.ym, '2026-11'); assert.equal(r.n, 1199); assert.equal(r.scores['1005'], undefined);
  assert.ok(r.scores['1000'].score < 10 && r.scores['2199'].score > 90); assert.equal(r.scores['2000'].q, '2026 Q3');
  assert.deepEqual(rankPct({ a: 1, b: 1, c: 5 }), { a: 0.5, b: 0.5, c: 1 });
});
test('Kronos：三個交易日內從預測當天畫起，超過就不畫', () => {
  const d = wave(10, 0.01), doc = (i) => ({ date: d[i].time, stocks: { 2330: { med: [1.01, 1.02, 1.03, 1.04, 1.05], pUp: 0.7 } } });
  assert.equal(kronosLine(doc(9), '2330', d).ago, 0); const k = kronosLine(doc(7), '2330', d);
  assert.equal(k.ago, 2); assert.equal(k.c0, d[7].close); assert.equal(k.pts[1].time, d[9].time); assert.equal(k.pts[2].time, null);
  assert.ok(kronosLine(doc(6), '2330', d)); assert.equal(kronosLine(doc(5), '2330', d), null); assert.equal(kronosLine(doc(9), '9999', d), null);
});
