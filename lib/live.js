// 盤中資料的共用出口：側邊欄、浮動小窗、盤中頁、背景檢查都從這裡拿，同一份資料不會各問各的。
// 問證交所一次只有一個，前後至少隔 3 秒（官方頁面自己是 5 秒一次）；被擋就整個放慢（live-calc.js 的 nextPace），當下不重試、不繞過。
// 行情放在 chrome.storage.session（只在記憶體，關掉 Chrome 就清掉），變動時各頁面一起重畫。
import { fetchWithTimeout } from './net.js';
import { getWatchlist } from './storage.js';
import { getHoldings, getPlans } from './tracking.js';
import { analyze } from './indicators.js';
import { patchData } from './patch.js';
import { readDetail } from './market.js';
import { loadBuiltin, fineAll } from './classify.js';
import { dayStats, decompose } from './decompose.js';
import { yahooSymbol } from './yahoo.js';
import { OPEN_MIN, CLOSE_MIN, twClock, misURLs, parseMis, parseMisOhlc, addTicks, planCtx, refOf, yahooIntraday, liveBoard, holdMap } from './intraday.js';
import { FAST, PRE_MIN, nextPace, makeBasket, baseOf, preRow, parseFutSide, parseTaifex, quoteAt } from './live-calc.js';
import { daySeries, hasHole, stockLog, indexLog, sortLog, logSummary } from './livelog.js';

const GAP = 3000, CALM = 10 * 60e3;
const box = () => chrome.storage.session || chrome.storage.local;
const read = async (k) => (await box().get(k))[k];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// 同名的一次只跑一個，跨頁面、跨背景都算；沒有 Web Locks 的環境（Node 測試）就在自己這邊排隊
const queue = {};
const lock = (name, fn) => (globalThis.navigator?.locks ? navigator.locks.request(name, fn) : (queue[name] = (queue[name] || Promise.resolve()).catch(() => {}).then(fn)));
const iso = (s) => String(s || '').replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3');

export class Blocked extends Error {}

// ---------- 問證交所 ----------
// extra：可有可無的資料（市場與同業、族群、台指期、指數走勢）。十分鐘內被擋過就先不問，把次數留給報價
export async function ask(url, { extra = false } = {}) {
  return lock('tsg-mis', async () => {
    const { livePace, misLast = 0 } = await box().get(['livePace', 'misLast']);
    const { date } = twClock(), p = livePace?.date === date ? livePace : null;
    if (p?.until > Date.now() || (extra && p?.last && Date.now() - p.last < CALM)) throw new Blocked('證交所剛剛不給查，等一下再試');
    const w = misLast + GAP - Date.now();
    if (w > 0 && w <= GAP) await sleep(w);
    let j = null;
    try {
      const r = await fetchWithTimeout(url, { cache: 'no-store' }, 8_000);
      const t = await r.text();
      if (r.ok && t.trim().startsWith('{')) j = JSON.parse(t);
    } finally { await box().set({ misLast: Date.now() }); }
    if (!j) {
      await box().set({ livePace: nextPace(livePace, false, Date.now(), date) });
      throw new Blocked('證交所剛剛不給查，已經自動放慢');
    }
    return j;
  });
}
export const readPace = async () => { const p = await read('livePace'); return p?.date === twClock().date ? p : { every: FAST, until: 0, hits: 0 }; };

// ---------- 時段 ----------
// D：畫面上顯示哪一天。8:30 起是今天，之前和休市日是最近一個交易日
export function phaseOf(now = Date.now(), closed = {}) {
  const c = twClock(now), trading = (d) => !closed[d] && new Date(d + 'T00:00:00Z').getUTCDay() % 6 !== 0;
  const prev = () => { const d = new Date(c.date + 'T00:00:00Z'); do d.setUTCDate(d.getUTCDate() - 1); while (!trading(d.toISOString().slice(0, 10))); return d.toISOString().slice(0, 10); };
  if (!trading(c.date)) return { key: 'off', D: prev(), min: c.min };
  if (c.min < PRE_MIN) return { key: 'early', D: prev(), min: c.min };
  if (c.min < OPEN_MIN) return { key: 'pre', D: c.date, min: c.min };
  return { key: c.min <= CLOSE_MIN + 1 ? 'on' : 'post', D: c.date, min: c.min };
}

