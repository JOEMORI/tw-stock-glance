import assert from 'node:assert/strict';
import { scanRows, SCAN_HEAD } from '../lib/scan-ui.js';

const hits = [
  { id: '1001', name: '雙強', market: '上市', price: 100, setups: [], value: 10, rs: 85, fac: 88, rsi: 60 },
  { id: '1002', name: '潛在轉強', market: '上市', price: 50, setups: [], value: 8, rs: 25, fac: 90, rsi: 55 },
  { id: '1003', name: '背離', market: '上櫃', price: 30, setups: [], value: 7, rs: 90, fac: 15, rsi: 70 },
];
const models = { factor: { status: 'ok', long: { ic: 0.08, t: 5, spread: 0.77, cost: 0.6 }, valid: { ic: 0.04, t: 3, periods: [{ ic: 0.02 }, { ic: 0.03 }, { ic: -0.01 }] } } };
assert.match(SCAN_HEAD, /強度對照/);
const html = scanRows(hits, { sort: 'strength', models });
assert.ok(html.indexOf('雙強') < html.indexOf('潛在轉強'));
assert.ok(html.includes('雙向偏強'));
assert.ok(html.includes('潛在轉強'));
assert.ok(html.includes('強度背離'));
console.log('RS／多因子組合狀態與排序：4 項通過');
