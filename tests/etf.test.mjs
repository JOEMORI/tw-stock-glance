import test from 'node:test'; import assert from 'node:assert/strict';
import { parseAll, kindOf, parseYuanta, parseFubon, parseInfo, checkHoldings, diffHoldings } from '../lib/etf-parse.js';
import { row, search, overlap, merge, premium, sizeChange, byYear, groupBy } from '../lib/etf.js';
import { fee, sizePosition, tickSize, roundTick, DEFAULT_COSTS } from '../lib/twrules.js';
import { planCosts } from '../lib/plan-ui.js';

const H = (w, o = {}) => ({ d: '2026-12-24', s: '甲投信', url: '', full: true, units: 1e9, w, ...o });
test('元大的頁面：只讀內嵌資料的字面值，省略前面 0 的數字、變數、逸出字元都要對', () => {
  const html = `<div>交易日期：2026/12/24</div><script>window.__NUXT__=(function(a,b,c,d){return {x:1,StockWeights:[{code:b,ym:a,name:"台積電",weights:60.26,qty:100},{code:"2454",ym:a,name:"聯\\"發,科",weights:c,qty:50},{code:"6505",ym:a,name:d,weights:.1,qty:7}],FutureWeights:[]}}(null,"2330",.95,"台(塑)化,x"));</script>`;
  const o = parseYuanta(html, 'u'); assert.equal(o.d, '2026-12-24'); assert.deepEqual(o.w.map((x) => x.slice(0, 2)), [['2330', 60.26], ['2454', 0.95], ['6505', 0.1]]);
});
test('備援來源只有前 50 檔時要標出不完整；格式不對、總權重不合理、檔數掉一大半都不採用', () => {
  const tr = (n) => Array.from({ length: n }, (_, i) => `<tr><td>${2300 + i} 公司</td><td>${(90 / n).toFixed(2)}%</td><td>1,000,000</td></tr>`).join('');
  const o = parseInfo(`持股快照（2026-12-24）共 80 檔<table>${tr(50)}</table>`, 'u'); assert.equal(o.w.length, 50); assert.equal(o.full, false); assert.equal(o.n, 80);
  assert.throws(() => checkHoldings(H([['2330', 50, 1]])), /不合理/); assert.throws(() => checkHoldings({ ...H([]), d: null }), /改版/);
  const big = H(Array.from({ length: 50 }, (_, i) => [String(2300 + i), 1.9, 10])), small = H(Array.from({ length: 20 }, (_, i) => [String(2300 + i), 4.5, 10]), { d: '2026-12-25' });
  assert.throws(() => checkHoldings(small, big), /掉到/); assert.equal(checkHoldings({ ...big, d: '2026-12-20' }, big), null);
});
test('增減持：規模變大造成的同比例買進不算，換了來源不能比', () => {
  const a = H([['2330', 50, 1000], ['2317', 30, 500], ['2454', 20, 200]]), b = H([['2330', 50, 1100], ['2317', 25, 440], ['3711', 25, 300]], { d: '2026-12-25', units: 1.1e9 }), d = diffHoldings(a, b);
  assert.equal(d.u, 10); assert.deepEqual(d.add, []); assert.equal(d.cut[0][0], '2317'); assert.equal(d.cut[0][1], -20); assert.deepEqual(d.new.map((x) => x[0]), ['3711']); assert.deepEqual(d.out.map((x) => x[0]), ['2454']);
  assert.equal(diffHoldings(a, { ...b, s: '乙' }), null); assert.deepEqual(diffHoldings({ ...a, full: false }, b).new, []);
});
test('重疊率取較小的權重；合併時股票和 ETF 裡的同一家要加在一起，沒揭露的不推估', () => {
  const a = H([['2330', 60, 1], ['2317', 40, 1]]), b = H([['2330', 30, 1], ['2454', 50, 1]]); const o = overlap(a, b); assert.equal(o.pct, 30); assert.equal(o.same.length, 1); assert.deepEqual(o.onlyB.map((x) => x[0]), ['2454']);
  const m = merge([{ id: '2330', amt: 100 }, { id: '0050', amt: 100 }, { id: '0056', amt: 100 }, { id: '00646', amt: 100 }], { '0050': a, '0056': b }); assert.equal(m.total, 400); assert.equal(m.top1.id, '2330'); assert.equal(m.top1.amt, 190); assert.equal(m.top1.direct, 100);
  assert.equal(m.unk, 30); assert.deepEqual(m.unknown.map((x) => x.id), ['0056', '00646']); assert.equal(Math.round(m.rows.reduce((s, x) => s + x.pct, 0) + m.unk), 100); assert.deepEqual(groupBy(m.rows, () => '')[0].name, '未分類'); assert.equal(merge([], {}).total, 0);
});
test('折溢價異常：不滿 20 天不判斷，偏離太小不提醒', () => {
  const h = (n, last, wob = 0.05) => [...Array.from({ length: n }, (_, i) => [`d${String(i).padStart(3, '0')}`, 1, 100, 100 + (i % 2 ? wob : -wob)]), ['z', 1, 100, last]];
  assert.equal(premium(h(10, 105)).odd, null); assert.equal(premium(h(30, 102)).odd, 'hi'); assert.equal(premium(h(30, 97)).odd, 'lo'); assert.equal(premium(h(30, 100.2)).odd, null); assert.equal(premium([]), null);
  assert.equal(sizeChange([['a', 100, 10, 10], ['b', 110, 10, 10]], 1).pct.toFixed(0), '10'); assert.equal(sizeChange([['a', 100, 10, 10]], 5), null);
});
test('找 ETF：臺和台一樣、空白分開的字都要符合、可以找裡面有哪檔', () => {
  const l = [['0050', '元大台灣50', '元大', 'tw', 100, 10, 10, 0, '臺灣50指數', null], ['00919', '群益台灣精選高息', '群益', 'tw', 50, 10, 10, 0, '', null], ['00679B', '元大美債20年', '元大', 'bond', 500, 10, 10, 0, '', null]].map(row);
  assert.deepEqual(search(l, { q: '臺灣' }).map((x) => x.id), ['0050', '00919']); assert.deepEqual(search(l, { q: '元大 50' }).map((x) => x.id), ['0050']); assert.equal(search(l, { kind: 'bond' })[0].id, '00679B'); assert.deepEqual(search(l, { holds: '2330', w: { '0050': H([['2330', 60, 1]]) } }).map((x) => x.id), ['0050']); assert.equal(search(l, {})[0].id, '00679B');
});
test('實收股息依年、依月加總', () => { const y = byYear([{ id: 'a', date: '2026-07-01', cash: 100 }, { id: 'b', date: '2026-07-09', cash: 50 }, { id: 'a', date: '2025-01-01', cash: 7 }]); assert.equal(y[0].sum, 150); assert.equal(y[0].m[6], 150); assert.equal(y[1].y, '2025'); });
test('ETF 的升降單位與證交稅；買進金額要含手續費', () => {
  assert.equal(tickSize(26.1, '00919'), 0.01); assert.equal(tickSize(200, '006208'), 0.05); assert.equal(tickSize(200, '2330'), 0.5); assert.equal(roundTick(26.163, 'near', '00919'), 26.16); assert.equal(planCosts({ product: '00919', discount: 1, minFee: 20 }).taxRate, 0.001); assert.equal(planCosts({ product: '2330', discount: 1, minFee: 20 }).taxRate, DEFAULT_COSTS.taxRate);
  const p = sizePosition({ entry: 100, stop: 90, maxLoss: 1e6, capital: 100000, lotMode: 'lot', costs: DEFAULT_COSTS }); assert.equal(p.shares, 0); assert.match(p.reason, /手續費/); assert.ok(fee(100000, DEFAULT_COSTS) > 0);
});
test('種類：槓桿、債券、海外、台股', () => { assert.equal(kindOf('00631L', '元大台灣50正2', {}), 'lev'); assert.equal(kindOf('00679B', '元大美債20年', {}), 'bond'); assert.equal(typeof parseAll({}).length, 'number'); assert.equal(typeof parseFubon, 'function'); });
