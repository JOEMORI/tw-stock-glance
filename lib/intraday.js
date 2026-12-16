import { fetchWithTimeout } from './net.js';
// 盤中：證交所「基本市況報導」的盤中行情（約 5 秒延遲，上市、上櫃都有，一次查多檔，不用帳號）。
// 盤中只有價格與成交量；法人、融資融券、分點要收盤後才公布，仍看盤後分析。
// 參考價位（昨收、支撐、壓力、20 日均量）來自盤後分析：盤中分析的最後一根 K 線就是昨天。

export const MIS = 'https://mis.twse.com.tw/stock/api/getStockInfo.jsp';
export const OPEN_MIN = 9 * 60;
export const CLOSE_MIN = 13 * 60 + 30;

// 台灣時間的日期與分鐘數
export function twClock(now = Date.now()) {
  const d = new Date(now + 8 * 3600e3);
  return { date: d.toISOString().slice(0, 10), min: d.getUTCHours() * 60 + d.getUTCMinutes(), dow: d.getUTCDay() };
}
// 是否為交易時段。pad：前後多留幾分鐘（盤前試撮、收盤後最後一筆）
export function inSession(now = Date.now(), closed = {}, pad = 0) {
  const c = twClock(now);
  if (c.dow === 0 || c.dow === 6 || closed[c.date]) return false;
  return c.min >= OPEN_MIN - pad && c.min <= CLOSE_MIN + pad;
}

// 下一次背景盤中檢查：交易時段內每 3 分鐘，其他時間排到下一個交易日 09:02
export function nextLiveTime(now = Date.now(), closed = {}, every = 3) {
  const c = twClock(now);
  if (inSession(now, closed) && c.min + every <= CLOSE_MIN + 1) return now + every * 60e3;
  const d = new Date(Date.UTC(...c.date.split('-').map((x, i) => Number(x) - (i === 1 ? 1 : 0)), 1, 2)); // 台灣 09:02 = UTC 01:02
  if (d.getTime() <= now) d.setUTCDate(d.getUTCDate() + 1);
  while ([0, 6].includes(d.getUTCDay()) || closed[d.toISOString().slice(0, 10)]) d.setUTCDate(d.getUTCDate() + 1);
  return d.getTime();
}

// 一次最多 40 檔（網址長度）
export function misURLs(list, now = Date.now()) {
  const out = [];
  for (let i = 0; i < list.length; i += 40) {
    // 不知道上市或上櫃時兩邊都問，查不到的那邊會回空白
    const ch = list.slice(i, i + 40).flatMap(({ id, type }) => (type === 'tpex' ? ['otc'] : type === 'twse' ? ['tse'] : ['tse', 'otc']).map((x) => `${x}_${id}.tw`)).join('|');
    out.push(`${MIS}?ex_ch=${encodeURIComponent(ch)}&json=1&delay=0&_=${now}`);
  }
  return out;
}

const num = (s) => { const x = parseFloat(String(s ?? '').split('_')[0]); return Number.isFinite(x) && x > 0 ? x : null; };
// { id: { name, price, open, high, low, prev, vol（張）, time, date, up, down, bid, ask } }
// 五檔：委買（b 價、g 張）、委賣（a 價、f 張），用 _ 隔開。回傳五檔合計張數
const lots = (s) => String(s || '').split('_').map((x) => parseInt(x, 10)).filter((x) => x >= 0);
function depthOf(r) {
  const bv = lots(r.g).slice(0, 5), av = lots(r.f).slice(0, 5);
  return bv.length || av.length ? { bidVol: bv.reduce((a, b) => a + b, 0), askVol: av.reduce((a, b) => a + b, 0) } : {};
}
// 委買委賣力道：五檔委買張數 ÷ 委賣張數。兩邊合計太少（20 張以下）不算，避免冷門股亂跳
export function depthRatio(q) {
  if (!q || q.bidVol == null || q.askVol == null || q.bidVol + q.askVol < 20) return null;
  return q.askVol ? q.bidVol / q.askVol : null;
}
export function depthText(r) {
  if (r == null) return '';
  if (r >= 1.5) return `委買較多（${r.toFixed(1)} 倍）`;
  if (r <= 1 / 1.5) return `委賣較多（${(1 / r).toFixed(1)} 倍）`;
  return '委買委賣差不多';
}

