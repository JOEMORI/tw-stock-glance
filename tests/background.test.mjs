// 整個背景程式跑一遍：假的 Chrome（鬧鐘、通知、儲存空間）、假的交易所，時間自己撥
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const RealDate = Date, realTimeout = globalThis.setTimeout;
let now = 0;
globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } };
// 間隔：不真的等，但時鐘要往前走。40 秒那個是「最多等多久」，不能讓它先響
globalThis.setTimeout = (f, ms, ...a) => { if (ms === 40e3 || ms === 12e3) return realTimeout(f, 20e3, ...a).unref(); const to = now + (ms || 0); return ms >= 200 ? realTimeout(() => { now = Math.max(now, to); f(...a); }, 0) : realTimeout(f, ms, ...a); };
const T = (s) => RealDate.parse(`${s}:00+08:00`), day = (t) => new RealDate(t + 8 * 3600e3).toISOString().slice(0, 10);

// ---------- 假的 Chrome ----------
const db = { local: {}, sync: {}, session: {} }, alarms = {}, notes = [], on = {};
const area = (d) => ({ get: async (k) => structuredClone(k == null ? d : Object.fromEntries((typeof k === 'string' ? [k] : Array.isArray(k) ? k : Object.keys(k)).filter((x) => x in d).map((x) => [x, d[x]]))), set: async (o) => { Object.assign(d, structuredClone(o)); }, remove: async (k) => { for (const x of [k].flat()) delete d[x]; }, getKeys: async () => Object.keys(d) });
const ev = (n) => ({ addListener: (f) => { on[n] = f; } });
globalThis.chrome = {
  storage: { local: area(db.local), sync: area(db.sync), session: area(db.session), onChanged: ev('changed') },
  runtime: { getURL: (p) => 'ext://' + p, onInstalled: ev('installed'), onStartup: ev('startup'), getManifest: () => ({ version: '5.3.2' }), getContexts: async () => [] },
  alarms: { create: (n, o) => { alarms[n] = { name: n, scheduledTime: o.when }; }, get: async (n) => alarms[n], onAlarm: ev('alarm') },
  notifications: { create: (id, o) => { notes.push({ id, ...o }); }, onClicked: ev('note') },
  action: { setPopup: async () => {}, onClicked: ev('action'), setBadgeBackgroundColor: async () => {}, setBadgeText: async () => {} }, tabs: { create: async () => {} }, windows: {},
};
const held = new Set(), queue = {};
const locks = { request: async (name, o, f) => {
  if (typeof o === 'function') { f = o; const p = (queue[name] || Promise.resolve()).then(() => f({})); queue[name] = p.catch(() => {}); return p; }
  if (held.has(name)) return f(null);
  held.add(name); try { return await f({}); } finally { held.delete(name); }
} };
Object.defineProperty(globalThis, 'navigator', { value: { locks }, configurable: true });

