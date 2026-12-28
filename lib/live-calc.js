// 盤中的計算（純函式，可在 Node 測試）：多久問一次、抽樣算市場與同業、為什麼動、過去結果、大盤急跌、開盤前。
import { reason } from './decompose.js';
import { OPEN_MIN, liveRow, twClock } from './intraday.js';
import { fmtP, sPct } from './format.js';

// ---------- 多久問一次 ----------
// 從 20 秒開始。交易所偶爾會擋一次，第一次只停 30 秒；十分鐘內又被擋，就慢一倍。
// 連續 5 次順利再慢慢加快，但當天不再快過被擋的那個速度。網路斷線不算被擋，免得連上之後還要等很久。
export const FAST = 20e3;
export const SLOW = 180e3;
const AGAIN = 10 * 60e3;
export function nextPace(p, ok, now, date) {
  const c = p?.date === date ? p : { date, every: FAST, floor: FAST, ok: 0, until: 0, hits: 0, last: 0 };
  if (ok) return c.ok >= 4 && c.every > c.floor ? { ...c, every: Math.max(c.floor, Math.round(c.every / 1.5)), ok: 0 } : { ...c, ok: c.ok + 1 };
  const hit = { ...c, ok: 0, hits: c.hits + 1, last: now };
  if (!c.last || now - c.last > AGAIN) return { ...hit, until: now + Math.max(30e3, c.every) };
  const every = Math.min(SLOW, c.every * 2);
  return { ...hit, every, floor: Math.min(60e3, Math.max(c.floor, c.every * 1.5)), until: now + every };
}
export const paceText = (ms) => (ms >= 120e3 ? `每 ${Math.round(ms / 60e3)} 分鐘` : `每 ${Math.round(ms / 1e3)} 秒`);

// ---------- 市場與同業：抽樣 ----------
// 收盤後的「今天為什麼漲跌」用全部股票的平均。盤中不能每檔都問，所以用前一天的資料先挑好：
// 每個細分類依成交值排好，平均分段抽八分之一，用該類檔數當權重；再加上每檔自己的同業（成交值最大的 15 檔）。
// 用 2025-12 到 2026-12 的 249 天試過：和全部股票的平均差 0.17 個百分點（中位數），「為什麼漲跌」和收盤後的答案 89% 一樣。
const isStock = (id) => /^[1-9]\d{3}$/.test(id);
const spread = (a, k) => (a.length <= k ? a : Array.from({ length: k }, (_, j) => a[Math.floor(((j + 0.5) * a.length) / k)]));
export function makeBasket(prices, fine, mine = [], typeOf = () => '', { part = 8, peers = 15, cap = 320 } = {}) {
  const val = (id) => prices[id][0] * prices[id][1] * 1000;
  const by = {};
  for (const id of Object.keys(prices || {})) if (isStock(id) && val(id) >= 1e7) (by[fine[id] || '其他'] ||= []).push(id);
  for (const c in by) by[c].sort((a, b) => val(b) - val(a));
  const w = {};
  for (const c in by) { const s = spread(by[c], Math.max(1, Math.round(by[c].length / part))); for (const id of s) w[id] = Math.round((by[c].length / s.length) * 100) / 100; }
  if (Object.keys(w).length < 40) return null; // 前一天的資料不完整
  for (let n = peers; ; n--) {
    const pe = {}, cat = {};
    for (const id of mine) {
      const l = (by[fine[id]] || []).filter((x) => x !== id).slice(0, n);
      if (fine[id] && l.length >= 4) { pe[id] = l; cat[id] = fine[id]; }
    }
    const all = [...new Set([...Object.keys(w), ...Object.values(pe).flat()])];
    if (all.length <= cap || n <= 6) return { list: all.map((id) => ({ id, type: typeOf(id) || '' })), w, peers: pe, cat };
  }
}
// 抽樣的報價 → 市場平均、每檔的同業平均（%）。idx 是同一時間加權指數的漲跌
export function baseOf(basket, quotes, at, idx = null) {
  const chg = (id) => { const q = quotes[id]; return q?.price && q.prev ? (q.price / q.prev - 1) * 100 : null; };
  let s = 0, w = 0, W = 0;
  for (const [id, x] of Object.entries(basket.w)) { W += x; const r = chg(id); if (r != null) { s += r * x; w += x; } }
  if (!W || w / W < 0.6) return null;
  const peer = {};
  for (const [id, l] of Object.entries(basket.peers)) { const v = l.map(chg).filter((x) => x != null); if (v.length >= 4) peer[id] = v.reduce((a, x) => a + x, 0) / v.length; }
  return { at, idx, mkt: s / w, peer };
}
// 這檔現在的漲跌 = 市場 ＋ 同業 ＋ 自己。抽樣是幾分鐘前的，中間大盤動了多少就跟著補多少
export function whyLive(r, base, id, idxNow = null) {
  if (r == null || !base) return null;
  const d = base.idx != null && idxNow != null ? idxNow - base.idx : 0;
  const mkt = base.mkt + d, avg = base.peer[id] == null ? null : base.peer[id] + d;
  const o = { r, mkt, peer: avg == null ? null : avg - mkt, own: r - (avg ?? mkt) };
  return { ...o, why: reason(o) };
}
const s1 = (v) => (Math.abs(v) < 0.05 ? '0.0' : (v > 0 ? '+' : '−') + Math.abs(v).toFixed(1));
export const whyParts = (w) => (w ? [`市場 ${s1(w.mkt)}`, w.peer == null ? '' : `同業 ${s1(w.peer)}`, `自己 ${s1(w.own)}`].filter(Boolean) : []);
export const whyText = (w) => (!w || w.why.k === 'flat' ? '' : w.why.t);