// ---------- 我的股票 ----------
export async function loadMine(D = twClock().date) {
  const [watch, holds, plans, loc, syn] = await Promise.all([
    getWatchlist(), getHoldings().catch(() => []), getPlans().catch(() => []),
    chrome.storage.local.get(['trackState', 'ivRef']), chrome.storage.sync.get('alerts'),
  ]);
  const pc = planCtx(plans, loc.trackState || {}, D), iv = loc.ivRef || {};
  const ids = [...new Set([...holds.map((h) => h.id), ...Object.keys(pc), ...watch])];
  const { stockinfo } = ids.every((id) => iv[id]?.name && iv[id].name !== id && iv[id].type) ? {} : await chrome.storage.local.get('stockinfo');
  const info = stockinfo?.map || {};
  const refs = Object.fromEntries(ids.map((id) => [id, { ...(iv[id] || {}), name: info[id]?.name || iv[id]?.name || id, type: info[id]?.type || iv[id]?.type || '' }]));
  return { D, ids, refs, watch, holds, plans: pc, alerts: syn.alerts || {} };
}
// 支撐壓力用「那天開盤前」的：收盤後的分析更新了，也不會拿新的價位回頭看當天。算好存起來，三十秒檢查一次時不必重算
export async function withRefs(mine) {
  const { D } = mine, old = await read('liveRefs'), keep = old?.D === D ? old.refs : {};
  const need = mine.ids.filter((id) => !keep[id] || keep[id].soft);
  if (need.length) {
    const raw = await chrome.storage.local.get(need.map((id) => 'stock:' + id)), detail = await readDetail().catch(() => null);
    for (const id of need) {
      let r = null;
      try {
        const c = raw['stock:' + id];
        if (c?.price?.length) {
          const p = patchData({ price: c.price, div: c.div || [] }, detail, id);
          r = refOf(analyze({ price: p.price.filter((x) => x[0] < D), div: p.div }), mine.refs[id].name);
        }
      } catch (e) { /* 用背景存的 */ }
      keep[id] = r || { ...mine.refs[id], soft: true }; // 還沒抓過這檔的日 K，下次再試
    }
    await box().set({ liveRefs: { D, refs: keep } });
  }
  return { ...mine, refs: Object.fromEntries(mine.ids.map((id) => [id, { ...keep[id], name: mine.refs[id].name, type: mine.refs[id].type }])) };
}

// ---------- 行情 ----------
export const readSnap = () => read('liveSnap');
export async function readTicks() {
  const s = await read('liveTicks');
  if (s?.date === twClock().date) return s;
  const { ivTicks } = await chrome.storage.local.get('ivTicks'); // 重開 Chrome 之後
  return s && !(ivTicks?.date > s.date) ? s : ivTicks || null;
}
async function saveTicks(q, qt) {
  const { min, date } = twClock();
  if (min < OPEN_MIN || min > CLOSE_MIN + 3) return;
  // 還沒有成交的不記：這時的價格是買賣價中間，不是成交價
  const done = Object.fromEntries(Object.entries(q).filter(([id, x]) => x.open || /^[to]00$/.test(id)));
  // 記在報價自己的時間上，不是問到的時間：交易所慢的時候，記事才不會晚一兩分鐘
  const t = addTicks(await readTicks(), done, Math.max(Date.parse(date + 'T09:00:00+08:00'), Math.min(Date.now(), qt || Infinity)));
  if (!Object.keys(t.d).length) return;
  await box().set({ liveTicks: t });
  // 每 3 分鐘存一份到硬碟，重開 Chrome 時接得上；收盤那幾分鐘每次都存
  const { ivTicksAt = 0 } = await box().get('ivTicksAt');
  if (min >= CLOSE_MIN || Date.now() - ivTicksAt > 180e3) await Promise.all([chrome.storage.local.set({ ivTicks: t }), box().set({ ivTicksAt: Date.now() })]);
}
// 指數＋我的股票。maxAge 內有人問過就直接用
export async function refreshQuotes(mine, maxAge = FAST - 2e3) {
  return lock('tsg-live', async () => {
    const { date } = twClock(), old = await read('liveSnap'), same = old?.date === date;
    if (same && Date.now() - old.at < maxAge && mine.ids.every((id) => old.asked.includes(id))) return old;
    const none = same ? old.none.slice() : [], types = same ? { ...old.types } : {};
    const want = mine.ids.filter((id) => !none.includes(id)), typeOf = (id) => types[id] || mine.refs[id]?.type || '';
    const q = {};
    for (const u of misURLs([{ id: 't00', type: 'twse' }, { id: 'o00', type: 'tpex' }, ...want.map((id) => ({ id, type: typeOf(id) }))])) Object.assign(q, parseMis(await ask(u)));
    // 上市、上櫃記錯（例如轉市場）時查不到：換另一邊問一次，之後就記得；兩邊都沒有的今天不再問
    const miss = Object.keys(q).length ? want.filter((id) => !q[id]) : [];
    if (miss.length) {
      const alt = miss.map((id) => ({ id, type: typeOf(id) === 'tpex' ? 'twse' : 'tpex' }));
      for (const u of misURLs(alt)) Object.assign(q, parseMis(await ask(u)));
      for (const a of alt) if (q[a.id]) types[a.id] = a.type; else none.push(a.id);
    }
    const qt = quoteAt(q, date);
    await saveTicks(q, qt);
    const snap = { at: Date.now(), date, q, qt, types, none, asked: mine.ids };
    await box().set({ liveSnap: snap, livePace: nextPace(await read('livePace'), true, Date.now(), date) });
    return snap;
  });
}
// 交易所回的是哪一天的行情（休市、颱風天會是前一個交易日）
export const quoteDate = (snap) => iso(snap?.q?.t00?.date) || iso(Object.values(snap?.q || {}).find((x) => x.date)?.date);
// 臨時休市（颱風）不在休市表裡：那天開盤五分鐘後、或收盤後才問到的行情，日期卻是更早的，就以交易所說的那天為準
export function settle(ph, snap) {
  const qd = quoteDate(snap), since = Date.parse(ph.D + (ph.key === 'on' ? 'T01:05:00Z' : 'T05:36:00Z'));
  if (ph.key === 'pre' || !qd || qd >= ph.D || snap.at < since) return ph;
  const today = ph.key === 'on' || ph.key === 'post';
  return { ...ph, key: today ? 'off' : ph.key, D: qd, shut: today };
}

