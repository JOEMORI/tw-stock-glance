// 今日異常：全市場掃出和平常不一樣的股票，並附上同樣情況過去出現後的實際表現。純計算，可在 Node 測試。
// 行情 market = { dates, prices: [{ id: [收盤, 張數, 當日報酬] }] }；法人 days = flow.js instDays()（安裝後每天累積）。
// 過去表現的算法：出現後「隔天收盤」買、再抱 5 個交易日，減掉同期全市場平均。隔天漲停鎖住的不算。
import { adjSeries } from './sectors.js';

export const KINDS = {
  volUp: { label: '爆量上漲', rule: '成交量是前 20 日平均的 3 倍以上，漲 3% 以上' },
  volDown: { label: '爆量下跌', rule: '成交量是前 20 日平均的 3 倍以上，跌 3% 以上' },
  lone: { label: '突破但族群沒跟上', rule: '收盤創 20 日新高，但同類股近 5 日多數輸給大盤' },
  accum: { label: '股價跌、法人連買', rule: '5 日跌 5% 以上，外資加投信連買 4 天以上，買超占成交量 3% 以上' },
  distrib: { label: '股價漲、法人連賣', rule: '5 日漲 8% 以上，外資加投信連賣 4 天以上，賣超占成交量 3% 以上' },
};
const REF = 'together'; // 對照：突破而且族群同步
export const H = 5;
export const MIN_BLOCKS = 12;  // 至少 12 段不重疊的 5 日期間
export const MIN_T = 2.5;      // 五種一起看，門檻比單一檢定的 2 高
const MIN_VALUE = 2e7;         // 20 日均成交金額 2,000 萬元以上才列，冷門股容易誤報

const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);

export function scanAnomalies(market, { catOf = () => '', days = [] } = {}) {
  const D = market?.dates?.length || 0;
  if (D < 30) return null;
  const P = market.prices;
  const ids = Object.keys(P[D - 1] || {}).filter((id) => /^[1-9]\d{3}$/.test(id));
  const S = {};
  for (const id of ids) {
    const adj = adjSeries(market, id);
    if (adj) S[id] = { c: adj, v: P.map((p) => p[id]?.[1] ?? null), r: P.map((p) => p[id]?.[2] ?? null), px: P.map((p) => p[id]?.[0] ?? null) };
  }
  const list = Object.keys(S);
  // 全市場等權每日報酬
  const mkt = P.map((_, t) => mean(list.map((id) => S[id].r[t]).filter((x) => x != null && Math.abs(x) < 0.11)) ?? 0);
  const cum = [1];
  for (let t = 1; t < D; t++) cum[t] = cum[t - 1] * (1 + mkt[t]);
  const r5 = (id, t) => (S[id].v[t] != null && S[id].v[t - 5] != null ? S[id].c[t] / S[id].c[t - 5] - 1 : null);
  const cats = new Map();
  for (const id of list) { const c = catOf(id); if (c && !/^(其他|綜合|ETF|存託|管理)/.test(c)) { if (!cats.has(c)) cats.set(c, []); cats.get(c).push(id); } }
  const inst = new Map(days.map((d) => [d.date, d.i]));
  const fires = {};
  const last = {};
  for (let t = 21; t < D; t++) {
    const m5 = cum[t] / cum[t - 5] - 1;
    const group = new Map();
    for (const [c, xs] of cats) {
      const ex = xs.map((id) => r5(id, t)).filter((x) => x != null).map((x) => x - m5);
      if (ex.length >= 5) group.set(c, { ex: mean(ex), up: ex.filter((x) => x > 0).length / ex.length, n: ex.length });
    }
    // 近 5 個交易日的法人資料要齊
    const win = [4, 3, 2, 1, 0].map((k) => inst.get(market.dates[t - k]));
    const instOk = win.every(Boolean);
    for (const id of list) {
      const s = S[id];
      if (s.v[t] == null || s.r[t] == null) continue;
      let vol = 0, val = 0, hi = 0, ok = true;
      for (let k = t - 20; k < t; k++) {
        if (s.v[k] == null) { ok = false; break; }
        vol += s.v[k]; val += s.v[k] * s.px[k] * 1000;
        if (s.c[k] > hi) hi = s.c[k];
      }
      if (!ok || val / 20 < MIN_VALUE) continue;
      const hit = [];
      const x = s.v[t] / (vol / 20);
      if (x >= 3 && s.r[t] >= 0.03) hit.push(['volUp', { x }]);
      if (x >= 3 && s.r[t] <= -0.03) hit.push(['volDown', { x }]);
      if (s.c[t] > hi) {
        const cat = catOf(id), g = group.get(cat);
        if (g && g.ex < 0 && g.up < 0.4) hit.push(['lone', { cat, up: g.up, n: g.n }]);
        else if (g && g.ex > 0 && g.up >= 0.6) hit.push([REF, { cat }]);
      }
      const q = r5(id, t);
      if (instOk && q != null && (q <= -0.05 || q >= 0.08)) {
        const net = win.map((w) => (w[id] ? (w[id][0] || 0) + (w[id][1] || 0) : 0));
        let v5 = 0;
        for (let k = t - 4; k <= t; k++) v5 += s.v[k] || 0;
        const ratio = v5 ? net.reduce((a, b) => a + b, 0) / v5 : 0;
        const tail = net.slice(1);
        if (q <= -0.05 && ratio >= 0.03 && tail.every((z) => z > 0)) hit.push(['accum', { r5: q, ratio }]);
        if (q >= 0.08 && ratio <= -0.03 && tail.every((z) => z < 0)) hit.push(['distrib', { r5: q, ratio }]);
      }
      for (const [k, info] of hit) {
        const key = k + id;
        const fresh = !(last[key] >= t - H); // 5 天內重複出現只算第一次
        if (fresh) last[key] = t;
        (fires[k] ||= []).push({ id, t, fresh, r1: s.r[t], ...info });
      }
    }
  }
  const after = ({ id, t }) => {
    const s = S[id], a = t + 1, b = t + 1 + H;
    if (b >= D || s.v[a] == null || s.v[b] == null || s.r[a] >= 0.098) return null;
    return (s.c[b] / s.c[a] - cum[b] / cum[a]) * 100;
  };
  const stats = {};
  for (const k of [...Object.keys(KINDS), REF]) {
    const rows = (fires[k] || []).filter((f) => f.fresh).map((f) => ({ t: f.t, ex: after(f) })).filter((f) => f.ex != null);
    // 同一段時間的股票常常一起漲跌，每 5 天合成一個數字再檢定
    const blocks = new Map();
    for (const r of rows) { const b = Math.floor(r.t / H); if (!blocks.has(b)) blocks.set(b, []); blocks.get(b).push(r.ex); }
    const w = [...blocks.values()].map(mean), m = mean(w);
    const sd = w.length > 1 ? Math.sqrt(w.reduce((s, x) => s + (x - m) ** 2, 0) / (w.length - 1)) : null;
    const t = sd > 0 ? m / (sd / Math.sqrt(w.length)) : null;
    stats[k] = { n: rows.length, blocks: w.length, ex: mean(rows.map((r) => r.ex)), win: rows.length ? rows.filter((r) => r.ex > 0).length / rows.length : null, t, verdict: judge(w.length, rows.length, m, t) };
  }
  const today = {};
  for (const k of Object.keys(KINDS)) today[k] = (fires[k] || []).filter((f) => f.t === D - 1);
  return { date: market.dates[D - 1], days: D, instDays: market.dates.filter((d) => inst.has(d)).length, today, stats, ref: stats[REF] };
}
export function judge(blocks, n, m, t) {
  if (blocks < MIN_BLOCKS || n < 30) return { key: 'few', label: '紀錄還不夠' };
  if (t >= MIN_T) return { key: 'up', label: '過去之後偏強' };
  if (t <= -MIN_T) return { key: 'down', label: '過去之後偏弱' };
  return { key: 'none', label: '過去沒有明顯影響' };
}

