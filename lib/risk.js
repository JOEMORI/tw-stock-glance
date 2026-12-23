// 跌幅風險：用過去的波動估計接下來 20 個交易日，收盤最低可能跌到哪。只估會不會大跌，不預測漲跌方向。
// 參數由 scripts/check-risk.py 估。檢查方法：只用 2019 到 2022 年估，再看 2023 年以後約 23 萬筆：
// 估「九成不會跌破」的價位實際守住 91.5%，估「五成」的 47.8%；大跌的 2026 年是 86% 和 40%。最後用全部期間重估一次。
export const H = 20;
export const COEF = { b: [0.0044, 0.3392, 0.1039, 0.3373], p: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.85, 0.9, 0.95, 0.98], q: [0, 0.082, 0.197, 0.318, 0.454, 0.612, 0.809, 1.075, 1.268, 1.553, 2.102, 2.989] };
const sd = (a) => { const m = a.reduce((s, x) => s + x, 0) / a.length; return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / a.length); };
const interp = (x, xs, ys) => { if (x <= xs[0]) return ys[0]; for (let i = 1; i < xs.length; i++) if (x <= xs[i]) return xs[i] === xs[i - 1] ? ys[i] : ys[i - 1] + ((ys[i] - ys[i - 1]) * (x - xs[i - 1])) / (xs[i] - xs[i - 1]); return ys.at(-1); };

// 全市場每檔近 60 日的波動（日成交 500 萬以上的普通股）：{ map, list（由小到大） }
export function marketVols(market, { minValue = 5e6 } = {}) {
  const P = market?.prices || [], T = P.length;
  if (T < 60) return null;
  const r = {}, val = {};
  for (let t = T - 60; t < T; t++) for (const [id, v] of Object.entries(P[t] || {})) {
    if (!/^[1-9]\d{3}$/.test(id) || !Number.isFinite(v[2])) continue;
    (r[id] ||= []).push(Math.log1p(Math.max(-0.3, Math.min(0.3, v[2]))));
    if (t >= T - 20) val[id] = (val[id] || 0) + v[0] * v[1] * 1000;
  }
  const map = {};
  for (const [id, x] of Object.entries(r)) if (x.length >= 55 && (val[id] || 0) / 20 >= minValue) map[id] = sd(x);
  const list = Object.values(map).sort((a, b) => a - b);
  return list.length >= 300 ? { map, list } : null;
}

// 這個波動在全市場排第幾（0 到 100）；選股台與勝算卡也用同一個排名
export function volRank(mv, v) {
  if (!mv || v == null) return null;
  let lo = 0, hi = mv.list.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (mv.list[m] < v) lo = m + 1; else hi = m; }
  return Math.round((lo / mv.list.length) * 100);
}
// bars：已還原除權息的日 K；mv：marketVols 的結果
export function dropRisk(bars, mv, { stop = null } = {}) {
  if (!mv || !bars || bars.length < 121) return null;
  const c = bars.map((b) => b.close), r = [];
  for (let i = c.length - 120; i < c.length; i++) r.push(Math.log(c[i] / c[i - 1]));
  const s60 = sd(r.slice(-60)), b = COEF.b;
  const sigma = Math.max(0.003, b[0] + b[1] * sd(r.slice(-20)) + b[2] * s60 + b[3] * sd(r));
  const k = sigma * Math.sqrt(H), close = c.at(-1);
  // 收盤曾經跌超過 x（比例）的機率；某個機率對應的跌幅
  const prob = (x) => 1 - interp(-Math.log(1 - x) / k, [0, ...COEF.q], [0, ...COEF.p]);
  const drop = (p) => 1 - Math.exp(-interp(p, COEF.p, COEF.q) * k);
  return { sigma, half: drop(0.5), bad: drop(0.9), p10: prob(0.1), pStop: stop > 0 && stop < close ? prob(1 - stop / close) : null, rank: volRank(mv, s60), close };
}
