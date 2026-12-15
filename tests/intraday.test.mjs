// 盤中：node tests/intraday.test.mjs。fixture 是 2026-12-07 10:54 從證交所基本市況報導存下的真實回應。
import assert from 'node:assert';
import fs from 'node:fs';
import { parseSearch, parseArticle, mentionMatcher, chatStats } from '../lib/chat.js';
import { fetchQuotes, parseMisOhlc, parseYahooIntraday, addTicks, mergeCurve, sparkSVG, parseMis, misURLs, inSession, volFraction, estVolume, liveRow, liveBoard, planCtx, freshEvents, nextLiveTime, twClock } from '../lib/intraday.js';

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + e.message); }
}
const tw = (y, mo, d, h, mi) => Date.UTC(y, mo - 1, d, h - 8, mi); // 台灣時間 → 毫秒
const q = parseMis(JSON.parse(fs.readFileSync(new URL('./fixtures/mis_20261207.json', import.meta.url), 'utf8')));

console.log('解析');
await test('上市上櫃都有；成交價用最後一筆成交；量是張；查不到的略過', () => {
  assert.deepEqual(Object.keys(q).sort(), ['2330', '2881', '3105', '6488']);
  assert.equal(q['2330'].price, 2185);
  assert.equal(q['2330'].prev, 2260);
  assert.equal(q['2330'].vol, 15254);
  assert.equal(q['2330'].up, 2485);
  assert.equal(q['6488'].name, '環球晶');
  assert.equal(q['2330'].time, '10:54:00');
});
await test('網址：上市 tse、上櫃 otc，不知道就兩邊都問；每 40 檔一個', () => {
  const u = decodeURIComponent(misURLs([{ id: '2330', type: 'twse' }, { id: '6488', type: 'tpex' }, { id: '3105' }])[0]);
  assert.match(u, /tse_2330\.tw\|otc_6488\.tw\|tse_3105\.tw\|otc_3105\.tw/);
  assert.equal(misURLs(Array.from({ length: 85 }, (_, i) => ({ id: String(1000 + i), type: 'twse' }))).length, 3);
});

await test('證交所擋一下會再問一次；上市上櫃記錯會換邊再問；全部失敗才算連不上', async () => {
  const real = fs.readFileSync(new URL('./fixtures/mis_20261207.json', import.meta.url), 'utf8');
  const block = '<html><body>因為安全性考量，您所執行的頁面無法呈現。</body></html>';
  const saved = globalThis.fetch;
  let calls = [];
  try {
    // 第一次回擋掉的網頁，第二次正常
    globalThis.fetch = async (u) => { calls.push(decodeURIComponent(u)); return { ok: true, text: async () => (calls.length === 1 ? block : real) }; };
    const a = await fetchQuotes([{ id: '2330', type: 'twse' }], 0, { wait: 0 });
    assert.equal(a['2330'].price, 2185);
    assert.equal(calls.length, 2);
    // 6488 記成上市：第一次查不到，換上櫃再問
    calls = [];
    globalThis.fetch = async (u) => { calls.push(decodeURIComponent(u)); const j = JSON.parse(real); j.msgArray = j.msgArray.filter((r) => u.includes('tse_') ? r.c === '2330' : r.c === '6488'); return { ok: true, text: async () => JSON.stringify(j) }; };
    const b = await fetchQuotes([{ id: '2330', type: 'twse' }, { id: '6488', type: 'twse' }], 0, { wait: 0 });
    assert.equal(b['6488'].name, '環球晶');
    assert.match(calls[1], /otc_6488/);
    // 一直被擋
    globalThis.fetch = async () => ({ ok: false, status: 502, text: async () => block });
    await assert.rejects(fetchQuotes([{ id: '2330', type: 'twse' }], 0, { wait: 0 }), /連不上/);
  } finally { globalThis.fetch = saved; }
});