// ---------- 過去碰到同樣情況，收盤怎麼了 ----------
// 用插件自己的支撐壓力（indicators.js 的 levels）算：成交最大的 119 檔，2024 到 2026 年 72,013 個股票日，小時線加官方收盤價。
// 三年分開看差不多；冷門股不一定適用。大盤是同一段期間的 724 天。數字與做法寫在 DEVLOG 5.1.0。
export const PAST = {
  sup: '過去盤中跌破支撐的，45% 收盤站回；沒站回的平均再低 1.6%',
  supGap: '過去一開盤就跌破支撐的，34% 收盤站回；沒站回的平均再低 3.6%',
  suptest: '過去拉回到支撐附近的，73% 收盤守住',
  res: '過去盤中站上壓力的，47% 收盤還在上面',
  resGap: '過去一開盤就站上壓力的，60% 收盤還在上面',
  limitUp: '過去碰到漲停的，77% 收在漲停',
  limitDown: '過去碰到跌停的，61% 收在跌停',
  up5: '過去漲到 5% 的，53% 收盤還有 5% 以上，8% 漲幅全部吐回',
  dn5: '過去跌到 5% 的，57% 收盤還跌 5% 以上，6% 回到平盤',
  stop: '過去跌破支撐後等到收盤的，45% 站回，沒站回的平均再低 1.6%',
  idx2: '過去大盤盤中跌到 2% 的 89 天，58% 收盤更低，回到平盤的只有 2%',
  idx3: '過去大盤盤中跌到 3% 的 44 天，70% 收盤更低，回到平盤的有 5%',
  idx4: '過去大盤盤中跌到 4% 的 26 天，69% 收盤更低，沒有一天回到平盤',
  idxfast: '過去大盤一小時跌 1% 以上有 37 次，之後到收盤續跌和反彈約各半',
};
const past = (key) => PAST[key.startsWith('idxfast') ? 'idxfast' : /^(up|dn|idx)\d$/.test(key) ? key : key.replace(/\d+$/, '')] || '';
export function pastText(ev) {
  const k = ev?.key || '';
  if (/^p?stop/.test(k)) return PAST.stop;
  if (k === 'sup') return ev.gap ? PAST.supGap : PAST.sup;
  if (k === 'res' || k === 'resLow') return ev.gap ? PAST.resGap : PAST.res;
  return past(k);
}

