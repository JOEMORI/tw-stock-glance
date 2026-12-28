import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseMis } from '../lib/intraday.js';
import { nextPace, paceText, FAST, SLOW, makeBasket, baseOf, whyLive, whyParts, whyText, pastText, PAST, idxEvents, preRow, preNotice, parseFutSide, parseTaifex, nightText, liveNotice, splitNotices, batchNotice, HOLD_MS, quoteAt, lagSec, lagText } from '../lib/live-calc.js';
import { daySeries, hasHole, spans, stockLog, indexLog, bigMoves, sortLog, logSummary } from '../lib/livelog.js';
import { indexHTML, rowHTML, orderRows, preHTML, logHTML, pipHTML } from '../lib/live-view.js';

const D = '2026-12-16', tw = (h, m, s = 0) => Date.UTC(2026, 11, 16, h - 8, m, s);

test('多久問一次：偶爾擋一次只停 30 秒；十分鐘內又被擋就慢一倍，順利五次再加快', () => {
  const M = 60e3, ok = (p, n, t = 0) => { for (let i = 0; i < n; i++) p = nextPace(p, true, t, D); return p; };
  let p = nextPace(null, true, 0, D);
  assert.equal(p.every, FAST);
  p = nextPace(p, false, 100 * M, D);
  assert.deepEqual([p.every, p.until], [FAST, 100 * M + 30e3], '第一次：速度不變，停 30 秒');
  assert.equal(nextPace(ok(p, 9), false, 120 * M, D).every, FAST, '隔了 20 分鐘才又一次，也當作偶爾');
  p = nextPace(p, false, 105 * M, D);
  assert.deepEqual([p.every, p.until], [40e3, 105 * M + 40e3], '這段時間完全不問');
  p = ok(p, 5);
  assert.equal(p.every, 30e3, '20 秒時一直被擋，當天最快只回到 30 秒');
  assert.equal(ok(p, 20).every, 30e3);
  for (let i = 0; i < 9; i++) p = nextPace(p, false, (106 + i) * M, D);
  assert.deepEqual([p.every, p.floor], [SLOW, 60e3]);
  assert.equal(nextPace(p, true, 0, '2026-12-17').every, FAST, '隔天重來');
  assert.equal(paceText(20e3), '每 20 秒');
  assert.equal(paceText(80e3), '每 80 秒');
  assert.equal(paceText(180e3), '每 3 分鐘');
});

