import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import * as W from '../lib/world-parse.js'; import { CLIENTS, SRC, LV, clientsOf } from '../lib/client-map.js'; import { run } from '../scripts/world-data.mjs'; import { stampOf } from '../lib/remote.js'; import { clientHTML, clientOrder } from '../lib/client-ui.js'; import { macroHTML } from '../lib/macro-ui.js';
const esc = (s) => String(s ?? '');
test('民國年月、逗號、引號；年增率和去年同月比', () => {
  const o = W.parseOrders('\uFEFF資料期,統計值\n11411,"73,000"\n11511,"131,400"\n壞的,1\n'); assert.deepEqual(o.at(-1), ['2026-11', 131400, 80]);
  const e = W.parseExports('幣別/項目,"按美元計算(百萬美元)/ 總計",按美元計算(百萬美元)/ (1)電子零組件\n"114年 11月",100,50\n"115年 11月",150,40\n', { all: /總計$/, ele: /電子零組件$/, no: /沒有$/ }); assert.equal(e.all.at(-1)[2], 50); assert.equal(e.ele.at(-1)[2], -20); assert.deepEqual(e.no, []);
});
test('期貨、賣買權比、美債', () => {
  const f = [{ Date: '20261224', ContractCode: '臺股期貨', Item: '外資及陸資', 'OpenInterest(Net)': '-99484' }, { Date: '20261224', ContractCode: '臺股期貨', Item: '投信', 'OpenInterest(Net)': '10' }, { Date: '20261224', ContractCode: '小型臺指期貨', Item: '外資及陸資', 'OpenInterest(Net)': '5' }];
  assert.deepEqual(W.parseFutures(f), ['2026-12-24', -99484, 10, null]); assert.equal(W.parseFutures([]), null); assert.deepEqual(W.parsePcr([{ Date: '20261224', 'PutCallOIRatio%': '59.95' }]), [['2026-12-24', 59.95]]);
  assert.deepEqual(W.parseTreasury('Date,"2 Yr","10 Yr","30 Yr"\n12/24/2026,4.85,5.04,5.43\n12/23/2026,4.8,,\n'), [['2026-12-24', 4.85, 5.04, 5.43]]);
});
test('證管會數字：現金流量表只有累計數時要換成單季，重編過的用最後申報的', () => {
  const u = (start, end, val, filed = '2026-01-01') => ({ start, end, val: val * 1e6, filed });
  const q = W.quarters([u('2025-01-01', '2025-03-31', 10), u('2025-01-01', '2025-06-30', 30), u('2025-01-01', '2025-09-30', 60), u('2025-01-01', '2025-12-31', 100), u('2026-01-01', '2026-03-31', 14), u('2026-01-01', '2026-03-31', 15, '2026-05-01')]);
  assert.deepEqual(q.map((x) => x[1]), [10, 20, 30, 40, 15]); assert.equal(q.at(-1)[2], 50);
});
test('季報數列：資本支出是負數要轉正，累積到五季才有年增率', () => {
  const s = W.parseSeries({ timeseries: { result: [{ meta: { type: ['quarterlyCapitalExpenditure'] }, quarterlyCapitalExpenditure: [null, { asOfDate: '2026-09-30', reportedValue: { raw: -39367e6 } }] }] } }); assert.deepEqual(s.capex, [['2026-09-30', 39367]]); assert.deepEqual(s.rev, []);
  const m = W.mergeQ([['2025-09-30', 100, null]], [['2026-09-30', 150]]); assert.deepEqual(m.at(-1), ['2026-09-30', 150, 50]); assert.equal(m[0][2], null);
});
test('董監持股：同一人掛好幾個職稱只算一次，經理人不算', () => {
  const r = (n, t, h, p) => ({ 公司代號: '2330', 姓名: n, 職稱: t, 目前持股: h, 設質股數: p, 資料年月: '11511' });
  const o = W.parseDirectors([r('甲', '董事長本人', '1000000', '500000'), r('甲', '大股東本人', '1000000', '500000'), r('乙', '總經理本人', '9000000', '0'), r('丙', '監察人本人', '1,000,000', '0')]); assert.equal(o.ym, '2026-11'); assert.deepEqual(o.d['2330'], [2000, 500, 25]);
});
test('一個來源壞掉不影響其他，沿用上次的並保留原本的資料日', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'w-')), c = path.join(d, 'c', 'world.json'); fs.mkdirSync(path.dirname(c)); fs.writeFileSync(c, JSON.stringify({ a: { v: [1], d: '2026-12-20', at: 'x' } }));
  const old = globalThis.fetch, st = globalThis.setTimeout; globalThis.fetch = async () => { throw new Error('斷線'); }; globalThis.setTimeout = (f, ...a) => st(f, 0);
  try { const r = await run(d, c, { log() {}, now: () => '2026-12-26T00:00:00Z', sources: [['a', '甲', 'u', async () => { throw new Error('掛了'); }], ['b', '乙', 'u', async () => ({ d: '2026-12-25', v: [2] })]] }); assert.equal(r.a.d, '2026-12-20'); assert.equal(r.a.bad, '2026-12-26'); assert.equal(r.b.v[0], 2); assert.deepEqual(JSON.parse(fs.readFileSync(path.join(d, 'world.json'))), r); } finally { globalThis.fetch = old; globalThis.setTimeout = st; }
});
test('海外客戶：每一條都有出處和可信度，代號格式正確，不重複列', () => {
  for (const c of CLIENTS) for (const s of c.sup) { assert.match(s.id, /^[1-9]\d{3}$/, c.name); assert.ok(s.role); assert.ok(LV[s.lv]); assert.ok(SRC[s.src]?.[1].startsWith('https://'), s.src); }
  assert.ok(CLIENTS.find((c) => c.k === 'MSFT').sup.every((s) => s.lv === 'C')); assert.deepEqual(clientsOf('6770').map((x) => x.c.k), ['MU']); assert.equal(clientOrder({ rows: [{ id: 'MU', date: '2026-12-30' }] }, '2026-12-26')[0].c.k, 'MU');
  const h = clientHTML('NVDA', { co: { NVDA: { rev: [['2026-07-31', 96221, 106]], capex: [], inv: [['2026-07-31', 31575, null]] } }, cal: null, today: '2026-12-26', nums: null, r5: null, nameOf: (x) => x }); assert.match(h, /962 億美元/); assert.equal((h.match(/dashboard\.html#2330/g) || []).length, 1); assert.doesNotMatch(h, /undefined|NaN/);
});
test('資料日太舊要標出來；總經少幾項也畫得出來', () => {
  assert.equal(stampOf({ d: '2026-12-24', at: 1, now: Date.parse('2026-12-26') }).stale, false); assert.equal(stampOf({ d: '2026-10', days: 75, now: Date.parse('2027-03-01') }).stale, true); assert.equal(stampOf({ d: null, now: 1 }).day, '不明');
  assert.match(macroHTML(null), /第一次更新/); assert.doesNotMatch(macroHTML({ fut: { d: '2026-12-24', v: [['2026-12-24', -5, 3, null]], url: 'https://x' } }), /undefined|NaN/); void esc;
});
test('每晚的資料讀進來先過濾：壞的列丟掉，好的留著；整份不對就不採用', async () => {
  const { CLEAN } = await import('../lib/remote-clean.js'); const e = CLEAN.etf({ date: 'x', list: [['0050', '元大台灣50', '元大', 'tw', '100', 10, null, 'a'], ['2330', 'x'], null, ['0056']] }); assert.equal(e.list.length, 1); assert.equal(e.list[0][4], null); assert.equal(e.date, null);
  const w = CLEAN['etf-w']({ w: { '0050': { d: '2026-12-24', url: 'javascript:alert(1)', w: [['2330', 60, 1], ['<b>', 1, 1], [2317, 5]], log: [null, { d: '2026-12-24', from: '2026-12-23', new: [['1101', 'x']] }] }, '0056': { d: null, w: [] } } }).w; assert.deepEqual(Object.keys(w), ['0050']); assert.equal(w['0050'].url, ''); assert.deepEqual(w['0050'].w.map((x) => x[0]), ['2330', '2317']); assert.deepEqual(w['0050'].log[0].new, []);
  const o = CLEAN.world({ fut: { d: '2026-12-24', v: [['2026-12-24'], ['2026-12-24', -5, 3]] }, fx: { d: '2026-12-24', v: [['2026-12-24', null]] }, ord: { d: '2026-11', v: { ele: [] } }, zz: { d: '2026-12-24' }, co: { d: '2026-09-30', v: { NVDA: { rev: [] }, AMD: { rev: [['2026-09-30', 1, null]] } } } }); assert.deepEqual(Object.keys(o), ['fut', 'co']); assert.equal(o.fut.v.length, 1); assert.deepEqual(Object.keys(o.co.v), ['AMD']); assert.deepEqual(CLEAN.insiders({}).d, {});
});
