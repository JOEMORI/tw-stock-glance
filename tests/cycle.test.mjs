import test from 'node:test'; import assert from 'node:assert/strict';
import { groupOps, stateOf, moves, strength, flowShare, flowOf, turns, multi, monthBack, PAST, STATES } from '../lib/cycle.js'; import { heatHTML, flowSVG, flowTable, turnHTML, multiHTML, cyclePast } from '../lib/cycle-ui.js';
const R = (f) => { const o = {}; for (let i = 0; i < 9; i++) { const ym = monthBack('2026-11', i); o['rev:' + ym] = Object.fromEntries(Object.entries(f).map(([id, g]) => [id, [100 * g(i), 0, 100]])); } return o; };
const FQ = (g) => { const o = {}; for (let y = 2025; y <= 2026; y++) for (let q = 1; q <= 3; q++) o[`fq:${y}Q${q}`] = Object.fromEntries(Object.entries(g).map(([id, m]) => [id, [1000 * q, 10 * m[y - 2025] * q, 0, 0]])); return o; };
test('月份往回算會跨年', () => { assert.equal(monthBack('2026-01', 1), '2025-12'); assert.equal(monthBack('2026-11', 23), '2024-12'); });
test('產業合計：先加總再算年增，缺月份的公司不算；毛利率用同一批公司比', () => {
  const o = groupOps(['1', '2', '3'], { rev: { ...R({ 1: (i) => (i < 3 ? 1.5 : 1.2), 2: () => 1.1 }) }, fq: FQ({ 1: [20, 30], 2: [20, 22] }), ym: '2026-11' });
  assert.equal(o.n, 2); assert.equal(Math.round(o.now), 30); assert.equal(Math.round(o.was), 15); assert.equal(o.up, 100); assert.equal(o.ql, '2026Q3'); assert.equal(Math.round(o.gm), 26); assert.equal(Math.round(o.dgm), 6); assert.equal(o.mon.length, 6); assert.equal(stateOf(o), null); // 三家只有兩家可比，數字照列，不下結論
});
test('五種狀態的分界', () => {
  const s = (now, was, up = 60, dgm = 0) => stateOf({ now, was, up, dgm, n: 5 });
  assert.equal(s(20, 15), 'grow'); assert.equal(s(20, 15, 40), 'up'); assert.equal(s(20, 25, 60, -2), 'mix'); assert.equal(s(8, 2), 'up'); assert.equal(s(3, -4), 'turn'); assert.equal(s(-2, -12), 'turn'); assert.equal(s(-10, -8), 'weak'); assert.equal(s(5, 9, 60, null), 'mix'); assert.equal(stateOf({ now: 1, was: 1, n: 1 }), null); assert.equal(stateOf({ now: null, was: 1, n: 3 }), null);
});
const days = 60, ids = Array.from({ length: 40 }, (_, i) => String(1101 + i)), mk = { dates: Array.from({ length: days }, (_, i) => `d${i}`), prices: Array.from({ length: days }, (_, t) => Object.fromEntries(ids.map((id, i) => [id, [100, i < 4 && t >= 40 ? 3000 : 1000, i < 4 && t >= 40 ? 0.01 : 0]]))) };
test('資金輪動：成交比重與漲幅都增加的分到右上；天數不夠不畫', () => {
  const g = [{ name: '強', ids: ids.slice(0, 4) }, { name: '弱', ids: ids.slice(4, 8) }], r = flowShare(mk, g); assert.equal(flowOf(r[0]), 'in'); assert.equal(flowOf(r[1]), 'out'); assert.ok(r[0].chg > 100); assert.ok(strength(g[0].ids, moves(mk, 20)).ex > 15);
  assert.deepEqual(flowShare({ dates: [], prices: mk.prices.slice(0, 30) }, g), []); const h = flowSVG(r, { mine: new Set(['強']) }) + flowTable(r); assert.doesNotMatch(h, /NaN|undefined/); assert.match(h, /circle class="in mine"/); assert.match(flowSVG([]), /45 天/);
});
test('轉折：說得出原因；三個月前沒有資料就不判斷', () => {
  const now = { now: 5, was: -3, up: 60, dgm: 1, n: 5, k: 10 }, old = { now: -3, was: -8, up: 40, dgm: -1, n: 5, k: 9 }, t = turns(now, old, { inst: { pct: 2 }, instOld: { pct: -1 }, st: { ex: 5 }, stOld: { ex: -5 } });
  assert.deepEqual(t.good, ['營收由減少轉為增加', '毛利率由退步轉為進步', '法人由賣轉買', '股價由弱轉強']); assert.equal(turns(now, null, {}).changed, false);
});
test('多重訊號：三項都要有資料才算，成交太少不列', () => {
  const mv = moves(mk, 20), rev = R({ 1101: (i) => (i < 3 ? 1.5 : 1.2), 1102: () => 1.1 }), l = multi(['1101', '1102', '1105'], { rev, fq: FQ({ 1101: [20, 30], 1102: [20, 10] }), ym: '2026-11', mv, cums: [{ 1101: { amt: 6e8 } }, { 1101: { amt: 1e6 } }], rs: { 1101: { rs: 90 }, 1102: { rs: 90 } }, ma: () => true });
  assert.ok(l[0].F && l[0].C && l[0].T); assert.equal(l[1].F, false); assert.equal(l[2].F, null); assert.equal(l[2].T, null); assert.deepEqual(multi(['1'], { mv }), []); assert.doesNotMatch(multiHTML(l, { nameOf: (x) => x, mine: new Set(['1102']), date: '2026-12-24' }), /NaN|undefined/);
});
test('畫面：缺資料寫看不出來，不會出現 undefined；過去成績寫出來', () => {
  const o = groupOps([], { rev: {}, fq: {}, ym: '2026-11' }), x = { name: '甲', ids: ['1'], o, s: null, st: null, inst: null, turn: turns(o, null, {}) }; const h = heatHTML([x], { open: '甲', nameOf: (y) => y }) + turnHTML([x]) + cyclePast(); assert.doesNotMatch(h, /undefined|NaN|null/); assert.match(h, /看不出來/); assert.match(h, /不是買點/); for (const k of Object.keys(STATES)) assert.equal(PAST[k].length, 2);
});