// 120 檔：電子 80 檔、傳產 40 檔，成交值由大到小
const prices = {}, fine = {};
for (let i = 0; i < 120; i++) { const id = String(1100 + i); prices[id] = [100, 1000 - i, 0]; fine[id] = i < 80 ? '電子' : '傳產'; }
test('抽樣：每類依檔數抽八分之一，用該類檔數加權；同業是成交值最大的幾檔、不含自己', () => {
  const b = makeBasket(prices, fine, ['1100', '1190'], () => 'twse', { part: 2 });
  assert.equal(Object.keys(b.w).length, 60);
  assert.equal(Math.round(Object.values(b.w).reduce((a, x) => a + x, 0)), 120, '權重加起來等於全部檔數');
  assert.equal(b.peers['1100'].length, 15);
  assert.ok(!b.peers['1100'].includes('1100'));
  assert.equal(b.cat['1190'], '傳產');
  assert.ok(b.list.every((x) => x.type === 'twse'));
  assert.equal(makeBasket({ 2330: [100, 100, 0] }, {}, []), null, '前一天資料不完整就不算');
  const small = makeBasket(prices, fine, Object.keys(prices), () => '', { part: 2, cap: 70 });
  assert.ok(small.peers['1100'].length < 15, '超過上限時同業少抓一點');
});
test('為什麼動：市場、同業、自己相加等於漲跌；大盤這幾分鐘動了多少會跟著補', () => {
  const b = makeBasket(prices, fine, ['1100'], () => '', { part: 2 }), q = {};
  for (const { id } of b.list) q[id] = { price: fine[id] === '電子' ? 102 : 99, prev: 100 };
  const base = baseOf(b, q, 0, 1);
  assert.ok(Math.abs(base.mkt - (80 * 2 - 40) / 120) < 0.05);
  assert.ok(Math.abs(base.peer['1100'] - 2) < 1e-9);
  const w = whyLive(-3, base, '1100', 1);
  assert.ok(Math.abs(w.mkt + w.peer + w.own + 3) < 1e-9);
  assert.equal(w.why.k, 'own');
  assert.ok(Math.abs(whyLive(-3, base, '1100', 0).mkt - (base.mkt - 1)) < 1e-9, '大盤又跌 1%，市場也跟著少 1%');
  assert.deepEqual(whyParts(whyLive(5, { mkt: 1, peer: {}, idx: null }, 'x')), ['市場 +1.0', '自己 +4.0']);
  assert.equal(whyText(whyLive(0.5, base, '1100')), '', '漲跌不大就不講原因');
  assert.equal(whyLive(1, null, 'x'), null);
  const few = Object.fromEntries(Object.entries(q).slice(0, 10));
  assert.equal(baseOf(b, few, 0), null, '拿到不到六成就不算');
});
test('過去結果：一開盤就跌破和盤中跌破用不同數字；自己設的提醒價沒有歷史數字', () => {
  assert.equal(pastText({ key: 'sup' }), PAST.sup);
  assert.equal(pastText({ key: 'sup', gap: true }), PAST.supGap);
  assert.equal(pastText({ key: 'resLow', gap: true }), PAST.resGap);
  assert.equal(pastText({ key: 'pstop1' }), PAST.stop);
  assert.equal(pastText({ key: 'dn5' }), PAST.dn5);
  assert.equal(pastText({ key: 'idx3' }), PAST.idx3);
  assert.equal(pastText({ key: 'idxfast10' }), PAST.idxfast);
  for (const k of ['above', 'below', 'pentry0', 'ptarget0']) assert.equal(pastText({ key: k }), '');
});
test('大盤急跌：2%、3%、4%，或半小時內跌 1%；剛開盤五分鐘不算急跌', () => {
  const q = (price) => ({ price, prev: 10000 });
  assert.deepEqual(idxEvents(q(9850), [], tw(10, 0)), []);
  assert.equal(idxEvents(q(9790), [], tw(10, 0))[0].key, 'idx2');
  assert.equal(idxEvents(q(9690), [], tw(10, 0))[0].pri, 1);
  const pts = [[tw(9, 1), 10000, 10000, 10000], [tw(9, 10), 9950, 9950, 9960]];
  assert.deepEqual(idxEvents(q(9880), pts, tw(9, 20)), [], '9:05 以前的點不拿來比');
  const e = idxEvents(q(9850), pts, tw(9, 20));
  assert.equal(e[0].key, 'idxfast9');
  assert.equal(e[0].t, '大盤 10 分鐘內跌 1.1%');
  assert.deepEqual(idxEvents(q(9850), pts, tw(9, 50)), [], '超過半小時前的高點不算');
  assert.deepEqual(idxEvents(null, []), []);
});
test('開盤前：試撮碰到價位，說法是「低於」不是「跌破」；試撮超出漲跌停就當作沒有', () => {
  const ref = { name: '甲', sup: 95, res: 110, prev: 100 }, q = { trial: 94, prev: 100, up: 110, down: 90, bid: 94, ask: 94 };
  const r = preRow('1', ref, q, { holding: { stop: 96 } });
  assert.deepEqual(r.events.map((e) => e.t), ['低於持股停損 96.00', '低於支撐 95.00']);
  assert.equal(preRow('1', ref, { ...q, trial: 109 }).events.length, 0, '漲跌 5% 不另外講，數字已經有了');
  assert.equal(preRow('1', ref, { ...q, trial: 130 }).wait, true);
  assert.equal(preRow('1', ref, null).wait, true);
  const n = preNotice([r, preRow('2', { name: '乙', prev: 100 }, { ...q, trial: 101 })], { pct: -1.2 });
  assert.equal(n.title, '開盤前：台指期 −1.2%');
  assert.match(n.message, /^甲 試撮 94\.00（−6\.0%），低於持股停損 96\.00\n試撮會變/);
  assert.equal(preNotice([preRow('2', { name: '乙', prev: 100 }, { ...q, trial: 101 })], { pct: 0.3 }), null, '沒事就不吵');
  assert.ok(preNotice([], { pct: 1.8 }), '台指期大漲大跌也提醒');
  const sup = preRow('3', { name: '丙', sup: 95, prev: 100 }, q);
  assert.equal(preNotice([sup], null, { all: false }), null, '關掉收盤後通知時，支撐壓力不吵');
});
test('開盤前：計畫價、提醒價也只說在上面還是下面，不說可以進場', () => {
  const ref = { name: '甲', prev: 100 }, q = (trial) => ({ trial, prev: 100, up: 110, down: 90 }), t = (trial, ctx) => preRow('1', ref, q(trial), ctx).events.map((e) => e.t);
  assert.deepEqual(t(104, { plans: [{ entry: 103 }] }), ['在計畫觸發價 103.0 以上']);
  assert.deepEqual(t(97, { plans: [{ entry: 98, entryMode: 'limit' }] }), ['在計畫買價 98.00 以下']);
  assert.deepEqual(t(96, { plans: [{}, { entered: true, stop: 96, target: 120 }] }), ['在計畫停損 96.00 以下']);
  assert.deepEqual(t(104, { plans: [{ entered: true, stop: 90, target: 104 }] }), ['在計畫目標 104.0 以上']);
  assert.deepEqual(t(104, { alert: { above: 103 } }), ['高於提醒價 103.0']);
  assert.deepEqual(t(96, { alert: { below: 97 } }), ['低於提醒價 97.00']);
  for (const ctx of [{ plans: [{ entry: 103 }] }, { alert: { above: 103 } }]) assert.doesNotMatch(preNotice([preRow('1', ref, q(104), ctx)], null).message, /碰到|突破|進場/);
});
// 2026-12-28 開盤前後從證交所拿到的真實回應，欄位沒有改過
const REAL = JSON.parse(fs.readFileSync(new URL('./fixtures/mis_open_20261228.json', import.meta.url), 'utf8')), D28 = '2026-12-28';
const realSnap = (hms) => { const q = parseMis(REAL[hms]); return { at: Date.parse(`${D28}T${hms}+08:00`), date: D28, q, qt: quoteAt(q, D28) }; };
test('真實的試撮：日期是今天，沒有開盤價，試撮價和量在自己的欄位；開盤後就沒有試撮價', () => {
  const a = realSnap('08:58:45').q, b = realSnap('09:05:33').q;
  assert.deepEqual([a[2330].date, a[2330].open, a[2330].trial, a[2330].trialVol, a[2330].vol], ['20261228', null, 2080, 633, 0]);
  assert.equal(a.t00.price, null, '9 點前沒有指數');
  assert.deepEqual([b[2330].open, b[2330].price, b[2330].trial, b[2330].trialVol, b[2330].vol], [2100, 2110, null, 0, 1306], 'z 是「-」時用最後一筆成交');
  assert.equal(b.t00.price, 38135.88);
  const r = preRow('2603', { name: '長榮', prev: 256, sup: 255, res: 262 }, a[2603], { holding: { stop: 254.5 } });
  assert.deepEqual([r.price, r.chgPct.toFixed(2), r.events.map((e) => e.t)], [254.5, '-0.59', ['低於持股停損 254.5', '低於支撐 255.0']]);
});
test('交易所慢了多少：幾秒的不提，慢 45 秒以上寫出價格是幾點的；9:01 前、13:25 後不算', () => {
  assert.equal(lagText(realSnap('08:42:12')), ''); assert.equal(lagText(realSnap('08:58:45')), '');
  const s = realSnap('09:05:33');
  assert.equal(lagSec(s), 78); assert.equal(lagText(s), '價格是 09:04:15 的（證交所慢 78 秒）');
  assert.equal(lagText({ ...s, at: s.at - 34e3 }), '', '慢 44 秒');
  assert.equal(lagText({ ...s, at: s.at + 120e3 }), '價格是 09:04:15 的（證交所慢 3 分鐘）');
  assert.equal(lagText({ ...s, at: Date.parse(D28 + 'T13:26:00+08:00') }), '', '收盤前集合競價');
  assert.equal(lagText({ ...s, qt: null }), ''); assert.equal(lagText(null), ''); assert.equal(quoteAt(s.q, '2026-12-29'), null, '不是當天的');
  const row = { name: '甲', price: 95, chgPct: -5 }, ev = [{ key: 'stop', pri: 1, t: '跌破持股停損 96.00' }];
  assert.match(liveNotice(row, ev, null, lagText(s)).message, /^跌破持股停損 96\.00\n[^]*\n價格是 09:04:15 的（證交所慢 78 秒）$/);
  assert.doesNotMatch(liveNotice(row, ev, null).message, /價格是/);
  assert.match(batchNotice([{ id: '1', evs: ev }], { 1: row }, -1, null, lagText(s)).message, /\n價格是 09:04:15 的（證交所慢 78 秒）$/);
});
test('台指期：證交所日盤、期交所夜盤挑成交量最大的月份', () => {
  const d = parseFutSide({ msgArray: [{ c: 'TX017', d: '20261224', t: '13:45:00', y: '37364.00', z: '38306.00' }] });
  assert.equal(d.price, 38306); assert.equal(d.pct.toFixed(2), '2.52'); assert.equal(d.date, '2026-12-24'); assert.equal(d.time, '13:45');
  assert.equal(parseFutSide({ msgArray: [] }), null);
  const n = parseTaifex({ RtData: { QuoteList: [
    { SymbolID: 'TXF-P', CRefPrice: '38040.02', CLastPrice: '' },
    { SymbolID: 'TXFB7-M', CRefPrice: '38400', CLastPrice: '38410', CTotalVolume: '20', CDate: '20261224', CTime: '190800' },
    { SymbolID: 'TXFA7-M', CRefPrice: '38287.00', CLastPrice: '38301.00', CTotalVolume: '3873', CDate: '20261224', CTime: '190818' }] } });
  assert.equal(n.price, 38301); assert.equal(n.time, '19:08'); assert.equal(n.night, true);
  assert.equal(parseTaifex({}), null);
  assert.match(nightText(-1.3), /98%/); assert.match(nightText(0.3), /81%/);
});
test('通知：急的馬上發；不急的十分鐘內併成一則', () => {
  const f = (id, key, pri, t) => ({ id, name: id, ev: { key, pri, d: -1, t } });
  let r = splitNotices([f('A', 'stop', 1, '跌破持股停損 96'), f('B', 'suptest', 3, '回測支撐 50.00，目前守住（跌破就算失守）')], null, 1000 * 60e3, D);
  assert.deepEqual(r.now.map((x) => x.id), ['A']);
  assert.deepEqual(r.batch.map((x) => x.id), ['B'], '太久沒發，第一則馬上發');
  r = splitNotices([f('B', 'sup', 3, '跌破支撐 50.00'), f('C', 'dn5', 3, '大跌 5.1%')], r.pend, 1001 * 60e3, D);
  assert.equal(r.now.length + r.batch.length, 0, '一分鐘前才發過，先收著');
  r = splitNotices([f('B', 'suptest', 3, '回測支撐'), f('C', 'limitDown', 2, '跌停')], r.pend, 1002 * 60e3, D);
  const end = splitNotices([], r.pend, 1000 * 60e3 + HOLD_MS, D);
  assert.deepEqual(end.batch.map((x) => [x.id, x.evs.map((e) => e.key).join()]).sort(), [['B', 'sup'], ['C', 'limitDown']], '後來更進一步的只留最後那句');
  assert.equal(end.pend.list.length, 0);
  assert.equal(splitNotices([], r.pend, 1003 * 60e3, D, true).batch.length, 2, '收盤前全部發出去');
  assert.equal(splitNotices([], r.pend, 1003 * 60e3, '2026-12-17').batch.length, 0, '隔天清空');
  const rows = { B: { name: '乙', price: 49, chgPct: -3 }, C: { name: '丙', price: 90, chgPct: -5.2 } };
  const n = batchNotice([{ id: 'B', evs: [{ key: 'sup', t: '跌破支撐 50.00' }] }, { id: 'C', evs: [{ key: 'dn5', t: '大跌 5.1%' }] }], rows, -1, { mkt: -0.5, idx: -0.8 });
  assert.equal(n.title, '盤中提醒：2 檔');
  assert.equal(n.message, '乙 49.00（−3.0%）跌破支撐 50.00\n丙 90.00（−5.2%）跌超過 5%\n大盤 −1.0%，全部股票平均 −0.7%');
});
test('通知內容：發生什麼、是市場還是它自己、過去怎樣', () => {
  const w = whyLive(-4, { mkt: 0.2, peer: { A: 0.5 }, idx: null }, 'A');
  const n = liveNotice({ name: '甲', price: 96, chgPct: -4 }, [{ key: 'sup', t: '跌破支撐 97.00' }], w);
  assert.equal(n.title, '甲 96.00　−4.0%');
  assert.deepEqual(n.message.split('\n'), ['跌破支撐 97.00', '市場 +0.2、同業 +0.3、自己 −4.5，主要是自己的因素', PAST.sup]);
  assert.equal(liveNotice({ name: '甲', price: 99, chgPct: -1 }, [{ key: 'below', t: '跌破提醒價 100' }], null).message, '跌破提醒價 100');
});

