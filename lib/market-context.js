// 市場環境條件式歷史對照與外資／價格背離。
// 這是歷史條件樣本，不是獨立訓練的預測模型；顯示樣本數，避免把小樣本包裝成精確機率。
import { breadthSeries, regime, regimeAt } from './pulse.js';

const COMMON = /^[1-9]\d{3}$/;
const BASE_CACHE = new WeakMap();
const GROUP_CACHE = new WeakMap();
const clampRet = (r) => Number.isFinite(r) && Math.abs(r) < 0.11 ? r : null;
const compound = (arr, start, end) => {
  let v = 1;
  for (let i = start; i <= end; i++) {
    const r = arr[i];
    if (r == null) return null;
    v *= 1 + r;
  }
  return v - 1;
};
const quantile = (arr, q) => {
  if (!arr.length) return null;
  const a = arr.slice().sort((x, y) => x - y);
  return a[Math.min(a.length - 1, Math.max(0, Math.round(q * (a.length - 1))))];
};
const mean = (arr) => arr.length ? arr.reduce((s, x) => s + x, 0) / arr.length : null;

function averageDailyReturns(market, ids) {
  const out = new Array(market.dates.length).fill(null);
  for (let t = 1; t < market.dates.length; t++) {
    let sum = 0, n = 0;
    for (const id of ids) {
      const r = clampRet(market.prices[t]?.[id]?.[2]);
      if (r == null) continue;
      sum += r; n++;
    }
    if (n) out[t] = sum / n;
  }
  return out;
}

function stats(rows, key) {
  const vals = rows.map((x) => x[key]).filter(Number.isFinite);
  return {
    n: vals.length,
    avg: mean(vals),
    median: quantile(vals, 0.5),
    q10: quantile(vals, 0.1),
    q90: quantile(vals, 0.9),
    positive: vals.length ? vals.filter((x) => x > 0).length / vals.length : null,
  };
}

/**
 * Compare the stock's historical five-day excess return in similar conditions.
 * `groupIds` should be a theme or a specific industry peer set; if unavailable,
 * group-relative statistics are omitted.
 */