export function parseMis(j) {
  const out = {};
  for (const r of j?.msgArray || []) {
    const id = r.c;
    if (!id) continue;
    const bid = num(r.b), ask = num(r.a);
    // 最新成交價：trade.z（最後一筆成交），其次 z，都沒有時用買賣價中間（尚未成交則空白）
    const price = num(r.trade?.z) ?? num(r.z) ?? (bid && ask ? (bid + ask) / 2 : null);
    out[id] = {
      name: String(r.n || id).trim(), price, open: num(r.o), high: num(r.h), low: num(r.l), prev: num(r.y),
      vol: Number(r.v) || 0, time: r.t || r['%'] || '', date: r.d || '', up: num(r.u), down: num(r.w), bid, ask,
      ...depthOf(r),
    };
  }
  return out;
}

// 證交所偶爾會擋一下（回錯誤碼或「因為安全性考量」的網頁），隔幾秒再問一次通常就好
async function misOnce(u, wait) {
  for (let i = 0; i < 2; i++) {
    if (i) await new Promise((ok) => setTimeout(ok, wait));
    try {
      const r = await fetchWithTimeout(u, { cache: 'no-store' }, 8_000);
      if (r.ok) { const t = await r.text(); if (t.trim().startsWith('{')) return parseMis(JSON.parse(t)); }
    } catch (e) { /* 再試一次 */ }
  }
  return null;
}
export async function fetchQuotes(list, now = Date.now(), { wait = 3000, gap = 0 } = {}) {
  const out = {};
  let ok = 0, bad = 0;
  for (const [k, u] of misURLs(list, now).entries()) {
    if (k && gap) await new Promise((r) => setTimeout(r, gap));
    const q = await misOnce(u, wait);
    if (q) { ok++; Object.assign(out, q); } else bad++;
  }
  if (!ok && bad) throw new Error('盤中行情暫時連不上（證交所沒有回應，稍後會再試）');
  // 上市、上櫃記錯（例如轉市場）時查不到：換另一邊再問一次
  const miss = list.filter((x) => (x.type === 'twse' || x.type === 'tpex') && !out[x.id]).map((x) => ({ id: x.id, type: x.type === 'twse' ? 'tpex' : 'twse' }));
  if (miss.length && ok) for (const u of misURLs(miss, now)) Object.assign(out, (await misOnce(u, wait)) || {});
  return out;
}

// 台股一天的成交量分布（累計比例，依交易時段的分鐘數）：開盤半小時量大、收盤前 5 分鐘集合競價再一波。
// 用來把「到目前為止的量」換算成全天預估量；只是概估，開盤 15 分鐘內不估。
const VOL_CURVE = [[0, 0], [15, 0.14], [30, 0.22], [60, 0.34], [120, 0.52], [180, 0.67], [240, 0.82], [265, 0.92], [270, 1]];
export function volFraction(min) {
  const m = Math.max(0, Math.min(270, min - OPEN_MIN));
  for (let i = 1; i < VOL_CURVE.length; i++) {
    const [m1, f1] = VOL_CURVE[i];
    const [m0, f0] = VOL_CURVE[i - 1];
    if (m <= m1) return f0 + ((f1 - f0) * (m - m0)) / (m1 - m0);
  }
  return 1;
}
export function estVolume(vol, min) {
  if (min - OPEN_MIN < 15) return null;
  return vol / volFraction(min);
}

// 盤後分析 → 盤中參考（每檔幾個數字，存起來給背景用）
export function refOf(a, name = '') {
  if (!a || a.empty) return null;
  const d = a.daily || [];
  const v20 = d.slice(-20).map((c) => c.volume).filter((x) => x > 0);
  return {
    name, prev: a.last.close, date: a.last.time,
    sup: a.levels?.sup?.price ?? null, res: a.levels?.res?.price ?? null,
    avgVol: v20.length ? v20.reduce((s, x) => s + x, 0) / v20.length : null,
  };
}