// ---------- 假的交易所與 Yahoo ----------
const HOL = { '2026-12-25': 1 }, ids = (a, n) => Array.from({ length: n }, (_, i) => String(a + i)), TW = ids(1101, 1240), OTC = ids(5001, 760);
const open = (d) => !HOL[d] && new RealDate(d + 'T00:00:00Z').getUTCDay() % 6 !== 0 && d !== typhoon;
let typhoon = '', off = false, margin = true, px = {}, mis = null, misDay = '', calls = [];
const back = (d, n) => { const out = []; for (let t = RealDate.parse(d + 'T00:00:00Z'); out.length < n; t -= 864e5) { const x = new RealDate(t).toISOString().slice(0, 10); if (open(x)) out.unshift(x); } return out; };
const roc = (d) => `${Number(d.slice(0, 4)) - 1911}/${d.slice(5, 7)}/${d.slice(8)}`;
const price = (id, d) => px[`${id}|${d}`] ?? 100 + Math.sin(RealDate.parse(d) / 864e5 / 5) * 2; // 平常在 98 到 102 之間
const NONE = { stat: '很抱歉，沒有符合條件的資料!' };
function reply(u) {
  const q = decodeURIComponent(u), iso = (q.match(/date=(\d{4})\/?(\d\d)\/?(\d\d)/) || []).slice(1).join('-'), t = now, hr = (h) => iso < day(t) || t >= T(`${iso}T${h}`);
  if (u.includes('holidaySchedule')) return { stat: 'ok', data: Object.keys(HOL).filter((d) => d.startsWith(iso.slice(0, 4))).map((d) => [d, '休市', '']).concat([[`${iso.slice(0, 4)}-01-01`, '開國紀念日', '']]) };
  if (u.includes('MI_INDEX')) return open(iso) && hr('14:40') ? { stat: 'OK', date: iso.replaceAll('-', ''), tables: [{ data: [['發行量加權股價指數', '23,000', '+', '10']] }, { fields: ['證券代號', '收盤價'], data: TW.map((x) => { const c = price(x, iso); return [x, x, '5,000,000', '', '', c, c + 1, c - 1, c, '+', '0.5']; }) }] } : NONE;
  if (u.includes('afterTrading/otc')) return { stat: 'ok', tables: [{ date: roc(iso), data: open(iso) && hr('14:40') ? OTC.map((x) => { const c = price(x, iso); return [x, x, c, '0.5', c, c + 1, c - 1, '5,000,000']; }) : [] }] };
  if (u.includes('T86')) return open(iso) && hr('16:10') ? { stat: 'OK', date: iso.replaceAll('-', ''), data: TW.map((x) => [x, '', 0, 0, '5,000', 0, 0, '0', 0, 0, '2,000', '3,000']) } : NONE;
  if (u.includes('insti/dailyTrade')) return { stat: 'ok', tables: [{ date: roc(iso), data: open(iso) && hr('15:30') ? OTC.map((x) => Array.from({ length: 24 }, (_, i) => (i ? '1,000' : x))) : [] }] };
  if (u.includes('MI_MARGN')) return open(iso) && margin && hr('21:20') ? { stat: 'OK', date: iso.replaceAll('-', ''), tables: [{ fields: ['代號', '資券互抵'], data: TW.map((x) => [x, ...Array(16).fill('10')]) }] } : NONE;
  if (u.includes('margin/balance')) return { stat: 'ok', tables: [{ date: roc(iso), data: open(iso) && margin && hr('21:20') ? OTC.map((x) => [x, ...Array(20).fill('10')]) : [] }] };
  if (u.includes('finance.yahoo.com')) {
    const end = now >= T(`${day(now)}T14:00`) ? day(now) : day(now - 864e5), l = back(end, 420), c = l.map((d) => price((q.match(/chart\/(\w+)/) || [])[1], d));
    return { chart: { result: [{ meta: { gmtoffset: 28800 }, timestamp: l.map((d) => RealDate.parse(d + 'T01:00:00Z') / 1000), indicators: { quote: [{ open: c, high: c.map((x) => x + 1), low: c.map((x) => x - 1), close: c, volume: c.map(() => 5e6) }] } }] } };
  }
  if (u.includes('getStockInfo')) return mis ? { msgArray: q.match(/ex_ch=([^&]+)/)[1].split('|').map((x) => x.replace('.tw', '')).map((x) => ({ c: x.slice(4), n: x.slice(4), ex: x.slice(0, 3), d: (misDay || day(now)).replaceAll('-', ''), t: '10:00:00', y: String(mis[x.slice(4)]?.[0] ?? 100), z: String(mis[x.slice(4)]?.[1] ?? 100), o: '100', h: '101', l: '90', v: '1000', u: '110', w: '90' })) } : {};
  return null;
}
globalThis.fetch = async (u) => {
  u = String(u);
  if (u.startsWith('ext://')) return new Response(fs.readFileSync(new URL('../' + u.slice(6), import.meta.url)));
  calls.push(u);
  const j = off ? null : reply(u);
  if (!j) throw new TypeError('Failed to fetch');
  return new Response(JSON.stringify(j));
};
const settle = () => new Promise((r) => { realTimeout(r, 60); });
const fire = async (name) => { delete alarms[name]; await on.alarm({ name }); await settle(); };
const titles = () => notes.splice(0).map((n) => n.title);
const at = (n) => new RealDate(alarms[n].scheduledTime + 8 * 3600e3).toISOString().slice(0, 16);
// 瀏覽器重開：鬧鐘都不見，背景程式重新啟動
const reopen = async (t) => { now = T(t); for (const k in alarms) delete alarms[k]; await on.startup(); await settle(); };

now = T('2026-12-23T10:00');
for (const d of back('2026-12-22', 185)) { (db.local.mktIndex ||= {})[d] = 'ok'; db.local['mkt:p:' + d] = Object.fromEntries([...TW, ...OTC].map((x) => [x, [price(x, d), 5000, 0]])); }
Object.assign(db.local, { mktVer: 2, stockinfo: { fetchedAt: now, src: 'ex', map: { 2330: { name: '台積電', type: 'twse', industries: ['半導體業'] } } }, holdings: [{ hid: 'a', id: '2330', shares: 1000, cost: 100, stop: 95 }], bf: { done: true }, pe3: { done: true } });
Object.assign(db.sync, { watchlist: ['2330'], settings: { notify: true }, alerts: { 2330: { below: 90 } } });
await import('../background.js');
await settle();