console.log('時段與量');
await test('交易時段：週一到週五 09:00～13:30，休市日不算', () => {
  assert.equal(inSession(tw(2026, 12, 7, 10, 54)), true);
  assert.equal(inSession(tw(2026, 12, 7, 8, 59)), false);
  assert.equal(inSession(tw(2026, 12, 7, 8, 56), {}, 5), true);
  assert.equal(inSession(tw(2026, 12, 7, 13, 31)), false);
  assert.equal(inSession(tw(2026, 12, 5, 10, 0)), false, '週六');
  assert.equal(inSession(tw(2026, 12, 7, 10, 0), { '2026-12-07': '休市' }), false);
  assert.equal(twClock(tw(2026, 12, 7, 10, 54)).min, 654);
});
await test('背景檢查時間：盤中每 3 分鐘；收盤後排到下個交易日 09:02', () => {
  assert.equal(nextLiveTime(tw(2026, 12, 7, 10, 54)), tw(2026, 12, 7, 10, 57));
  assert.equal(nextLiveTime(tw(2026, 12, 7, 13, 40)), tw(2026, 12, 8, 9, 2));
  assert.equal(nextLiveTime(tw(2026, 12, 4, 14, 0)), tw(2026, 12, 7, 9, 2), '週五收盤後 → 週一');
  assert.equal(nextLiveTime(tw(2026, 12, 7, 7, 0)), tw(2026, 12, 7, 9, 2));
  assert.equal(nextLiveTime(tw(2026, 12, 7, 14, 0), { '2026-12-08': 'x' }), tw(2026, 12, 9, 9, 2), '跳過休市日');
});
await test('預估全天量：開盤 15 分鐘內不估；10:54 約累計五成', () => {
  assert.equal(estVolume(1000, 9 * 60 + 10), null);
  const f = volFraction(10 * 60 + 54);
  assert.ok(f > 0.48 && f < 0.52);
  assert.equal(volFraction(13 * 60 + 30), 1);
  assert.ok(Math.abs(estVolume(15254, 654) - 15254 / f) < 1e-6);
});

console.log('盤中狀態與提醒');
const ref = { name: '台積電', prev: 2260, sup: 2200, res: 2300, avgVol: 30000 };
await test('跌破支撐、離支撐壓力多遠、預估量比', () => {
  const r = liveRow('2330', ref, q['2330'], 654);
  assert.equal(r.price, 2185);
  assert.ok(Math.abs(r.chgPct - (2185 / 2260 - 1) * 100) < 1e-9);
  assert.deepEqual(r.events.map((e) => e.key), ['sup']);
  assert.match(r.pos, /支撐 2200 下方/);
  assert.ok(r.volRatio > 1 && r.volRatio < 1.2);
  const mid = liveRow('2330', { ...ref, sup: 2100 }, q['2330'], 654);
  assert.match(mid.pos, /離支撐 4\.0%，離壓力 5\.3%/);
});
await test('持股停損、計畫、提醒價：個人設定的排最前面', () => {
  const r = liveRow('2330', ref, q['2330'], 654, {
    holding: { stop: 2190 },
    plans: [{ entered: true, stop: 2150, target: 2400 }, { entered: false, entry: 2180 }],
    alert: { below: 2200 },
  });
  assert.deepEqual(r.events.map((e) => e.key), ['stop', 'pentry1', 'below', 'sup']);
  assert.equal(r.events[0].pri, 1);
});
await test('帶量突破壓力才算；量不夠只顯示「量還不夠」', () => {
  const hot = { ...q['2330'], price: 2320, vol: 30000 };
  assert.ok(liveRow('2330', ref, hot, 654).events.some((e) => e.key === 'res'));
  const cold = { ...q['2330'], price: 2320, vol: 3000 };
  assert.ok(liveRow('2330', ref, cold, 654).events.some((e) => e.key === 'resLow'));
});
await test('漲停、大跌 5%；尚未成交', () => {
  assert.ok(liveRow('2330', ref, { ...q['2330'], price: 2485 }, 654).events.some((e) => e.key === 'limitUp'));
  assert.ok(liveRow('2330', { ...ref, sup: null }, { ...q['2330'], price: 2140 }, 654).events.some((e) => e.key === 'dn5'));
  assert.equal(liveRow('2330', ref, { ...q['2330'], price: null }, 654).wait, true);
});
await test('計畫：今天擬的不看；等待中看觸發價、已進場看停損目標、結束的不看', () => {
  const plans = [
    { pid: 'a', id: '2330', date: '2026-12-04', entry: 2250, entryMode: 'breakout', stop: 2150, target: 2400 },
    { pid: 'b', id: '6488', date: '2026-12-03', entry: 540, entryMode: 'breakout', stop: 520, target: 600 },
    { pid: 'c', id: '2881', date: '2026-12-07', entry: 130, entryMode: 'breakout', stop: 125, target: 140 },
    { pid: 'd', id: '3105', date: '2026-12-01', entry: 500, entryMode: 'breakout', stop: 480, target: 560 },
  ];
  const pc = planCtx(plans, { b: { state: 'open' }, d: { state: 'stop' } }, '2026-12-07');
  assert.deepEqual(Object.keys(pc).sort(), ['2330', '6488']);
  assert.equal(pc['2330'][0].entered, false);
  assert.equal(pc['6488'][0].entered, true);
});
await test('通知：同一天同一件事只一次；隔天重來；「量還不夠」不通知', () => {
  const rows = liveBoard(['2330', '6488'], { 2330: ref }, q, { now: tw(2026, 12, 7, 10, 54), holdings: [{ id: '6488', stop: 550 }] });
  const a = freshEvents(rows, {}, '2026-12-07');
  assert.deepEqual(a.fresh.map((x) => `${x.id}:${x.ev.key}`).sort(), ['2330:sup', '6488:dn5', '6488:stop']);
  assert.equal(freshEvents(rows, a.seen, '2026-12-07').fresh.length, 0);
  assert.equal(freshEvents(rows, a.seen, '2026-12-08').fresh.length, 3);
  const low = [{ id: 'x', name: 'x', events: [{ key: 'resLow', pri: 4 }] }];
  assert.equal(freshEvents(low, {}, 'd').fresh.length, 0);
});

