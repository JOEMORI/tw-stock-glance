// 市場體質明細、資料品質、個股流動性。純計算，可在 Node 測試；不含任何持股或損益。
// 概念來自外部改版 3.3.0 的 lib/research.js，資料品質改成看得出「整個市場漏抓」與「漏掉交易日」。
const finite = Number.isFinite;
const median = (a) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// breadthSeries() 的最後一天，加上和 5 個交易日前的比較
export function breadthSummary(bs) {
  const x = bs?.at(-1);
  if (!x) return null;
  const prev = bs.length > 5 ? bs.at(-6) : null;
  return {
    date: x.date, n: x.n, above: x.above, change5: prev ? x.above - prev.above : null,
    adv: x.adv, dec: x.dec, flat: x.n - x.adv - x.dec, nh: x.nh, nl: x.nl,
  };
}

// market：readMarket() 的結果（closed 是查過確定沒開市的日子）；isClosed：證交所公布的休市日；
// expected：現在應該要有的最新交易日。只看最近 days 天，更舊的歷史本來就分次補。
export function marketDataQuality(market, { isClosed = () => false, expected = null, days = 61 } = {}) {
  const dates = (market?.dates || []).slice(-days);
  const prices = (market?.prices || []).slice(-days);
  if (!dates.length) return { status: 'empty', date: null, issues: ['還沒有全市場行情'] };
  const counts = prices.map((p) => Object.keys(p || {}).length);
  const usual = median(counts);
  const closed = new Set(market.closed || []);
  const have = new Set(dates);
  // 檔數比平常少一成以上：多半是上市或上櫃其中一邊沒抓到
  const thin = dates.map((date, i) => ({ date, n: counts[i] })).filter((x) => x.n < usual * 0.9);
  const missing = [];
  const last = dates.at(-1);
  const d = new Date(dates[0] + 'T00:00:00Z');
  for (;;) {
    d.setUTCDate(d.getUTCDate() + 1);
    const iso = d.toISOString().slice(0, 10);
    if (iso >= last) break;
    if (d.getUTCDay() % 6 === 0 || have.has(iso) || closed.has(iso) || isClosed(iso)) continue;
    missing.push(iso);
  }
  const stale = !!expected && last < expected && !closed.has(expected); // 颱風等臨時休市不算沒跟上
  const md = (x) => `${Number(x.slice(5, 7))}/${Number(x.slice(8, 10))}`;
  const list = (a) => a.slice(-3).map(md).join('、') + (a.length > 3 ? ` 等 ${a.length} 天` : '');
  const issues = [];
  if (stale) issues.push(`最新資料停在 ${md(last)}，還沒有 ${md(expected)} 的行情`);
  if (thin.length) issues.push(`${list(thin.map((x) => x.date))} 的股票數明顯偏少，可能只抓到上市或上櫃`);
  if (missing.length) issues.push(`缺 ${list(missing)} 的行情`);
  return { status: issues.length ? 'warning' : 'ok', date: last, days: dates.length, stocks: counts.at(-1), usual, thin, missing, stale, issues };
}

// 近 20 日成交金額，與這筆單佔一天成交量的比例。bars 用 analyze() 的日 K，volume 單位是張（1,000 股）。
export const LOW_VALUE = 2e7;   // 日均 2,000 萬元以下算冷清
export const BIG_ORDER = 0.02;  // 一筆單超過日均量 2% 算偏大
export function liquidity(bars, { shares = 0 } = {}) {
  const a = (bars || []).filter((x) => x.close > 0 && finite(x.volume) && x.volume >= 0).slice(-20);
  if (a.length < 5) return null;
  const avgValue = a.reduce((s, x) => s + x.close * x.volume * 1000, 0) / a.length;
  const avgShares = a.reduce((s, x) => s + x.volume * 1000, 0) / a.length;
  const share = shares > 0 && avgShares > 0 ? shares / avgShares : null;
  const warnings = [];
  if (avgValue < LOW_VALUE) warnings.push(`近 ${a.length} 日平均成交金額只有 ${Math.round(avgValue / 1e4).toLocaleString('en-US')} 萬元，成交冷清，停損時可能賣不到想要的價格`);
  if (share != null && share > BIG_ORDER) warnings.push(`建議部位約佔一天平均成交量的 ${(share * 100).toFixed(1)}%，一次下單可能推動價格，宜分批`);
  return { days: a.length, avgValue, avgShares, share, warnings };
}
