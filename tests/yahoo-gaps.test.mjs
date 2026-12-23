// Yahoo 日 K 有日期沒有收盤價時，用官方數字或小時線補上
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { installChrome } from '../scripts/chrome-shim.mjs';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsg-gaps-'));
installChrome(path.join(dir, 's.json'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
const { parseChart } = await import('../lib/yahoo.js');
const { fillGaps, parseMonth } = await import('../lib/gaps.js');

const sec = (d, h = 1) => Date.parse(`${d}T0${h}:00:00Z`) / 1000; // 台灣 9 點
const chart = (rows, { off = 28800, start = '2026-12-24', live } = {}) => ({ chart: { result: [{ meta: { gmtoffset: off, currentTradingPeriod: { regular: { start: sec(start), end: sec(start) + 4.5 * 3600 } } }, timestamp: [...rows.map((r) => sec(r[0])), ...(live ? [sec(live[0]) + 16200] : [])],
  indicators: { quote: [Object.fromEntries(['open', 'high', 'low', 'close', 'volume'].map((k) => [k, [...rows.map((r) => r[1]), ...(live ? [live[1]] : [])]]))] } }] } });
const NOW = Date.UTC(2026, 11, 23, 23), DAYS = [['2026-12-17', 90], ['2026-12-18', 90], ['2026-12-21', null], ['2026-12-22', 90.45], ['2026-12-23', null]];
const calls = [];
let reply = {};
globalThis.fetch = async (url) => { calls.push(String(url)); const k = Object.keys(reply).find((x) => String(url).includes(x)); return { ok: !!k, status: k ? 200 : 404, json: async () => reply[k] }; };
const TW = { stat: 'OK', data: [['115/12/18', '153,891,949', '1', '92.65', '92.70', '89.50', '90.00', '+0.05', '1', ''], ['115/12/21', '137,785,525', '1', '91.50', '93.25', '91.15', '93.15', '+3.15', '1', ''], ['115/12/22', '98,901,290', '1', '91.95', '92.75', '90.35', '90.45', '-2.70', '1', ''], ['115/12/23', '181,737,995', '1', '89.95', '90.20', '87.05', '87.05', '-3.40', '1', '']] };

test('找出缺口：同一天另有成交價的不算，今天還沒收盤的不算', () => {
  assert.deepEqual(parseChart(chart(DAYS), NOW).gaps, ['2026-12-21', '2026-12-23']);
  assert.deepEqual(parseChart(chart(DAYS, { live: ['2026-12-23', 87.05] }), NOW).gaps, ['2026-12-21']);
  const open = chart([...DAYS, ['2026-12-24', null]]);
  assert.deepEqual(parseChart(open, sec('2026-12-24', 3) * 1000).gaps, ['2026-12-21', '2026-12-23']); assert.deepEqual(parseChart(open, sec('2026-12-24', 9) * 1000).gaps.at(-1), '2026-12-24');
});
test('上市 ETF：用證交所的數字補，存起來不重查；一般股票的最後一天不在這裡補', async () => {
  reply = { 'STOCK_DAY?date=20261201&stockNo=0050': TW };
  const y = parseChart(chart(DAYS), NOW), e = { kind: 'tw', id: '0050', type: 'twse', symbol: '0050.TW' }, r = await fillGaps(y, e, { now: NOW });
  assert.deepEqual(r.rows.map((x) => [x[0], x[4]]), [['2026-12-17', 90], ['2026-12-18', 90], ['2026-12-21', 93.15], ['2026-12-22', 90.45], ['2026-12-23', 87.05]]);
  assert.deepEqual(r.rows[2], ['2026-12-21', 91.5, 93.25, 91.15, 93.15, 137785525]); assert.deepEqual(r.gaps, []); assert.equal(calls.length, 1);
  await fillGaps(y, e, { now: NOW }); assert.equal(calls.length, 1, '補過的不再查');
  const s = await fillGaps(y, { ...e, id: '2330', symbol: '2330.TW' }, { now: NOW, tail: false }); assert.equal(calls.length, 2); assert.equal(s.rows.at(-1)[0], '2026-12-22'); // 這裡的假網站沒有 2330，補不到就維持原樣
});
test('Yahoo 連日期都還沒有時，用 want 補到最新一天；之後有分割的要換算', async () => {
  reply = { 'stockNo=0056': TW };
  const y = { ...parseChart(chart(DAYS.slice(0, 2)), NOW), splits: [{ date: '2026-12-22', ratio: 4 }] }, r = await fillGaps(y, { kind: 'tw', id: '0056', type: 'twse', symbol: '0056.TW' }, { want: '2026-12-23', now: NOW });
  assert.equal(r.rows.at(-1)[4], 87.05);
  const z = await fillGaps({ rows: [['2026-12-18', 1, 1, 1, 1, 1], ['2026-12-22', 1, 1, 1, 1, 1]], gaps: ['2026-12-21'], splits: [{ date: '2026-12-22', ratio: 4 }] }, { kind: 'tw', id: '0056', type: 'twse', symbol: '0056x.TW' }, { now: NOW });
  assert.equal(z.rows[1][4], 23.2875); assert.equal(z.rows[1][5], 137785525 * 4);
});
test('加權指數、上櫃 ETF、美股的補法；補不到的不亂填，沒開盤的日子記下來', async () => {
  reply = { MI_5MINS_HIST: { stat: 'OK', data: [['115/12/22', '39,224.14', '39,538.62', '38,549.58', '38,667.49'], ['115/12/23', '38,658.49', '38,658.49', '37,263.14', '37,271.13']] } };
  const ix = await fillGaps({ rows: [['2026-12-21', 1, 1, 1, 39520.69, 0]], gaps: ['2026-12-22', '2026-12-23'] }, { kind: 'tw', id: 'TAIEX', symbol: '^TWII' }, { now: NOW }); assert.equal(ix.rows.at(-1)[4], 37271.13);
  assert.deepEqual(parseMonth({ tables: [{ data: [['115/12/21', '10,026', '264,821', '26.45', '26.46', '26.37', '26.39', '-0.11', '2,242'], ['115/12/22', '0', '0', '--', '--', '--', '--', '--', '0']] }] }, 'tpex'), [['2026-12-21', 26.45, 26.46, 26.37, 26.39, 10026000]]);
  const h = (d, k) => Date.parse(`${d}T${k}:30:00Z`) / 1000;
  reply = { '%5EGSPC?range=1mo&interval=1h': { chart: { result: [{ meta: { gmtoffset: -18000 }, timestamp: [h('2026-12-21', 14), h('2026-12-22', 14), h('2026-12-22', 20), h('2026-12-23', 14)], indicators: { quote: [{ open: [1, 7313, 7300, 1], high: [1, 7322, 7316, 1], low: [1, 7277, 7299, 1], close: [1, 7305, 7315.88, 1], volume: [1, 2, 3, 1] }] } }] } } };
  const us = await fillGaps({ rows: [['2026-12-21', 1, 1, 1, 7348, 1], ['2026-12-23', 1, 1, 1, 7378, 1]], gaps: ['2026-12-22'] }, { kind: 'us', id: '^GSPC', symbol: '^GSPC' }, { now: NOW }); assert.deepEqual(us.rows[1], ['2026-12-22', 7313, 7322, 7277, 7315.88, 5]);
  reply = { 'stockNo=0051': TW };
  const n = calls.length, off = { rows: [['2026-12-18', 1, 1, 1, 1, 1], ['2026-12-23', 1, 1, 1, 1, 1]], gaps: ['2026-12-19'] }, e = { kind: 'tw', id: '0051', type: 'twse', symbol: '0051.TW' }, r = await fillGaps(off, e, { now: NOW });
  assert.equal(r.rows.length, 2); assert.deepEqual(r.gaps, []); await fillGaps(off, e, { now: NOW + 3600e3 }); assert.equal(calls.length, n + 1, '確定沒開盤的日子不再查');
  assert.equal(await fillGaps(off, { kind: 'fx', id: 'USD', symbol: 'TWD=X' }), off);
});