const fx = (p) => (p >= 1000 ? p.toFixed(0) : p >= 100 ? p.toFixed(1) : p.toFixed(2));
// 一檔的盤中狀態與觸發事件。ctx：{ holding: { stop }, plans: [{ entry, stop, target, entered }], alert: { above, below } }
// 每個事件有 key（同一天同一個 key 只通知一次）、pri（1 最急）、d（+1 偏多 / −1 偏空）
export function liveRow(id, ref, q, min, ctx = {}) {
  const name = ref?.name && ref.name !== id ? ref.name : q?.name || id;
  if (!q || !q.price) return { id, name, wait: true, events: [] };
  const prev = q.prev || ref?.prev;
  // 盤後分析的昨收和交易所的昨收差太多（分析是舊的，或今天除權息），支撐壓力就不準，不拿來判斷
  if (ref && q.prev && ref.prev && Math.abs(q.prev / ref.prev - 1) > 0.03) ref = { ...ref, sup: null, res: null, stale: true };
  const p = q.price;
  const chgPct = prev ? (p / prev - 1) * 100 : null;
  const est = estVolume(q.vol, min);
  const volRatio = est && ref?.avgVol ? est / ref.avgVol : null;
  const ev = [];
  const add = (key, pri, d, t) => ev.push({ key, pri, d, t });
  const h = ctx.holding;
  if (h?.stop > 0 && p <= h.stop) add('stop', 1, -1, `跌破持股停損 ${fx(h.stop)}`);
  // 計畫：還沒進場的看觸發價（突破型，碰到才買）；已進場的看停損、目標
  for (const [i, pl] of (ctx.plans || []).entries()) {
    if (pl.entered) {
      if (pl.stop > 0 && p <= pl.stop) add('pstop' + i, 1, -1, `碰到計畫停損 ${fx(pl.stop)}`);
      else if (pl.target > 0 && p >= pl.target) add('ptarget' + i, 2, 1, `到計畫目標 ${fx(pl.target)}`);
    } else if (pl.entry > 0 && (pl.entryMode === 'limit' ? p <= pl.entry : p >= pl.entry)) add('pentry' + i, 2, 1, pl.entryMode === 'limit' ? `拉回到計畫買價 ${fx(pl.entry)}，可以照計畫進場` : `碰到計畫觸發價 ${fx(pl.entry)}，可以照計畫進場`);
  }
  const al = ctx.alert;
  if (al?.below > 0 && p < al.below) add('below', 2, -1, `跌破提醒價 ${fx(al.below)}`);
  if (al?.above > 0 && p > al.above) add('above', 2, 1, `突破提醒價 ${fx(al.above)}`);
  if (q.up && p >= q.up) add('limitUp', 2, 1, '漲停');
  else if (q.down && p <= q.down) add('limitDown', 2, -1, '跌停');
  if (ref?.sup && p < ref.sup && prev >= ref.sup) add('sup', 3, -1, `跌破支撐 ${fx(ref.sup)}`);
  // 回測支撐：昨收在支撐上方 1% 以外，今天拉回到支撐上方 1% 以內還守住；盤中曾跌破又站回也算
  else if (ref?.sup && p >= ref.sup && p <= ref.sup * 1.01 && prev > ref.sup * 1.01) {
    add('suptest', 3, 1, q.low && q.low < ref.sup ? `跌破支撐 ${fx(ref.sup)} 後站回` : `回測支撐 ${fx(ref.sup)}，目前守住（跌破就算失守）`);
  }
  if (ref?.res && p > ref.res && prev <= ref.res) {
    if (volRatio >= 1.3) add('res', 3, 1, `帶量突破壓力 ${fx(ref.res)}（預估量 ${volRatio.toFixed(1)} 倍）`);
    else add('resLow', 4, 1, `站上壓力 ${fx(ref.res)}，量還不夠`);
  }
  if (chgPct != null && Math.abs(chgPct) >= 5 && !ev.some((e) => e.key.startsWith('limit'))) add(chgPct > 0 ? 'up5' : 'dn5', 3, Math.sign(chgPct), `${chgPct > 0 ? '大漲' : '大跌'} ${Math.abs(chgPct).toFixed(1)}%`);
  ev.sort((x, y) => x.pri - y.pri);
  // 位置：離支撐、壓力多遠
  let pos = '';
  if (ref?.sup && p < ref.sup) pos = `支撐 ${fx(ref.sup)} 下方`;
  else if (ref?.res && p > ref.res) pos = `壓力 ${fx(ref.res)} 上方`;
  else {
    const ds = ref?.sup ? (p / ref.sup - 1) * 100 : null, dr = ref?.res ? (ref.res / p - 1) * 100 : null;
    pos = [ds != null ? `離支撐 ${ds.toFixed(1)}%` : '', dr != null ? `離壓力 ${dr.toFixed(1)}%` : ''].filter(Boolean).join('，');
  }
  if (ref?.stale && !pos) pos = '盤後分析尚未更新';
  return { id, name, sup: ref?.sup ?? null, res: ref?.res ?? null, price: p, prev, chg: prev ? p - prev : null, chgPct, high: q.high, low: q.low, vol: q.vol, est, volRatio, time: q.time, pos, events: ev, holding: !!h, depth: depthRatio(q) };
}

