// 波段分析（1 到 20 天）。這裡不呼叫或修改 indicators.js 的常見技術指標。
// 原本的短線（開盤 30 分鐘突破）在 4.4.0 拿掉：58 個交易日回測，扣成本後平均每筆都是賠的。
const finite = Number.isFinite;
const avg = (xs) => xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null;
const pct = (a, b) => (a > 0 && b > 0 ? (a / b - 1) * 100 : null);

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