// ---------- 大盤：成交集中度、5 日與 60 日線、波動 ----------
export function marketDepth(market) {
  const D = market?.dates?.length || 0;
  if (D < 21) return null;
  const share = (t) => {
    const v = Object.values(market.prices[t] || {}).map((p) => p[0] * p[1]).sort((a, b) => b - a);
    const s = v.reduce((a, b) => a + b, 0);
    return s ? { top10: (v.slice(0, 10).reduce((a, b) => a + b, 0) / s) * 100, top50: (v.slice(0, 50).reduce((a, b) => a + b, 0) / s) * 100 } : null;
  };
  const hist = [];
  for (let t = Math.max(0, D - 61); t < D - 1; t++) { const s = share(t); if (s) hist.push(s.top10); }
  const now = share(D - 1);
  const ids = Object.keys(market.prices[D - 1] || {});
  const adj = ids.map((id) => adjSeries(market, id)).filter(Boolean);
  const above = (n) => {
    if (D < n) return null;
    let a = 0, k = 0;
    for (const s of adj) { let sum = 0, ok = true; for (let t = D - n; t < D; t++) { if (!(s[t] > 0)) { ok = false; break; } sum += s[t]; } if (ok) { k++; if (s[D - 1] > sum / n) a++; } }
    return k ? (a / k) * 100 : null;
  };
  // 波動：全市場等權日報酬的 20 日標準差，和可用歷史比
  const r = market.prices.map((p) => mean(Object.values(p || {}).map((x) => x[2]).filter((x) => Math.abs(x) < 0.11)));
  const sd = (t) => { const w = r.slice(t - 19, t + 1).filter((x) => x != null), m = mean(w); return w.length < 15 ? null : Math.sqrt(w.reduce((s, x) => s + (x - m) ** 2, 0) / (w.length - 1)); };
  const vols = [];
  for (let t = 20; t < D; t++) { const x = sd(t); if (x != null) vols.push(x); }
  const v = vols.at(-1);
  return {
    top10: now?.top10 ?? null, top50: now?.top50 ?? null, usual10: mean(hist), above5: above(5), above60: above(60),
    vol: v == null ? null : v * Math.sqrt(252) * 100, volPct: vols.length >= 60 ? (vols.filter((x) => x < v).length / (vols.length - 1)) * 100 : null, volDays: vols.length,
  };
}
