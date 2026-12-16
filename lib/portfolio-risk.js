// 持股風險：只用你在「持股」填過的股數和市價，不記成交價、不算損益。純計算，可在 Node 測試。
// 損失估計用歷史模擬：假設一直維持現在的比重，看過去每天會漲跌多少。不是最大損失保證。
const avg = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
const sd = (xs) => { if (xs.length < 2) return null; const m = avg(xs); return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1)); };
const quantile = (xs, q) => { if (!xs.length) return null; const a = [...xs].sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.max(0, Math.ceil(q * a.length) - 1))]; };
export const dailyReturns = (bars) => {
  const out = new Map();
  for (let i = 1; i < (bars || []).length; i++) { const a = bars[i - 1], b = bars[i]; if (a.close > 0 && b.close > 0) out.set(b.time, b.close / a.close - 1); }
  return out;
};
const pairs = (a, b, n) => { const k = [...a.keys()].filter((x) => b.has(x)).sort().slice(-n); return [k.map((x) => a.get(x)), k.map((x) => b.get(x))]; };
const corr = (a, b, n) => {
  const [x, y] = pairs(a, b, n);
  if (x.length < 40) return null;
  const mx = avg(x), my = avg(y), sx = sd(x), sy = sd(y);
  return sx > 0 && sy > 0 ? x.reduce((s, v, i) => s + ((v - mx) / sx) * ((y[i] - my) / sy), 0) / (x.length - 1) : null;
};
// 連動程度：全市場平均漲跌 1% 時，這檔平均跟著漲跌幾 %
export function betaOf(ret, mkt, n = 120) {
  const [x, y] = pairs(ret, mkt, n);
  if (x.length < 40) return null;
  const mx = avg(x), my = avg(y);
  let c = 0, v = 0;
  for (let i = 0; i < x.length; i++) { c += (x[i] - mx) * (y[i] - my); v += (y[i] - my) ** 2; }
  return v > 0 ? c / v : null;
}

// positions：[{ id, name, marketValue, sector（大產業）, sub（細分類）, bars }]；marketBars：全市場等權指數 [{ time, close }]
export function portfolioRisk(positions, { marketBars = [], lookback = 250, minObservations = 40, singleLimit = 30, sectorLimit = 45, marketShock = -5, sectorShock = -10 } = {}) {
  const merged = new Map(); // 同一檔分兩筆買的先合併
  for (const p of positions || []) {
    if (!p?.id || !(p.marketValue > 0)) continue;
    const o = merged.get(p.id);
    if (o) o.marketValue += p.marketValue; else merged.set(p.id, { ...p, returns: dailyReturns(p.bars) });
  }
  const rows = [...merged.values()].sort((a, b) => b.marketValue - a.marketValue);
  const total = rows.reduce((s, p) => s + p.marketValue, 0);
  if (!rows.length) return { status: 'empty', message: '沒有可計算的持股' };
  const mkt = dailyReturns(marketBars);
  for (const p of rows) {
    p.weight = p.marketValue / total;
    p.beta = betaOf(p.returns, mkt);
    const r = [...p.returns.values()].slice(-lookback);
    p.volatility = r.length >= minObservations ? sd(r) * Math.sqrt(252) * 100 : null;
  }
  // 集中度：先看大產業，再拆細分類
  const sec = new Map();
  for (const p of rows) {
    const k = p.sector || '未分類', s = sec.get(k) || { name: k, weight: 0, parts: new Map() };
    s.weight += p.weight * 100;
    const sub = p.sub || k;
    s.parts.set(sub, (s.parts.get(sub) || 0) + p.weight * 100);
    sec.set(k, s);
  }
  const sectors = [...sec.values()].map((s) => ({ ...s, parts: [...s.parts].map(([name, weight]) => ({ name, weight })).sort((a, b) => b.weight - a.weight) })).sort((a, b) => b.weight - a.weight);

  const dates = [...rows[0].returns.keys()].filter((d) => rows.every((p) => p.returns.has(d))).sort().slice(-lookback);
  const rets = dates.map((d) => rows.reduce((s, p) => s + p.weight * p.returns.get(d), 0));
  const enough = rets.length >= minObservations;
  const q05 = enough ? quantile(rets, 0.05) : null;
  let w = 1, peak = 1, dd = 0;
  for (const r of rets) { w *= 1 + r; peak = Math.max(peak, w); dd = Math.max(dd, 1 - w / peak); }
  const worstAt = rets.indexOf(Math.min(...rets));

  // 情境一：全市場平均跌 5%，每檔依自己的連動程度跌。情境二：占比最大的產業另外再跌 10%，其他不動
  const drop = (p) => (p.beta ?? 1) * marketShock;
  const market = rows.reduce((s, p) => s + p.weight * drop(p), 0);
  const top = sectors.find((s) => s.name !== '未分類') || null;
  const sectorLoss = top ? (top.weight / 100) * sectorShock : 0;
  const stress = {
    marketShock, sectorShock, sector: top?.name || null, marketPct: market, sectorPct: sectorLoss, totalPct: market + sectorLoss,
    assumed: rows.filter((p) => p.beta == null).map((p) => p.id),
    rows: rows.map((p) => ({ id: p.id, marketPct: drop(p), amount: (p.marketValue * drop(p)) / 100 })),
  };
  const warnings = [];
  if (!enough) warnings.push(`共同的歷史只有 ${rets.length} 天，不到 ${minObservations} 天，不估單日損失`);
  for (const p of rows) if (p.weight * 100 > singleLimit) warnings.push(`${p.name || p.id} 占 ${(p.weight * 100).toFixed(0)}%，單一持股超過 ${singleLimit}%`);
  for (const s of sectors) if (s.weight > sectorLimit && s.name !== '未分類') warnings.push(`${s.name} 合計占 ${s.weight.toFixed(0)}%，單一產業超過 ${sectorLimit}%`);
  const correlation = [];
  for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) correlation.push({ a: rows[i].id, b: rows[j].id, value: corr(rows[i].returns, rows[j].returns, lookback) });
  return {
    status: 'ok', totalValue: total, count: rows.length, observations: rets.length, from: dates[0] || null, to: dates.at(-1) || null,
    rows: rows.map(({ returns, bars, ...p }) => ({ ...p, weight: p.weight * 100 })), sectors, stress, warnings,
    correlation: correlation.sort((a, b) => (b.value ?? -2) - (a.value ?? -2)),
    volatility: enough ? sd(rets) * Math.sqrt(252) * 100 : null,
    var95: q05 == null ? null : Math.max(0, -q05 * 100), es95: q05 == null ? null : Math.max(0, -avg(rets.filter((x) => x <= q05)) * 100),
    worst: enough ? { date: dates[worstAt], pct: rets[worstAt] * 100 } : null, maxDrawdown: enough ? dd * 100 : null,
    effective: 1 / rows.reduce((s, p) => s + p.weight ** 2, 0),
  };
}
