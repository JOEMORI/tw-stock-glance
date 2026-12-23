// 籌碼分析與分點解析的離線測試：node tests/chips.test.mjs
// 分點頁面 fixture 是 2026/11/17 從富邦主力進出存下的真實頁面（Big5）。
import assert from 'node:assert';
import fs from 'node:fs';
import { parsePeriod, parseBcd, parseDetail, isForeignBroker } from '../lib/broker.js';
import { instStats, instEvent, marginStats, marginCost, sblStats, dayTraderScore, brokerStats, chipSignals, chipVerdict, chipJournal, chipBriefItems, CHIP_JKEYS } from '../lib/chips.js';
import { JKEYS } from '../lib/journal.js';

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + e.message); }
}
const fx = (f) => new TextDecoder('big5').decode(fs.readFileSync(new URL('./fixtures/' + f, import.meta.url)));
const day = (i) => new Date(Date.UTC(2025, 0, 1) + i * 86400000).toISOString().slice(0, 10);
function candles(n, f = (i) => 100 + i * 0.1, vol = () => 1000) {
  return Array.from({ length: n }, (_, i) => ({ time: day(i), open: f(i), high: f(i), low: f(i), close: f(i), volume: vol(i) }));
}

console.log('分點頁面解析');
await test('近一日前 15 大：買賣各 15 家、合計與平均成本', () => {
  const p = parsePeriod(fx('zco_2330_1d.html'));
  assert.equal(p.date, '2026-11-17');
  assert.equal(p.buy.length, 15);
  assert.equal(p.sell.length, 15);
  assert.equal(p.sumBuy, 17050);
  assert.equal(p.sumSell, 23837);
  assert.equal(p.avgBuy, 2201.78);
  assert.deepEqual(p.buy[0], { name: '永豐金證券', b: '0039004100300030', bhid: '9A00', buy: 4840, sell: 634, net: 4206, pct: 7.02 });
  assert.equal(p.sell[0].name, '台灣摩根士丹利');
  assert.equal(p.sell[0].net, -12597);
  // 頁面上的合計是各家加總（四捨五入差幾張）
  assert.ok(Math.abs(p.buy.reduce((s, x) => s + x.net, 0) - p.sumBuy) < 10);
});
await test('近 20 日頁與上櫃股票也能解析', () => {
  const p = parsePeriod(fx('zco_2330_20d.html'));
  assert.equal(p.buy.length, 15);
  assert.ok(p.sumBuy > 17050);
  const q = parsePeriod(fx('zco_6488_1d.html'));
  assert.equal(q.buy.length, 15);
  assert.ok(q.sell.every((x) => x.net < 0));
});
await test('每日主力買賣超：年份推算、跨年', () => {
  const b = parseBcd(fs.readFileSync(new URL('./fixtures/czco_2330.txt', import.meta.url), 'utf8'), '2026-11-18');
  assert.equal(b.length, 45);
  assert.deepEqual(b.at(-2), { date: '2026-11-17', close: 2170, net: -6787 });
  // 11/17 的主力買賣超 = 近一日頁的合計買超減合計賣超
  assert.equal(b.at(-2).net, 17050 - 23837);
  const y = parseBcd('1230,1231,0102 1,2,3 5,-6,7', '2027-01-05');
  assert.deepEqual(y.map((x) => x.date), ['2026-12-30', '2026-12-31', '2027-01-02']);
  assert.deepEqual(parseBcd('', '2026-11-18'), []);
  assert.deepEqual(parseBcd('<html>錯誤</html>', '2026-11-18'), []);
});
await test('分點逐日明細', () => {
  const d = parseDetail(fx('zco0_2330_9268.html'));
  assert.equal(d.length, 115);
  assert.deepEqual(d.at(-1), { date: '2026-11-17', buy: 5095, sell: 2144, net: 2951 });
  assert.ok(d[0].date < d.at(-1).date);
});
await test('外資券商辨識', () => {
  for (const n of ['台灣摩根士丹利', '美商高盛', '港商麥格理', '花旗環球', '美林', '新加坡商瑞銀']) assert.ok(isForeignBroker(n), n);
  for (const n of ['元大證券', '凱基-台北', '富邦-建國', '永豐金證券']) assert.ok(!isForeignBroker(n), n);
});

