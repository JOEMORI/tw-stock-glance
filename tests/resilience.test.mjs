// 網站沒回應、回到一半、還沒公布時：舊資料要留著、不能記成抓過了；關機錯過的工作要補跑
import test from 'node:test';
import assert from 'node:assert/strict';
import { DAILY, MARGIN, WEEKLY, dueTime, dueDate, nextTime, isLate, retryAt, startJob, lastTry } from '../lib/jobs.js';
import { setClosed } from '../lib/time.js';

const db = {};
const mk = (d) => ({ get: async (k) => structuredClone(k == null ? d : Object.fromEntries((typeof k === 'string' ? [k] : Array.isArray(k) ? k : Object.keys(k)).filter((x) => x in d).map((x) => [x, d[x]]))), set: async (o) => { Object.assign(d, structuredClone(o)); }, remove: async (k) => { for (const x of [k].flat()) delete d[x]; }, getKeys: async () => Object.keys(d) });
globalThis.chrome = { storage: { local: mk(db), sync: mk({}) }, runtime: { getURL: (p) => p } };
const RealDate = Date, realTimeout = globalThis.setTimeout;
let now = 0, site = {};
globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } };
globalThis.setTimeout = (f, ms, ...a) => (ms >= 500 && ms <= 10e3 ? ((now += ms), realTimeout(f, 0, ...a)) : realTimeout(f, ms, ...a));
let calls = [];
globalThis.fetch = async (u) => { u = String(u); calls.push(u); const k = Object.keys(site).find((x) => u.includes(x)); const v = k ? site[k] : null; if (v == null) throw new TypeError('Failed to fetch'); return new Response(typeof v === 'string' ? v : JSON.stringify(v), { status: 200 }); };
const tw = (s) => RealDate.parse(`${s}:00+08:00`);
const reset = (t, s = {}) => { for (const k in db) delete db[k]; now = tw(t); site = s; calls = []; };
const ids = (a, n) => Array.from({ length: n }, (_, i) => String(a + i));

test('排程：該跑的時間、下一次', () => {
  setClosed({ '2026-12-25': '行憲紀念日' });
  const at = (f, n, t) => new RealDate(f(n, tw(t)) + 8 * 3600e3).toISOString().slice(0, 16);
  assert.equal(at(dueTime, DAILY, '2026-12-24T16:41'), '2026-12-24T16:40');
  assert.equal(at(dueTime, DAILY, '2026-12-24T16:39'), '2026-12-24T16:40', '鬧鐘早幾秒響也算這一次');
  assert.equal(at(dueTime, DAILY, '2026-12-24T16:35'), '2026-12-23T16:40', '資料公布了、還沒到整理的時間');
  assert.equal(at(dueTime, DAILY, '2026-12-27T12:00'), '2026-12-24T16:40', '跳過休市日和週末');
  assert.equal(at(nextTime, DAILY, '2026-12-24T16:40'), '2026-12-28T16:40');
  assert.equal(at(dueTime, MARGIN, '2026-12-25T10:00'), '2026-12-24T21:40');
  assert.equal(at(dueTime, WEEKLY, '2026-12-28T08:00'), '2026-12-26T09:00');
  assert.equal(at(nextTime, WEEKLY, '2026-12-26T09:00'), '2027-01-02T09:00');
  assert.equal(dueDate(DAILY, tw('2026-12-27T12:00')), '2026-12-24');
});
test('關機錯過的會補跑，做過的、太晚的不會', () => {
  setClosed({ '2026-12-25': '行憲紀念日' });
  const old = { due: tw('2026-12-23T16:40'), done: true }, ok = { due: tw('2026-12-24T16:40'), done: true };
  assert.ok(isLate(DAILY, old, tw('2026-12-24T16:40')), '準時響');
  assert.ok(isLate(DAILY, old, tw('2026-12-24T23:00')), '晚上才開機');
  assert.ok(isLate(DAILY, old, tw('2026-12-26T11:00')), '週末才開機');
  assert.ok(isLate(DAILY, old, tw('2026-12-28T08:00')), '下一個交易日開盤前');
  assert.ok(!isLate(DAILY, old, tw('2026-12-28T10:00')), '盤中不補：不要跳出上週的收盤通知');
  assert.ok(isLate(DAILY, old, tw('2026-12-28T16:40')), '當天的照跑');
  assert.ok(!isLate(DAILY, ok, tw('2026-12-26T11:00')), '做過了');
  assert.ok(!isLate(DAILY, undefined, tw('2026-12-26T11:00')), '剛安裝');
  assert.ok(!isLate(DAILY, { due: tw('2027-02-01T16:40'), done: true }, tw('2026-12-26T11:00')), '電腦時鐘往回調');
  const wk = { due: tw('2026-12-19T09:00'), done: true };
  assert.ok(isLate(WEEKLY, wk, tw('2026-12-27T20:00')));
  assert.ok(!isLate(WEEKLY, wk, tw('2026-12-28T10:00')), '週一開盤後不補，免得混到新的一週');
});
test('資料還沒到：隔 10 分鐘、35 分鐘各再試一次，三次為止', () => {
  setClosed({});
  let t = tw('2026-12-24T16:40'), r = startJob(DAILY, { due: tw('2026-12-23T16:40'), done: true }, t);
  assert.deepEqual([r.tries, lastTry(r), (retryAt(DAILY, r, t + 5e3) - t) / 60e3], [1, false, 10]);
  t += 10 * 60e3; assert.ok(isLate(DAILY, r, t)); r = startJob(DAILY, r, t);
  assert.deepEqual([r.tries, lastTry(r), (retryAt(DAILY, r, t + 5e3) - t) / 60e3], [2, false, 35]);
  t += 35 * 60e3; r = startJob(DAILY, r, t);
  assert.ok(lastTry(r) && !isLate(DAILY, r, t + 60e3));
  assert.equal(startJob(DAILY, r, tw('2026-12-25T16:40')).tries, 1, '隔天重新算');
});