// 背景通知：同一天、同一檔、同一個 key 只通知一次。回傳 { fresh: [{ id, name, ev }], seen }
export function freshEvents(rows, seen = {}, date) {
  const s = seen.date === date ? { ...seen, keys: { ...seen.keys } } : { date, keys: {} };
  const fresh = [];
  for (const r of rows) for (const e of r.events || []) {
    if (e.pri > 3) continue; // 「量還不夠」只顯示不通知
    const k = `${r.id}:${e.key}`;
    if (s.keys[k]) continue;
    s.keys[k] = 1;
    fresh.push({ id: r.id, name: r.name, ev: e });
  }
  return { fresh, seen: s };
}

// 隔日計畫 → 盤中要看的價位。plans：tracking.getPlans()；track：storage 的 trackState；today：台灣日期
export function planCtx(plans = [], track = {}, today) {
  const out = {};
  for (const p of plans) {
    if (!p?.id || !(p.date < today)) continue; // 今天才擬的計畫是給明天用的
    const st = track[p.pid]?.state || 'waiting';
    if (!['waiting', 'open'].includes(st)) continue;
    const entered = st === 'open' || p.entryMode === 'open';
    (out[p.id] ||= []).push(entered ? { entered, stop: p.stop, target: p.target } : { entered, entry: p.entry, entryMode: p.entryMode, stop: p.stop, target: p.target });
  }
  return out;
}

// 盤中總表＋要通知的事件，dashboard 與背景共用。refs：{ id: refOf() + type }；quotes：fetchQuotes()
export function liveBoard(ids, refs, quotes, { now = Date.now(), holdings = [], plans = {}, alerts = {} } = {}) {
  const { min } = twClock(now);
  const hold = Object.fromEntries(holdings.map((h) => [h.id, h]));
  return ids.map((id) => liveRow(id, refs[id], quotes[id], min, { holding: hold[id], plans: plans[id], alert: alerts[id] }));
}

// ---------- 當天走勢曲線 ----------
// Yahoo 5 分鐘線（延遲約 20 分鐘，只有今天）→ { pts: [[毫秒, 價]], prev: 昨收 }；櫃買指數 Yahoo 沒有
export function parseYahooIntraday(json) {
  const r = json?.chart?.result?.[0];
  if (!r) return { pts: [], prev: null };
  const ts = r.timestamp || [], c = r.indicators?.quote?.[0]?.close || [];
  const pts = [];
  for (let i = 0; i < ts.length; i++) if (c[i] > 0) pts.push([ts[i] * 1000, Math.round(c[i] * 1e4) / 1e4]);
  return { pts, prev: r.meta?.chartPreviousClose ?? r.meta?.previousClose ?? null };
}
let yAt = 0;
export async function yahooIntraday(symbol) {
  const wait = yAt + 250 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  yAt = Date.now();
  const r = await fetchWithTimeout(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1d&interval=5m`, { cache: 'no-store', credentials: 'omit' }, 10_000);
  if (!r.ok) throw new Error('Yahoo ' + r.status);
  return parseYahooIntraday(await r.json());
}

// 盤中策略研究使用完整 5 分鐘 OHLCV。這仍是 Yahoo 延遲資料，不是逐筆成交資料。
export function parseYahooIntradayBars(json) {
  const r = json?.chart?.result?.[0];
  if (!r) return { bars: [], prev: null, source: 'Yahoo Finance' };
  const ts = r.timestamp || [], q = r.indicators?.quote?.[0] || {};
  const bars = [];
  for (let i = 0; i < ts.length; i++) {
    const close = Number(q.close?.[i]);
    if (!(close > 0)) continue;
    const open = Number(q.open?.[i]) > 0 ? Number(q.open[i]) : close;
    const high = Math.max(Number(q.high?.[i]) || close, open, close);
    const low = Math.min(Number(q.low?.[i]) || close, open, close);
    const time = new Date(ts[i] * 1000).toISOString();
    const tw = new Date(ts[i] * 1000 + 8 * 3600e3).toISOString();
    bars.push({ time, slot: tw.slice(11, 16), open, high, low, close, volume: Number(q.volume?.[i]) || 0 });
  }
  return { bars, prev: r.meta?.chartPreviousClose ?? r.meta?.previousClose ?? null, source: 'Yahoo Finance', interval: '5m', delayMinutes: 20 };
}
// 一次抓最近約 60 個交易日的 5 分鐘線，依日期分開。完整的一天有 50 根左右、收在 13:20 以後；
// 今天還沒收完或中間缺很多的日子不能當歷史比較，否則量比會虛增
export const isFullSession = (bars) => bars.length >= 45 && bars.at(-1).slot >= '13:20' && bars[0].slot <= '09:10';
export function splitSessions(bars) {
  const by = new Map();
  for (const b of bars || []) { const d = b.time.slice(0, 10); if (!by.has(d)) by.set(d, []); by.get(d).push(b); } // 台股時段的 UTC 日期和台灣日期相同
  const days = [...by].sort((x, y) => (x[0] < y[0] ? -1 : 1)).map(([date, list]) => ({ date, bars: list }));
  const last = days.at(-1) || null;
  return { current: last, prevClose: days.at(-2)?.bars.at(-1).close ?? null, history: days.slice(0, -1).filter((d) => isFullSession(d.bars)), dropped: days.slice(0, -1).filter((d) => !isFullSession(d.bars)).length };
}
export async function yahooIntradayHistory(symbol) {
  const wait = yAt + 250 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  yAt = Date.now();
  const r = await fetchWithTimeout(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=60d&interval=5m`, { cache: 'no-store', credentials: 'omit' }, 15_000);
  if (!r.ok) throw new Error('Yahoo 盤中資料暫時連不上（' + r.status + '）');
  return splitSessions(parseYahooIntradayBars(await r.json()).bars);
}

