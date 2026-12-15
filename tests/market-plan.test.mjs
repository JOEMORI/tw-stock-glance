// 全市場行情分次補齊。node tests/market-plan.test.mjs
import assert from 'node:assert';
import { planFetch } from '../lib/market.js';

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + e.message); }
}
const days = [...Array(260)].map((_, i) => `D${String(999 - i).padStart(3, '0')}`); // 由新到舊
const okUpTo = (n) => Object.fromEntries(days.slice(0, n).map((d) => [d, 'ok']));

await test('全新安裝：先補最近 61 天，再多補 12 天', () => {
  const { trading, toFetch } = planFetch(days, {}, { today: 'x' });
  assert.equal(trading.length, 0);
  assert.equal(toFetch.length, 73);
  assert.deepEqual(toFetch.slice(0, 2), ['D999', 'D998']);
});
await test('舊版已有 61 天：這次只補更舊的 12 天，不讓使用者等十幾分鐘', () => {
  const { trading, toFetch } = planFetch(days, okUpTo(61), { today: 'x' });
  assert.equal(trading.length, 61);
  assert.deepEqual(toFetch, days.slice(61, 73));
});
await test('補滿 180 天後只補新的一天', () => {
  const idx = okUpTo(181); delete idx.D999;
  const { trading, toFetch } = planFetch(days, idx, { today: 'x' });
  assert.deepEqual(toFetch, ['D999']);
  assert.equal(trading.length, 179);
});
await test('休市日不算天數；收盤前不抓今天', () => {
  const idx = { ...okUpTo(5), D997: 'holiday' };
  const r = planFetch(days, idx, { today: 'D999', afterClose: false, need: 6, core: 6 });
  assert.ok(!r.toFetch.includes('D999') && !r.trading.includes('D999') && !r.trading.includes('D997'));
  assert.equal(r.trading.length + r.toFetch.length, 6);
});

console.log(`\n${passed} 通過，${failed} 失敗`);
process.exit(failed ? 1 : 0);
