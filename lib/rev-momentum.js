// 營收動能：近三個月營收年增都超過 20% 的公司，以及過去每個月入選的股票後來怎樣。純計算，可在 Node 測試。
// 全市場 2025-02 到 2026-11 驗證（scripts/check-signals.py）：之後 60 個交易日平均比其他股票多漲 5.6%（19 期有 16 期較好），
// 但 2026 年 5 月以後的 5 期平均是 −1.9%，只有 1 期較好，可能正在失效。
export const MIN_YOY = 20;
export const MIN_VALUE = 5e6; // 近 20 日平均成交金額（元）

const prevYm = (ym, n = 1) => { const k = Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5)) - 1 - n; return `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}`; };
// 交易所的月營收：[當月, 上月, 去年同月, 今年累計, 去年累計]
const yoy = (rev, ym, id) => { const v = rev['rev:' + ym]?.[id]; return v && v[0] >= 0 && v[2] > 0 ? (v[0] / v[2] - 1) * 100 : null; };
export const last3 = (rev, ym, id) => [2, 1, 0].map((n) => yoy(rev, prevYm(ym, n), id));

// 最新一個「大部分公司都公布了」的月份；月初只有少數公司公布時先用上個月
export function latestMonth(rev, min = 1000) {
  return Object.keys(rev).filter((k) => k.startsWith('rev:') && Object.keys(rev[k]).length >= min).map((k) => k.slice(4)).sort().at(-1) || null;
}
const growth = (P, id, a, b) => { let g = 1; for (let t = a + 1; t <= b; t++) { const r = P[t]?.[id]?.[2]; if (Number.isFinite(r)) g *= 1 + r; } return g; };
const valueOf = (P, id, t) => { let s = 0; for (let i = Math.max(0, t - 19); i <= t; i++) { const p = P[i]?.[id]; if (p) s += p[0] * p[1] * 1000; } return s / Math.min(20, t + 1); };
const isStock = (id) => /^[1-9]\d{3}$/.test(id);

export function momentumList(rev, market, { minValue = MIN_VALUE } = {}) {
  const ym = latestMonth(rev);
  if (!ym || !market?.dates?.length) return { ym, rows: [] };
  const P = market.prices, t = market.dates.length - 1, rows = [];
  for (const id of Object.keys(rev['rev:' + ym])) {
    if (!isStock(id) || !P[t]?.[id]) continue;
    const y = last3(rev, ym, id);
    if (y.some((v) => v == null || v <= MIN_YOY)) continue;
    const value = valueOf(P, id, t);
    if (value < minValue) continue;
    rows.push({ id, yoy: y, min: Math.min(...y), value, r20: t >= 20 ? (growth(P, id, t - 20, t) - 1) * 100 : null, r60: t >= 60 ? (growth(P, id, t - 60, t) - 1) * 100 : null });
  }
  return { ym, months: [prevYm(ym, 2), prevYm(ym), ym], rows };
}

// 每個月入選的股票，從次月 13 日（確定都公布了）之後的第一個交易日算起，和所有同樣有營收資料的股票比
export function cohorts(rev, market, { horizons = [20, 60], minValue = MIN_VALUE } = {}) {
  const D = market?.dates || [], P = market?.prices || [], out = [];
  for (const ym of Object.keys(rev).filter((k) => k.startsWith('rev:')).map((k) => k.slice(4)).sort()) {
    const from = `${prevYm(ym, -1)}-13`, t = D.findIndex((d) => d >= from);
    if (t < 1 || D[0] > prevYm(ym, -1) + '-01') continue; // 行情還沒補到那麼早
    const uni = [], sel = [];
    for (const id of Object.keys(rev['rev:' + ym])) {
      if (!isStock(id) || !P[t]?.[id]) continue;
      const y = last3(rev, ym, id);
      if (y.some((v) => v == null) || valueOf(P, id, t) < minValue) continue;
      uni.push(id);
      if (y.every((v) => v > MIN_YOY)) sel.push(id);
    }
    if (uni.length < 300 || sel.length < 15) continue;
    const row = { ym, date: D[t], n: sel.length };
    for (const h of horizons) {
      if (t + h >= D.length) { row['ex' + h] = null; continue; }
      const mean = (l) => l.reduce((s, id) => s + growth(P, id, t, t + h) - 1, 0) / l.length;
      row['ex' + h] = (mean(sel) - mean(uni)) * 100;
    }
    out.push(row);
  }
  return out;
}