// 證交所基本市況報導畫指數走勢用的每分鐘資料：櫃買指數 Yahoo 沒有，用這個補開盤後的曲線
// 每分鐘的 s 是那一分鐘的成交金額（百萬元），staticObj.tz 是到目前的成交金額（元）
export function parseMisOhlc(j) {
  const arr = j?.ohlcArray || [];
  const tz = Number(j?.staticObj?.tz) || arr.reduce((a, r) => a + (Number(r.s) || 0), 0) * 1e6;
  return { pts: arr.map((r) => [Number(r.t), parseFloat(r.c)]).filter((p) => p[0] > 0 && p[1] > 0), prev: null, amt: tz || null };
}

// 大盤量能：目前成交金額依盤中量能分布推估全天，跟近 5 日平均比。開盤 15 分鐘內不估
export function turnoverEst(amt, min, ref) {
  const f = volFraction(min);
  if (!amt || !f || min - OPEN_MIN < 15) return null;
  const est = f >= 1 ? amt : amt / f;
  const avg = ref?.avg5 || null;
  return { amt, est, avg, ratio: avg ? est / avg : null };
}
export function turnoverText(t) {
  if (!t) return '';
  const yi = (v) => `${Math.round(v / 1e8).toLocaleString('en-US')} 億`;
  const base = `成交 ${yi(t.amt)}，預估全天 ${yi(t.est)}`;
  if (!t.ratio) return base;
  const d = (t.ratio - 1) * 100;
  return `${base}，${Math.abs(d) < 10 ? '跟近 5 日平均差不多' : d > 0 ? `比近 5 日平均多 ${d.toFixed(0)}%（放量）` : `比近 5 日平均少 ${(-d).toFixed(0)}%（量縮）`}`;
}
// 證交所每日市場成交資訊（FMTQIK）：[{ date, amt }]
export function parseFmtqik(j) {
  if (!/^ok$/i.test(j?.stat || '')) return [];
  const f = j.fields || [];
  const iD = Math.max(0, f.indexOf('日期')), iA = f.indexOf('成交金額') >= 0 ? f.indexOf('成交金額') : 2;
  return (j.data || []).map((r) => {
    const m = String(r[iD]).match(/(\d+)\/(\d+)\/(\d+)/);
    return m ? { date: `${Number(m[1]) + 1911}-${m[2]}-${m[3]}`, amt: Number(String(r[iA]).replace(/,/g, '')) } : null;
  }).filter((x) => x && x.amt > 0);
}
export function turnoverRef(rows, today) {
  const past = rows.filter((r) => r.date < today).slice(-5);
  return past.length ? { avg5: past.reduce((a, r) => a + r.amt, 0) / past.length, last: past.at(-1), n: past.length } : null;
}

