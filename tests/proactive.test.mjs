// 主動分析模組的離線測試：node tests/proactive.test.mjs
import assert from 'node:assert';
import { breadthSeries, regime, rsRanks, rotation, quadOf, upTo, journalItems } from '../lib/pulse.js';
import { trackPlan, planEvents, holdingCheck, planStats, rawBars } from '../lib/tracking.js';
import { buildBrief, mergeSame, rsItems, weakItems, rotationItems } from '../lib/brief.js';
import { fundItems } from '../lib/fund-signals.js';

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + e.message); }
}
const day = (i) => new Date(Date.UTC(2026, 6, 1) + i * 86400000).toISOString().slice(0, 10);

// 假的全市場行情：trend(id, t) 回傳當日報酬
function market(D, ids, trend) {
  const dates = [], prices = [];
  const px = Object.fromEntries(ids.map((id) => [id, 100]));
  for (let t = 0; t < D; t++) {
    dates.push(day(t));
    const p = {};
    for (const id of ids) {
      const r = t ? trend(id, t) : 0;
      px[id] = px[id] * (1 + r);
      p[id] = [Math.round(px[id] * 100) / 100, 5000, r];
    }
    prices.push(p);
  }
  return { dates, prices };
}
const IDS = Array.from({ length: 100 }, (_, i) => String(1101 + i));

console.log('大盤體質');
await test('全面上漲：站上月線比例高、新高多、判定偏積極', () => {
  const m = market(61, IDS, (id, t) => (t > 40 ? 0.01 : (Number(id) % 2 ? 0.003 : -0.003)));
  const bs = breadthSeries(m);
  assert.strictEqual(bs.length, 41);
  const t = bs.at(-1);
  assert.ok(t.above > 90 && t.nh > 50 && t.nl === 0, JSON.stringify(t));
  const r = regime(bs);
  assert.strictEqual(r.level, 'on');
});
await test('全面下跌：判定偏保守，但不拿來調整部位', () => {
  const m = market(61, IDS, (id, t) => (t > 40 ? -0.01 : 0.002));
  const r = regime(breadthSeries(m));
  assert.strictEqual(r.level, 'off'); assert.strictEqual(r.factor, undefined);
  assert.ok(r.why.some((w) => /新低/.test(w)));
});
await test('權證與 ETF 不列入', () => {
  const m = market(30, [...IDS.slice(0, 10), '0050', '030012'], () => 0.01);
  assert.strictEqual(breadthSeries(m).at(-1).n, 10);
});

console.log('相對強度');
await test('漲最多的 RS 最高、跌最多的最低，百分位在 1 到 99', () => {
  const m = market(61, IDS, (id) => (Number(id) - 1150) / 50000);
  const rs = rsRanks(m, { minValueYi: 0 });
  assert.ok(rs['1200'].rs >= 98 && rs['1101'].rs <= 2, `${rs['1200'].rs} ${rs['1101'].rs}`);
  for (const id of IDS) assert.ok(rs[id].rs >= 1 && rs[id].rs <= 99);
  assert.strictEqual(rs._meta.days, 60);
});
await test('成交值不足的股票不影響排名，但仍給分', () => {
  const m = market(61, IDS, (id) => (Number(id) - 1150) / 50000);
  m.prices.forEach((p) => { p['1200'][1] = 1; });  // 1200 只有 1 張
  const rs = rsRanks(m, { minValueYi: 0.2 });
  assert.strictEqual(rs['1200'].liquid, false);
  assert.ok(rs['1200'].rs >= 98);
});
await test('前一天的排名用截短的行情', () => {
  const m = market(61, IDS, (id) => (Number(id) - 1150) / 50000);
  const prev = rsRanks(upTo(m, 60), { minValueYi: 0 });
  assert.strictEqual(prev._meta.date, m.dates[59]);
});

