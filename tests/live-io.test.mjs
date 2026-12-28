// 共用盤中資料（lib/live.js）：假的 chrome 與假的證交所
import test from 'node:test';
import assert from 'node:assert/strict';

const mk = (d) => ({ get: async (k) => { const ks = k == null ? Object.keys(d) : typeof k === 'string' ? [k] : Array.isArray(k) ? k : Object.keys(k); return structuredClone(Object.fromEntries(ks.filter((x) => x in d).map((x) => [x, d[x]]))); }, set: async (o) => { Object.assign(d, structuredClone(o)); }, remove: async (k) => { for (const x of [].concat(k)) delete d[x]; }, getKeys: async () => Object.keys(d) });
const db = { local: {}, sync: {}, session: {} };
globalThis.chrome = { storage: { local: mk(db.local), sync: mk(db.sync), session: mk(db.session) }, runtime: { getURL: (p) => 'ext://' + p } };
const RealDate = Date;
let now = 0;
globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } };
const realTimeout = globalThis.setTimeout;
globalThis.setTimeout = (f, ms, ...a) => { if (ms >= 1000 && ms <= 5000) { now += ms; return realTimeout(f, 0, ...a); } return realTimeout(f, ms, ...a); }; // 間隔用假時鐘走，不真的等
const tw = (d, h, m, s = 0) => RealDate.UTC(2026, 11, d, h - 8, m, s);

// 假的證交所：Q 是 { 'tse_2330': [昨收, 現價, 開盤] }
let Q = {}, day = '20261216', at = '10:00:00', mode = 'ok', calls = [];
globalThis.fetch = async (u, o) => {
  u = String(u);
  if (u.startsWith('ext://')) return new Response(JSON.stringify({ list: {} }));
  calls.push(u);
  if (mode === 'off') throw new TypeError('Failed to fetch');
  if (mode === 'block') return new Response('<html>因為安全性考量</html>', { status: 502 });
  if (u.includes('futures_side')) return new Response(JSON.stringify({ msgArray: [{ c: 'TX017', d: day, t: '09:30:00', y: '100', z: '99' }] }));
  if (u.includes('taifex')) return new Response(JSON.stringify({ RtData: { QuoteList: [{ SymbolID: 'TXFA7-M', CRefPrice: '100', CLastPrice: '101', CTotalVolume: '5', CDate: day, CTime: '160000' }] } }), { status: o?.method === 'POST' ? 200 : 405 });
  if (u.includes('mis_ohlc')) return new Response(JSON.stringify({ ohlcArray: [{ t: String(tw(16, 9, 0)), c: '100' }], staticObj: { tz: '1' } }));
  if (u.includes('interval=5m')) return new Response(JSON.stringify({ chart: { result: [{ meta: {}, timestamp: [tw(16, 9, 0) / 1000, tw(16, 9, 5) / 1000], indicators: { quote: [{ open: [100, 99], high: [100, 99], low: [99, 95], close: [99, 96] }] } }] } }));
  const ch = decodeURIComponent(u.match(/ex_ch=([^&]+)/)[1]).split('|').map((x) => x.replace('.tw', ''));
  return new Response(JSON.stringify({ msgArray: ch.filter((x) => Q[x]).map((x) => ({ c: x.slice(4), n: x.slice(4), ex: x.slice(0, 3), d: day, t: at, y: String(Q[x][0]), z: String(Q[x][1]), o: String(Q[x][2] ?? Q[x][1]), h: String(Q[x][1]), l: String(Q[x][1]), v: '10' })) }));
};
const reset = (d, h, m) => { for (const a in db) for (const k in db[a]) delete db[a][k]; now = tw(d, h, m); mode = 'ok'; calls = []; day = '20261216'; Q = { tse_t00: [100, 99], otc_o00: [100, 101], tse_2330: [1000, 990], otc_6488: [500, 505] }; };
const L = await import('../lib/live.js');
const mine = (ids, over = {}) => ({ D: '2026-12-16', ids, refs: Object.fromEntries(ids.map((id) => [id, { name: id, type: 'twse' }])), holds: [], plans: {}, alerts: {}, watch: ids, ...over });