// ---------- 記事 ----------
const pt = (h, m, p, lo = p, hi = p) => ({ t: tw(h, m), p, lo, hi });
test('走勢合併：5 分鐘線蓋住的時段用它，之後接自己記的；只留那天的交易時間', () => {
  const bars = [[tw(9, 0), 100, 102, 99, 101], [tw(9, 5), 101, 101, 98, 98]];
  const s = daySeries(bars, [[tw(9, 3), 1], [tw(9, 12), 97, 96, 98], [tw(14, 30), 5], [tw(9, 0) - 86400e3, 7]], D);
  assert.deepEqual(s.map((x) => x.p), [101, 98, 97]);
  assert.deepEqual([s[2].lo, s[2].hi], [96, 98]);
});
test('有沒有漏記：中間空了超過 6 分鐘才去補；最近 25 分鐘的先不管', () => {
  const every = (a, b, k = 1) => { const o = []; for (let m = a; m <= b; m += k) o.push([tw(0, 0) + m * 60e3]); return o; };
  const now = tw(11, 0);
  assert.equal(hasHole(every(541, 660), D, now), false);
  assert.equal(hasHole(every(560, 660), D, now), true, '9 點 20 分才開始記');
  assert.equal(hasHole([...every(541, 580), ...every(600, 660)], D, now), true);
  assert.equal(hasHole(every(541, 636), D, now), false, '只缺最近 24 分鐘');
  assert.equal(hasHole([], D, tw(9, 20)), false, '剛開盤，5 分鐘線也還沒有');
  assert.equal(hasHole(every(541, 810), D, tw(20, 0)), false);
  assert.equal(hasHole(every(541, 700), D, tw(20, 0)), true);
});
test('跌破與站回：來回不到 0.2% 算同一段；最後的價位在上面就算站回', () => {
  const s = [pt(9, 0, 101), pt(9, 10, 99.5), pt(9, 20, 100.1), pt(9, 30, 99.8), pt(9, 40, 100.5), pt(10, 0, 102), pt(11, 0, 99), pt(11, 5, 100)];
  const sp = spans(s, 100, -1);
  assert.equal(sp.length, 2);
  assert.deepEqual([sp[0].from, sp[0].to], [tw(9, 10), tw(9, 40)]);
  assert.deepEqual([sp[1].from, sp[1].to], [tw(11, 0), tw(11, 5)], '正好回到價位，和畫面說的「站回」一致');
  assert.equal(spans(s.slice(0, 4), 100, -1)[0].to, null);
  const one = spans([pt(9, 0, 101, 99, 102)], 100, -1);
  assert.deepEqual([one[0].from, one[0].to], [tw(9, 0), tw(9, 0)], '同一根 K 線裡跌破又站回');
});
test('一檔的記事：一開盤就跌破、來回幾次、漲停打開、急跌', () => {
  const s = [pt(9, 0, 95), pt(9, 5, 94), pt(9, 40, 101), pt(10, 30, 110, 101, 110), pt(10, 40, 108), pt(11, 0, 104), pt(13, 30, 96)];
  const l = stockLog({ id: '1', name: '甲', prev: 100, open: 95, sup: 97, res: 105, up: 110, down: 90, stop: 94.5 }, s, { done: true });
  const t = l.map((x) => x.text);
  assert.ok(t.includes('開盤跳空 −5.0%（95.00）'));
  assert.ok(t.includes('一開盤就跌破支撐 97.00，來回 2 次，收盤沒站回'));
  assert.ok(t.includes('跌破停損 94.50，09:40 站回'));
  assert.ok(t.includes('站上壓力 105.0，11:00 跌回'));
  assert.ok(t.includes('漲停 110.0，10:40 打開'));
  assert.equal(l.find((x) => /停損/.test(x.text)).pri, 1);
  assert.deepEqual(stockLog({ id: '1' }, []), []);
  const live = stockLog({ id: '1', prev: 100, open: 101, sup: 97 }, [pt(9, 0, 101), pt(9, 30, 96)], { done: false });
  assert.deepEqual(live.map((x) => x.text).filter((x) => /支撐/.test(x)), ['跌破支撐 97.00，還沒站回']);
});
test('計畫：還沒進場看買價，進場後看停損、目標', () => {
  const s = [pt(9, 0, 100), pt(9, 30, 96), pt(10, 0, 112)];
  const t = (plans) => stockLog({ id: '1', prev: 100, open: 100, plans }, s).map((x) => x.text);
  assert.deepEqual(t([{ entered: false, entry: 97, entryMode: 'limit' }]).filter((x) => /計畫/.test(x)), ['拉回到計畫買價 97.00']);
  assert.deepEqual(t([{ entered: false, entry: 110, entryMode: 'stop' }]).filter((x) => /計畫/.test(x)), ['碰到計畫觸發價 110.0']);
  assert.deepEqual(t([{ entered: true, stop: 97, target: 111 }]).filter((x) => /計畫/.test(x)), ['跌破計畫停損 97.00，10:00 站回', '到計畫目標 111.0']);
});
test('急漲急跌：整個市場一起跌時不記；逆著大盤的會寫出來', () => {
  const s = [pt(9, 0, 100), pt(9, 20, 96)], idx = (p) => [{ t: tw(9, 0), p: 1000 }, { t: tw(9, 20), p }];
  assert.equal(bigMoves(s)[0].text, '20 分鐘急跌 4.0%');
  assert.deepEqual(bigMoves(s, 3, 30 * 60e3, idx(970)), []);
  assert.equal(bigMoves([pt(9, 0, 100), pt(9, 20, 94)], 3, 30 * 60e3, idx(980))[0].text, '20 分鐘急跌 6.0%，比大盤多跌 4.0%');
  assert.equal(bigMoves([pt(9, 0, 100), pt(9, 20, 102.5)], 3, 30 * 60e3, idx(980))[0].text, '20 分鐘急漲 2.5%，同時大盤跌 2.0%');
  assert.deepEqual(bigMoves([pt(9, 0, 100), pt(9, 45, 94)]), [], '超過半小時的不算');
});
test('大盤的記事與總結', () => {
  const l = indexLog(10000, [pt(9, 0, 9990), pt(9, 20, 9790), pt(9, 40, 9690), pt(10, 30, 9900)], { done: true });
  assert.ok(l.some((x) => x.text === '跌超過 2%，最多跌 3.1%（09:40），10:30 縮小到 2% 以內' && x.pri === 1));
  assert.ok(l.some((x) => /20 分鐘急跌/.test(x.text)));
  assert.deepEqual(indexLog(null, []), []);
  const items = [{ id: '1', t: 1, pri: 3, text: '跌破支撐 97，10:00 站回', back: true }, { id: '2', t: 2, pri: 3, text: '跌破支撐 50，還沒站回', back: false }, { id: '3', t: 2, pri: 1, text: '跌破停損 20', back: false }];
  assert.equal(logSummary(items, 5), '5 檔裡，1 檔碰到停損；2 檔跌破支撐，其中 1 檔站回。');
  assert.equal(logSummary([], 5), '5 檔都沒有碰到支撐、壓力或你設的價位。');
  assert.deepEqual(sortLog(items).map((x) => x.id), ['3', '2', '1'], '新的在上面，同時間急的在前');
});