// 盤中族群：題材成分股今天平均漲跌、上漲家數、領漲股。mine = 有自選股在裡面
export function themeBoard(quotes, themes, watch = []) {
  const ws = new Set(watch);
  const out = [];
  for (const t of themes) {
    const rows = [];
    for (const id of t.ids) {
      const q = quotes[id];
      if (!q?.price || !q.prev) continue;
      rows.push({ id, name: q.name, chg: (q.price / q.prev - 1) * 100 });
    }
    if (rows.length < 3) continue;
    rows.sort((a, b) => b.chg - a.chg);
    out.push({ name: t.name, avg: rows.reduce((a, r) => a + r.chg, 0) / rows.length, up: rows.filter((r) => r.chg > 0).length, n: rows.length, rows, mine: t.ids.some((id) => ws.has(id)) });
  }
  return out.sort((a, b) => b.avg - a.avg);
}
export async function misIndexCurve(ex = 'OTC') {
  const r = await fetchWithTimeout(`https://mis.twse.com.tw/stock/data/mis_ohlc_${ex}.txt`, { cache: 'no-store' }, 8_000);
  const t = await r.text();
  if (!r.ok || !t.trim().startsWith('{')) throw new Error('證交所指數走勢 ' + r.status);
  return parseMisOhlc(JSON.parse(t));
}

// 自己記的每分鐘價（頁面開著時每分鐘、背景每 3 分鐘）：{ date, d: { id: [[毫秒, 價]] } }，換日清空
export function addTicks(store, quotes, now = Date.now()) {
  const { date } = twClock(now);
  const s = store?.date === date ? { date, d: { ...store.d } } : { date, d: {} };
  const minute = Math.floor(now / 60e3) * 60e3;
  for (const [id, q] of Object.entries(quotes || {})) {
    if (!q?.price || (q.date && q.date.replaceAll('-', '') !== date.replaceAll('-', ''))) continue;
    const arr = (s.d[id] || []).filter((p) => p[0] !== minute);
    arr.push([minute, q.price]);
    s.d[id] = arr.slice(-300);
  }
  return s;
}
// Yahoo 的點＋Yahoo 最後一點之後自己記的點
export function mergeCurve(yh = [], ticks = []) {
  const lastY = yh.length ? yh[yh.length - 1][0] : 0;
  return [...yh, ...ticks.filter((p) => p[0] > lastY + 60e3)].sort((a, b) => a[0] - b[0]);
}

// 曲線 SVG：橫軸固定 09:00～13:30（看得出走到哪），虛線是平盤，淡線是支撐、壓力（離得不遠才畫）
export function sparkSVG(pts, { prev = null, sup = null, res = null, w = 300, h = 64 } = {}) {
  if (!pts?.length) return '';
  const { date } = twClock(pts[0][0]);
  const [Y, M, D] = date.split('-').map(Number);
  const t0 = Date.UTC(Y, M - 1, D, 1, 0), t1 = Date.UTC(Y, M - 1, D, 5, 30);
  const vals = pts.map((p) => p[1]).concat(prev ? [prev] : []);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  const span = Math.max(hi - lo, hi * 0.004);
  const near = (v) => v && v > lo - span * 0.6 && v < hi + span * 0.6;
  if (near(sup)) lo = Math.min(lo, sup);
  if (near(res)) hi = Math.max(hi, res);
  const pad = (hi - lo || hi * 0.01) * 0.08;
  lo -= pad; hi += pad;
  const X = (t) => (((Math.min(Math.max(t, t0), t1) - t0) / (t1 - t0)) * w).toFixed(1);
  const Yv = (v) => (h - ((v - lo) / (hi - lo)) * h).toFixed(1);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p[0])},${Yv(p[1])}`).join('');
  const base = prev ?? pts[0][1];
  const area = `${line}L${X(pts.at(-1)[0])},${Yv(base)}L${X(pts[0][0])},${Yv(base)}Z`;
  const last = pts.at(-1)[1];
  const cls = last > base ? 'up' : last < base ? 'down' : 'flat';
  const hl = (v, c) => (near(v) ? `<line class="${c}" x1="0" x2="${w}" y1="${Yv(v)}" y2="${Yv(v)}" vector-effect="non-scaling-stroke"/>` : '');
  return `<svg class="spark ${cls}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">${hl(res, 'res')}${hl(sup, 'sup')}${prev ? `<line class="base" x1="0" x2="${w}" y1="${Yv(prev)}" y2="${Yv(prev)}" vector-effect="non-scaling-stroke"/>` : ''}<path class="area" d="${area}"/><path class="ln" d="${line}" vector-effect="non-scaling-stroke"/></svg>`;
}
