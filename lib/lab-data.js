// 選股台的資料：內建的七年月快照（data/lab.json.gz），接上這台電腦之後累積的月份，再加今天的快照與 0050。
// 只用插件已經下載的全市場行情、營收、財報與本益比；0050 向 Yahoo 財經一天查一次。
import { extend, knownAt, snapshot, rebalanceDays, oddsCell, oddsOf } from './lab.js';
import { latestMonth } from './condition.js';
import { readPrefix } from './backfill.js';
import { readArchive } from './archive.js';
import { ensureRevenue } from './exchange.js';
import { isFinancial } from './quality.js';
import { yahooChart } from './yahoo.js';
import { fillGaps } from './gaps.js';

async function readGz(url) {
  const buf = new Uint8Array(await (await fetch(url)).arrayBuffer());
  if (buf[0] !== 0x1f || buf[1] !== 0x8b) return JSON.parse(new TextDecoder().decode(buf));
  return JSON.parse(await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).text());
}
let base = null, odds = null;
export async function loadBase() { return (base ||= await readGz(chrome.runtime.getURL('data/lab.json.gz'))); }
export async function loadOdds() {
  if (odds) return odds;
  try { odds = await (await fetch(chrome.runtime.getURL('data/odds.json'))).json(); } catch (e) { return null; }
  return odds;
}

// 含息還原：除息日之前的收盤一起往下調，算出來的報酬才包含股息
export function totalReturn(rows, divs = []) {
  const cash = new Map(divs.map((d) => [d.date, d.cash])), out = [];
  let k = 1;
  for (let i = rows.length - 1; i >= 0; i--) {
    out.push([rows[i][0], Math.round(rows[i][4] * k * 1e4) / 1e4]);
    const c = cash.get(rows[i][0]), p = rows[i - 1]?.[4];
    if (c > 0 && p > c) k *= 1 - c / p;
  }
  return out.reverse();
}
// 0050 兩年含息日線 [[日期, 價], …]。want：希望至少到哪一天；沒有更新的資料時，一小時內不重查
export async function loadEtf(want = '') {
  const { etf50: c } = await chrome.storage.local.get('etf50');
  if (c?.rows?.length && c.v === 2 && ((c.rows.at(-1)[0] >= want && !c.holes) || Date.now() - c.at < 3600e3)) return c.rows;
  try {
    const y = await fillGaps(await yahooChart('0050.TW', { range: '2y' }), { kind: 'tw', id: '0050', type: 'twse', symbol: '0050.TW' }, { want }), rows = totalReturn(y.rows, y.divs);
    if (rows.length > 100) { await chrome.storage.local.set({ etf50: { v: 2, at: Date.now(), rows, holes: y.gaps.length } }); return rows; }
  } catch (e) { /* 用上次的 */ }
  return c?.rows || [];
}
// 兩個日期之間的報酬（%）。兩天都要有價格才算，不往前找替代的：大跌的日子差一天就差好幾個百分點
export function etfChange(rows, from, to) {
  const at = (d) => { let lo = 0, hi = (rows?.length || 0) - 1; while (lo <= hi) { const m = (lo + hi) >> 1; if (rows[m][0] === d) return rows[m][1]; if (rows[m][0] < d) lo = m + 1; else hi = m - 1; } return null; }, a = at(from), b = at(to);
  return a > 0 && b > 0 ? (b / a - 1) * 100 : null;
}

// 一檔股票近 n 個交易日的報酬（%），用全市場行情的每日漲跌連乘（除權息已由交易所調整）
export function stockChange(market, id, n) {
  const P = market?.prices || [], L = P.length;
  if (L <= n || !P[L - 1]?.[id] || !P[L - 1 - n]?.[id]) return null;
  let x = 1;
  for (let i = L - n; i < L; i++) { const r = P[i]?.[id]?.[2]; if (Number.isFinite(r)) x *= 1 + r; }
  return (x - 1) * 100;
}
// 今天全部股票的勝算：{ 代號: oddsOf 的結果 }
export async function todayOdds(market, info) {
  const [t, table] = await Promise.all([todaySnapshot(market, info), loadOdds()]), fin = finOf(info), out = {};
  t?.id.forEach((n, i) => { const id = String(n); out[id] = oddsOf(table, oddsCell({ rs: t.rs[i], y3: t.y3[i], y2: t.y2[i], vo: t.vo[i], fin: fin(id) })); });
  return out;
}

const finOf = (info) => (id) => isFinancial((info?.[id]?.industries || []).join('、'));
// 那一天（或之前十天內最近一天）的本益比、殖利率、股價淨值比
function perOn(days, date) {
  const min = new Date(Date.parse(date + 'T00:00:00Z') - 10 * 864e5).toISOString().slice(0, 10);
  for (let i = days.length - 1; i >= 0; i--) if (days[i].date <= date) { if (days[i].date < min) break; if (Object.keys(days[i].v || {}).length > 1000) return days[i].v; }
  return {};
}
// 今天的快照：用手上最新的營收與財報
export async function todaySnapshot(market, info) {
  await ensureRevenue().catch(() => {});
  const [rev, fq, days] = await Promise.all([readPrefix('rev:'), readPrefix('fq:'), readArchive()]), ym = latestMonth(rev), D = market.dates;
  const fq8 = Object.fromEntries(Object.keys(fq).filter((k) => Object.keys(fq[k]).length >= 1000).sort().slice(-8).map((k) => [k, fq[k]]));
  return snapshot(market, D.length - 1, { ym, rev, fq: fq8, per: perOn(days, D.at(-1)), isFin: finOf(info) });
}
// 內建的月份加上之後的月份。每個換股日的快照算好就存起來，之後行情被清掉也還在
export async function loadLab(market, info) {
  const b = await loadBase(), { labx = [] } = await chrome.storage.local.get('labx'), cut = b.months.at(-1).d;
  let months = b.months.slice();
  for (const m of labx) if (m.d === cut && m.g) months[months.length - 1] = m; else if (m.d > cut) months.push(m);
  if (!market?.dates?.length) return { months, etf: [] };
  const D = market.dates, etf = await loadEtf(D.at(-1)), todo = rebalanceDays(D).some((i) => i + 1 < D.length && D[i] > months.at(-1).d);
  if (todo && etf.length) {
    const [rev, fq, days] = await Promise.all([readPrefix('rev:'), readPrefix('fq:'), readArchive()]);
    const n = months.length;
    months = extend(months, market, etf, (i) => snapshot(market, i, { ...knownAt(D[i], rev, fq), per: perOn(days, D[i]), isFin: finOf(info) }));
    if (months.length > n) await chrome.storage.local.set({ labx: months.filter((m) => m.d >= cut) }).catch(() => {});
  }
  return { months, etf };
}