console.log('題材輪動');
await test('強勢題材在領先、弱勢在落後，象限判斷正確', () => {
  const m = market(61, IDS, (id, t) => (id <= '1110' ? (t > 45 ? 0.02 : 0.004) : id <= '1120' ? -0.004 : 0));
  const rot = rotation(m, [{ name: '強', ids: IDS.slice(0, 10) }, { name: '弱', ids: IDS.slice(10, 20) }]);
  const g = Object.fromEntries(rot.map((r) => [r.name, r]));
  assert.strictEqual(g['強'].quad, 'lead');
  assert.strictEqual(g['弱'].quad, 'lag');
  assert.ok(g['強'].ex20 > 0 && g['弱'].ex20 < 0);
  assert.ok(g['強'].trail.length >= 2);
  assert.deepStrictEqual([quadOf(1, -1), quadOf(-1, 1)], ['weak', 'improve']);
});

console.log('計畫追蹤');
const plan = { pid: 'p1', id: '2330', date: day(0), entry: 101, entryMode: 'breakout', stop: 98, target: 107, targetR: 2, risk: 3, holdDays: 3 };
const K = (i, open, high, low, close) => ({ time: day(i), open, high, low, close });
await test('還沒有隔天的 K 棒 = 等待', () => assert.strictEqual(trackPlan(plan, [K(0, 100, 101, 99, 100)]).state, 'waiting'));
await test('隔天沒碰觸發價 = 沒觸發', () => assert.strictEqual(trackPlan(plan, [K(0, 100, 101, 99, 100), K(1, 100, 100.5, 99, 100)]).state, 'no_entry'));
await test('觸發後還在持有：回報 R、剩餘天數、離停損距離', () => {
  const r = trackPlan(plan, [K(1, 100, 102, 100, 102), K(2, 102, 103, 101, 103)]);
  assert.strictEqual(r.state, 'open'); assert.strictEqual(r.fill, 101); assert.strictEqual(r.left, 1);
  assert.ok(Math.abs(r.R - 2 / 3) < 1e-9);
  assert.ok(Math.abs(r.toStop - (103 / 98 - 1) * 100) < 1e-9);
});
await test('到目標、停損、到期都會結束', () => {
  assert.strictEqual(trackPlan(plan, [K(1, 100, 102, 100, 102), K(2, 103, 108, 102, 107)]).state, 'target');
  assert.strictEqual(trackPlan(plan, [K(1, 100, 102, 100, 102), K(2, 99, 99, 97, 97.5)]).state, 'stop');
  const ex = trackPlan(plan, [K(1, 100, 102, 100, 102), K(2, 102, 103, 101, 102), K(3, 102, 103, 101, 102.5), K(4, 110, 111, 109, 110)]);
  assert.strictEqual(ex.state, 'expired'); assert.strictEqual(ex.exit, 102.5); assert.strictEqual(ex.closedOn, day(3));
});
await test('狀態改變才通知；持有中接近停損另外提醒', () => {
  const open = { state: 'open', fill: 101, last: 99.5, R: -0.5, toStop: 1.5, left: 2 };
  assert.ok(/已觸發/.test(planEvents(plan, { state: 'waiting' }, open, '台積電')[0].text));
  const ev = planEvents(plan, open, open, '台積電');
  assert.strictEqual(ev.length, 1); assert.ok(/只剩 1.5%/.test(ev[0].text));
  assert.strictEqual(planEvents(plan, { state: 'stop' }, { state: 'stop', R: -1 }, 'x').length, 0);
  assert.strictEqual(planEvents(plan, open, { state: 'stop', R: -1.4 }, 'x')[0].pri, 1);
});
await test('實績統計與時光機預估比對', () => {
  const log = [
    { result: { state: 'target', R: 2 }, tm: { target: 0.3, stop: 0.3 } },
    { result: { state: 'stop', R: -1 }, tm: { target: 0.2, stop: 0.6 } },
    { result: { state: 'no_entry' } },
  ];
  const s = planStats(log);
  assert.strictEqual(s.n, 3); assert.strictEqual(s.entered, 2); assert.strictEqual(s.hitRate, 0.5);
  assert.strictEqual(s.avgR, 0.5); assert.ok(Math.abs(s.predicted - (0.5 + 0.25) / 2) < 1e-9);
});

