// 週報：下週大盤與自選股轉折。node tests/weekahead.test.mjs
import assert from 'node:assert';
import { trendSignal, hitRate, leanOf, weekAhead, checkWeek, tally, settleDates, weekChanges, foreignSignal, weekClose } from '../lib/weekahead.js';

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + e.message); }
}
const day = (i) => new Date(Date.UTC(2025, 0, 1) + i * 86400000).toISOString().slice(0, 10);
const bars = (cl) => cl.map((c, i) => ({ time: day(i), open: c, high: c * 1.01, low: c * 0.99, close: c, volume: 1000 + (i % 7) * 100 }));
// 穩定上漲加一點波動
let x = 100; const upCl = []; for (let i = 0; i < 400; i++) { x *= 1 + 0.002 + 0.01 * Math.sin(i * 1.7); upCl.push(x); }

await test('趨勢：穩定上漲偏多、穩定下跌偏空', () => {
  assert.equal(trendSignal(bars(upCl)).s, 1);
  assert.equal(trendSignal(bars(upCl.slice().reverse())).s, -1);
  assert.equal(trendSignal(bars(upCl.slice(0, 30))), null);
});
await test('回測：只算有方向的週；上漲行情裡「偏多」幾乎都對', () => {
  const b = bars(upCl);
  const r = hitRate(b, (i) => trendSignal(b, i), { from: 100 });
  assert.ok(r.n >= 40);
  assert.ok(r.rate > 0.8, String(r.rate));
  assert.equal(hitRate(b, () => ({ s: 0 })).n, 0);
});
await test('綜合：只算樣本夠、夠準的依據；兩票以上才說偏多偏空', () => {
  const good = { n: 30, rate: 0.6 }, bad = { n: 30, rate: 0.5 }, few = { n: 5, rate: 0.9 };
  assert.equal(leanOf([{ s: 1, bt: good }, { s: 1, bt: good }]).label, '偏多');
  assert.equal(leanOf([{ s: 1, bt: good }, { s: 1, bt: bad }]).label, '略偏多');
  assert.equal(leanOf([{ s: 1, bt: few }, { s: -1, bt: bad }]).label, '看不出方向');
  assert.equal(leanOf([{ s: -1, bt: good }, { s: -1, bt: good }, { s: 1, bt: good }]).label, '略偏空');
});
await test('下週大盤：80% 區間包住現價，各依據附回測', () => {
  const w = weekAhead(bars(upCl));
  assert.ok(w.lo < w.close && w.close < w.hi);
  assert.ok(w.q25 > w.lo && w.q75 < w.hi);
  assert.deepEqual(w.signals.map((s) => s.key), ['trend', 'analog']);
  assert.ok(w.signals.every((s) => s.bt && s.bt.n >= 0));
  assert.equal(weekAhead(bars(upCl.slice(0, 100))), null);
});
await test('對答案與累積成績', () => {
  const p = { close: 100, lo: 95, hi: 105, lean: { vote: 2 } };
  assert.deepEqual(checkWeek(p, 103), { ret: 0.030000000000000027, inRange: true, dir: 1, right: true });
  assert.equal(checkWeek(p, 94).right, false);
  assert.equal(checkWeek({ ...p, lean: { vote: 0 } }, 103).right, null);
  assert.deepEqual(tally([checkWeek(p, 103), checkWeek(p, 94), null]), { weeks: 2, inRange: 1, dirN: 2, dirHit: 1 });
});
await test('台指期結算：每月第三個星期三', () => {
  assert.deepEqual(settleDates('2026-12-14', '2026-12-18'), ['2026-12-16']);
  assert.deepEqual(settleDates('2026-12-21', '2026-12-25'), []);
  assert.deepEqual(settleDates('2027-01-18', '2027-01-22'), ['2027-01-20']);
});
await test('外資動向：近 5 日金額，300 億以上算買超方向', () => {
  const market = { dates: ['d1', 'd2', 'd3', 'd4', 'd5'], prices: Array(5).fill({ A: [1000, 1, 0] }) };
  const days = market.dates.map((date) => ({ date, i: { A: [10000, 0, 0] } })); // 每天 1 萬張 × 1000 元 = 100 億
  assert.equal(foreignSignal(days, market, 'd5').s, 1);
  assert.equal(foreignSignal(days.slice(0, 4), market, 'd4'), null);
});
await test('自選股轉折：跌破週線支撐、外資由賣轉買、這週被列處置', () => {
  const cl = []; let y = 50; for (let i = 0; i < 200; i++) { y *= 1 + 0.004 * Math.sin(i / 6) + 0.001; cl.push(y); }
  const b = bars(cl);
  const cut = b.length - 6;
  const inst = b.map((x, i) => ({ date: x.time, foreign: i > cut ? 200 : -100 }));
  const warn = { disp: { start: b[cut + 2].time }, notes: [] };
  const ch = weekChanges(b, cut, { inst, warn });
  assert.ok(ch.some((c) => /外資由賣轉買/.test(c.t)), JSON.stringify(ch));
  assert.ok(ch.some((c) => /被列處置股/.test(c.t)));
  // 最後一週大跌 15%：應該跌破週線支撐
  const b2 = b.map((x, i) => (i > cut ? { ...x, close: x.close * 0.8, low: x.close * 0.79 } : x));
  assert.ok(weekChanges(b2, cut, {}).some((c) => /跌破週線支撐/.test(c.t)), JSON.stringify(weekChanges(b2, cut, {})));
  assert.deepEqual(weekChanges(b.slice(0, 50), 45, {}), []);
});

await test('台指期結算日碰到休市，順延到下一個交易日', () => {
  assert.deepEqual(settleDates('2027-09-13', '2027-09-17', (d) => d === '2027-09-15'), ['2027-09-16'], '2027 年中秋節剛好是第三個星期三');
});
await test('對答案用下一週真正的收盤；漏開一週、整週休市都不會對錯週', () => {
  const bars = [['2026-12-11', 1], ['2026-12-14', 2], ['2026-12-18', 3], ['2026-12-21', 4], ['2026-12-24', 5]].map(([time, close]) => ({ time, close }));
  assert.equal(weekClose(bars, '2026-12-11'), 3);
  assert.equal(weekClose(bars, '2026-12-18'), 5, '週五休市，看週四');
  assert.equal(weekClose(bars, '2026-12-24'), null);
});
await test('族群本週漲跌：連假少一天時不會算到上週', async () => {
  const { rankSpan } = await import('../lib/sectors.js');
  const dates = ['2026-12-17', '2026-12-18', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24'], day = (r) => ({ 1: [100, 1, r], 2: [100, 1, r] });
  const m = { dates, prices: [0, 0.09, 0.01, 0, 0, 0].map(day) };
  const [x] = rankSpan(m, [{ name: 'a', ids: ['1', '2'] }, { name: '只有一檔', ids: ['1'] }], 1, 5);
  assert.ok(Math.abs(x.r - 1) < 1e-9);
  assert.deepEqual(rankSpan(m, [{ name: 'a', ids: ['1', '2'] }], -1, 5), []);
});
console.log(`\n${passed} 通過，${failed} 失敗`);
process.exit(failed ? 1 : 0);