// ---------- 大盤急跌 ----------
// 跌到 2%、3%、4% 各提醒一次；30 分鐘內從高點跌 1% 以上，一個鐘頭最多提醒一次。
// 開盤前五分鐘很多股票還沒成交，指數會從昨收慢慢跳到真正的位置，不算急跌
export function idxEvents(q, pts = [], now = Date.now()) {
  if (!q?.price || !q.prev) return [];
  const chg = (q.price / q.prev - 1) * 100, out = [];
  const lv = [4, 3, 2].find((x) => chg <= -x);
  if (lv) out.push({ key: 'idx' + lv, pri: lv >= 3 ? 1 : 2, d: -1, t: `大盤跌 ${Math.abs(chg).toFixed(1)}%` });
  const c = twClock(now), w = pts.filter((p) => p[0] >= now - 30 * 60e3 && twClock(p[0]).min >= OPEN_MIN + 5);
  let hi = null;
  for (const p of w) if (!hi || (p[3] ?? p[1]) > hi[1]) hi = [p[0], p[3] ?? p[1]];
  if (hi && c.min >= OPEN_MIN + 5) {
    const f = (q.price / hi[1] - 1) * 100, m = Math.max(1, Math.round((now - hi[0]) / 60e3));
    if (f <= -1) out.push({ key: 'idxfast' + Math.floor(c.min / 60), pri: 2, d: -1, t: `大盤 ${m} 分鐘內跌 ${Math.abs(f).toFixed(1)}%` });
  }
  return out;
}

// ---------- 開盤前 ----------
export const PRE_MIN = 8 * 60 + 30;
// 8:30 到 9:00 的試撮：把試撮價當現價，看會不會碰到停損、計畫價、提醒價、支撐壓力
export function preRow(id, ref, q, ctx = {}) {
  const p = q?.trial ?? (q?.bid && q?.ask ? (q.bid + q.ask) / 2 : null);
  if (!p || (q.up && p > q.up) || (q.down && p < q.down)) return { id, name: ref?.name || q?.name || id, wait: true, events: [] };
  const r = liveRow(id, ref, { ...q, price: p, open: null, high: null, low: null, vol: 0 }, 0, ctx);
  // 試撮不是成交：只說在哪個價位的上面還是下面，不說「碰到」「跌破」，更不說可以進場
  const say = { stop: (t) => t.replace('跌破持股停損', '低於持股停損'), sup: (t) => t.replace('跌破支撐', '低於支撐'), resLow: (t) => t.replace(/^站上壓力 (\S+)，.*/, '高於壓力 $1'), above: (t) => t.replace('突破', '高於'), below: (t) => t.replace('跌破', '低於'),
    pentry: (t) => t.replace(/^拉回到(計畫買價 \S+)，.*/, '在$1 以下').replace(/^碰到(計畫觸發價 \S+)，.*/, '在$1 以上'), pstop: (t) => t.replace(/^碰到(計畫停損 \S+)/, '在$1 以下'), ptarget: (t) => t.replace(/^到(計畫目標 \S+)/, '在$1 以上'), up5: () => '', dn5: () => '' };
  const events = r.events.filter((e) => !/^(suptest|stay)/.test(e.key)).map((e) => { const f = say[e.key.replace(/\d$/, '')] || say[e.key]; return { ...e, t: f ? f(e.t) : e.t }; }).filter((e) => e.t);
  return { ...r, trialVol: q.trialVol || 0, events, pre: true };
}
// 開盤前通知：一天一則。有碰到價位的、或試撮漲跌 3% 以上的持股才列；台指期漲跌 1.5% 以上也算
export function preNotice(rows, fut, { all = true, max = 4 } = {}) {
  const hit = rows.filter((r) => !r.wait && (r.events.some((e) => /^(stop|pstop|ptarget|pentry|above|below)/.test(e.key) || (all && e.pri <= 4)) || (r.holding && Math.abs(r.chgPct ?? 0) >= 3)));
  const big = fut?.pct != null && Math.abs(fut.pct) >= 1.5;
  if (!hit.length && !big) return null;
  hit.sort((a, b) => (a.events[0]?.pri ?? 9) - (b.events[0]?.pri ?? 9) || Math.abs(b.chgPct ?? 0) - Math.abs(a.chgPct ?? 0));
  const line = (r) => `${r.name} 試撮 ${fmtP(r.price)}（${sPct(r.chgPct, 1)}）${r.events[0] ? '，' + r.events[0].t : ''}`;
  const lines = hit.slice(0, max).map(line);
  if (hit.length > max) lines.push(`另外還有 ${hit.length - max} 檔`);
  return { title: fut?.pct != null ? `開盤前：台指期 ${sPct(fut.pct, 1)}` : '開盤前', message: [...lines, '試撮會變，以 9 點開盤為準'].join('\n') };
}