// ---------- 市場與同業 ----------
async function ensureBasket(mine) {
  const { mktIndex = {}, ivBasket } = await chrome.storage.local.get(['mktIndex', 'ivBasket']);
  const day = Object.keys(mktIndex).filter((d) => mktIndex[d] === 'ok' && d < mine.D).sort().at(-1);
  if (!day) return null;
  const key = day + '|' + mine.ids.slice().sort().join(',');
  if (ivBasket?.key === key) return ivBasket;
  const k = 'mkt:p:' + day, got = await chrome.storage.local.get([k, 'stockinfo']), { clsOverride = {} } = await chrome.storage.sync.get('clsOverride');
  await loadBuiltin();
  const b = makeBasket(got[k] || {}, fineAll(clsOverride), mine.ids, (id) => got.stockinfo?.map?.[id]?.type);
  if (!b) return null;
  const out = { key, ...b };
  await chrome.storage.local.set({ ivBasket: out });
  return out;
}
export const readBase = () => read('liveBase');
// 盤中每 5 分鐘一次；收盤後等交易所的全市場資料，用和個股頁同一種算法，兩邊的答案才會一樣
async function exactBase(mine) {
  const { mktIndex = {} } = await chrome.storage.local.get('mktIndex');
  if (mktIndex[mine.D] !== 'ok') return null;
  const k = 'mkt:p:' + mine.D, { [k]: P } = await chrome.storage.local.get(k), { clsOverride = {} } = await chrome.storage.sync.get('clsOverride');
  if (!P) return null;
  await loadBuiltin();
  const st = dayStats({ dates: [mine.D], prices: [P] }, fineAll(clsOverride)), peer = {};
  if (!st) return null;
  for (const id of mine.ids) { const d = decompose(st, id); if (d?.peer != null) peer[id] = d.peer + d.mkt; }
  return { at: Date.now(), idx: null, mkt: st.mkt, peer, exact: true };
}
export async function refreshBase(mine, maxAge = 5 * 60e3) {
  const key = mine.D + '|' + mine.ids.slice().sort().join(',');
  const fresh = (b) => b?.key === key && (b.exact || Date.now() - b.at < maxAge);
  const cur = await read('liveBase');
  if (fresh(cur) && (cur.exact || maxAge < 3600e3)) return cur;
  return lock('tsg-base', async () => {
    const again = await read('liveBase');
    if (fresh(again) && (again.exact || maxAge < 3600e3)) return again;
    let b = await exactBase(mine).catch(() => null);
    if (!b && fresh(again)) return again;
    if (!b) {
      // 上次問了卻算不出來（例如颱風天沒開盤）：兩分鐘內不再問一輪
      const last = await read('liveBaseTry'), kept = again?.key === key ? again : null;
      if (last?.key === key && Date.now() - last.at < 120e3) return kept;
      const basket = await ensureBasket(mine);
      if (!basket) return kept;
      await box().set({ liveBaseTry: { key, at: Date.now() } });
      const q = {};
      for (const u of misURLs([...basket.list, { id: 't00', type: 'twse' }])) Object.assign(q, parseMis(await ask(u, { extra: true })));
      const day = mine.D.replaceAll('-', '');
      for (const id in q) if (q[id].date && q[id].date !== day) delete q[id];
      const t = q.t00;
      b = baseOf(basket, q, Date.now(), t?.price && t.prev ? (t.price / t.prev - 1) * 100 : null);
    }
    if (!b) return again?.key === key ? again : null;
    await box().remove('liveBaseTry');
    const out = { ...b, key };
    await box().set({ liveBase: out });
    return out;
  });
}

