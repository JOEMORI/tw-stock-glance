// 大盤體質、相對強度、題材輪動。全部用已下載的全市場行情（readMarket / ensureMarket）計算，不增加任何查詢。
// 純計算，可在 Node 測試。market = { dates: [...], prices: [{ id: [收盤, 張數, 當日報酬] }] }
// 參考：stock-screener（xang1234）的 Market Health、IBD 的 RS 評分、TWStockRS 的相對輪動象限。
import { adjSeries } from './sectors.js';

const COMMON = /^[1-9]\d{3}$/;   // 四碼普通股，排除 ETF、權證、特別股

// 每檔還原收盤序列（快取在 market 物件上，同一份行情只算一次）
function series(market) {
  if (market._adj && market._adj.n === market.dates.length) return market._adj.map;
  const map = {};
  const last = market.prices.at(-1) || {};
  for (const id of Object.keys(last)) {
    if (!COMMON.test(id)) continue;
    const s = adjSeries(market, id);
    if (s) map[id] = s;
  }
  Object.defineProperty(market, '_adj', { value: { n: market.dates.length, map }, enumerable: false, configurable: true, writable: true });
  return map;
}

// ---------------------------------------------------------------- 大盤體質
// 每天：站上月線比例、上漲／下跌家數、20 日新高／新低家數。只算當天有成交且前面有 20 天資料的股票。
export function breadthSeries(market) {
  const S = series(market);
  const D = market.dates.length;
  const out = [];
  for (let t = 20; t < D; t++) {
    let n = 0, above = 0, adv = 0, dec = 0, nh = 0, nl = 0;
    for (const [id, s] of Object.entries(S)) {
      if (!market.prices[t]?.[id]) continue;   // 當天沒交易
      const c = s[t];
      if (!(c > 0)) continue;
      let sum = 0, hi = -Infinity, lo = Infinity, ok = true;
      for (let k = t - 19; k <= t; k++) { if (!(s[k] > 0)) { ok = false; break; } sum += s[k]; }
      if (!ok) continue;
      for (let k = t - 20; k < t; k++) { if (s[k] > hi) hi = s[k]; if (s[k] < lo) lo = s[k]; }
      n++;
      if (c > sum / 20) above++;
      const r = market.prices[t][id][2];
      if (r > 0) adv++; else if (r < 0) dec++;
      if (c > hi) nh++;
      if (c < lo) nl++;
    }
    if (n) out.push({ date: market.dates[t], n, above: (above / n) * 100, adv, dec, nh, nl });
  }
  return out;
}

// 只描述現在，不拿來調整部位。2019 年以來實測：偏保守之後 60 個交易日全市場平均漲 6.1%，其他時候約 3.5%；
// 差別只在波動：之後 20 日內跌逾 10% 的機會 15%，偏積極時 5%、中性時 11%。5.0 以前會建議部位打 5 折，沒有根據，已拿掉。
export const REGIME = {
  on: { label: '偏積極', tone: 'up' },
  neutral: { label: '中性', tone: '' },
  off: { label: '偏保守', tone: 'down' },
};

// 依當日與 5 個觀察日前的變化給分。regimeAt 讓歷史條件回測能逐日重建同一判斷，避免偷看未來資料。
export function regimeAt(bs, index = (bs?.length || 0) - 1) {
  if (!bs || index < 0 || index >= bs.length) return null;
  const t = bs[index];
  const p = index >= 5 ? bs[index - 5] : null;
  let score = 0;
  const why = [];
  if (t.above >= 60) { score++; why.push(`站上月線 ${t.above.toFixed(0)}%，多數股票在月線上`); }
  else if (t.above <= 40) { score--; why.push(`站上月線只有 ${t.above.toFixed(0)}%`); }
  else why.push(`站上月線 ${t.above.toFixed(0)}%`);
  if (t.nh >= 20 && t.nh >= t.nl * 1.5) { score++; why.push(`創 20 日新高 ${t.nh} 檔，多於新低 ${t.nl} 檔`); }
  else if (t.nl >= 20 && t.nl >= t.nh * 1.5) { score--; why.push(`創 20 日新低 ${t.nl} 檔，多於新高 ${t.nh} 檔`); }
  if (p) {
    const d = t.above - p.above;
    if (d >= 10) { score++; why.push(`比 5 天前多 ${d.toFixed(0)} 個百分點，正在轉強`); }
    else if (d <= -10) { score--; why.push(`比 5 天前少 ${(-d).toFixed(0)} 個百分點，正在轉弱`); }
  }
  const level = score >= 2 ? 'on' : score <= -2 ? 'off' : 'neutral';
  return { date: t.date, level, score, why, ...REGIME[level], last: t };
}
export function regime(bs) { return bs?.length ? regimeAt(bs, bs.length - 1) : null; }