// ---------- 交易所慢了多少 ----------
// 報價是幾點的：取所有報價裡最新的那個時間（指數每幾秒就更新一次）。date：2026-12-28；沒有當天的就回 null
export function quoteAt(q, date) {
  const d = date.replaceAll('-', '');
  let max = 0;
  for (const x of Object.values(q || {})) if (x?.date === d && /^\d\d:\d\d:\d\d$/.test(x.time || '')) max = Math.max(max, Date.parse(`${date}T${x.time}+08:00`) || 0);
  return max || null;
}
// 慢幾秒。只算盤中：開盤第一分鐘和收盤前的集合競價不算。2026-12-28 實測，開盤前慢 4 到 9 秒，9:05 慢 78 秒，9:19 慢 93 秒
export function lagSec(snap) {
  if (!snap?.qt || !snap.date) return 0;
  const at = (hm) => Date.parse(`${snap.date}T${hm}:00+08:00`);
  return snap.at < at('09:01') || snap.at > at('13:25') ? 0 : Math.round((snap.at - snap.qt) / 1000);
}
// 慢 45 秒以上才說
export function lagText(snap) {
  const s = lagSec(snap);
  return s < 45 ? '' : `價格是 ${new Date(snap.qt + 8 * 3600e3).toISOString().slice(11, 19)} 的（證交所慢 ${s < 100 ? `${s} 秒` : `${Math.round(s / 60)} 分鐘`}）`;
}

