// 常見技術指標不可變動：用同一份台積電日 K，MA、RSI、KD、MACD 與訊號的結果要和 3.1.1 版完全相同。
// 2026-12-16 用 3.1.1、外部 3.3.0、3.6.0 三版各算一次，結果一致後記下。除非刻意要改公式，否則不要更新這些值。
import assert from 'node:assert';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { parseChart } from '../lib/yahoo.js';
import { toCandles, sma, rsi, kd, macd, analyze } from '../lib/indicators.js';
const rows = parseChart(JSON.parse(fs.readFileSync(new URL('./fixtures/yahoo_2330.json', import.meta.url), 'utf8')), Date.UTC(2026, 10, 18, 12)).rows;
const c = toCandles(rows);
const h = (x) => createHash('sha1').update(JSON.stringify(x, (k, v) => (typeof v === 'number' ? Number(v.toPrecision(10)) : v))).digest('hex').slice(0, 16);
const want = { 'MA5': '55e9ca1201bb8302', 'MA20': '675002136a3fbbeb', 'MA60': '65fef19a37bd8373', 'RSI6': '521650913223712b', 'RSI12': 'f7659f3864b60a9a', 'KD': '95fcdf4a4a659f28', 'MACD': '3a85264bf29c132d', '訊號': '97d170e1550eee4a' };
const got = { 'MA5': h(sma(c, 5)), 'MA20': h(sma(c, 20)), 'MA60': h(sma(c, 60)), 'RSI6': h(rsi(c, 6)), 'RSI12': h(rsi(c, 12)), 'KD': h(kd(c)), 'MACD': h(macd(c)), '訊號': h(analyze({ price: rows }).signals) };
assert.deepEqual(got, want);
console.log('  ok  MA、RSI、KD、MACD 與訊號和 3.1.1 相同');