test('除權息、公告、法說會：一個來源斷線就留舊的，十分鐘後再試', async () => {
  const { collectExRights } = await import('../lib/exright.js');
  const { collectAnnouncements } = await import('../lib/announce.js');
  const { collectConferences } = await import('../lib/conferences.js');
  const TW = [{ Code: '2330', Date: '1160107', Exdividend: '息', CashDividend: '5' }], TP = [{ SecuritiesCompanyCode: '6488', ExRrightsExDividendDate: '1160108', ExRrightsExDividend: '除息', CashDividend: '3' }];
  reset('2026-12-24T10:00', { TWT48U_ALL: TW, tpex_exright_prepost: TP });
  assert.deepEqual(Object.keys(await collectExRights()).sort(), ['2330', '6488']);
  now += 13 * 3600e3; site = { TWT48U_ALL: TW };
  assert.deepEqual(Object.keys(await collectExRights()).sort(), ['2330', '6488'], '櫃買斷線，上次的還在');
  now += 5 * 60e3; calls = []; await collectExRights(); assert.equal(calls.length, 0);
  now += 6 * 60e3; site = { TWT48U_ALL: '<html>維護中</html>', tpex_exright_prepost: [] }; await collectExRights();
  assert.equal(calls.length, 2, '十分鐘後就再試，不等 12 小時');
  assert.deepEqual(Object.keys(db.exr.map).sort(), ['2330', '6488']);
  reset('2026-12-24T10:00'); db.exr = { at: 0, map: { 2330: [{ date: '2027-01-07', type: '除息', cash: 5 }] } };
  assert.ok((await collectExRights())['2330'], '舊版存的也留得住');
  const row = { 公司代號: '2330', 發言日期: '1151224', 發言時間: '90000', '主旨 ': '公告本公司受邀參加法人說明會', 說明: '1.召開法人說明會之日期:115/12/30', 事實發生日: '1151230' };
  for (const [f, at, wait] of [[collectAnnouncements, 'annsAt', 2], [collectConferences, 'confsAt', 6]]) {
    reset('2026-12-24T10:00', { t187ap04_L: [row] }); // 櫃買沒回應
    assert.ok((await f())['2330']);
    assert.equal(Math.round((now - db[at]) / 60e3), wait * 60 - 10, '十分鐘後再試');
  }
});
test('內部人轉讓：只抓到一個市場時，另一個用上次的', async () => {
  const { fetchInsider } = await import('../lib/intel.js');
  const L = [{ 公司代號: '2330', 公司名稱: '台積電', 出表日期: '1151224' }], O = [{ SecuritiesCompanyCode: '6488', CompanyName: '環球晶', Date: '1151224' }];
  reset('2026-12-24T10:00', { t187ap12_L: L, t187ap12_O: O });
  assert.equal((await fetchInsider()).length, 2);
  now += 3 * 3600e3; site = { t187ap12_L: L };
  assert.deepEqual((await fetchInsider()).map((x) => x.id), ['2330', '6488']);
});
test('集保：回的不是資料、或只有一半，不記成抓過', async () => {
  const { loadShareholding } = await import('../lib/tdcc.js');
  const csv = (n) => ['資料日期,證券代號,持股分級,人數,股數,占比', ...ids(1101, n).map((x) => `20261218,${x},15,3,1000,40.5`)].join('\n');
  for (const bad of ['<html>維護中</html>', csv(50)]) { reset('2026-12-24T10:00', { 'opendata.tdcc': bad }); await assert.rejects(loadShareholding()); assert.equal(db.tdcc, undefined); }
  reset('2026-12-24T10:00', { 'opendata.tdcc': csv(1500) });
  assert.deepEqual((await loadShareholding()).weeks, ['2026-12-18']);
});