await test('盤後分析的昨收對不上（舊資料或除權息）：不用支撐壓力；名稱用交易所的', () => {
  const r = liveRow('2330', { ...ref, name: '2330', prev: 1500 }, q['2330'], 654);
  assert.equal(r.events.some((e) => e.key === 'sup'), false);
  assert.equal(r.pos, '盤後分析尚未更新');
  assert.equal(r.name, '台積電');
});

console.log('股版閒聊（PTT）');
const art = parseArticle(fs.readFileSync(new URL('./fixtures/ptt_chat_20261207.html', import.meta.url), 'utf8'));
const names = { 2330: '台積電', 2412: '中華電', 2454: '聯發科', 2317: '鴻海', 3008: '大立光', 6488: '環球晶', 2105: '正新', 1101: '台泥', 2201: '裕隆', 9910: '豐泰' };
await test('搜尋：找到當天的盤中閒聊，新到舊', () => {
  const list = parseSearch(fs.readFileSync(new URL('./fixtures/ptt_search_chat.html', import.meta.url), 'utf8'));
  assert.equal(list[0].date, '2026-12-07');
  assert.equal(list[0].url, 'https://www.ptt.cc/bbs/Stock/M.1796603408.A.B97.html');
  assert.equal(list[1].date, '2026-12-04');
});
await test('文章：標題、推噓、帳號、內容、時間', () => {
  assert.equal(art.title, '[閒聊] 2026/12/07 盤中閒聊');
  assert.equal(art.pushes.length, 60);
  assert.deepEqual([art.pushes[0].kind, art.pushes[0].user, art.pushes[0].text, art.pushes[0].time], ['a', 'Heyer', '塊陶啊 救命', '08:30']);
  assert.equal(art.pushes[0].at, Date.UTC(2026, 11, 7, 0, 30));
  assert.ok(art.pushes.some((p) => p.kind === 'u'));
  assert.equal(art.pushes.at(-1).time, '11:10');
});
await test('提到的股票：名稱、代號、暱稱；常用詞與年份不算', () => {
  const m = mentionMatcher({ ...names, 2002: '中鋼', 1216: '統一' });
  assert.deepEqual([...m('中華電漲了4塊，看來資金避難')], ['2412']);
  assert.deepEqual([...m('GG 2180 一直有人撐')], ['2330']);
  assert.deepEqual([...m('2330 跟 6488 都綠')].sort(), ['2330', '6488']);
  assert.deepEqual([...m('2026 年統一發票')], []);
  assert.deepEqual([...m('發哥跟海公公')].sort(), ['2317', '2454']);
  const w = mentionMatcher(names, { codes: ['6488'] });
  assert.deepEqual([...w('2330 跟 6488 都綠')], ['6488'], '只認自選股的代號');
  assert.deepEqual([...w('6488塊')], [], '後面接元、塊、點是價格');
});
await test('氣氛：近 10 分鐘推噓、每分鐘則數、最常被提到', () => {
  const s = chatStats(art.pushes, mentionMatcher(names), { watch: ['2330'] });
  assert.equal(s.end, Date.UTC(2026, 11, 7, 3, 10));
  assert.equal(s.u + s.d + s.a, s.n);
  for (const x of s.mentions) assert.equal(x.watch, x.id === '2330');
});

