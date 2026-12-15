// 隔日計畫與時光機的離線測試：node tests/nextday.test.mjs
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { tickSize, roundTick, addTicks, limits, fee, tax, sizePosition } from '../lib/twrules.js';
import { findSetups, closesFromMarket, scanMarket, makePlan, defaultStop, MIN_BARS } from '../lib/nextday.js';
import { runPlan, makeBar, simulate, history, rng } from '../lib/timemachine.js';
import { priceCheck } from '../lib/entry.js';

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + e.message); }
}
const day = (i) => new Date(Date.UTC(2025, 0, 1) + i * 86400000).toISOString().slice(0, 10);
const candles = (closes) => closes.map((c, i) => ({ time: day(i), open: c, high: roundTick(c * 1.01, 'up'), low: roundTick(c * 0.99, 'down'), close: c, volume: 1000 }));

console.log('台股規則');
test('升降單位級距', () => {
  assert.deepStrictEqual([9.99, 10, 49.95, 50, 100, 500, 1000].map(tickSize), [0.01, 0.05, 0.05, 0.1, 0.5, 1, 5]);
});
test('對齊升降單位', () => {
  assert.strictEqual(roundTick(123.3, 'down'), 123);
  assert.strictEqual(roundTick(123.3, 'up'), 123.5);
  assert.strictEqual(roundTick(49.98, 'up'), 50);
  assert.strictEqual(roundTick(999.7, 'up'), 1000);
  assert.strictEqual(roundTick(1003, 'down'), 1000);
});
test('加減檔位跨級距', () => {
  assert.strictEqual(addTicks(49.95, 1), 50);
  assert.strictEqual(addTicks(50, -1), 49.95);
  assert.strictEqual(addTicks(1000, -1), 999);
  assert.strictEqual(addTicks(1000, 1), 1005);
});
test('漲跌停與櫃買中心 2026-11-10 公布值一致（全部上櫃普通股）', () => {
  const { rows } = JSON.parse(readFileSync(new URL('./fixtures/tpex_limits_20261110.json', import.meta.url)));
  const bad = [];
  let n = 0;
  for (const [id, ref, up, dn] of rows) {
    if (!(+ref > 0) || +up > 9000) continue;
    n++;
    const l = limits(+ref);
    if (l.up !== +up || l.down !== +dn) bad.push(`${id} ${ref}: ${l.up}/${l.down} vs ${up}/${dn}`);
  }
  assert.ok(n > 700, '筆數太少 ' + n);
  // 8390 金益鼎公布跌停 72.40 不是 81.90 的九折，屬交易所端特例
  assert.deepStrictEqual(bad.filter((s) => !s.startsWith('8390 ')), []);
});
test('手續費最低 20 元、證交稅 0.3%', () => {
  assert.strictEqual(fee(10000), 20);
  assert.strictEqual(tax(100000), 300);
});
test('部位試算：整張超過上限會說明，零股可算', () => {
  assert.strictEqual(sizePosition({ entry: 600, stop: 580, maxLoss: 5000, capital: 5e5 }).shares, 0);
  const odd = sizePosition({ entry: 600, stop: 580, maxLoss: 5000, capital: 5e5, lotMode: 'odd' });
  assert.ok(odd.shares > 0 && odd.lossAtStop <= 5000);
  const big = sizePosition({ entry: 50, stop: 48, maxLoss: 10000, capital: 1e6 });
  assert.ok(big.shares % 1000 === 0 && big.shares > 0 && big.lossAtStop <= 10000);
});