// ---------- 台指期 ----------
const n0 = (s) => { const x = parseFloat(String(s ?? '').replace(/,/g, '')); return Number.isFinite(x) && x > 0 ? x : null; };
// 證交所基本市況報導的台指期（日盤，近月）
export function parseFutSide(j) {
  const r = (j?.msgArray || []).find((x) => /^TX/.test(x.c || ''));
  const price = n0(r?.z), prev = n0(r?.y);
  return price && prev ? { price, prev, pct: (price / prev - 1) * 100, date: String(r.d || '').replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3'), time: String(r.t || '').slice(0, 5), night: false } : null;
}
// 期交所行情：近月（成交量最大的那個月份）。night：夜盤 15:00 到隔天 05:00，和當天日盤結算價比
export function parseTaifex(j, night = true) {
  const l = (j?.RtData?.QuoteList || []).filter((x) => /^TXF[A-Z]\d-[FM]$/.test(x.SymbolID || '') && n0(x.CLastPrice) && n0(x.CRefPrice));
  const r = l.sort((a, b) => (n0(b.CTotalVolume) || 0) - (n0(a.CTotalVolume) || 0))[0];
  if (!r) return null;
  const price = n0(r.CLastPrice), prev = n0(r.CRefPrice), t = String(r.CTime || '').padStart(6, '0');
  return { price, prev, pct: (price / prev - 1) * 100, date: String(r.CDate || '').replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3'), time: `${t.slice(0, 2)}:${t.slice(2, 4)}`, night };
}
// 夜盤只說得中開盤：2025-07 到 2026-12，363 天
export const nightText = (pct) => (Math.abs(pct) >= 1 ? '過去夜盤漲跌 1% 以上的 133 天，98% 開盤方向相同，但開盤以後同方向的只有 45%' : '過去夜盤漲跌不到 1% 的，81% 開盤方向相同，開盤以後漲跌各半');

// ---------- 通知 ----------
// 一檔一則：發生什麼、是市場還是它自己、過去收盤怎麼了
export function liveNotice(row, evs, why, lag = '') {
  const w = why && Math.abs(why.r) >= 1.5 ? `${whyParts(why).join('、')}，${whyText(why)}` : '';
  const past = evs.map(pastText).find(Boolean) || '';
  return { title: `${row.name} ${fmtP(row.price)}　${sPct(row.chgPct, 1)}`, message: [evs.map((e) => e.t).join('、'), w, past, lag].filter(Boolean).join('\n') };
}
// 不急的先收著，十分鐘內的併成一則；急的（停損、計畫價、提醒價、大盤）馬上發。大盤急跌時才不會一次跳十幾則
export const HOLD_MS = 10 * 60e3;
const URGENT = /^(stop|pstop|ptarget|pentry|above|below|idx)/;
// pend：{ date, last, list: [{ id, evs }] }。回傳 { now: 馬上發的 [{ id, evs }], batch: 這次一起發的, pend }
export function splitNotices(fresh, pend, now, date, end = false) {
  const p = pend?.date === date ? { ...pend, list: pend.list.slice() } : { date, last: 0, list: [] };
  const by = {};
  for (const x of fresh) (by[x.id] ||= []).push(x.ev);
  const hot = [];
  for (const [id, evs] of Object.entries(by)) {
    if (evs.some((e) => URGENT.test(e.key))) hot.push({ id, evs });
    else {
      const old = p.list.find((x) => x.id === id), all = [...(old?.evs || []), ...evs], broke = all.some((e) => e.key === 'sup'), lim = all.some((e) => e.key.startsWith('limit'));
      // 同一檔後來更進一步的，前面那句就不用說了：守住支撐之後跌破、大跌之後跌停
      const keep = all.filter((e) => !(e.key === 'suptest' && broke) && !(/^(up5|dn5)$/.test(e.key) && lim));
      if (old) old.evs = keep; else p.list.push({ id, evs: keep });
    }
  }
  hot.sort((a, b) => Math.min(...a.evs.map((e) => e.pri)) - Math.min(...b.evs.map((e) => e.pri)));
  if (!p.list.length || !(end || now - p.last >= HOLD_MS)) return { now: hot, batch: [], pend: p };
  const batch = p.list.sort((a, b) => a.evs[0].pri - b.evs[0].pri);
  return { now: hot, batch, pend: { date, last: now, list: [] } };
}
export function batchNotice(items, rows, idx, base, lag = '') {
  const line = (x) => { const r = rows[x.id]; return `${r?.name || x.id} ${fmtP(r?.price)}（${sPct(r?.chgPct, 1)}）${x.evs.map((e) => (e.key === 'dn5' ? '跌超過 5%' : e.key === 'up5' ? '漲超過 5%' : e.t.replace(/（.*）/, ''))).join('、')}`; };
  const more = items.length > 5 ? [`另外還有 ${items.length - 5} 檔`] : [];
  const mkt = idx == null ? [] : [`大盤 ${sPct(idx, 1)}${base ? `，全部股票平均 ${sPct(base.mkt + (base.idx == null ? 0 : idx - base.idx), 1)}` : ''}`];
  return { title: `盤中提醒：${items.length} 檔`, message: [...items.slice(0, 5).map(line), ...more, ...mkt, ...(lag ? [lag] : [])].join('\n') };
}