// ---------- 台指期 ----------
const FUT_DAY = 'https://mis.twse.com.tw/stock/data/futures_side.txt', FUT_NIGHT = 'https://mis.taifex.com.tw/futures/api/getQuoteList';
export const readFut = () => read('liveFut');
// 交易日 8:45 到 15:00 看日盤（證交所），其他時間看夜盤（期交所）
export const futMode = (now, closed = {}) => { const p = phaseOf(now, closed); return p.key !== 'off' && p.min >= 8 * 60 + 45 && p.min < 15 * 60 ? 'day' : 'night'; };
// 期貨現在有沒有在交易：日盤 8:45 到 13:45；夜盤 15:00 到隔天 5:00（週五的夜盤到週六清晨）
export function futMoving(now, closed = {}) {
  const c = twClock(now), trading = (t) => { const d = twClock(t); return d.dow % 6 !== 0 && !closed[d.date]; };
  if (c.min >= 8 * 60 + 45 && c.min <= 13 * 60 + 46) return trading(now);
  return c.min >= 15 * 60 ? trading(now) : c.min <= 5 * 60 + 1 && trading(now - 86400e3);
}
export async function refreshFut(mode, maxAge = 60e3) {
  const cur = await read('liveFut');
  if (cur?.mode === mode && Date.now() - cur.at < maxAge) return cur;
  return lock('tsg-fut', async () => {
    const again = await read('liveFut');
    if (again?.mode === mode && Date.now() - again.at < maxAge) return again;
    let f = null;
    try {
      if (mode === 'day') f = parseFutSide(await ask(`${FUT_DAY}?_=${Date.now()}`, { extra: true }));
      else {
        const r = await fetchWithTimeout(FUT_NIGHT, { method: 'POST', cache: 'no-store', credentials: 'omit', headers: { 'Content-Type': 'application/json;charset=UTF-8' }, body: JSON.stringify({ MarketType: '1', SymbolType: 'F', KindID: '1', CID: 'TXF', ExpireMonth: '', RowSize: '全部', PageNo: '', SortColumn: '', AscDesc: 'A' }) }, 8_000);
        if (r.ok) f = parseTaifex(await r.json());
      }
    } catch (e) { /* 沒拿到就先不顯示，下次再問 */ }
    const out = f ? { ...f, mode, at: Date.now() } : { ...(again?.mode === mode ? again : { mode }), at: Date.now() };
    await box().set({ liveFut: out });
    return out;
  });
}

// ---------- 指數的每分鐘走勢與成交金額 ----------
export const readIdx = () => read('liveIdx');
export async function refreshIndex(D, maxAge = 5 * 60e3) {
  const fresh = (x) => x?.D === D && Date.now() - x.at < maxAge, cur = await read('liveIdx');
  if (fresh(cur)) return cur;
  return lock('tsg-idx', async () => {
    const again = await read('liveIdx');
    if (fresh(again)) return again;
    const out = { D, at: Date.now() };
    for (const [id, ex] of [['t00', 'TSE'], ['o00', 'OTC']]) {
      const { pts, amt } = parseMisOhlc(await ask(`https://mis.twse.com.tw/stock/data/mis_ohlc_${ex}.txt?_=${Date.now()}`, { extra: true }));
      out[id] = { pts: pts.filter((p) => twClock(p[0]).date === D), amt };
    }
    await box().set({ liveIdx: out });
    return out;
  });
}