console.log('型態與掃描');
test('20 日新高突破', () => {
  const c = Array.from({ length: 40 }, (_, i) => 100 + Math.sin(i) * 2); c.push(110);
  assert.ok(findSetups(c).tags.includes('breakout_20d'));
});
test('多頭旗形', () => {
  const c = Array.from({ length: 25 }, () => 100);
  for (let i = 0; i < 10; i++) c.push(100 + (i + 1) * 1.5);
  for (let i = 0; i < 5; i++) c.push(114 + (i % 2));
  assert.ok(findSetups(c).tags.includes('bull_flag'));
});
test('超賣與超賣反彈', () => {
  const c = Array.from({ length: 30 }, (_, i) => 100 - i * 1.5);
  assert.ok(findSetups(c).tags.includes('oversold'));
  assert.ok(findSetups(c.concat([c.at(-1) + 0.5])).tags.includes('oversold_bounce'));
});
// 假的全市場行情：A 檔有一天除息（報酬記 0、收盤掉 5 元），B 檔成交值太低
function fakeMarket() {
  const dates = [], prices = [];
  for (let i = 0; i < 40; i++) {
    dates.push(day(i));
    const a = 100 + i * 0.1 - (i >= 20 ? 5 : 0);
    const prevA = 100 + (i - 1) * 0.1 - (i - 1 >= 20 ? 5 : 0);
    const retA = i === 20 ? 0 : i ? a / prevA - 1 : 0;
    const p = { 1101: [Math.round(a * 100) / 100, 5000, retA], 9999: [20, 10, 0] };
    if (i === 39) p[1101] = [112, 6000, 112 / prevA - 1];   // 今天大漲創新高
    prices.push(p);
  }
  return { dates, prices };
}
test('用當日報酬重建收盤，除息缺口不會變成大跌', () => {
  const s = closesFromMarket(fakeMarket(), '1101');
  assert.strictEqual(s.closes.length, 40);
  assert.strictEqual(s.closes.at(-1), 112);
  assert.ok(Math.abs(s.closes[20] - s.closes[19]) < 0.5, '除息日不應出現 5 元缺口');
});
test('全市場掃描：成交值篩選、自選股強制列入、名稱與市場別', () => {
  const info = { 1101: { name: '台泥', type: 'twse', industries: ['水泥工業'] }, 9999: { name: '假股', type: 'tpex' } };
  const r = scanMarket(fakeMarket(), info, { minValueYi: 2 });
  assert.deepStrictEqual(r.hits.map((h) => h.id), ['1101']);
  assert.strictEqual(r.hits[0].market, '上市');
  assert.ok(r.hits[0].setups.includes('breakout_20d'));
  const r2 = scanMarket(fakeMarket(), info, { minValueYi: 2, extra: ['9999'] });
  assert.ok(r2.hits.find((h) => h.id === '9999' && h.watch));
});

console.log('隔日計畫');
const base = candles(Array.from({ length: 60 }, (_, i) => 100 + i * 0.2));
test('預設：突破今日高點 1 檔、停損今日低點下 1 檔、2R', () => {
  const p = makePlan(base, {});
  const t = base.at(-1);
  assert.ok(p.ok, (p.errors || []).join());
  assert.strictEqual(p.entry, addTicks(t.high, 1));
  assert.strictEqual(p.stop, addTicks(t.low, -1));
  assert.strictEqual(p.target, roundTick(p.entry + 2 * (p.entry - p.stop)));
});
test('進場價高於明日漲停會被拒絕；停損太窄會被拒絕', () => {
  assert.ok(/漲停/.test(makePlan(base, { entry: 'price:200' }).errors[0]));
  assert.strictEqual(makePlan(base, { stop: 'pct:0.2' }).ok, false);
});
test('超賣型態預設 ATR 停損；空白數值給清楚的錯誤', () => {
  assert.strictEqual(defaultStop(['oversold']), 'atr:1.5');
  assert.deepStrictEqual(makePlan(base, { stop: 'price:' }).errors, ['請輸入停損數值']);
});