// ---------------------------------------------------------------- 相對強度
// RS：近 60 日漲幅（權重 2/3）加近 20 日漲幅（權重 1/3），在全市場普通股的百分位（1 到 99）。
// 只排名最近 20 日平均成交值達門檻的股票，避免冷門股的價格跳動干擾排名；其他股票對照同一把尺給分。
export function rsRanks(market, { minValueYi = 0.2 } = {}) {
  const S = series(market);
  const D = market.dates.length;
  const end = D - 1;
  const look = Math.min(60, end);
  if (look < 20) return {};
  const raw = [];
  for (const [id, s] of Object.entries(S)) {
    if (!market.prices[end]?.[id] || !(s[end - look] > 0) || !(s[end - 20] > 0)) continue;
    const r60 = (s[end] / s[end - look] - 1) * 100;
    const r20 = (s[end] / s[end - 20] - 1) * 100;
    let v = 0, k = 0;
    for (let i = Math.max(0, end - 19); i <= end; i++) { const p = market.prices[i]?.[id]; if (p) { v += p[0] * p[1] * 1000; k++; } }
    raw.push({ id, r60, r20, score: (2 / 3) * r60 + (1 / 3) * r20, liquid: k ? v / k >= minValueYi * 1e8 : false });
  }
  const ref = raw.filter((x) => x.liquid).map((x) => x.score).sort((a, b) => a - b);
  if (!ref.length) return {};
  const out = {};
  for (const x of raw) {
    // 二分搜尋：有幾檔分數低於本股
    let lo = 0, hi = ref.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (ref[m] < x.score) lo = m + 1; else hi = m; }
    const rs = Math.max(1, Math.min(99, Math.round((lo / ref.length) * 100)));
    out[x.id] = { rs, r60: x.r60, r20: x.r20, liquid: x.liquid };
  }
  out._meta = { date: market.dates[end], days: look, n: ref.length };
  return out;
}

// ---------------------------------------------------------------- 題材輪動
// 題材指數：成分股每日報酬等權平均累乘；基準：全市場普通股每日報酬等權平均。
// 強度 = 題材／基準 比值高於自己 20 日平均多少（%）；動能 = 強度和 5 天前相比的變化。
// 四象限：領先（強度 > 0、動能 > 0）、轉弱（強度 > 0、動能 ≤ 0）、落後、改善。
// 這是公開可查的簡化算法，數值和原版 RRG（JdK RS-Ratio）不能互換。
export const QUAD = {
  lead: { label: '領先', hint: '比大盤強，而且還在變強' },
  weak: { label: '轉弱', hint: '比大盤強，但開始退潮' },
  lag: { label: '落後', hint: '比大盤弱，而且還在變弱' },
  improve: { label: '改善', hint: '比大盤弱，但開始轉強' },
};
export const quadOf = (L, M) => (L > 0 ? (M > 0 ? 'lead' : 'weak') : (M > 0 ? 'improve' : 'lag'));

export function rotation(market, themes, { trail = 5 } = {}) {
  const D = market.dates.length;
  const P = market.prices;
  // 每日報酬（交易所校正除權息後的當日報酬）
  const avgRet = (ids, t) => {
    let s = 0, n = 0;
    for (const id of ids) { const r = P[t]?.[id]?.[2]; if (Number.isFinite(r) && Math.abs(r) < 0.11) { s += r; n++; } }
    return n ? { r: s / n, n } : null;
  };
  const all = Object.keys(P.at(-1) || {}).filter((id) => COMMON.test(id));
  const bench = [1];
  for (let t = 1; t < D; t++) bench.push(bench[t - 1] * (1 + (avgRet(all, t)?.r || 0)));
  const out = [];
  for (const th of themes) {
    const idx = [1];
    let ok = true;
    for (let t = 1; t < D; t++) {
      const a = avgRet(th.ids, t);
      if (!a || a.n < 2) { ok = false; break; }
      idx.push(idx[t - 1] * (1 + a.r));
    }
    if (!ok) continue;
    const ratio = idx.map((v, t) => v / bench[t]);
    const level = ratio.map((v, t) => {
      if (t < 19) return null;
      let s = 0;
      for (let k = t - 19; k <= t; k++) s += ratio[k];
      return (v / (s / 20) - 1) * 100;
    });
    const pts = [];
    for (let t = Math.max(24, D - trail); t < D; t++) {
      if (level[t] == null || level[t - 5] == null) continue;
      pts.push({ date: market.dates[t], L: level[t], M: level[t] - level[t - 5] });
    }
    if (!pts.length) continue;
    const cur = pts.at(-1);
    const r20 = D > 20 ? (idx[D - 1] / idx[D - 21] - 1) * 100 : null;
    const b20 = D > 20 ? (bench[D - 1] / bench[D - 21] - 1) * 100 : null;
    const prevQ = pts.length > 1 ? quadOf(pts.at(-2).L, pts.at(-2).M) : null;
    out.push({ name: th.name, ids: th.ids, L: cur.L, M: cur.M, quad: quadOf(cur.L, cur.M), prevQuad: prevQ, trail: pts, r20, ex20: r20 != null && b20 != null ? r20 - b20 : null });
  }
  return out;
}

