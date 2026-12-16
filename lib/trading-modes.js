import { roundTrip, DEFAULT_COSTS } from './twrules.js';
// 盤中短線與波段分開計算。這裡不呼叫或修改 indicators.js 的常見技術指標。
const finite = Number.isFinite;
const avg = (xs) => xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null;
const sd = (xs) => { if (xs.length < 2) return null; const m = avg(xs); return Math.sqrt(avg(xs.map((x) => (x - m) ** 2))); };
const pct = (a, b) => (a > 0 && b > 0 ? (a / b - 1) * 100 : null);
const median = (xs) => { if (!xs.length) return null; const a = [...xs].sort((x, y) => x - y); const m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
const slotOf = (bar, i) => bar.slot ?? bar.time?.slice?.(11, 16) ?? String(i);

// 以既有全市場日報酬資料建立等權代理序列。它不是加權指數，
// 只用於波段分析的相對強弱參考；覆蓋不足的日期直接略過。
export function equalWeightReturnIndex(market, ids = null, { minCoverage = 0.6, minMarketStocks = 500 } = {}) {
  const dates = market?.dates || [];
  const selected = Array.isArray(ids) && ids.length ? [...new Set(ids)] : null;
  const rows = [];
  let index = 100;
  for (let i = 0; i < dates.length; i++) {
    const day = market?.prices?.[i] || {};
    const keys = selected || Object.keys(day);
    const returns = keys.map((id) => day[id]?.[2]).filter((value) => Number.isFinite(value));
    const minimum = selected ? Math.max(3, Math.ceil(keys.length * minCoverage)) : minMarketStocks;
    if (returns.length < minimum) continue;
    const dailyReturn = avg(returns);
    if (!finite(dailyReturn) || dailyReturn <= -1) continue;
    index *= 1 + dailyReturn;
    rows.push({ time: dates[i], close: index, coverage: returns.length, source: selected ? 'industry-equal-weight-proxy' : 'market-equal-weight-proxy' });
  }
  return rows;
}

export function vwapOf(bars) {
  let pv = 0, vol = 0;
  for (const b of bars || []) {
    const v = Number(b.volume);
    if (!(b.close > 0) || !(v > 0)) continue;
    const typical = ((b.high || b.close) + (b.low || b.close) + b.close) / 3;
    pv += typical * v; vol += v;
  }
  return vol > 0 ? pv / vol : null;
}

// RVOL 僅在提供至少 5 個歷史交易日「相同時間位置」的資料時計算，避免把當日量與全天均量錯比。
export function timeOfDayRvol(bars, priorSessions = []) {
  if (!bars?.length || priorSessions.length < 5) return { value: null, n: priorSessions.length, reason: '需要至少 5 個歷史交易日的同時段成交量' };
  const currentBars = bars.slice().sort((a, b) => String(slotOf(a)).localeCompare(String(slotOf(b))));
  const latestSlot = slotOf(currentBars.at(-1));
  const throughSlot = (session) => (session || []).filter((b, i) => String(slotOf(b, i)) <= String(latestSlot))
    .reduce((sum, b) => sum + (Number(b.volume) || 0), 0);
  const current = throughSlot(currentBars);
  const totals = priorSessions.map((session) => throughSlot(session)).filter((x) => x > 0);
  if (totals.length < 5) return { value: null, n: totals.length, reason: '同時段歷史量不足' };
  const base = median(totals);
  return { value: base > 0 ? current / base : null, n: totals.length, baseline: base, current, throughSlot: latestSlot };
}

export function analyzeShortTerm(bars, { prevClose = null, priorSessions = [], depth = null, openingBars = 6 } = {}) {
  const rows = (bars || []).filter((b) => b.close > 0 && b.high > 0 && b.low > 0).slice().sort((a, b) => String(a.time).localeCompare(String(b.time)));
  if (rows.length < 6) return { status: 'insufficient', label: '盤中樣本不足', bars: rows.length, reasons: ['至少需要 6 根 5 分鐘 K 棒'] };
  const vwap = vwapOf(rows);
  const opening = rows.slice(0, Math.min(openingBars, rows.length));
  const rangeHigh = Math.max(...opening.map((x) => x.high));
  const rangeLow = Math.min(...opening.map((x) => x.low));
  const last = rows.at(-1), previous = rows.at(-2);
  const last3 = rows.slice(-3);
  const momentum3 = pct(last.close, rows[Math.max(0, rows.length - 4)].close);
  const momentumHorizons = Object.fromEntries([[3, '15m'], [6, '30m'], [12, '60m']].map(([n, key]) => [key, rows.length > n ? pct(last.close, rows[rows.length - 1 - n].close) : null]));
  const rvol = timeOfDayRvol(rows, priorSessions);
  const breakout = last.close > rangeHigh && rows.slice(-3).some((x) => x.close > rangeHigh);
  const falseBreakout = rows.slice(-4, -1).some((x) => x.high > rangeHigh && x.close <= rangeHigh) && last.close <= rangeHigh;
  const vwapSide = vwap == null ? 'unknown' : last.close >= vwap ? 'above' : 'below';
  const depthRatio = depth?.bidVol != null && depth?.askVol != null && depth.bidVol + depth.askVol >= 20
    ? (depth.askVol > 0 ? depth.bidVol / depth.askVol : null) : null;
  let score = 0;
  if (vwapSide === 'above') score++;
  if (vwapSide === 'below') score--;
  if (breakout) score += 2;
  if (falseBreakout) score -= 2;
  if (momentum3 != null) score += momentum3 > 0.25 ? 1 : momentum3 < -0.25 ? -1 : 0;
  if (depthRatio != null) score += depthRatio >= 1.5 ? 1 : depthRatio <= 1 / 1.5 ? -1 : 0;
  const reasons = [];
  if (vwap != null) reasons.push(`現價${vwapSide === 'above' ? '在' : '低於'} VWAP ${vwap.toFixed(2)}`);
  reasons.push(`開盤區間 ${rangeLow.toFixed(2)}–${rangeHigh.toFixed(2)}`);
  if (breakout) reasons.push('最新一根收在開盤區間高點之上');
  if (falseBreakout) reasons.push('出現上破後收回區間的假突破跡象');
  if (rvol.value == null) reasons.push(`量比未計算：${rvol.reason}`);
  else reasons.push(`同時段量比 ${rvol.value.toFixed(2)} 倍（${rvol.n} 個歷史交易日）`);
  if (depthRatio != null) reasons.push(`五檔委買／委賣比 ${depthRatio.toFixed(2)}，僅代表掛單快照`);
  if (prevClose > 0) reasons.push(`相對昨收 ${pct(last.close, prevClose).toFixed(2)}%`);
  return {
    status: 'ok', mode: 'short', label: score >= 2 ? '短線偏強' : score <= -2 ? '短線偏弱' : '盤中中性', score,
    bars: rows.length, last, vwap, vwapSide, openingRange: { high: rangeHigh, low: rangeLow, bars: opening.length },
    breakout, falseBreakout, momentum3, momentumHorizons, rvol, depthRatio, reasons,
    dataQuality: { interval: '5m', source: 'Yahoo Finance', delayMinutes: 20, historicalBaseline: rvol.value == null ? 'unavailable' : 'available' },
  };
}

export function analyzeSwing(daily, { marketBars = [], sectorBars = [], atrMultiple = 1.5 } = {}) {
  const bars = (daily || []).filter((x) => x.close > 0).slice(-120);
  if (bars.length < 60) return { status: 'insufficient', label: '波段資料不足', bars: bars.length, reasons: ['至少需要 60 個交易日'] };
  const closes = bars.map((x) => x.close), last = bars.at(-1);
  const ma = (n) => avg(closes.slice(-n));
  const ma20 = ma(20), ma60 = ma(60), r5 = pct(last.close, closes.at(-6)), r20 = pct(last.close, closes.at(-21));
  const refRet = (series, n) => series.length > n ? pct(series.at(-1).close, series.at(-n - 1).close) : null;
  const marketRet20 = refRet(marketBars, 20), sectorRet20 = refRet(sectorBars, 20);
  const relative20 = marketRet20 == null ? null : r20 - marketRet20;
  const trueRanges = bars.slice(-15).map((b, i, a) => {
    if (!i) return b.high - b.low;
    const prev = a[i - 1].close;
    return Math.max(b.high - b.low, Math.abs(b.high - prev), Math.abs(b.low - prev));
  });
  const atr = avg(trueRanges), atrPct = atr / last.close * 100;
  const high20 = Math.max(...bars.slice(-21, -1).map((x) => x.high));
  const breakout = last.close > high20;
  let score = 0;
  if (last.close > ma20) score++;
  if (ma20 > ma60) score++;
  if (r20 > 0) score++;
  if (breakout) score++;
  if (relative20 != null) score += relative20 > 0 ? 1 : relative20 < -3 ? -1 : 0;
  if (sectorRet20 != null) score += sectorRet20 > 0 ? 1 : sectorRet20 < -3 ? -1 : 0;
  const stop = Math.max(0, last.close - atr * atrMultiple), risk = last.close - stop, target = last.close + risk * 2;
  const reasons = [`5 日 ${r5 == null ? '–' : r5.toFixed(2) + '%'}`, `20 日 ${r20 == null ? '–' : r20.toFixed(2) + '%'}`, `20 日線 ${ma20.toFixed(2)}；60 日線 ${ma60.toFixed(2)}`, `ATR(14) 約 ${atr.toFixed(2)}（${atrPct.toFixed(2)}%）`, breakout ? '收盤突破前 20 日高點' : '尚未突破前 20 日高點'];
  if (relative20 != null) reasons.push(`比全市場平均 20 日多 ${relative20.toFixed(2)}%`);
  if (sectorRet20 != null) reasons.push(`同環節公司平均 20 日 ${sectorRet20.toFixed(2)}%`);
  return { status: 'ok', mode: 'swing', label: score >= 4 ? '波段偏強' : score <= 1 ? '波段偏弱' : '波段中性', score, bars: bars.length, last, ma20, ma60, r5, r20, marketRet20, relative20, sectorRet20, atr, atrPct, high20, breakout, entry: last.close, stop, target, riskReward: risk > 0 ? (target - last.close) / risk : null, reasons };
}


// 短線開盤區間突破回測：訊號在該根收完後才成立，下一根開盤成交；
// 同根同時碰到停損與目標時保守採停損。以持久化的日內 5 分鐘 K 為輸入。
export function backtestShortTerm(sessions, { openingBars = 6, holdBars = 6, targetR = 2, costs = DEFAULT_COSTS, slip = 0.001 } = {}) {
  const trades = [], skipped = [];
  for (const session of sessions || []) {
    const bars = (Array.isArray(session) ? session : session.bars || []).filter((b) => b.close > 0).slice().sort((a, b) => String(a.time).localeCompare(String(b.time)));
    const date = Array.isArray(session) ? '' : session.date || '';
    if (bars.length < openingBars + 3) { skipped.push({ date, reason: '盤中 K 棒不足' }); continue; }
    const opening = bars.slice(0, openingBars);
    const high = Math.max(...opening.map((x) => x.high));
    const low = Math.min(...opening.map((x) => x.low));
    let signal = -1;
    for (let i = openingBars; i < bars.length - 1; i++) {
      if (bars[i].close > high) { signal = i; break; }
    }
    if (signal < 0) { skipped.push({ date, reason: '沒有開盤區間突破訊號' }); continue; }
    const buyBar = bars[signal + 1];
    const entry = buyBar.open * (1 + slip);
    const stop = low;
    if (!(entry > stop)) { skipped.push({ date, reason: '停損位置無效' }); continue; }
    const target = entry + (entry - stop) * targetR;
    const end = Math.min(bars.length - 1, signal + holdBars);
    let exit = bars[end].close * (1 - slip), outcome = 'time';
    for (let i = signal + 1; i <= end; i++) {
      const b = bars[i];
      if (b.open <= stop) { exit = b.open * (1 - slip); outcome = 'stop-gap'; break; }
      if (b.open >= target) { exit = b.open * (1 - slip); outcome = 'target-gap'; break; }
      const hitStop = b.low <= stop, hitTarget = b.high >= target;
      if (hitStop) { exit = stop * (1 - slip); outcome = 'stop'; break; }
      if (hitTarget) { exit = target * (1 - slip); outcome = 'target'; break; }
    }
    const net = roundTrip(entry, exit, 1000, costs).net / (entry * 1000) * 100;
    trades.push({ date, signalAt: bars[signal].time, entry, stop, target, exit, netPct: net, outcome, barsHeld: Math.max(1, end - signal) });
  }
  const summarize = (rows) => {
    const wins = rows.filter((x) => x.netPct > 0), losses = rows.filter((x) => x.netPct < 0);
    const sumWins = wins.reduce((s, x) => s + x.netPct, 0), sumLoss = -losses.reduce((s, x) => s + x.netPct, 0);
    return { trades: rows.length, winRate: rows.length ? wins.length / rows.length : null, average: avg(rows.map((x) => x.netPct)), profitFactor: sumLoss > 0 ? sumWins / sumLoss : sumWins > 0 ? Infinity : null };
  };
  const orderedSessions = [...(sessions || [])].map((s, i) => ({ date: Array.isArray(s) ? '' : s.date || '', index: i })).sort((a, b) => a.date.localeCompare(b.date));
  const splitDate = orderedSessions[Math.floor(orderedSessions.length * 0.6)]?.date || null;
  const older = splitDate ? trades.filter((x) => x.date < splitDate) : [];
  const newer = splitDate ? trades.filter((x) => x.date >= splitDate) : [];
  return {
    trades: trades.length, sessions: (sessions || []).length, skipped: skipped.length,
    ...summarize(trades), median: median(trades.map((x) => x.netPct)),
    maxLoss: trades.length ? Math.min(...trades.map((x) => x.netPct)) : null,
    split: { cutDate: splitDate, older: summarize(older), newer: summarize(newer), methodology: '依交易日先後 60%／40% 切分；樣本少時只列描述統計，不視為充分的樣本外證明。' },
    outcomes: Object.fromEntries(['target', 'target-gap', 'stop', 'stop-gap', 'time'].map((k) => [k, trades.filter((x) => x.outcome === k).length])),
    caveat: '以 5 分鐘 K OHLCV 回測；訊號收完後下一根開盤進場，同根先觸停損優先，手續費、證交稅及雙邊滑價已計入。資料不足／未突破的交易日不計入交易數。',
    rows: trades, skippedRows: skipped,
  };
}