console.log('持股檢查');
const daily = Array.from({ length: 30 }, (_, i) => ({ time: day(i), close: i < 29 ? 100 + i * 0.1 : 95 }));
await test('跌破停損、跌破月線、外資連賣、新公告都會提醒，且依急迫度排序', () => {
  const bars = daily.map((x) => ({ ...x, open: x.close, high: x.close, low: x.close }));
  const r = holdingCheck({ id: '2330', shares: 1000, cost: 100, stop: 96 }, {
    bars, daily, name: '台積電', inst: [{ foreign: -100 }, { foreign: -50 }, { foreign: -10 }],
    anns: [{ d: day(29), s: '公告本公司董事會決議事項' }],
  });
  const t = r.alerts.map((x) => x.text).join('|');
  assert.ok(/跌破你設的停損 96/.test(t) && /跌破月線/.test(t) && /外資連賣 3 天/.test(t) && /新公告/.test(t), t);
  assert.strictEqual(r.pnl, -5000);
  assert.strictEqual(r.alerts.find((x) => /停損/.test(x.text)).pri, 1);
});
await test('沒設停損時，虧損超過 10% 才提醒', () => {
  const bars = [{ time: day(0), open: 89, high: 89, low: 89, close: 89 }];
  assert.ok(/還沒設停損/.test(holdingCheck({ id: 'x', shares: 1, cost: 100 }, { bars }).alerts[0].text));
  assert.strictEqual(holdingCheck({ id: 'x', shares: 1, cost: 95 }, { bars }).alerts.length, 0);
});
await test('FinMind 原始資料轉 K 棒', () => {
  assert.deepStrictEqual(rawBars({ price: [['2026-01-02', 10, 11, 9, 10.5, 1000], ['2026-01-03', 0, 0, 0, 0, 0]] }), [{ time: '2026-01-02', open: 10, high: 11, low: 9, close: 10.5, volume: 1000 }]);
});