// 截到第 k 天（不含）的行情，用來算「昨天」的排名與體質
export const upTo = (m, k) => ({ dates: m.dates.slice(0, k), prices: m.prices.slice(0, k) });

// 寫進指標成績單的項目：RS 前後 10%、大盤體質（方向 +1 看漲、−1 看跌）
export function journalItems(rsRow, reg) {
  const out = {};
  if (rsRow?.liquid && rsRow.rs >= 90) out.rsTop = 1;
  else if (rsRow?.liquid && rsRow.rs <= 10) out.rsBot = -1;
  if (reg?.level === 'on') out.mktOn = 1;
  else if (reg?.level === 'off') out.mktOff = -1;
  return out;
}

// 一次算完今天與昨天的體質、RS、題材輪動（背景與各頁面共用）
export function pulseOf(market, themes = []) {
  if (!market || !market.dates || market.dates.length < 30) return null;
  const bs = breadthSeries(market);
  const D = market.dates.length;
  return {
    date: market.dates.at(-1),
    breadth: bs,
    regime: regime(bs),
    regimePrev: regime(bs.slice(0, -1)),
    rs: rsRanks(market),
    rsPrev: rsRanks(upTo(market, D - 1)),
    rotation: rotation(market, themes),
  };
}

// 題材清單沒涵蓋、但最近很強的族群。題材清單是手動整理的，新題材（例如 2026-12 的資安）會漏掉，這裡用來發現：
// 全市場 5 日或 20 日漲幅前 5% 的股票（近 20 日平均 300 張以上），扣掉已經在題材清單裡的，依細分類分組，同一類 3 檔以上就列出。
// covered：Set(已在題材的代號)；catOf(id) → 細分類
export function themeGaps(market, covered, catOf, { minVol = 300, top = 0.05, minN = 3 } = {}) {
  const P = market?.prices || [];
  const n = P.length;
  if (n < 21) return [];
  const cum = (id, k) => { let r = 1; for (let i = n - k; i < n; i++) { const x = P[i][id]; if (!x) return null; r *= 1 + x[2]; } return r - 1; };
  const rows = [];
  for (const id of Object.keys(P[n - 1])) {
    let v = 0;
    for (let i = n - 20; i < n; i++) v += P[i][id]?.[1] || 0;
    if (v / 20 < minVol) continue;
    const r5 = cum(id, 5), r20 = cum(id, 20);
    if (r5 == null || r20 == null) continue;
    rows.push({ id, r5, r20 });
  }
  if (!rows.length) return [];
  const cut = (key, floor) => { const a = rows.map((r) => r[key]).sort((x, y) => y - x); return Math.max(a[Math.floor(a.length * top)] ?? Infinity, floor); };
  const c5 = cut('r5', 0.1), c20 = cut('r20', 0.2);
  const groups = {};
  for (const r of rows) {
    if (covered.has(r.id) || !(r.r5 >= c5 || r.r20 >= c20)) continue;
    const cat = catOf(r.id);
    if (!cat || /^(其他|綜合|ETF|其他電子)$/.test(cat)) continue;
    (groups[cat] ||= []).push(r);
  }
  const avg = (a, k) => a.reduce((s, x) => s + x[k], 0) / a.length;
  return Object.entries(groups).filter(([, a]) => a.length >= minN)
    .map(([cat, a]) => ({ cat, members: a.sort((x, y) => y.r20 - x.r20), avg5: avg(a, 'r5'), avg20: avg(a, 'r20') }))
    .sort((x, y) => y.members.length - x.members.length || y.avg20 - x.avg20);
}
