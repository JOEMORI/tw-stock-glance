import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import zlib from 'node:zlib';
import { turnsOf, knownAt, baseIndex, changes, etfMoves, dayView, TURNS } from '../lib/turns.js'; import { monthBack, instCum, sum3, stateOf, multi } from '../lib/cycle.js';
import { creations, lastMove, fundsOf, search } from '../lib/etf.js'; import { compareHTML, reviewHTML } from '../lib/etf-ui.js'; import { parseReview, parseIp, parseLight } from '../lib/world-parse.js';
import { diffHTML, turnPickHTML } from '../lib/turns-ui.js'; import { trendTable } from '../lib/peers-ui.js'; import { CLEAN } from '../lib/remote-clean.js'; import { unzipText } from '../scripts/world-data.mjs';
import { installChrome } from '../scripts/chrome-shim.mjs'; import { applyBackup, makeBackup } from '../lib/backup.js';
const rev = (f, n = 24) => Object.fromEntries(Array.from({ length: n }, (_, i) => ['rev:' + monthBack('2026-11', i), { 2330: [f(i), 0, 100] }]));
test('營收轉折：連續回溫、轉正、加速', () => {
  assert.deepEqual(turnsOf('2330', { rev: rev((i) => 101 - 2 * i), fq: {}, ym: '2026-11' }).f, ['warm', 'plus']);
  assert.ok(turnsOf('2330', { rev: rev((i) => (i < 3 ? 140 : 110)), fq: {}, ym: '2026-11' }).f.includes('fast'));
  assert.deepEqual(turnsOf('2330', { rev: rev(() => 110), fq: {}, ym: '2026-11' }).f, []);
});
test('季報轉折用單季算，不拿累計比', () => {
  const r = turnsOf('2330', { rev: {}, ym: null, fq: { 'fq:2025Q2': { 2330: [150, 30, 20] }, 'fq:2025Q1': { 2330: [70, 14, 9] }, 'fq:2026Q1': { 2330: [100, 10, -5] }, 'fq:2026Q2': { 2330: [200, 30, 2] } } });
  assert.ok(r.f.includes('profit')); assert.ok(r.f.includes('split')); assert.equal(r.gm, 20);
});
test('營收是空的不當成 0；樣本不到一半不下結論', () => {
  const r = rev(() => 110); r['rev:2026-11'][2330][0] = null; assert.equal(sum3(r, '2330', '2026-11'), null);
  const o = { all: 6, now: 15, was: 12, up: 80, dgm: 2 }; assert.equal(stateOf({ ...o, n: 3 }), 'grow'); assert.equal(stateOf({ ...o, n: 2 }), null); assert.equal(stateOf({ ...o, n: 3, all: 7 }), null);
  assert.equal(multi(['2330'], { ym: '2026-09', rev: {}, fq: {}, mv: { by: { 2330: { amt: 1e9, r: 4 } } }, cums: [] })[0].C, null);
});
test('回推只用那天已經公布的數字', () => {
  const big = Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [1000 + i, [1, 1, 1]])), R = { 'rev:2026-11': big, 'rev:2026-10': big, 'rev:2026-09': big }, Q = { 'fq:2026Q3': {}, 'fq:2026Q2': {} };
  assert.equal(knownAt('2026-12-11', R, Q).ym, '2026-11'); assert.equal(knownAt('2026-12-09', R, Q).ym, '2026-10');
  assert.deepEqual(Object.keys(knownAt('2026-11-16', R, Q).fq), ['fq:2026Q3', 'fq:2026Q2']); assert.deepEqual(Object.keys(knownAt('2026-11-13', R, Q).fq), ['fq:2026Q2']); assert.deepEqual(Object.keys(knownAt('2026-02-10', { }, { 'fq:2025Q3': {}, 'fq:2025Q4': {} }).fq), ['fq:2025Q3']);
});
test('基準日：前一天、一週前、一個月前，遇到假日往前找', () => {
  const d = ['2026-11-30', '2026-12-01', '2026-12-22', '2026-12-24', '2026-12-28', '2026-12-31']; assert.equal(d[baseIndex(d, 'day')], '2026-12-28'); assert.equal(d[baseIndex(d, 'week')], '2026-12-24'); assert.equal(d[baseIndex(d, 'month')], '2026-12-01'); assert.equal(baseIndex(['2026-12-31'], 'week'), -1);
});
const D = Array.from({ length: 90 }, (_, i) => new Date(Date.UTC(2026, 8, 1 + i)).toISOString().slice(0, 10)), M = { dates: D, prices: D.map((_, i) => Object.fromEntries([2330, 2317, 2454, 1101, 1102].map((id, j) => [id, [100, 1000, j < 3 ? (i >= 70 ? 0.02 : -0.01) : 0]]))) };
const arc = D.map((date, i) => ({ date, ok: { twI: true, otcI: true }, i: i % 3 ? { 2330: [i >= 70 ? 200 : -200, 0, 0] } : {} }));
test('法人沒有交易的日子算 0，日期和行情對齊，天數不夠就不算', () => {
  assert.equal(instCum(arc, M)[0][2330].lots, arc.slice(-20).reduce((s, x) => s + (x.i[2330]?.[0] || 0), 0)); assert.equal(instCum(arc.slice(0, 74), M).length, 0);
  const late = instCum(arc.slice(0, -1), M)[0][2330].lots; assert.equal(late, arc.slice(-20, -1).reduce((s, x) => s + (x.i[2330]?.[0] || 0), 0), '法人晚一天公布，不往前多拿一天');
});
test('兩天相比：法人轉買、站回月線、ETF 調整；畫面都寫得出來', () => {
  const o = { days: arc, rev: {}, fq: {}, groups: [{ name: '測試', ids: ['2330', '2317', '2454'] }], ids: ['2330'] }, now = dayView(M, 89, o), old = dayView(M, 69, o), c = changes(now, old), t = c.stocks[0].why.map((x) => x.t);
  assert.ok(t.includes('法人由賣轉買') && t.includes('站回月線')); assert.ok(c.groups[0].why.some((x) => x.t === '股價由弱轉強'));
  const etf = etfMoves({ '0050': { log: [{ d: D[80], out: [['2330', 1]], add: [['9999', 2]] }, { d: D[10], new: [['2330', 1]] }] } }, ['2330'], old.date); assert.deepEqual(etf.map((x) => x.kind), ['out']);
  const h = diffHTML({ now, old, ...c, news: [{ id: '2330', d: D[88], s: '<b>公告' }], etf, clients: [], idx: [], hasMine: true }, { nameOf: (x) => x, fundOf: (x) => x, mine: new Set() }); assert.match(h, /剔除/); assert.match(h, /&lt;b&gt;公告/); assert.doesNotMatch(h, /undefined|NaN|null/);
  assert.equal(changes(now, now).stocks.length, 0); assert.equal(dayView(M, 10, o), null);
});
test('營運轉折的每一種都附成績，包含沒用的', () => {
  for (const k of Object.keys(TURNS)) { const h = turnPickHTML([{ id: '2330', f: [k], mon: [1, null, 2, 3], now: 1, dgm: null, rs: null, r20: 0 }], { key: k, nameOf: (x) => x, mine: new Set(), ym: '2026-11' }); assert.match(h, /87 期裡 \d+ 期/); assert.doesNotMatch(h, /undefined|NaN/); }
});
test('ETF 申贖：單位數沒變就是 0，分割不算，天數不夠不算', () => {
  const h = [['a', 100, 34], ['b', 100, 40], ['c', 120, 50]]; assert.equal(creations(h).v, 1000); assert.equal(creations(h.slice(0, 2)), null); assert.equal(creations([['a', 100, 40], ['b', 100, 40], ['c', 400, 10]]), null);
  const l = [{ id: 'A', name: '', iss: '', idx: '' }, { id: 'B', name: '', iss: '', idx: '' }, { id: 'C', name: '', iss: '', idx: '' }], f = (x) => ({ A: 1, B: -5 })[x]; assert.deepEqual(search(l.slice(), { sort: 'in', flow: f }).map((x) => x.id), ['A', 'B', 'C']); assert.deepEqual(search(l.slice(), { sort: 'out', flow: f }).map((x) => x.id), ['B', 'A', 'C']);
  assert.equal(lastMove({ log: [{ d: '2026-12-30', cut: [['2330', -3]] }, { d: '2026-12-01', new: [['2330', 1]] }] }, '2330').t, '減碼');
});
test('成分只拿得到一部分，不說「重複不多」', () => {
  const w = (full) => ({ w: [['2330', 1.9]], d: '2026-01-01', full }), h = (f) => compareHTML({ name: '甲' }, { name: '乙' }, w(f), w(f), { mine: new Set(), nameOf: (x) => x }); assert.match(h(false), /至少/); assert.doesNotMatch(h(false), /重複不多/); assert.match(h(true), /重複不多/);
});
test('指數公告：有列公司的、只列 ETF 的、不是審核的', () => {
  const a = parseReview('<p>臺灣高股息指數成分股定期審核結果</p> 2026/12/04 17:00 將自2026年12月18日（星期五）交易結束後生效（亦即自2026年12月21日（星期一）起生效）。 臺灣50指數 成分股納入： 台塑(1301)。 成分股刪除： 京元電子(2449)。 候補名單： 彰銀(2801)。 臺灣發達指數 成分股納入： 無。 成分股刪除： 沛爾*-創(6949)。', 'https://x.tw/1');
  assert.deepEqual(a.map((x) => [x.name, x.eff, x.add, x.out]), [['臺灣50指數', '2026-12-21', [['1301', '台塑']], [['2449', '京元電子']]], ['臺灣發達指數', '2026-12-21', [], [['6949', '沛爾*-創']]]]);
  const b = parseReview('2026年12月2日指數定期審核結果 2026/12/01 自2026年12月1日(星期二)交易結束後生效(亦即自2026年12月2日(星期三)起生效) <tr><td>指數名稱</td><td>商品</td><td>代號</td></tr><tr><td>臺灣 測試指數</td><td>某某ETF</td><td>00938</td></tr>'); assert.deepEqual([b.length, b[0].name, b[0].etf], [1, '臺灣測試指數', ['00938']]);
  assert.deepEqual(parseReview('碳費開徵 2026/10/19'), []);
  const E = [{ id: '0050', idx: '台灣50指數' }, { id: '0051', idx: '臺灣中型100指數' }]; assert.deepEqual(fundsOf(a[0], E), ['0050']);
  const c = CLEAN.world({ idx: { d: '2026-12-04', url: 'https://x.tw', v: { n: 5, list: [...a, { name: 1 }] } } }); assert.equal(c.idx.v.list.length, 2);
  const h = reviewHTML(c.idx, { today: '2026-12-10', list: E, nameOf: (x) => x, mine: new Set(['2449']), q: '台灣50' }); assert.match(h, /京元電子/); assert.doesNotMatch(h, /沛爾|undefined/);
});
test('工業生產挑得到總指數，不會拿到最後一列的用水；燈號', () => {
  const t = '統計項目,行業代碼,行業別,資料期(民國年),統計值(指數),計量單位\n生產指數,Z   ,工業,11411,120,x\n生產指數,Z   ,工業,11511,150,x\n存貨指數,Z   ,工業,11511,99,x\n生產指數,36,用水供應業,11511,103,x\n'; assert.deepEqual(parseIp(t).all.at(-1), ['2026-11', 150, 25]);
  assert.deepEqual(parseLight('"Date","領先指標不含趨勢指數","景氣對策信號綜合分數","景氣對策信號"\n202610,1,40,紅\n202611,2,39,紅\n202612,,,'), [['2026-10', 40, 1], ['2026-11', 39, 2]]);
});
test('壓縮檔讀得出指定的檔案', () => {
  const nm = Buffer.from('景氣指標與燈號.csv'), raw = zlib.deflateRawSync(Buffer.from('內容')), lh = Buffer.alloc(30); lh.writeUInt16LE(nm.length, 26); const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(8, 10); ch.writeUInt32LE(raw.length, 20); ch.writeUInt16LE(nm.length, 28);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 10); end.writeUInt32LE(30 + nm.length + raw.length, 16); const z = Buffer.concat([lh, nm, raw, ch, nm, end]); assert.equal(unzipText(z, /燈號\.csv$/), '內容'); assert.throws(() => unzipText(z, /沒有/)); assert.throws(() => unzipText(Buffer.alloc(40), /x/));
});
test('逐季走勢表：自己排第一，缺的寫「–」', () => {
  const h = trendTable(['2330', '2317'], { id: '2330', fq: { 'fq:2026Q1': { 2330: [100, 50, 1] } }, rev: {}, nameOf: (x) => x, stockLink: (x) => x }); assert.match(h, /50\.0%/); assert.doesNotMatch(h, /undefined|NaN/); assert.ok(h.indexOf('2330') < h.indexOf('2317'));
});
