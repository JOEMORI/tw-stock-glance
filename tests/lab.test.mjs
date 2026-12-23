// 選股台與勝算：快照、報酬、成本、判定，以及隨插件附的七年資料檔
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { rebalanceDays, knownQuarter, knownAt, snapshot, holdReturns, etfReturns, extend, pick, cleanSpec, specKey, specText, runLab, needT, verdict, openMonth, oddsCell, oddsOf, cellText, warnCount, WARN, PRESETS, COLS, SEG } from '../lib/lab.js';
import { totalReturn, etfChange, stockChange } from '../lib/lab-data.js';

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} ≠ ${b}`);
const weekdays = (from, n) => { const out = [], d = new Date(from + 'T00:00:00Z'); while (out.length < n) { if (d.getUTCDay() % 6) out.push(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() + 1); } return out; };
// 假的全市場：每檔每天固定漲跌
function market(from, n, rates, vol = 5000) {
  const dates = weekdays(from, n), px = Object.fromEntries(Object.keys(rates).map((k) => [k, 100]));
  return { dates, prices: dates.map((_, t) => Object.fromEntries(Object.entries(rates).map(([id, r]) => { if (t) px[id] *= 1 + r; return [id, [px[id], vol, t ? r : 0]]; }))) };
}

test('換股日：每月 13 日起第一個交易日；資料從月中才開始的那個月不算', () => {
  const d = weekdays('2026-01-20', 90), i = rebalanceDays(d);
  assert.deepEqual(i.map((x) => d[x]), ['2026-02-13', '2026-03-13', '2026-04-13', '2026-05-13']);
});
test('只用當天已經公布的營收與財報', () => {
  assert.deepEqual(['2026-05-15', '2026-05-16', '2026-08-15', '2026-11-15', '2027-03-31', '2027-04-01'].map(knownQuarter), ['fq:2025Q4', 'fq:2026Q1', 'fq:2026Q2', 'fq:2026Q3', 'fq:2026Q3', 'fq:2026Q4']);
  const rev = Object.fromEntries(['2026-08', '2026-09', '2026-10', '2026-11'].map((m) => ['rev:' + m, {}])), k = knownAt('2026-12-10', rev, { 'fq:2026Q3': {}, 'fq:2026Q4': {} });
  assert.equal(k.ym, '2026-10'); assert.ok(!k.rev['rev:2026-11']); assert.deepEqual(Object.keys(k.fq), ['fq:2026Q3']);
  assert.equal(knownAt('2026-12-14', rev, {}).ym, '2026-11'); assert.equal(knownAt('2027-01-13', rev, {}).ym, '2026-12');
});
test('快照：成交太少、股價太低、剛掛牌的不列入；營收衰退與新低標成警訊', () => {
  const rates = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [String(1101 + i), (i - 20) / 5000])), m = market('2026-01-05', 130, rates);
  for (const p of m.prices) { p[1105][1] = 1; p[1106][0] = 5; }
  for (let t = 0; t < 60; t++) delete m.prices[t][1107];
  const mk = (v) => Object.fromEntries(Object.keys(rates).map((id) => [id, [v, 0, 100]])), rev = { 'rev:2026-06': mk(90), 'rev:2026-05': mk(95), 'rev:2026-04': mk(130) };
  rev['rev:2026-06'][1140] = [150, 0, 100]; rev['rev:2026-05'][1140] = [140, 0, 100];
  const s = snapshot(m, 129, { ym: '2026-06', rev, per: { 1140: [12.3, 5.1, 1.5] } });
  assert.ok(!s.id.includes(1105) && !s.id.includes(1106) && !s.id.includes(1107)); assert.ok(COLS.every((c) => s[c].length === s.id.length));
  const a = s.id.indexOf(1140), z = s.id.indexOf(1101);
  assert.ok(s.rs[a] > 95 && s.rs[z] < 5); assert.equal(s.y3[a], 30); assert.equal(s.y2[z], -5); assert.deepEqual([s.pe[a], s.yl[a], s.pb[a]], [123, 51, 150]);
  assert.equal(s.w[a], 0); assert.equal(s.w[z] & WARN.rev, WARN.rev); assert.equal(s.w[z] & WARN.low, WARN.low); assert.equal(warnCount(s.w[z]), 2);
  const fin = snapshot(m, 129, { ym: '2026-06', rev, isFin: () => true }); assert.equal(fin.w[z] & WARN.rev, 0); // 金融股的月營收不看
  assert.deepEqual(pick(s, { rs: 'b10' }).map((i) => s.id[i]).slice(0, 3), [1101, 1102, 1103]); assert.equal(pick(s, { top: '10' }).length, 10); assert.deepEqual(pick(s, cleanSpec({ rs: 't10', warn: '0' })).map((i) => s.id[i]), [1140]);
});
test('持有報酬與 0050 都用千分之幾，月中分四段', () => {
  const m = market('2026-01-05', 30, { 1101: 0.01, 1102: -0.005 }), g = holdReturns(m, [1101, 1102], 5, 25);
  assert.equal(g.length, SEG); near(g.reduce((x, r) => x * (1 + r[0] / 1000), 1), 1.01 ** 20, 0.002); near(g.reduce((x, r) => x * (1 + r[1] / 1000), 1), 0.995 ** 20, 0.002);
  const etf = m.dates.map((d, i) => [d, 100 * 1.002 ** i]); near(etfReturns(etf, m.dates, 5, 25).reduce((x, r) => x * (1 + r / 1000), 1), 1.002 ** 20, 5e-4);
});
test('接上新的月份：上個月結算、這個月開始；漲停買不到的記下來', () => {
  const m = market('2026-01-05', 140, { 1101: 0.004, 1102: -0.002 }), etf = m.dates.map((d) => [d, 100]);
  const i = rebalanceDays(m.dates).at(-1) + 1; m.prices[i][1102][2] = 0.1;
  const out = extend([], m, etf, (k) => ({ d: m.dates[k], id: [1101, 1102], rs: [90, 10], w: [0, 0], y3: [30, -5], y2: [40, -1] }));
  assert.ok(out.length >= 5); assert.ok(out.slice(0, -1).every((x) => x.g && x.b && x.x)); assert.ok(!out.at(-1).g); assert.deepEqual(out.at(-1).lu, [1]);
  assert.equal(extend(out, m, etf, () => assert.fail('已經有的月份不重算')).length, out.length);
  const now = openMonth(out, m, etf, { rs: 't10' }); assert.deepEqual(now.ids, ['1101']); assert.ok(now.p > 0 && now.e50 === 0);
  assert.equal(openMonth(out, m, etf.slice(0, -1), { rs: 't10' }).e50, null); // 0050 還沒有最新一天：不顯示，不拿前一天比
  const cut = out.at(-2).x, hole = extend([], m, etf.filter((r) => r[0] !== cut), (k) => ({ d: m.dates[k], id: [1101, 1102], rs: [90, 10], w: [0, 0] }));
  assert.equal(hole.length, out.length - 1); assert.ok(!hole.at(-1).g, '結算那天缺 0050，先不結，等補到再算');
});
// 每個月 A 漲 a‰、B 漲 b‰、0050 漲 c‰
const months = (n, a, b, c) => Array.from({ length: n }, (_, k) => { const y = 2020 + Math.floor(k / 12), mo = String((k % 12) + 1).padStart(2, '0'), d = `${y}-${mo}-13`; const g = (r) => Array.from({ length: SEG }, (_, s) => (s ? 0 : r + (k % 2 ? 1 : -1))); return { d, e: d, x: d, id: [1101, 1102], rs: [95, 5], w: [0, 0], g: g(0).map((x, s) => (s ? [0, 0] : [a + x, b + x])), b: g(c) }; });
test('成績：扣成本、和 0050 與全部平均比、換股比例', () => {
  const M = months(36, 30, -20, 10), r = runLab(M, { rs: 't10' }), free = runLab(M, { rs: 't10' }, { cost: 0 });
  assert.equal(r.n, 36); near(free.list.ann, 1.03 ** 12 - 1, 0.01); assert.ok(r.list.ann < free.list.ann && r.list.ann > free.list.ann - 0.02); // 只在第一個月買進一次
  near(r.vs0050.m, 0.02, 0.001); near(r.vsAvg.m, 0.025, 0.002); assert.equal(r.vs0050.win, 36); assert.ok(r.turn < 0.05); assert.equal(r.years.length, 3);
  assert.equal(verdict(r)[0].k, 'good'); assert.equal(verdict(runLab(M, { rs: 'b10' }))[1].k, 'bad'); assert.equal(runLab(M.slice(0, 5), {}), null);
  const none = runLab(M, { rs: 't10', warn: '2' }); assert.equal(none.empty, 36); near(none.list.ann, 0); // 沒有符合的就放現金
});
test('試的條件愈多，門檻愈高；看不懂的條件不採用', () => {
  assert.ok(needT(1) > 1.9 && needT(1) < 2.05); assert.ok(needT(60) > needT(30) && needT(30) > 3);
  assert.equal(specKey({ rs: 't30', x: '1', rev: '亂寫' }), 'rs=t30'); assert.equal(specText({}), '全部股票'); assert.match(specText(PRESETS[0].spec), /營收連 3 個月年增逾 20%/);
});
test('勝算：分格、樣本少的往平均靠', () => {
  assert.deepEqual(oddsCell({ rs: 5, y3: -3, y2: -1, vo: 80 }), [0, 0, 2]); assert.deepEqual(oddsCell({ rs: 5, y3: -3, y2: -1, vo: 80, fin: true }), [0, 1, 2]); assert.deepEqual(oddsCell({ rs: 90, y3: 21, y2: 50, vo: 10 }), [4, 2, 0]); assert.equal(oddsCell({ rs: null, vo: 3 }), null);
  const t = { all: { n: 1000, up: 0.3, dn: 0.2, half: 0.5 }, cells: { '002': [50, 25, 25, 25] } }, o = oddsOf(t, [0, 0, 2]); near(o.up, 0.4); near(o.dn, 0.35); assert.equal(oddsOf(t, [1, 1, 1]), null); assert.match(cellText([0, 0, 2]), /最弱的 10%.*比去年少.*波動大/);
});
test('0050 含息還原與區間報酬', () => {
  const rows = [['2026-01-05', 0, 0, 0, 100], ['2026-01-06', 0, 0, 0, 98], ['2026-01-07', 0, 0, 0, 98]], t = totalReturn(rows, [{ date: '2026-01-06', cash: 2 }]);
  near(t[0][1], 98); near(etfChange(t, '2026-01-05', '2026-01-07'), 0); near(etfChange([['2026-01-05', 100], ['2026-01-07', 90]], '2026-01-05', '2026-01-07'), -10);
  assert.equal(etfChange(t, '2026-01-05', '2026-01-08'), null); assert.equal(etfChange(t, '2026-01-02', '2026-01-07'), null); assert.equal(etfChange([], undefined, undefined), null); // 缺那一天就不算，不拿前一天代替
  near(stockChange(market('2026-01-05', 61, { 1101: 0.01 }), '1101', 60), (1.01 ** 60 - 1) * 100, 1e-6); assert.equal(stockChange(null, '1101', 60), null);
});
test('附在插件裡的七年資料：欄位完整，畫面上寫的結論和資料一致', () => {
  const b = JSON.parse(zlib.gunzipSync(fs.readFileSync(new URL('../data/lab.json.gz', import.meta.url)))), M = b.months, r = (k) => runLab(M, PRESETS.find((p) => p.k === k).spec);
  assert.ok(M.length >= 90); assert.ok(M.every((m) => COLS.every((c) => m[c].length === m.id.length))); assert.ok(M.slice(0, -1).every((m) => m.g.length === SEG && m.g.every((x) => x.length === m.id.length) && m.b.length === SEG));
  const p = r('plan'), z = r('avoid'); assert.ok(p.list.ann > p.etf.ann && p.etf.ann > p.avg.ann); assert.ok(p.vsAvg.t > needT(30)); assert.ok(z.list.ann < 0 && z.vsAvg.t < -needT(30)); assert.equal(verdict(p)[0].k, 'mid', '佈局清單沒有比 0050 穩定地好，不能寫成一定會贏');
  assert.equal(verdict(r('rev'))[0].t, '和 0050 差不多。'); assert.equal(verdict(r('cheap'))[0].t, '輸給 0050。'); assert.match(verdict(z)[1].t, /適合拿來避開/);
  const o = JSON.parse(fs.readFileSync(new URL('../data/odds.json', import.meta.url), 'utf8')); assert.equal(Object.keys(o.cells).length, 45); assert.ok(o.all.up > 0.2 && o.all.up < 0.4);
});