const T86 = (n) => ({ stat: 'OK', date: '20261224', data: ids(1101, n).map((x) => [x, '', 0, 0, '5,000', 0, 0, '1,000', 0, 0, '2,000', '3,000']) });
const TPI = (n) => ({ stat: 'ok', tables: [{ date: '115/12/24', data: ids(5001, n).map((x) => Array.from({ length: 24 }, (_, i) => (i ? '1,000' : x))) }] });
test('法人：上櫃先公布、上市還沒有的時候，不存成當天的資料', async () => {
  const M = await import('../lib/market.js');
  const seed = () => { db.mktVer = 2; db.mktIndex = { '2026-12-24': 'ok' }; db['mkt:p:2026-12-24'] = Object.fromEntries(ids(1101, 1800).map((x) => [x, [10, 1, 0]])); };
  const NO = { stat: '很抱歉，沒有符合條件的資料!' }, CLOSED = { stat: 'ok', tables: [{ date: '115/12/24', data: [] }] };
  reset('2026-12-24T15:40', { 'fund/T86': NO, 'insti/dailyTrade': TPI(760), MI_INDEX: NO, 'afterTrading/otc': CLOSED }); seed();
  assert.deepEqual((await M.ensureMarket()).instDates, []);
  site['fund/T86'] = T86(1040); site['insti/dailyTrade'] = CLOSED;
  assert.deepEqual((await M.ensureMarket()).instDates, [], '反過來也一樣');
  site['insti/dailyTrade'] = TPI(760);
  const m = await M.ensureMarket();
  assert.deepEqual([m.instDates, m.inst[0]['1101'], m.inst[0]['5001']], [['2026-12-24'], 6, 1]);
  db['mkt:i:2026-12-24'] = { 5001: 1 }; // 舊版留下來、只有上櫃的
  assert.equal((await M.ensureMarket()).inst[0]['1101'], 6, '重抓補齊');
});
test('最新一天明細：法人還沒公布時不記成完整', async () => {
  const { ensureDetail } = await import('../lib/market.js');
  const P = { stat: 'OK', date: '20261224', tables: [{ data: [] }, { fields: ['證券代號', '收盤價'], data: ids(1101, 1040).map((x) => [x, '', '1,000', '', '', '10', '11', '9', '10', '', '0']) }] };
  const O = { tables: [{ date: '115/12/24', data: ids(5001, 760).map((x) => [x, '', '10', '0', '10', '11', '9', '1,000']) }] };
  reset('2026-12-24T16:30', { MI_INDEX: P, 'afterTrading/otc': O, 'fund/T86': { stat: '很抱歉，沒有符合條件的資料!' }, 'insti/dailyTrade': { stat: 'ok', tables: [{ date: '115/12/24', data: [] }] } });
  assert.equal((await ensureDetail('2026-12-24')).full, false);
  site['fund/T86'] = T86(1040); site['insti/dailyTrade'] = TPI(760);
  const d = await ensureDetail('2026-12-24');
  assert.deepEqual([d.full, d.i['5001']], [true, [1000, 1000, 1000]]);
  calls = []; await ensureDetail('2026-12-24'); assert.equal(calls.length, 0);
});
test('行情：回應內容不對不當成休市；兩邊都說沒資料才是', async () => {
  const { fetchPrices } = await import('../lib/market.js');
  const NO = { stat: '很抱歉，沒有符合條件的資料!', type: 'ALLBUT0999' }, ZERO = { stat: 'ok', tables: [{ date: '115/12/25', data: [] }] };
  reset('2026-12-28T10:00', { MI_INDEX: NO, 'afterTrading/otc': ZERO });
  assert.equal(await fetchPrices('2026-12-25'), null);
  for (const bad of [{ MI_INDEX: {}, 'afterTrading/otc': {} }, { MI_INDEX: NO, 'afterTrading/otc': {} }, { MI_INDEX: {}, 'afterTrading/otc': ZERO }]) { site = bad; await assert.rejects(fetchPrices('2026-12-25')); }
});
test('營收、財報：同一個檔混到別的月份、別的季，各歸各的', async () => {
  const { parseRevenue, parseFinancials, ensureFinancials, ensureRevenue, financialsOf } = await import('../lib/exchange.js');
  const rv = parseRevenue([{ 公司代號: '1101', 資料年月: '11511', '營業收入-當月營收': '5' }, { 公司代號: '9999', 資料年月: '11510', '營業收入-當月營收': '7' }, { 公司代號: '8888', 資料年月: '' }]);
  assert.deepEqual(rv.map((x) => [x.ym, Object.keys(x.map)]), [['2026-10', ['9999']], ['2026-11', ['1101']]]);
  const f = parseFinancials([{ 年度: '115', 季別: '3', 公司代號: '1101', 營業收入: '9' }, { 年度: '115', 季別: '2', 公司代號: '9999', 營業收入: '4' }]);
  assert.deepEqual(f.map((x) => [x.key, Object.keys(x.map)]), [['2026Q2', ['9999']], ['2026Q3', ['1101']]]);
  reset('2026-12-24T10:00', { t187ap06_L_ci: '<html>', t187ap06: [{ 年度: '115', 季別: '3', 公司代號: '2891', 營業收入: '9' }] }); // 一般公司那一份沒抓到
  await ensureFinancials(); assert.equal(Math.round((now - db.finAt) / 3600e3), 69, '三小時後再試，不等三天');
  site = { t187ap05_L: [], t187ap05_O: [] }; await ensureRevenue(); assert.equal(db.revAt, undefined);
  reset('2026-12-24T10:00'); db['fq:2026Q1'] = { 1101: [10, null, 2, 1] }; db['fq:2026Q2'] = { 1101: [25, 8, 5, 2.5] };
  const q2 = (await financialsOf('1101')).rows.filter((r) => r.date === '2026-06-30');
  assert.deepEqual(q2.map((r) => [r.type, r.value]), [['Revenue', 15], ['OperatingIncome', 3], ['EPS', 1.5]], '前一季沒有毛利，這一季就不寫，不能把上半年當成一季');
});
test('籌碼存檔：網站連不上不算「那天沒資料」', async () => {
  const { ensureArchive } = await import('../lib/archive.js');
  reset('2026-12-29T10:00'); // 時間要一直往後走，抓資料的間隔才對
  for (let i = 0; i < 4; i++) { await ensureArchive(['2026-12-24'], { parts: ['i'] }); now += 40 * 60e3; }
  assert.notEqual(db['arc:2026-12-24']?.ok?.twI, 'na');
  site = { 'fund/T86': T86(1040), 'insti/dailyTrade': TPI(760) };
  await ensureArchive(['2026-12-24'], { parts: ['i'] });
  assert.deepEqual([db['arc:2026-12-24'].ok.twI, db['arc:2026-12-24'].ok.otcI], [true, true]);
});
test('外資持股、題材、預測檔：不完整的不當成抓好了', async () => {
  const { loadForeignHolding } = await import('../lib/qfii.js');
  reset('2026-12-24T15:10', { MI_QFIIS: { stat: 'OK', data: ids(1101, 1000).map((x) => [x, '', '', '9,000', '', '3,000', '', '33']) }, 'insti/qfii': { tables: [{ date: '115/12/24', data: [] }] } });
  assert.equal((await loadForeignHolding('2026-12-24')).partial, true);
  const { loadThemes } = await import('../lib/theme-ui.js');
  const ls = {}; globalThis.localStorage = { getItem: (k) => ls[k] ?? null, setItem: (k, v) => { ls[k] = v; } };
  for (const bad of [{}, [], null, { themes: [] }]) assert.equal(await loadThemes(async () => bad), null);
  const good = { themes: [], movers: [] }; assert.deepEqual(await loadThemes(async () => good), good);
  assert.deepEqual(await loadThemes(async () => ({})), good, '用上次的');
  const { getModelDoc } = await import('../lib/predict.js');
  reset('2026-12-24T15:10', { 'forecast.json': {} }); assert.equal(await getModelDoc('forecast'), null); assert.equal(db['md:forecast'], undefined);
});
test('同一檔分兩筆持股：盤中看比較高的停損', async () => {
  const { holdMap, liveBoard } = await import('../lib/intraday.js');
  const holds = [{ hid: 'a', id: '2330', stop: 1000 }, { hid: 'b', id: '2330', stop: 900 }];
  assert.equal(holdMap(holds)['2330'].stop, 1000);
  const [r] = liveBoard(['2330'], { 2330: { name: '台積電' } }, { 2330: { price: 950, prev: 1010 } }, { now: tw('2026-12-24T10:00'), holdings: holds });
  assert.ok(r.events.some((e) => e.key === 'stop' && /1,?000/.test(e.t)));
});
test('提醒價：今天穿越才通知，昨天就在外面的只顯示', async () => {
  const { liveRow, freshEvents } = await import('../lib/intraday.js');
  const { stockLog } = await import('../lib/livelog.js');
  const { preRow } = await import('../lib/live-calc.js');
  const go = (prev, price, alert) => liveRow('1', { name: '甲' }, { price, prev, open: prev }, 600, { alert }).events.map((e) => e.key);
  assert.deepEqual(go(49, 51, { above: 50 }), ['above']);
  assert.deepEqual(go(55, 55.5, { above: 50 }), ['stayHigh']);
  assert.deepEqual(go(51, 49, { below: 50 }), ['below']);
  assert.deepEqual(go(45, 44.5, { below: 50 }), ['stayLow']);
  assert.equal(freshEvents([liveRow('1', {}, { price: 55.5, prev: 55 }, 600, { alert: { above: 50 } })], {}, 'd').fresh.length, 0);
  assert.deepEqual(preRow('1', {}, { trial: 55.5, prev: 55 }, { alert: { above: 50 } }).events, []);
  const t0 = RealDate.parse('2026-12-28T01:00:00Z'), pts = [55, 55.2, 55.1].map((p, i) => ({ t: t0 + i * 60e3, p, lo: p, hi: p }));
  assert.ok(!stockLog({ id: '1', name: '甲', prev: 55, open: 55, alert: { above: 50 } }, pts).some((x) => /提醒價/.test(x.text)));
  assert.ok(stockLog({ id: '1', name: '甲', prev: 49, open: 55, alert: { above: 50 } }, pts).some((x) => /提醒價/.test(x.text)));
});
test('美股財報日：抓不到或內容不對時用上次的，不要蓋掉', async () => {
  const { loadUsEarnings } = await import('../lib/macro.js');
  const good = { updated: 'x', rows: [{ id: 'NVDA' }] };
  reset('2027-01-04T10:00', { 'earnings-us.json': good }); assert.equal((await loadUsEarnings()).rows.length, 1);
  now += 7 * 3600e3;
  for (const bad of [{}, [], null, '<html>']) { site = { 'earnings-us.json': bad }; assert.deepEqual(await loadUsEarnings(), good); }
  assert.deepEqual(db.usEarnings.data, good);
});
test('股票清單壞掉（沒有內容）時當作沒有，重新下載；標題裡的代號不和年份混淆', async () => {
  const { getStockInfo } = await import('../lib/api.js');
  reset('2027-01-04T10:00'); db.stockinfo = {}; await assert.rejects(getStockInfo(), /稍後再試/);
  const { hasCode } = await import('../lib/gnews.js');
  const yes = [['大成鋼(2027)漲停', '2027'], ['大成鋼（2027-TW）', '2027'], ['台積電2330創高', '2330'], ['2330.TW 大漲', '2330']];
  const no = [['2027 年展望', '2027'], ['成交 12330 張', '2330'], ['股價 23,300 元', '3300'], ['收 2330.5 元', '2330']];
  for (const [t, id] of yes) assert.ok(hasCode(t, id), t);
  for (const [t, id] of no) assert.ok(!hasCode(t, id), t);
});