export function marketContextForecast(market, id, groupIds = [], { horizon = 5, lookback = 500, minSamples = 8, maxSamples = 30 } = {}) {
  const dates = market?.dates || [];
  const prices = market?.prices || [];
  const n = dates.length;
  if (n < 100 || !id) return null;
  const stockReturns = new Array(n).fill(null);
  for (let t = 1; t < n; t++) stockReturns[t] = clampRet(prices[t]?.[id]?.[2]);
  if (stockReturns.at(-1) == null) return null;

  let base = BASE_CACHE.get(market);
  if (!base) {
    const marketIds = Object.keys(prices.at(-1) || {}).filter((x) => COMMON.test(x));
    base = { benchmarkReturns: averageDailyReturns(market, marketIds), breadth: breadthSeries(market) };
    BASE_CACHE.set(market, base);
  }
  const benchmarkReturns = base.benchmarkReturns;
  const peers = [...new Set((groupIds || []).filter((x) => x !== id && prices.at(-1)?.[x]))];
  let groupReturns = null;
  if (peers.length >= 2) {
    let cache = GROUP_CACHE.get(market);
    if (!cache) { cache = new Map(); GROUP_CACHE.set(market, cache); }
    const key = peers.slice().sort().join(',');
    groupReturns = cache.get(key);
    if (!groupReturns) { groupReturns = averageDailyReturns(market, peers); cache.set(key, groupReturns); }
  }
  const breadth = base.breadth;
  if (!breadth.length) return null;
  const currentRegime = regime(breadth);
  if (!currentRegime) return null;

  const end = n - 1;
  const currentStock20 = compound(stockReturns, end - 19, end);
  const currentMarket20 = compound(benchmarkReturns, end - 19, end);
  if (currentStock20 == null || currentMarket20 == null) return null;
  const currentEx20 = currentStock20 - currentMarket20;
  const currentStock5 = compound(stockReturns, end - 4, end);
  const currentMarket5 = compound(benchmarkReturns, end - 4, end);
  const currentEx5 = currentStock5 != null && currentMarket5 != null ? currentStock5 - currentMarket5 : 0;
  const currentGroup20 = groupReturns ? compound(groupReturns, end - 19, end) : null;
  const currentGroupEx20 = currentGroup20 == null ? null : currentGroup20 - currentMarket20;

  // 以日期對齊廣度資料，避免某交易日缺少有效樣本時索引偏移。
  // breadthSeries 通常從行情第 20 天開始，但不假設每一天都一定有廣度紀錄。
  const breadthIndexByDate = new Map(breadth.map((x, i) => [x.date, i]));
  const first = Math.max(60, n - lookback - horizon);
  const candidates = [];
  for (let t = first; t <= n - horizon - 1; t++) {
    const bi = breadthIndexByDate.get(dates[t]);
    if (bi == null || bi < 5 || bi >= breadth.length) continue;
    const histRegime = regimeAt(breadth, bi);
    if (!histRegime || histRegime.level !== currentRegime.level) continue;
    const s20 = compound(stockReturns, t - 19, t);
    const m20 = compound(benchmarkReturns, t - 19, t);
    const s5 = compound(stockReturns, t - 4, t);
    const m5 = compound(benchmarkReturns, t - 4, t);
    if ([s20, m20, s5, m5].some((x) => x == null)) continue;
    const ex20 = s20 - m20;
    // 強弱方向也要相同，避免把強勢股與弱勢股的歷史狀態混在一起。
    if (Math.sign(ex20) !== Math.sign(currentEx20)) continue;
    const fs = compound(stockReturns, t + 1, t + horizon);
    const fm = compound(benchmarkReturns, t + 1, t + horizon);
    if (fs == null || fm == null) continue;
    const fg = groupReturns ? compound(groupReturns, t + 1, t + horizon) : null;
    const ex = fs - fm;
    const gEx = fg == null ? null : fg - fm;
    const distance = Math.abs(ex20 - currentEx20) + 0.35 * Math.abs((s5 - m5) - currentEx5) + 0.15 * Math.abs(m20 - currentMarket20);
    candidates.push({ t, date: dates[t], stock: fs, market: fm, excess: ex, group: fg, groupExcess: gEx, distance });
  }
  candidates.sort((a, b) => a.distance - b.distance);
  const selected = [];
  for (const row of candidates) {
    if (selected.every((x) => Math.abs(x.t - row.t) >= horizon)) selected.push(row);
    if (selected.length >= maxSamples) break;
  }
  if (selected.length < minSamples) {
    return {
      date: dates[end], regime: currentRegime, currentEx20, currentGroupEx20,
      groupCount: peers.length, n: selected.length, required: minSamples,
      status: 'insufficient', reason: `相同市場環境與相對強弱只有 ${selected.length} 個不重疊樣本，至少需要 ${minSamples} 個`,
    };
  }
  const stock = stats(selected, 'stock');
  const benchmark = stats(selected, 'market');
  const excess = stats(selected, 'excess');
  const group = groupReturns ? stats(selected, 'groupExcess') : null;
  return {
    date: dates[end], status: 'ok', horizon, regime: currentRegime,
    currentEx20, currentGroupEx20, groupCount: peers.length, n: selected.length,
    stock, benchmark, excess, group,
    groupAvailable: !!group && group.n >= minSamples,
    condition: `${currentRegime.label}市場・個股近 20 日${currentEx20 >= 0 ? '跑贏' : '落後'}大盤`,
    samples: selected.slice(0, 12).map((x) => ({ date: x.date, excess: x.excess, distance: x.distance })),
  };
}

// 外資淨買賣／成交量比與近五日價格方向。回傳警示線索，不把資金流向當成單獨買賣訊號。
export function foreignPriceDivergence(market, id, { days = 5, threshold = 0.03 } = {}) {
  if (!market?.instDates?.length || !market?.inst?.length || !id) return null;
  const byDate = new Map(market.instDates.map((d, i) => [d, market.inst[i]]));
  const dates = market.dates || [];
  const last = dates.length - 1;
  if (last < days) return null;
  let foreign = 0, volume = 0, ret = 1, count = 0;
  const start = last - days + 1;
  for (let t = start; t <= last; t++) {
    const p = market.prices[t]?.[id];
    if (!p) continue;
    const f = byDate.get(dates[t])?.[id];
    if (Number.isFinite(f)) { foreign += f; volume += Number(p[1]) || 0; count++; }
    const r = clampRet(p[2]);
    if (r != null) ret *= 1 + r;
  }
  if (!count || !volume) return null;
  const r5 = ret - 1;
  const flowRatio = foreign / volume;
  let kind = null, message = '';
  if (r5 >= threshold && flowRatio <= -0.03) {
    kind = 'distribution'; message = '股價上漲，但外資近五日偏賣超，留意上漲與資金方向背離';
  } else if (r5 <= -threshold && flowRatio >= 0.03) {
    kind = 'accumulation'; message = '股價回落，但外資近五日偏買超，留意是否出現承接';
  }
  return { date: dates[last], days, r5, foreign, volume, flowRatio, count, kind, message };
}