test('時段與要顯示哪一天', () => {
  const c = { '2026-12-25': '行憲紀念日' }, p = (d, h, m) => { const x = L.phaseOf(tw(d, h, m), c); return [x.key, x.D]; };
  assert.deepEqual(p(16, 8, 0), ['early', '2026-12-15']);
  assert.deepEqual(p(16, 8, 30), ['pre', '2026-12-16']);
  assert.deepEqual(p(16, 9, 0), ['on', '2026-12-16']);
  assert.deepEqual(p(16, 13, 31), ['on', '2026-12-16']);
  assert.deepEqual(p(16, 13, 32), ['post', '2026-12-16']);
  assert.deepEqual(p(25, 10, 0), ['off', '2026-12-24']);
  assert.deepEqual(p(28, 7, 0), ['early', '2026-12-24'], '跳過休市日和週末');
});
test('台指期看日盤還是夜盤、現在有沒有在交易', () => {
  const c = { '2026-12-25': 'x' }, m = (d, h, mi) => [L.futMode(tw(d, h, mi), c), L.futMoving(tw(d, h, mi), c)];
  assert.deepEqual(m(16, 8, 50), ['day', true]);
  assert.deepEqual(m(16, 14, 0), ['day', false]);
  assert.deepEqual(m(16, 15, 0), ['night', true]);
  assert.deepEqual(m(17, 3, 0), ['night', true]);
  assert.deepEqual(m(17, 6, 0), ['night', false]);
  assert.deepEqual(m(19, 3, 0), ['night', true], '週五的夜盤到週六清晨');
  assert.deepEqual(m(19, 16, 0), ['night', false], '週六');
  assert.deepEqual(m(25, 16, 0), ['night', false], '休市日沒有夜盤');
});
test('大家共用一份：剛問過就不再問；多了一檔才重問', async () => {
  reset(16, 10, 0);
  const a = await L.refreshQuotes(mine(['2330']));
  assert.equal(a.q['2330'].price, 990);
  assert.equal(calls.length, 1);
  const [b, c] = await Promise.all([L.refreshQuotes(mine(['2330'])), L.refreshQuotes(mine(['2330']))]);
  assert.equal(calls.length, 1, '側邊欄和背景同時要，也只問一次');
  assert.equal(b.at, c.at);
  await L.refreshQuotes(mine(['2330', '6488']));
  assert.ok(calls.length > 1);
  now += 30e3;
  await L.refreshQuotes(mine(['2330', '6488']));
  assert.ok(db.session.liveTicks.d['2330'].length >= 1);
});
test('上市、上櫃記錯：換另一邊問一次就記住；兩邊都沒有的今天不再問', async () => {
  reset(16, 10, 0);
  let s = await L.refreshQuotes(mine(['2330', '6488', '9999']));
  assert.equal(s.q['6488'].price, 505);
  assert.deepEqual([s.types['6488'], s.none], ['tpex', ['9999']]);
  assert.equal(calls.length, 2);
  now += 30e3; calls = [];
  s = await L.refreshQuotes(mine(['2330', '6488', '9999']));
  assert.equal(calls.length, 1);
  assert.ok(decodeURIComponent(calls[0]).includes('otc_6488') && !calls[0].includes('9999'));
});
test('被擋：不重試，停一下；十分鐘內又被擋就放慢。斷線不算被擋', async () => {
  reset(16, 10, 0); mode = 'block';
  await assert.rejects(L.refreshQuotes(mine(['2330'])), L.Blocked);
  assert.equal(calls.length, 1, '當下不重試');
  await assert.rejects(L.refreshQuotes(mine(['2330'])), L.Blocked);
  assert.equal(calls.length, 1, '停的時候完全不問');
  now += 31e3;
  await assert.rejects(L.refreshQuotes(mine(['2330'])), L.Blocked);
  assert.equal(calls.length, 2);
  assert.equal((await L.readPace()).every, 40e3);
  mode = 'ok'; now += 41e3;
  assert.ok((await L.refreshQuotes(mine(['2330']))).q['2330']);
  calls = [];
  await assert.rejects(L.ask('https://mis.twse.com.tw/stock/data/futures_side.txt', { extra: true }), L.Blocked);
  assert.equal(calls.length, 0, '十分鐘內被擋過，可有可無的先不問');
  now += 11 * 60e3;
  assert.ok(await L.ask('https://mis.twse.com.tw/stock/data/futures_side.txt', { extra: true }));
  reset(16, 10, 0); mode = 'off';
  await assert.rejects(L.refreshQuotes(mine(['2330'])), (e) => !(e instanceof L.Blocked));
  assert.equal((await L.readPace()).every, 20e3);
});
test('前後兩次至少隔 3 秒', async () => {
  reset(16, 10, 0);
  const at = [], f = globalThis.fetch;
  globalThis.fetch = async (...a) => { at.push(now); return f(...a); };
  await Promise.all([L.ask('https://mis.twse.com.tw/stock/data/futures_side.txt'), L.ask('https://mis.twse.com.tw/stock/data/futures_side.txt'), L.ask('https://mis.twse.com.tw/stock/data/futures_side.txt')]);
  globalThis.fetch = f;
  assert.ok(at[1] - at[0] >= 3000 && at[2] - at[1] >= 3000, at.join());
});
test('支撐壓力用那天開盤前的資料；沒有的先用背景存的', async () => {
  reset(16, 20, 0);
  const price = [];
  for (let i = 0; i < 80; i++) { const d = new RealDate(RealDate.UTC(2026, 8, 28) + i * 86400e3).toISOString().slice(0, 10); price.push([d, 100, 101 + (i % 7), 99 - (i % 5), 100 + (i % 3), 1e6]); }
  price.push(['2026-12-16', 50, 51, 40, 45, 1e6]); // 當天大跌，不可以拿來算當天的支撐
  Object.assign(db.local, { 'stock:2330': { v: 2, price, div: [] }, ivRef: { 6488: { name: '環球晶', type: 'tpex', sup: 480, res: 520, prev: 500 } }, stockinfo: { map: { 2330: { name: '台積電', type: 'twse' } } } });
  db.sync.watchlist = ['2330', '6488'];
  const m = await L.withRefs(await L.loadMine('2026-12-16'));
  assert.ok(m.refs['2330'].sup > 90 && m.refs['2330'].prev >= 100, JSON.stringify(m.refs['2330']));
  assert.equal(m.refs['2330'].name, '台積電');
  assert.equal(m.refs['6488'].sup, 480);
  assert.ok(db.session.liveRefs.refs['6488'].soft, '沒有完整資料的過一陣子再試');
});
test('補走勢：自己有記到就不去抓；中間有洞才抓，補到後不再抓', async () => {
  reset(16, 11, 0);
  const full = []; for (let t = tw(16, 9, 1); t <= tw(16, 11, 0); t += 60e3) full.push([t, 100, 100, 100]);
  db.session.liveTicks = { date: '2026-12-16', d: { t00: full, 2330: full }, x: {} };
  await L.fillBars(mine(['2330']));
  assert.equal(calls.length, 0);
  db.session.liveTicks.d['2330'] = full.filter((x) => x[0] > tw(16, 10, 0));
  await L.fillBars(mine(['2330']));
  assert.equal(calls.filter((u) => u.includes('interval=5m')).length, 1);
  await L.fillBars(mine(['2330']));
  assert.equal(calls.length, 1, '五分鐘內不重抓');
});
test('記事：前面還沒補到時先不寫時間；補完才寫', async () => {
  reset(16, 11, 0);
  const late = []; for (let t = tw(16, 10, 30); t <= tw(16, 11, 0); t += 60e3) late.push([t, 96, 96, 96]);
  const m = mine(['2330'], { refs: { 2330: { name: '台積電', type: 'twse', sup: 97, prev: 100 } } });
  const snap = { q: { 2330: { price: 96, prev: 100, open: 100, date: '20261216' } } }, ticks = { date: '2026-12-16', d: { 2330: late } };
  let l = L.logOf(m, { snap, ticks, bars: null, index: null, done: false });
  assert.deepEqual([l.items.length, l.wait], [0, 1]);
  assert.match(l.summary, /正在補/);
  l = L.logOf(m, { snap, ticks, bars: { D: '2026-12-16', d: { 2330: { at: now, bars: [] } } }, index: null, done: false });
  assert.ok(l.items.some((x) => x.text === '在這之前就跌破支撐 97.00，還沒站回'), '補不到的話，只說在這之前');
  const bars = []; for (let t = tw(16, 9, 0); t < tw(16, 10, 30); t += 300e3) bars.push([t, 100, 100, t === tw(16, 9, 20) ? 96 : 99, 99]);
  l = L.logOf(m, { snap, ticks, bars: { D: '2026-12-16', d: { 2330: { at: now, bars } } }, index: null, done: false });
  assert.ok(l.items.some((x) => x.t === tw(16, 9, 20) && /^跌破支撐 97\.00，來回 2 次/.test(x.text)), JSON.stringify(l.items));
  assert.equal(l.summary, '1 檔裡，1 檔跌破支撐，都還沒站回。');
});
test('夜盤問期交所，日盤問證交所；一分鐘內不重問', async () => {
  reset(16, 20, 0);
  const n = await L.refreshFut('night');
  assert.deepEqual([n.price, n.night, n.time], [101, true, '16:00']);
  await L.refreshFut('night');
  assert.equal(calls.length, 1);
  const d = await L.refreshFut('day');
  assert.deepEqual([d.price, d.night], [99, false]);
  mode = 'off'; now += 120e3;
  assert.equal((await L.refreshFut('day')).price, 99, '連不上時沿用剛剛的');
});
test('交易所慢了一分多鐘：價格記在它自己的時間上，不是問到的時間', async () => {
  reset(16, 9, 5); now += 33e3; at = '09:04:15';
  const s = await L.refreshQuotes(mine(['2330']));
  assert.equal(s.qt, tw(16, 9, 4, 15));
  assert.deepEqual(db.session.liveTicks.d['2330'].map((x) => x[0]), [tw(16, 9, 4)]);
  now = tw(16, 9, 6); at = '09:05:55'; await L.refreshQuotes(mine(['2330']), 0);
  assert.deepEqual(db.session.liveTicks.d['2330'].map((x) => x[0]), [tw(16, 9, 4), tw(16, 9, 5)]);
  now = tw(16, 9, 7); at = '08:59:58'; await L.refreshQuotes(mine(['2330']), 0);
  assert.deepEqual(db.session.liveTicks.d['2330'].map((x) => x[0]), [tw(16, 9, 4), tw(16, 9, 5)], '時間往回跳：不會跑到前面去');
  at = '10:00:00';
});
test('颱風天：交易所回的是前一天，不記進今天的走勢，也不當成今天的報價', async () => {
  reset(17, 10, 0);
  const s = await L.refreshQuotes(mine(['2330']));
  assert.equal(L.quoteDate(s), '2026-12-16');
  assert.equal(db.session.liveTicks, undefined);
  assert.deepEqual(Object.keys(L.dayQuotes(s, '2026-12-17')), []);
  assert.equal(L.rowsOf({ ...mine(['2330']), D: '2026-12-17' }, s, now)[0].wait, true);
});
test('收盤後有全市場資料：和個股頁「今天為什麼漲跌」的數字一樣', async () => {
  reset(16, 20, 0);
  const P = {};
  for (let i = 0; i < 400; i++) P[String(1101 + i)] = [100, 5000, ((i % 11) - 5) / 100];
  Object.assign(db.local, { mktIndex: { '2026-12-16': 'ok' }, 'mkt:p:2026-12-16': P });
  const { setBuiltin, fineAll } = await import('../lib/classify.js'), { dayStats, decompose } = await import('../lib/decompose.js'), { whyLive } = await import('../lib/live-calc.js');
  setBuiltin({ list: Object.fromEntries(Object.keys(P).map((id) => [id, ['x', Number(id) % 2 ? '水泥工業' : '食品工業', '', '']])) });
  const b = await L.refreshBase(mine(['1101', '1150']), 6 * 3600e3), st = dayStats({ dates: ['2026-12-16'], prices: [P] }, fineAll({}));
  assert.ok(b.exact);
  assert.equal(calls.length, 0, '不用再問交易所');
  for (const id of ['1101', '1150']) {
    const a = decompose(st, id), w = whyLive(P[id][2] * 100, b, id, 1);
    for (const k of ['mkt', 'peer', 'own']) assert.ok(Math.abs(a[k] - w[k]) < 1e-9, `${id} ${k}`);
    assert.equal(w.why.k, a.why.k);
  }
});
test('沒開盤算不出市場平均：兩分鐘內不再問一輪', async () => {
  reset(17, 9, 3);
  const P = {};
  for (let i = 0; i < 400; i++) { P[String(1101 + i)] = [100, 5000, 0]; Q['tse_' + (1101 + i)] = [100, 100]; }
  Object.assign(db.local, { mktIndex: { '2026-12-16': 'ok' }, 'mkt:p:2026-12-16': P, stockinfo: { map: Object.fromEntries(Object.keys(P).map((id) => [id, { type: 'twse' }])) } });
  const m = { ...mine(['1101']), D: '2026-12-17' };
  assert.equal(await L.refreshBase(m), null);
  const n = calls.length;
  assert.ok(n >= 1);
  assert.equal(await L.refreshBase(m), null);
  assert.equal(calls.length, n);
  day = '20261217'; now += 130e3;
  assert.ok((await L.refreshBase(m)).mkt === 0, '真的開盤了就會有');
});
test('臨時休市：以交易所說的那天為準；以前留下來的行情不算數', () => {
  const snap = (d, h, m) => ({ at: tw(d, h, m), q: { t00: { date: '20261216' } } }), at = (d, h, m, s) => { const x = L.settle(L.phaseOf(tw(d, h, m)), s); return [x.key, x.D, !!x.shut]; };
  assert.deepEqual(at(17, 10, 0, snap(17, 10, 0)), ['off', '2026-12-16', true], '颱風天');
  assert.deepEqual(at(17, 9, 2, snap(17, 9, 2)), ['on', '2026-12-17', false], '剛開盤，再等一下');
  assert.deepEqual(at(17, 14, 0, snap(17, 14, 0)), ['off', '2026-12-16', true]);
  assert.deepEqual(at(17, 14, 0, snap(16, 14, 0)), ['post', '2026-12-17', false], '這是昨天問到的，要重問');
  assert.deepEqual(at(18, 7, 0, snap(17, 20, 0)), ['early', '2026-12-16', false], '隔天早上還沒開盤，顯示真正的上一個交易日');
  assert.deepEqual(at(17, 8, 40, snap(17, 8, 40)), ['pre', '2026-12-17', false]);
  assert.deepEqual(at(16, 10, 0, snap(16, 10, 0)), ['on', '2026-12-16', false]);
  assert.deepEqual(at(16, 10, 0, null), ['on', '2026-12-16', false]);
});
