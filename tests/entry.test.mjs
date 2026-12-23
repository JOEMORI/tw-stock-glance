// 進場體檢的離線測試：node tests/entry.test.mjs
import assert from 'node:assert';
import fs from 'node:fs';
import { entryCheck, priceCheck, priceVerdict, fourPoints, entryBacktest } from '../lib/entry.js';
import { parseChart } from '../lib/yahoo.js';
import { toCandles } from '../lib/indicators.js';

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + e.message); }
}
const day = (i) => new Date(Date.UTC(2025, 0, 1) + i * 86400000).toISOString().slice(0, 10);
function mk(f, v = () => 1000, n = 200) {
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  return Array.from({ length: n }, (_, i) => {
    const c = f(i);
    const o = c * (1 + (rnd() - 0.5) * 0.01);
    return { time: day(i), open: o, high: Math.max(o, c) * 1.008, low: Math.min(o, c) * 0.992, close: c, volume: v(i) };
  });
}
// 上漲、在 120 附近整理（支撐區）、漲到 135、再回檔
const pull = (i) => (i < 100 ? 90 + i * 0.3 : i < 140 ? 120 + 2 * Math.sin(i / 3) : i < 175 ? 120 + (i - 140) * 0.45 : 135.75 - (i - 175) * 0.6);
const goodCtx = { rs: 75, regime: { level: 'on', label: '偏積極' }, chips: { score: 0, label: '多空互見', up: [], dn: [] } };

console.log('結論');
await test('回檔到支撐、上方空間夠：狀態是「沒有明顯警訊」，附參考價位，並寫明實測沒有優勢', () => {
  const c = entryCheck(mk(pull).slice(0, 195), goodCtx);
  assert.equal(c.key, 'go');
  assert.match(c.why, /支撐/);
  assert.ok(c.price.stop < c.price.close && c.price.target > c.price.close);
  assert.ok(c.price.rr >= 1.5);
  assert.equal(c.state, 'fit'); assert.equal(c.label, '沒有明顯警訊'); assert.match(c.ev, /沒有比同一天買其他股票好/);
});
await test('卡在壓力下方：先等；買點在收盤下方的支撐附近', () => {
  const c = entryCheck(mk(pull), goodCtx);
  assert.equal(c.key, 'wait');
  assert.ok(c.price.entry < c.price.close && c.price.entry === c.price.ideal);
  const rr = c.items.find((x) => x.k === 'rr');
  assert.doesNotMatch(rr.value + rr.why, /\d+\.\d/, '清單不寫倍數與價位，同一頁只有計畫那一組數字'); assert.match(rr.why, /回到買點/);
});
await test('帶量突破、上方沒有壓力：可以考慮', () => {
  const b = mk((i) => (i < 199 ? 104 + 4 * Math.sin(i / 6) + i * 0.005 : 111), (i) => (i < 199 ? 1000 : 2500));
  const c = entryCheck(b, { rs: 80, regime: { level: 'on', label: '偏積極' } });
  assert.equal(c.key, 'go');
  assert.ok(c.price.breakout);
});
await test('離月線太遠：提醒波動大，不說會跌', () => {
  const b = mk((i) => (i < 190 ? 100 + i * 0.1 : 119 + (i - 189) * 2.5));
  const c = entryCheck(b, { rs: 60 });
  assert.equal(c.key, 'wait');
  assert.equal(c.state, 'far'); assert.match(c.label, /波動大/); assert.match(c.ev, /33%/);
  assert.equal(c.items.find((x) => x.k === 'bias').status, 'warn');
});
await test('下跌趨勢：標示狀態，並寫明約一半的股票其實表現較好', () => {
  const c = entryCheck(mk((i) => 200 - i * 0.5), {});
  assert.equal(c.key, 'no'); assert.equal(c.state, 'down'); assert.match(c.ev, /一半/);
});
await test('價格面可以，但走勢太弱：降為先等；大盤偏保守只提醒，不降級也不打折', () => {
  const c = entryCheck(mk(pull).slice(0, 195), { ...goodCtx, rs: 20 });
  assert.equal(c.key, 'wait');
  assert.match(c.why, /相對強度/);
  const d = entryCheck(mk(pull).slice(0, 195), { ...goodCtx, regime: { level: 'off', label: '偏保守' } }), m = d.items.find((x) => x.k === 'market');
  assert.equal(d.key, 'go'); assert.equal(m.status, 'warn'); assert.doesNotMatch(m.why, /折/); assert.equal(d.factor, undefined);
});
await test('三項以上不理想：先別進', () => {
  const b = mk((i) => (i < 190 ? 100 + i * 0.1 : 119 + (i - 189) * 2.5));
  const c = entryCheck(b, { rs: 20, fund: { status: 'bad', value: '衰退', why: 'x' }, chips: { score: -3, label: '籌碼偏空', up: [], dn: [{ t: 'x' }] } });
  assert.equal(c.key, 'no');
});

console.log('檢查項目');
await test('九項都有，缺資料標示 na', () => {
  const c = entryCheck(mk(pull).slice(0, 195), {});
  assert.deepEqual(c.items.map((x) => x.k), ['trend', 'bias', 'rr', 'vol', 'chips', 'market', 'rs', 'fund', 'events']);
  assert.equal(c.items.find((x) => x.k === 'fund').status, 'na');
  assert.equal(c.items.find((x) => x.k === 'chips').status, 'na');
  assert.equal(c.items.find((x) => x.k === 'events').status, 'ok');
  const e = entryCheck(mk(pull).slice(0, 195), { events: [{ date: '2026-11-25', t: '法說會' }] });
  assert.equal(e.items.find((x) => x.k === 'events').status, 'warn');
});
await test('四大買賣點（twstock）', () => {
  const b = mk((i) => 100 + i * 0.1).slice(0, 30);
  // 最後一天量增收紅
  b[29] = { ...b[29], open: b[29].close * 0.98, volume: 2000 };
  const f = fourPoints(b);
  assert.ok(f.buy.includes('量增收紅'));
  assert.ok(f.buy.includes('3 日均價在 6 日均價之上'));
  const d = mk((i) => 100 - i * 0.1).slice(0, 30);
  d[29] = { ...d[29], open: d[29].close * 1.02, volume: 2000 };
  assert.ok(fourPoints(d).sell.includes('量增收黑'));
});
await test('資料不足時不判斷', () => {
  assert.equal(priceCheck(mk(pull).slice(0, 50)), null);
  assert.equal(entryCheck(mk(pull).slice(0, 50), {}), null);
  assert.equal(priceVerdict(null), null);
});

console.log('歷史回測');
await test('台積電兩年：回測結構與合理範圍', () => {
  const r = parseChart(JSON.parse(fs.readFileSync(new URL('./fixtures/yahoo_2330.json', import.meta.url), 'utf8')), Date.UTC(2026, 10, 19));
  const bt = entryBacktest(toCandles(r.rows));
  assert.equal(bt.hold, 20);
  assert.ok(bt.all.n > 300);
  assert.ok(bt.go.n > 0 && bt.go.n <= bt.goDays, '連續好幾天的訊號只算第一天');
  for (const s of [bt.go, bt.all]) {
    assert.ok(s.target + s.stop <= 1 + 1e-9);
    assert.ok(s.tradeRetNet < s.tradeRet, '扣除一張來回手續費與交易稅後，淨報酬應低於毛報酬');
  }
});

console.log(`\n${passed} 通過，${failed} 失敗`);
process.exit(failed ? 1 : 0);