console.log('今天要看的三件事');
await test('依急迫度排前三，同一則只出現一次，前三名同一檔最多兩則、多的放到其他', () => {
  const items = [
    { pri: 5, kind: '大盤', text: 'a' }, { pri: 1, kind: '持股', id: '1', text: 'b' }, { pri: 2, kind: '持股', id: '1', text: 'c' },
    { pri: 2, kind: '持股', id: '1', text: 'd' }, { pri: 3, kind: '強度', id: '2', text: 'e' }, { pri: 3, kind: '強度', id: '2', text: 'e' },
  ];
  const b = buildBrief(items);
  assert.deepStrictEqual(b.top.map((x) => x.text), ['b', 'c', 'e']);
  assert.deepStrictEqual(b.rest.map((x) => x.text), ['d', 'a']);
});
await test('其他股票沒有事項時，同一檔的重要事項優先於背景資訊', () => {
  const b = buildBrief([{ pri: 1, id: '1', text: 'x' }, { pri: 2, id: '1', text: 'y' }, { pri: 2, id: '1', text: 'z' }, { pri: 5, text: '大盤' }]);
  assert.deepStrictEqual(b.top.map((x) => x.text), ['x', 'y', 'z']);
});
await test('只有背景資訊時也補滿', () => {
  assert.strictEqual(buildBrief([{ pri: 5, text: 'x' }]).top.length, 1);
});
await test('RS 跨門檻、題材換象限都會產生項目', () => {
  const it = rsItems(['1', '2'], { 1: { rs: 92, r60: 30 }, 2: { rs: 40 } }, { 1: { rs: 85 }, 2: { rs: 75 } }, (x) => 'S' + x);
  assert.strictEqual(it.length, 2);
  assert.ok(/S1 走勢進到全市場前 10%（相對強度 92）/.test(it[0].text) && /S2 相對強度從 75 掉到 40/.test(it[1].text));
  assert.strictEqual(rotationItems([{ name: 'AI', quad: 'lead', prevQuad: 'improve' }, { name: 'B', quad: 'lag', prevQuad: 'lag' }]).length, 1);
  const two = rotationItems([{ name: 'AI', quad: 'lead', prevQuad: 'improve' }, { name: '航運', quad: 'improve', prevQuad: 'lag' }]);
  assert.strictEqual(two.length, 1); assert.match(two[0].text, /AI.*、航運/);
});
await test('走勢掉到全市場最弱的 10%：剛掉進去排前面、持股更前面，過幾天往後排，回到 20 以上才解除', () => {
  const now = { 1: { rs: 7, r60: -25, liquid: true }, 2: { rs: 9, r60: -20, liquid: true }, 3: { rs: 5, r60: -30, liquid: false }, 4: { rs: 60, liquid: true } }, seen = {}, opt = { held: new Set(['1']), nameOf: (x) => 'S' + x };
  const a = weakItems(['1', '2', '3', '4'], now, seen, '2026-12-14', opt);
  assert.deepStrictEqual(a.map((x) => [x.id, x.pri, x.kind]), [['1', 1, '持股'], ['2', 2, '自選股']]); assert.match(a[0].text, /最弱的 10%/); assert.match(a[0].title, /3\.9%/);
  assert.deepStrictEqual(weakItems(['1', '2'], now, seen, '2026-12-22', opt).map((x) => x.pri), [4, 4]);
  assert.strictEqual(weakItems(['1'], { 1: { rs: 15, r60: -10, liquid: true } }, seen, '2026-12-23', opt).length, 0); assert.ok(seen['1']); // 在門檻附近來回，不算解除
  weakItems(['1'], { 1: { rs: 25, r60: 0, liquid: true } }, seen, '2026-12-24', opt); assert.ok(!seen['1']);
  assert.strictEqual(weakItems(['1'], now, seen, '2026-12-25', opt)[0].pri, 1);
});
await test('好幾檔是同一件事就合成一行，其他原因寫在名字後面；不同急迫度不混在一起', () => {
  const one = (id, why, pri = 3, kind = '自選股') => ({ pri, kind, id, name: 'S' + id, text: `S${id}：${why.join('、')}`, reasons: why.map((g) => ({ g })) });
  const m = mergeSame([one('1', ['跌破 20 日低點', '創 60 日新低']), one('2', ['創 60 日新低']), one('3', ['有新公告']), one('4', ['創 60 日新低'], 2), { pri: 1, kind: '持股', id: '5', text: 'x' }]);
  assert.deepStrictEqual(m.map((x) => x.text), ['創 60 日新低：S1（跌破 20 日低點）、S2', 'S3：有新公告', 'S4：創 60 日新低', 'x']);
  assert.deepStrictEqual(m[0].parts.map((p) => p.id), ['1', '2']); assert.strictEqual(m[0].id, undefined);
  const b = buildBrief([1, 2, 3, 4, 5, 6].map((i) => one(String(i), ['波動'], 5, '波動')).concat(one('7', ['營收'], 4)));
  assert.strictEqual(b.top[0].text, 'S7：營收'); assert.strictEqual(b.top.length + b.rest.length, 2);
  const f = fundItems('1', '甲', [{ g: '營收年增連續為負', d: '2 個月', text: '營收', ev: 'e' }]).concat(fundItems('2', '乙', [{ g: '營收年增連續為負', d: '6 個月', text: '營收', ev: 'e' }]));
  assert.strictEqual(mergeSame(f)[0].text, '營收年增連續為負：甲（2 個月）、乙（6 個月）');
});

console.log('成績單項目');
await test('RS 前後 10% 與大盤體質寫進成績單', () => {
  assert.deepStrictEqual(journalItems({ rs: 95, liquid: true }, { level: 'off' }), { rsTop: 1, mktOff: -1 });
  assert.deepStrictEqual(journalItems({ rs: 95, liquid: false }, null), {});
});

console.log(`\n${passed} 通過，${failed} 失敗`);
process.exit(failed ? 1 : 0);
