// 每天自動找大事：抓 Google 新聞標題，套用範本與觸發規則，記進 evLog。頁面和背景程式都可以用。
// 每個範本一天只查一次最近幾天的新聞；平常的報導量由插件附的起始資料加上之後每天的累積算出來。
import { fetchWithTimeout } from './net.js';
import { summary, verdict, measure, groupIds } from './event-track.js';
import { EVENTS, RULE, parseRss, matches, newsUrl, triggers, headlines, byDay, addDays } from './event-templates.js';

const KEEP = 45, TTL = 3 * 3600e3, GAP = 2000, NEED = RULE.look + 2;
const today = (now) => new Date(now + 8 * 3600e3).toISOString().slice(0, 10);
const gapDays = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let running = null;

export async function loadEventHistory() {
  try { return await (await fetch(chrome.runtime.getURL('data/event-history.json'))).json(); } catch (e) { return { templates: {} }; }
}
export async function getEventLog() { return (await chrome.storage.local.get('evLog')).evLog || {}; }

// 要查哪幾段：從上次查到的那天（那天還沒過完，要重查）到今天。中斷太久就一週一段補回來，最多補算平均用得到的天數
export function windows(to, d1) {
  let from = to ? addDays(to, -1) : null;
  if (!from || gapDays(from, d1) > NEED) from = addDays(d1, -NEED);
  const end = addDays(d1, 1), out = [], near = addDays(d1, -2);
  while (from < near) { const b = [addDays(from, 7), near].sort()[0]; out.push([from, b]); from = b; }
  out.push([from, end]); // 最近兩三天單獨查一次：熱門題材一次最多只回 100 則，和前面混在一起會少算
  return out;
}
export function scanEvents(opt = {}) { running ||= scan(opt).finally(() => { running = null; }); return running; }
async function scan({ force = false, onStep, now = Date.now(), fetchFn = (u) => fetchWithTimeout(u, { cache: 'no-store' }, 15_000), gap = GAP } = {}) {
  const { evScan = {}, evLog = {}, evDays = {} } = await chrome.storage.local.get(['evScan', 'evLog', 'evDays']);
  if (evScan.at && now - evScan.at < (force ? 10 * 60e3 : TTL)) return { log: evLog, at: evScan.at, failed: evScan.failed || 0 };
  const hist = await loadEventHistory(), d1 = today(now);
  // 沒有自己的紀錄，或中斷到比起始資料還舊，就用插件附的起始資料
  const state = (ev) => { const mine = evDays[ev.id]?.q === ev.q ? evDays[ev.id] : null, seed = hist.seed?.[ev.id]; return seed && (!mine || mine.to < hist.seedTo) ? { q: ev.q, to: hist.seedTo, days: { ...(mine?.days || {}), ...seed } } : mine || { q: ev.q, to: '', days: {} }; };
  const order = EVENTS.map((ev) => ({ ev, st: state(ev) })).sort((a, b) => (a.st.to < b.st.to ? -1 : a.st.to > b.st.to ? 1 : 0)); // 上次沒查到的先查
  let failed = 0, stopped = false, step = 0;
  for (const { ev, st } of order) {
    onStep?.(++step, order.length);
    if (stopped) { failed++; continue; }
    const items = [], wins = windows(st.to, d1);
    try {
      for (const [a, b] of wins) {
        const r = await fetchFn(newsUrl(ev.q, a, b));
        if (r.status === 429 || r.status === 503) { stopped = true; throw new Error('限速'); }
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const xml = await r.text();
        if (!/<rss[\s>]/.test(xml)) { stopped = true; throw new Error('回的不是新聞清單'); } // 被擋時有時是 200 的網頁，不能當成那幾天沒有新聞
        items.push(...parseRss(xml).filter((x) => x.date >= a && x.date < b && matches(ev, x.title)));
        if (gap) await sleep(gap);
      }
    } catch (e) { failed++; continue; } // 這個範本下次從同一天再查，不會漏
    const fresh = byDay(items), from = wins[0][0], days = {};
    for (const [d, v] of Object.entries(st.days)) if (d < from && d >= addDays(d1, -NEED - 5)) days[d] = d < addDays(d1, -3) && Array.isArray(v) ? v.length : v; // 舊的只留家數
    for (let d = from; d <= d1; d = addDays(d, 1)) if (fresh[d]) days[d] = fresh[d];
    evDays[ev.id] = { q: ev.q, to: d1, days };
    const mine = (evLog[ev.id] ||= structuredClone(hist.recent?.[ev.id] || []));
    const last = mine.map((x) => x.date).sort().at(-1) || null;
    for (const x of mine) if (x.date >= from && x.heads.some((h) => !h.link)) { const h = headlines(items, x.date); if (h.length) x.heads = h; } // 起始資料的標題沒有連結，換成剛抓到的
    for (const t of triggers(days, from, d1, last)) mine.push({ ...t, heads: headlines(items, t.date) });
    const l = mine.at(-1);
    if (l && l.date < d1 && l.date >= addDays(d1, -7)) { const x = headlines(items, d1, 2).filter((h) => h.date > l.date); if (x.length) l.latest = x; } // 事件還新，補上後續報導
    evLog[ev.id] = mine.filter((x) => x.date >= addDays(d1, -400));
    await chrome.storage.local.set({ evDays, evLog }); // 做完一個存一個，中途關掉也不會白查
  }
  await chrome.storage.local.set({ evScan: { at: stopped ? now - TTL + 30 * 60e3 : now, failed } });
  return { log: evLog, at: now, failed };
}
// 每種大事的成績：插件附的歷史，加上這台電腦記錄、已經滿 20 天的
export function record(ev, hist, log = {}) {
  const t = hist.templates[ev.id] || { how: '', events: [] }, near = (d) => t.events.some((e) => Math.abs(gapDays(e.date, d)) < 10);
  const events = [...t.events, ...(log[ev.id] || []).filter((x) => x.d20 && !near(x.date)).map((x) => ({ date: x.date, what: x.heads?.[0]?.title || '', now: x.now, d20: x.d20 }))].sort((a, b) => (a.date < b.date ? -1 : 1));
  const s = summary(events, 'd20');
  return { how: t.how, events, s, s0: summary(events, 'now'), verdict: verdict(s) };
}
// 滿 20 個交易日就把結果存起來（本機行情只留半年，不存以後就算不出來）。measureFn(ev, date) → measure() 的結果
export async function settle(log, measureFn) {
  let changed = false;
  for (const ev of EVENTS) for (const x of log[ev.id] || []) {
    if (x.d20) continue;
    const r = measureFn(ev, x.date);
    if (r?.d20) { const pick = (o) => o && { hurt: o.hurt, help: o.help, spread: o.spread }; x.now = pick(r.now); x.d20 = pick(r.d20); changed = true; }
  }
  if (changed) await chrome.storage.local.set({ evLog: log });
  return changed;
}
// 近 45 天的事件，新的在前。插件附的近期事件一起列，剛安裝時不會是空的
export function activeEvents(log, hist, now = Date.now()) {
  const from = addDays(today(now), -KEEP), out = [];
  for (const ev of EVENTS) for (const x of (log[ev.id] || hist.recent?.[ev.id] || []).filter((x) => x.date >= from)) out.push({ ev, rec: record(ev, hist, log), ...x });
  return out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.n - a.n));
}
// 一檔股票和近 45 天哪些大事有關（只看推論還有參考價值的範本）。start 之後的漲跌都減掉全市場平均
export function eventsFor(id, active, fine, market, cache = {}) {
  const out = [];
  for (const x of active) {
    if (x.rec.verdict === 'bad') continue;
    const side = ['hurt', 'help'].find((k) => groupIds(x.ev[k], fine).includes(id));
    if (!side) continue;
    const key = `${x.ev.id}|${x.date}|${market?.dates?.at(-1) || ''}`;
    const m = (cache[key] ??= (market?.dates?.length >= 25 && measure(market, x.date, groupIds(x.ev.hurt, fine), groupIds(x.ev.help, fine))) || false);
    const me = m && m.members[side].find((y) => y.id === id);
    out.push({ ...x, side, now: me && m.now ? { self: me.r - m.now.mkt, group: m.now[side], last: m.last } : null, since: me && m.soFar ? { self: me.since - m.soFar.mkt, group: m.soFar[side], days: m.soFar.days, start: m.start } : null });
  }
  return out;
}