console.log('時光機');
const plan = { entry: 101, entryMode: 'breakout', stop: 98, target: 107, targetR: 2, risk: 3, holdDays: 5, refClose: 100 };
const K = (open, high, low, close) => ({ open, high, low, close });
test('沒碰到觸發價 = 沒觸發', () => assert.strictEqual(runPlan(plan, [K(100, 100.5, 99, 100)]).outcome, 'no_entry'));
test('跳空開在觸發價之上以開盤成交', () => {
  const r = runPlan(plan, [K(103, 108, 102, 107)]);
  assert.strictEqual(r.fill, 103); assert.strictEqual(r.outcome, 'target');
});
test('同一根碰到停損與目標算停損', () => assert.strictEqual(runPlan(plan, [K(100, 110, 97, 105)]).outcome, 'stop'));
test('隔天跳空跌破停損以開盤出場', () => {
  const r = runPlan(plan, [K(100, 102, 100, 101), K(95, 96, 94, 95)]);
  assert.strictEqual(r.exit, 95); assert.ok(r.R < -1);
});
test('持有到期以收盤出場', () => {
  const f = Array.from({ length: 5 }, () => K(101.5, 102, 100, 101.5)); f[0] = K(100, 102, 100, 101.5);
  const r = runPlan(plan, f);
  assert.strictEqual(r.outcome, 'neither'); assert.strictEqual(r.day, 5);
});
test('抽樣 K 棒不超過漲跌停且高低合理', () => {
  const b = makeBar(100, [1.3, 1.5, 0.5, 0.7]);
  assert.ok(b.high <= 110 && b.low >= 90 && b.high >= Math.max(b.open, b.close) && b.low <= Math.min(b.open, b.close));
});
function walk(n, seed) {
  const r = rng(seed); let p = 100; const c = [];
  for (let i = 0; i < n; i++) { p = roundTick(p * (1 + (r() - 0.5) * 0.04)); c.push(p); }
  const b = candles(c);
  for (let i = 1; i < b.length; i++) b[i].open = roundTick(b[i - 1].close * (1 + (r() - 0.5) * 0.01));
  b.forEach((x) => { x.high = Math.max(x.high, x.open, x.close); x.low = Math.min(x.low, x.open, x.close); });
  return b;
}
const wb = walk(300, 7);
test('同資料同種子結果相同，四種結果加總等於重播次數', () => {
  const p = makePlan(wb, {});
  const a = simulate(wb, p, { replays: 3000 }), b = simulate(wb, p, { replays: 3000 });
  assert.ok(a.ok, a.error);
  assert.deepStrictEqual(a.counts, b.counts);
  assert.strictEqual(Object.values(a.counts).reduce((x, y) => x + y, 0), 3000);
  assert.strictEqual(a.bands.length, p.holdDays + 1);
});
test('資料不足 120 天會拒絕', () => {
  const s = walk(80, 3);
  assert.strictEqual(simulate(s, makePlan(s, {})).ok, false);
});
test('歷史回測只算出現同型態的日子', () => {
  const h = history(wb, { entry: 'breakout', stop: 'low', targetR: 2, holdDays: 5 }, ['breakout_20d']);
  const c = h.counts;
  assert.strictEqual(c.target + c.stop + c.neither + c.no_entry, h.fired);
  for (const r of h.rows) {
    const i = wb.findIndex((b) => b.time === r.date);
    assert.ok(i >= MIN_BARS - 1 && findSetups(wb.slice(0, i + 1).map((b) => b.close)).tags.includes('breakout_20d'));
  }
});


console.log('跟進場體檢同一組價位');
test('計畫用體檢的買點、停損、目標；買點在收盤下方就是等拉回的限價單', () => {
  // 先漲到 130 再拉回到 122 附近：多頭、有支撐
  const cl = [];
  for (let i = 0; i < 80; i++) cl.push(100 + i * 0.4);
  for (let i = 0; i < 10; i++) cl.push(132 - i * 0.9);
  const bars = candles(cl.map((c) => roundTick(c, 'near')));
  const ck = priceCheck(bars);
  assert.ok(ck && ck.stop < ck.entry);
  const p = makePlan(bars, { entry: 'check', stop: 'check', target: 'check', check: ck });
  assert.ok(p.ok, (p.errors || []).join());
  assert.strictEqual(p.entry, roundTick(ck.entry, 'up'));
  assert.strictEqual(p.stop, ck.stop);
  assert.strictEqual(p.entryMode, p.entry < bars.at(-1).close ? 'limit' : 'breakout');
  if (ck.target > p.entry) assert.strictEqual(p.target, ck.target);
  assert.ok(!makePlan(bars, { entry: 'check', stop: 'check' }).ok); // 沒給體檢結果
});
test('拉回限價單：隔天低點碰到才成交，開在停損下不進場', () => {
  const plan = { entry: 100, entryMode: 'limit', stop: 95, target: 110, risk: 5, holdDays: 3 };
  assert.strictEqual(runPlan(plan, [{ open: 103, high: 104, low: 101, close: 102 }]).outcome, 'no_entry');
  assert.strictEqual(runPlan(plan, [{ open: 103, high: 104, low: 99, close: 102 }, { open: 103, high: 111, low: 102, close: 110 }]).fill, 100);
  assert.strictEqual(runPlan(plan, [{ open: 98, high: 104, low: 97, close: 102 }, { open: 103, high: 111, low: 102, close: 110 }]).fill, 98);
  assert.strictEqual(runPlan(plan, [{ open: 94, high: 96, low: 93, close: 95 }]).outcome, 'no_entry');
});

console.log(`\n${passed} 通過，${failed} 失敗`);
process.exit(failed ? 1 : 0);