console.log('隔日沖傾向');
await test('大買隔天就賣掉：判為隔日沖；買了抱著：偏波段', () => {
  const dates = Array.from({ length: 60 }, (_, i) => day(i));
  const flip = [], hold = [];
  for (let i = 0; i < 60; i += 4) {
    flip.push({ date: dates[i], buy: 500, sell: 0, net: 500 }, { date: dates[i + 1], buy: 0, sell: 480, net: -480 });
    hold.push({ date: dates[i], buy: 500, sell: 0, net: 500 }, { date: dates[i + 1], buy: 50, sell: 20, net: 30 });
  }
  const a = dayTraderScore(flip, dates);
  assert.equal(a.verdict, 'flip');
  assert.ok(a.rate > 0.9);
  assert.equal(dayTraderScore(hold, dates).verdict, 'hold');
  assert.equal(dayTraderScore(flip.slice(0, 4), dates).verdict, 'few');
});
await test('真實明細也算得出結果', () => {
  const d = parseDetail(fx('zco0_2330_9268.html'));
  const s = dayTraderScore(d, d.map((x) => x.date));
  assert.ok(s.n >= 5);
  assert.ok(['flip', 'short', 'hold'].includes(s.verdict));
});

console.log('三大法人');
await test('累計、佔成交量、買超均價、土洋', () => {
  const daily = candles(80, (i) => 100 + i);
  const inst = daily.map((x, i) => ({ date: x.time, foreign: i >= 70 ? 100 : -10, trust: i >= 75 ? 50 : 0, dealer: 0 }));
  const s = instStats(inst, daily, { issued: 10000 });
  assert.equal(s.w5.f, 500);
  assert.equal(s.w5.t, 250);
  assert.equal(s.w5.fPct, 10); // 500 ÷ 5000
  assert.equal(s.fs.n, 10);
  assert.equal(s.tuyang, 1);
  // 外資近 20 日只在第 70 到 79 天買超，均價是那 10 天收盤平均
  assert.equal(Math.round(s.fCost.cost * 10) / 10, 174.5);
  assert.equal(s.trustShare, 2.5); // 60 日投信買超 250 張 ÷ 10000 張
});
await test('土洋對作與量太小不算', () => {
  const daily = candles(30);
  const opp = daily.map((x) => ({ date: x.time, foreign: 50, trust: -50, dealer: 0 }));
  assert.equal(instStats(opp, daily).tuyang, 0);
  const tiny = daily.map((x) => ({ date: x.time, foreign: 5, trust: 5, dealer: 0 }));
  assert.equal(instStats(tiny, daily).tuyang, null);
});
await test('事件研究：外資大買後股價上漲的股票，平均報酬高於全部日子', () => {
  // 每 10 天外資大買一次，之後 5 天每天漲 1%；其他日子平盤
  const n = 300;
  const px = [100];
  for (let i = 1; i < n; i++) px.push(px[i - 1] * (i % 10 >= 1 && i % 10 <= 5 ? 1.01 : 1));
  const daily = candles(n, (i) => px[i]);
  const inst = daily.map((x, i) => ({ date: x.time, foreign: i % 10 === 0 ? 300 : (i % 7) - 3, trust: 0, dealer: 0 }));
  const e = instEvent(inst, daily, 'foreign');
  assert.ok(e.buy.n >= 8);
  assert.ok(e.buy.avg > 4.5 && e.buy.avg > e.base + 2);
  assert.equal(e.buy.win, 1);
  assert.equal(instEvent(inst.slice(0, 40), daily, 'foreign'), null);
});

console.log('融資融券、借券');
await test('價跌資增、券資比、使用率、軋空', () => {
  const daily = candles(30, (i) => (i < 25 ? 100 : 100 - (i - 24) * 2));
  const mg = daily.map((x, i) => ({ date: x.time, fin: i < 25 ? 1000 : 1000 + (i - 24) * 30, short: 100, lim: 2000, off: 50 }));
  const m = marginStats(mg, daily);
  assert.equal(m.div5.key, 'catch');
  assert.equal(m.util, (1150 / 2000) * 100);
  assert.equal(m.dayTrade, 5);
  const sig = chipSignals({ margin: m, lastDate: daily.at(-1).time });
  assert.ok(sig.some((s) => s.key === 'mDiv' && s.d === -1));
  // 漲、融券增加、券資比高：軋空條件
  const up = candles(30, (i) => 100 + i);
  const mg2 = up.map((x, i) => ({ date: x.time, fin: 2000, short: 600 + i * 10 }));
  const m2 = marginStats(mg2, up);
  assert.ok(m2.squeeze);
  assert.ok(chipSignals({ margin: m2 }).some((s) => s.key === 'squeeze'));
});
await test('融資估計成本與維持率', () => {
  // 融資都在 100 元時增加，之後股價跌到 70：維持率約 70 ÷ 60 = 117%
  const daily = candles(150, (i) => (i < 100 ? 100 : 70));
  const mg = daily.map((x, i) => ({ date: x.time, fin: i < 100 ? 1000 + i * 10 : 1990 }));
  const c = marginCost(mg, daily);
  assert.equal(Math.round(c.cost), 100);
  assert.equal(Math.round(c.ratio), 117);
  assert.equal(Math.round(c.callPrice), 78);
  const sig = chipSignals({ margin: marginStats(mg, daily) });
  assert.ok(sig.some((s) => s.key === 'mCall'));
  assert.equal(marginCost(mg.slice(0, 50), daily), null);
});
await test('借券賣出：餘額、變化、約幾天成交量', () => {
  const daily = candles(30);
  const sbl = daily.map((x, i) => ({ date: x.time, bal: i < 25 ? 2000 : 3000 }));
  const s = sblStats(sbl, daily);
  assert.equal(s.c5.lots, 1000);
  assert.equal(s.days, 3);
  const m = marginStats(daily.map((x) => ({ date: x.time, fin: 1000, short: 10 })), daily, { sbl });
  assert.ok(chipSignals({ margin: m }).some((x) => x.key === 'sblUp'));
});
await test('停券期間：取今天以後最近一次', () => {
  const daily = candles(10);
  const m = marginStats(daily.map((x) => ({ date: x.time, fin: 10, short: 1 })), daily, { susp: [{ date: '2026-06-05', end: '2026-06-10', reason: '除息' }, { date: '2026-12-01', end: '2026-12-05', reason: '股東會' }], today: '2026-11-18' });
  assert.equal(m.susp.reason, '股東會');
});
await test('舊資料不出訊號（融資還沒公布今天的）', () => {
  const daily = candles(30, (i) => (i < 25 ? 100 : 90));
  const mg = daily.slice(0, -1).map((x, i) => ({ date: x.time, fin: i < 24 ? 1000 : 1200, short: 1 }));
  const m = marginStats(mg, daily);
  assert.equal(chipSignals({ margin: m, lastDate: daily.at(-1).time }).length, 0);
});

