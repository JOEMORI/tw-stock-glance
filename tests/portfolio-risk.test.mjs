import test from 'node:test';
import assert from 'node:assert/strict';
import { portfolioRisk, betaOf, dailyReturns } from '../lib/portfolio-risk.js';
let seed = 3; const u = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return (seed + 0.5) / 4294967296; };
const g = () => Math.sqrt(-2 * Math.log(u())) * Math.cos(6.283185 * u());
const N = 200, day = (i) => new Date(Date.UTC(2026, 0, 1) + i * 864e5).toISOString().slice(0, 10);
const M = Array.from({ length: N }, () => g() * 0.01);
const series = (rs) => { let c = 100; return rs.map((r, i) => ({ time: day(i), close: (c *= 1 + r) })); };
const mkt = series(M);
const stock = (beta, noise = 0.004) => series(M.map((r) => beta * r + g() * noise));
const P = (id, marketValue, sector, sub, beta) => ({ id, name: id, marketValue, sector, sub, bars: stock(beta) });

test('連動程度估得回來', () => { const b = betaOf(dailyReturns(stock(1.5)), dailyReturns(mkt)); assert.ok(Math.abs(b - 1.5) < 0.2, String(b)); });
test('壓力測試：依各檔連動與實際產業占比，不同組合結果不同（4.0 都是 −15%）', () => {
  const same = portfolioRisk([P('1', 1e6, '半導體', 'IC設計', 1.5), P('2', 1e6, '半導體', '晶圓代工', 1.5)], { marketBars: mkt });
  const mix = portfolioRisk([P('1', 1e6, '半導體', 'IC設計', 1.5), P('3', 1e6, '航運', '海運', 0.5)], { marketBars: mkt });
  assert.ok(Math.abs(same.stress.sectorPct + 10) < 1e-9); assert.ok(Math.abs(mix.stress.sectorPct + 5) < 1e-9);
  assert.ok(Math.abs(same.stress.marketPct + 7.5) < 1); assert.ok(Math.abs(mix.stress.marketPct + 5) < 1);
  assert.ok(Math.abs(mix.stress.rows.reduce((s, x) => s + x.amount, 0) - mix.totalValue * mix.stress.marketPct / 100) < 1e-6);
});
test('產業先合計再拆細分類', () => {
  const r = portfolioRisk([P('1', 3e6, '半導體', 'IC設計', 1), P('2', 2e6, '半導體', '晶圓代工', 1), P('3', 1e6, '航運', '海運', 1)], { marketBars: mkt });
  assert.equal(r.sectors[0].name, '半導體'); assert.ok(Math.abs(r.sectors[0].weight - 83.333) < 0.01); assert.equal(r.sectors[0].parts.length, 2);
  assert.ok(r.warnings.some((w) => w.includes('半導體 合計占 83%')));
});
test('同一檔分兩筆先合併；風險值不會是負的', () => {
  const b = stock(1); const r = portfolioRisk([{ id: '1', marketValue: 100, sector: 'a', bars: b }, { id: '1', marketValue: 300, sector: 'a', bars: b }], { marketBars: mkt });
  assert.equal(r.count, 1); assert.equal(r.correlation.length, 0); assert.ok(r.var95 >= 0 && r.es95 >= r.var95 && r.maxDrawdown >= 0);
});
test('歷史不足不估、沒有市場資料時連動以 1 計並標明、空持股', () => {
  const r = portfolioRisk([{ id: '1', marketValue: 100, sector: 'a', bars: stock(1).slice(0, 10) }]);
  assert.equal(r.var95, null); assert.deepEqual(r.stress.assumed, ['1']); assert.equal(r.stress.marketPct, -5);
  assert.equal(portfolioRisk([]).status, 'empty');
});