// ---------- 盤中記事 ----------
export const readBars = () => read('liveBars');
// 自己沒記到的時段（電腦睡著、Chrome 沒開）用 5 分鐘線補；指數用上面的每分鐘走勢補
export async function fillBars(mine, now = Date.now()) {
  return lock('tsg-bars', async () => {
    const { D } = mine, old = await read('liveBars'), out = old?.D === D ? old : { D, d: {} };
    const ticks = await readTicks(), idx = await read('liveIdx'), td = ticks?.date === D ? ticks.d : {};
    const live = twClock(now).date === D && twClock(now).min <= CLOSE_MIN + 25, wait = live ? 5 * 60e3 : 6 * 3600e3;
    if (hasHole(indexSeries(idx, td, D).map((x) => [x.t]), D, now)) await refreshIndex(D, wait).catch(() => {});
    let n = 0;
    for (const id of mine.ids) {
      const c = out.d[id];
      if ((c && now - c.at < wait) || !hasHole(daySeries(c?.bars, td[id], D).map((x) => [x.t]), D, now)) continue;
      let bars = c?.bars || [];
      try { bars = (await yahooIntraday(yahooSymbol('tw', id, mine.refs[id]?.type))).bars; } catch (e) { /* 這次沒補到，下次再試 */ }
      out.d[id] = { at: now, bars };
      n++;
    }
    if (n) await box().set({ liveBars: out });
    return out;
  });
}
const indexSeries = (idx, td, D, id = 't00') => {
  const p = idx?.D === D ? idx[id]?.pts || [] : [], last = p.at(-1)?.[0] || 0;
  return daySeries([], [...p, ...(td[id] || []).filter((t) => t[0] > last)], D);
};
export function logOf(mine, { snap, ticks, bars, index, done }) {
  const { D } = mine, td = ticks?.date === D ? ticks.d : {}, bd = bars?.D === D ? bars.d : {}, q = dayQuotes(snap, D);
  const hold = holdMap(mine.holds);
  const series = (id) => daySeries(bd[id]?.bars, td[id], D), idx = indexSeries(index, td, D);
  const items = [];
  let wait = 0, any = false;
  for (const id of mine.ids) {
    const r = mine.refs[id] || {}, x = q[id], pts = series(id);
    // 前面有一段沒記到、還沒去補：先不寫，免得把現在的時間當成發生的時間
    if (pts.length && !bd[id] && hasHole(pts.map((p) => [p.t]), D)) { wait++; continue; }
    if (pts.length) any = true;
    // 昨收對不上（今天除權息，或分析是舊的）：支撐壓力不準，不拿來記
    const bad = x?.prev && r.prev && Math.abs(x.prev / r.prev - 1) > 0.03;
    items.push(...stockLog({ id, name: r.name || id, prev: x?.prev || r.prev, open: x?.open, sup: bad ? null : r.sup, res: bad ? null : r.res, up: x?.up, down: x?.down, stop: hold[id]?.stop, plans: mine.plans[id], alert: mine.alerts[id] }, pts, { done, idx }));
  }
  if (!hasHole(idx.map((p) => [p.t]), D)) items.push(...indexLog(q.t00?.prev, idx, { done }));
  return { items: sortLog(items), wait, summary: wait ? '正在補前面沒記到的走勢，等一下就好。' : any ? logSummary(items, mine.ids.length) : '' };
}

// 曲線用的點 [[毫秒, 價]]
export function curveOf({ mine, ticks, bars, index }, id) {
  const { D } = mine, td = ticks?.date === D ? ticks.d : {};
  return (/^[to]00$/.test(id) ? indexSeries(index, td, D, id) : daySeries(bars?.D === D ? bars.d[id]?.bars : [], td[id], D)).map((x) => [x.t, x.p]);
}

// ---------- 每檔現在的狀態 ----------
// 只用那一天的報價：停牌、還沒換日的先當作沒有
export const dayQuotes = (snap, D) => { const d = D.replaceAll('-', ''); return Object.fromEntries(Object.entries(snap?.q || {}).filter(([, x]) => !x.date || x.date === d)); };
// 今天還沒有成交的（沒有開盤價）當作還沒開始：這時的價格只是買賣價中間，拿來判斷會誤報
export function rowsOf(mine, snap, now = snap?.qt || Date.now()) {
  const q = Object.fromEntries(Object.entries(dayQuotes(snap, mine.D)).filter(([, x]) => x.open));
  return liveBoard(mine.ids, mine.refs, q, { now, holdings: mine.holds, plans: mine.plans, alerts: mine.alerts });
}
// 開盤前：每檔的試撮
export function preRowsOf(mine, snap) {
  const q = dayQuotes(snap, mine.D), hold = holdMap(mine.holds);
  return mine.ids.map((id) => preRow(id, mine.refs[id], q[id], { holding: hold[id], plans: mine.plans[id], alert: mine.alerts[id] }));
}