test('畫面片段：名稱會跳脫、沒資料不出錯、開盤前列出全部', () => {
  const r = { id: '1', name: '<b>甲', price: 96, prev: 100, chgPct: -4, events: [{ key: 'sup', pri: 3, t: '跌破支撐 97.00' }] };
  const h = rowHTML(r, { base: { mkt: 0, peer: {}, idx: null } });
  assert.ok(!h.includes('<b>甲') && h.includes('45% 收盤站回') && h.includes('自己 −4.0'));
  assert.ok(!rowHTML(r, { past: false }).includes('45%'));
  assert.ok(rowHTML({ id: '1', name: '甲', wait: true, events: [] }).includes('尚未成交'));
  assert.equal(indexHTML({}, null), '');
  assert.match(indexHTML({ t00: { price: 38040.02, prev: 37271.13 } }, { price: 38301, pct: 0.04, night: true }), /38,040.*2\.06%.*夜盤.*38,301/s);
  assert.deepEqual(orderRows([{ id: 'a', chgPct: 9, events: [] }, { id: 'b', chgPct: 1, events: [{ pri: 1 }] }, { id: 'c', chgPct: 0, holding: true, events: [] }]).map((x) => x.id), ['b', 'c', 'a']);
  const p = preHTML([preRow('1', { name: '甲', sup: 95, prev: 100 }, { trial: 94, prev: 100, up: 110, down: 90 }), preRow('2', { name: '乙', prev: 100 }, { trial: 101, prev: 100, up: 110, down: 90 }), preRow('3', { name: '丙' }, null)], { pct: -1.67 });
  assert.match(p, /1 檔會碰到.*甲.*低於支撐 95\.00.*乙.*1 檔還沒有試撮價/s);
  assert.match(preHTML([], null), /還沒有試撮價/);
  assert.match(logHTML({ items: [{ id: '1', name: '甲', t: tw(9, 5), pri: 3, text: '跌破支撐 97' }], summary: '一句話' }), /一句話.*09:05.*甲/s);
  assert.match(logHTML(null), /還沒有紀錄/);
  assert.match(pipHTML({ q: {}, rows: [r], log: null, note: '10:00:00 更新' }), /跌破支撐.*10:00:00/s);
});
