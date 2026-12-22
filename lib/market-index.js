// 全市場或同環節公司的等權報酬序列。
const finite = Number.isFinite;
const avg = (xs) => xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null;

// 以既有全市場日報酬資料建立等權代理序列。它不是加權指數，
// 只用於相對強弱與持股風險；覆蓋不足的日期直接略過。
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