console.log('分點統計與訊號');
await test('集中度、主力連買、隔日沖分點大買', () => {
  const p1 = parsePeriod(fx('zco_2330_1d.html'));
  const daily = candles(30, () => 2170, () => 60000).map((x, i) => ({ ...x, time: '2026-10-' + String(i + 1).padStart(2, '0') }));
  daily.push({ time: '2026-11-17', open: 2170, high: 2170, low: 2170, close: 2170, volume: 60000 });
  const top = p1.buy[0];
  const det = {};
  // 給第一名分點一段隔日沖的明細
  const td = daily.map((x) => x.time);
  const rows = [];
  for (let i = 0; i < 28; i += 3) rows.push({ date: td[i], buy: 900, sell: 0, net: 900 }, { date: td[i + 1], buy: 0, sell: 880, net: -880 });
  det[top.bhid + '/' + top.b] = { at: 0, rows };
  const brk = { daily: daily.slice(-4).map((x, i) => ({ date: x.time, net: 1000 + i })), p: { 1: p1 }, det };
  const b = brokerStats(brk, daily, { isForeign: isForeignBroker });
  assert.equal(b.streak.n, 4);
  assert.equal(Math.round(b.per[1].conc * 10) / 10, Math.round(((17050 - 23837) / 60000) * 1000) / 10);
  assert.equal(b.per[1].buy[0].dt.verdict, 'flip');
  assert.ok(b.per[1].sell[0].foreign);
  assert.ok(b.per[1].fNet < 0);
  const sig = chipSignals({ broker: b, lastDate: '2026-11-17' });
  assert.ok(sig.some((s) => s.key === null && /主力連 4 買/.test(s.t)));
  // 永豐金 4206 張 ÷ 合計買超 17050 = 25%，未達 30%，不算隔日沖大買
  assert.ok(!sig.some((s) => s.key === 'dayTr'));
});

console.log('整合');
await test('總評、成績單鍵、三件事', () => {
  const sig = [{ t: 'a', d: 1, key: 'tuyang', kind: 'event' }, { t: 'b', d: 1, key: 'conc', kind: 'event' }, { t: 'c', d: 0, key: null, kind: 'state' }];
  assert.equal(chipVerdict(sig).label, '籌碼偏多');
  assert.deepEqual(chipJournal(sig), { tuyang: 1, conc: 1 });
  for (const k of Object.keys(CHIP_JKEYS)) assert.ok(JKEYS[k], '成績單少了 ' + k);
  const it = chipBriefItems('2330', '台積電', [{ t: '價跌資增', d: -1, key: 'mDiv', kind: 'event' }], { holding: true });
  assert.equal(it[0].pri, 3);
  assert.equal(chipBriefItems('2330', '台積電', [{ t: '價跌資增', d: -1, key: 'mDiv', kind: 'event' }])[0].pri, 5); // 沒有足夠歷史可以驗證，只當背景資訊
  assert.deepEqual(chipBriefItems('2330', '台積電', sig.slice(2)), []);
});

console.log(`\n${passed} 通過，${failed} 失敗`);
process.exit(failed ? 1 : 0);