console.log('走勢曲線');
const yh = parseYahooIntraday(JSON.parse(fs.readFileSync(new URL('./fixtures/yahoo5m_2330.json', import.meta.url), 'utf8')));
await test('Yahoo 5 分鐘線：今天的點與昨收', () => {
  assert.equal(yh.prev, 2260);
  assert.equal(yh.pts.length, 25);
  assert.equal(yh.pts[0][0], tw(2026, 12, 7, 9, 0));
});
await test('自己記的每分鐘價：同一分鐘覆蓋、換日清空；接在 Yahoo 後面', () => {
  let st = addTicks(null, { 2330: { price: 2185, date: '20261207' } }, tw(2026, 12, 7, 11, 18) + 5000);
  st = addTicks(st, { 2330: { price: 2186, date: '20261207' } }, tw(2026, 12, 7, 11, 18) + 40000);
  st = addTicks(st, { 2330: { price: 2190, date: '20261207' } }, tw(2026, 12, 7, 11, 19));
  assert.deepEqual(st.d['2330'], [[tw(2026, 12, 7, 11, 18), 2186], [tw(2026, 12, 7, 11, 19), 2190]]);
  assert.deepEqual(addTicks(st, {}, tw(2026, 12, 8, 9, 1)).d, {});
  const c = mergeCurve(yh.pts, [[tw(2026, 12, 7, 10, 30), 1], ...st.d['2330']]);
  assert.equal(c.length, 27, 'Yahoo 已經有的時段不重複');
  assert.equal(c.at(-1)[1], 2190);
});
await test('曲線 SVG：收在平盤下方用下跌色，有平盤虛線，支撐太遠不畫', () => {
  const svg = sparkSVG(yh.pts, { prev: 2260, sup: 1500, res: 2300 });
  assert.match(svg, /class="spark down"/);
  assert.match(svg, /class="base"/);
  assert.match(svg, /class="res"/);
  assert.doesNotMatch(svg, /class="sup"/);
  assert.equal(sparkSVG([], {}), '');
});

await test('櫃買指數每分鐘走勢（證交所 mis_ohlc_OTC.txt）', () => {
  // 2026-12-14 開盤後實際回應的開頭三筆
  const j = { userDelay: 5000, ch: 'o00.tw', rtmessage: 'OK', ohlcArray: [{ c: '292.95', s: '5286', t: '1797210060000', ts: '090100' }, { c: '293.29', s: '1983', t: '1797210120000', ts: '090200' }, { c: '292.35', s: '2528', t: '1797210180000', ts: '090300' }] };
  const r = parseMisOhlc(j);
  assert.equal(r.pts.length, 3);
  assert.deepEqual(r.pts[0], [1797210060000, 292.95]);
  assert.equal(twClock(r.pts[0][0]).min, 9 * 60 + 1);
  assert.deepEqual(parseMisOhlc({}).pts, []);
});

console.log(`\n${passed} 通過，${failed} 失敗`);
process.exit(failed ? 1 : 0);