test('剛安裝：排好下一次，不補跑', () => {
  assert.deepEqual([at('daily-refresh'), at('margin-refresh'), at('weekly-report')], ['2026-12-23T16:40', '2026-12-23T21:40', '2026-12-26T09:00']);
  assert.ok(db.local.jobs['daily-refresh'].done);
});
test('平常日：16:40 跑一次收盤，跌破停損會通知，同一天不再通知第二次', async () => {
  px['2330|2026-12-23'] = 94; now = T('2026-12-23T16:40');
  await fire('daily-refresh');
  const got = notes.slice(); assert.deepEqual(titles(), ['收盤：今天要看的三件事']);
  assert.match(got[0].message, /停損/);
  assert.equal(at('daily-refresh'), '2026-12-24T16:40');
  assert.equal(db.local.mktIndex['2026-12-23'], 'ok');
  await fire('daily-refresh'); assert.deepEqual(titles(), []);
});
test('收盤時電腦關著：當晚開機一分鐘後補跑，收盤先、晚上的後', async () => {
  px['2330|2026-12-24'] = 89;
  await reopen('2026-12-24T22:30');
  assert.deepEqual([at('daily-refresh'), at('margin-refresh')], ['2026-12-24T22:31', '2026-12-24T22:31']);
  now = T('2026-12-24T22:31'); await fire('margin-refresh'); assert.deepEqual(titles(), [], '收盤的還沒跑，先等');
  await fire('daily-refresh'); assert.deepEqual(titles(), ['價位提醒', '收盤：今天要看的三件事']);
  now = T('2026-12-24T22:33'); await fire('margin-refresh');
  assert.ok(db.local['arc:2026-12-24'].ok.twM && db.local.jobs['margin-refresh'].done);
  titles();
  assert.deepEqual([at('daily-refresh'), at('margin-refresh')], ['2026-12-28T16:40', '2026-12-28T21:40']);
});
test('週六早上沒開機：週日補跑週報；週一開盤後才開就算了', async () => {
  await reopen('2026-12-27T20:00'); assert.equal(at('weekly-report'), '2026-12-27T20:01');
  await fire('weekly-report'); assert.deepEqual(titles(), ['本週報告已準備好']);
  assert.equal(at('weekly-report'), '2027-01-02T09:00');
});
test('隔天早上才開機：補跑，標題寫明是哪一天；盤中才開就不補', async () => {
  px['2330|2026-12-28'] = 88;
  await reopen('2026-12-29T10:00'); assert.equal(at('daily-refresh'), '2026-12-29T16:40');
  await reopen('2026-12-29T07:30'); assert.equal(at('daily-refresh'), '2026-12-29T07:31');
  now = T('2026-12-29T07:31'); await fire('daily-refresh');
  assert.ok(titles().includes('12/28 收盤：要看的三件事'));
});
test('臨時休市（颱風）：試三次，不拿前一天的再通知一次', async () => {
  typhoon = '2026-12-29';
  for (const [t, next] of [['16:40', '2026-12-29T16:50'], ['16:50', '2026-12-29T17:25'], ['17:25', '2026-12-30T16:40']]) { now = T(`2026-12-29T${t}`); await fire('daily-refresh'); assert.equal(at('daily-refresh'), next); }
  assert.deepEqual(titles(), []);
  now = T('2026-12-30T07:00'); const { ensureMarket } = await import('../lib/market.js'); await ensureMarket();
  assert.equal(db.local.mktIndex['2026-12-29'], 'holiday');
});
test('16:40 剛好斷網：十分鐘後連上了再跑，只通知一次', async () => {
  px['2330|2026-12-30'] = 87; off = true; now = T('2026-12-30T16:40'); await fire('daily-refresh'); assert.deepEqual(titles(), []);
  off = false; now = T('2026-12-30T16:50'); await fire('daily-refresh'); assert.ok(titles().includes('收盤：今天要看的三件事'));
  now = T('2026-12-30T16:51'); await fire('daily-refresh'); assert.deepEqual(titles(), []);
});
test('融資融券晚公布：等到有了才算', async () => {
  margin = false; now = T('2026-12-30T21:40'); await fire('margin-refresh'); assert.equal(at('margin-refresh'), '2026-12-30T21:50');
  now = T('2026-12-30T21:50'); await fire('margin-refresh'); margin = true;
  now = T('2026-12-30T22:25'); await fire('margin-refresh'); assert.ok(db.local['arc:2026-12-30'].ok.twM); assert.equal(at('margin-refresh'), '2026-12-31T21:40'); titles();
});
test('背景程式一直被喚醒，補跑的時間不會一直往後延', async () => {
  px['2330|2026-12-31'] = 87;
  await reopen('2026-12-31T23:00'); const t = at('daily-refresh');
  for (let i = 0; i < 5; i++) { now += 10e3; await on.startup(); }
  await settle(); assert.equal(at('daily-refresh'), t);
});
test('盤中：碰到停損馬上通知，同一件事只說一次；颱風天不通知', async () => {
  await reopen('2027-01-04T10:00'); mis = { 2330: [100, 94], t00: [23000, 23010] };
  await fire('intraday-check'); const got = notes.splice(0); assert.equal(got.length, 1); assert.match(got[0].message, /停損 95/); assert.match(got[0].title, /台積電 94/);
  now += 30e3; await fire('intraday-check'); assert.deepEqual(titles(), []);
  assert.equal(at('intraday-check').slice(0, 13), '2027-01-04T10');
  misDay = '2027-01-04'; await reopen('2027-01-05T10:00'); mis['2330'] = [94, 88]; await fire('intraday-check'); assert.deepEqual(titles(), [], '沒開盤：交易所回的是前一天的');
});
