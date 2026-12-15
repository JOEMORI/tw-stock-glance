// 預測核心（純計算，可在 Node 測試）。輸入是還原日 K（analyze().daily）：{ time, open, high, low, close, volume }
// 1. baseForecast：5 日價格區間與上漲機率。方法是「依目前波動調整的歷史抽樣」（filtered historical simulation）：
//    先用 EWMA 估每天的波動，把過去報酬除以當時波動得到「標準化的衝擊」，再乘上「現在的波動」重新抽樣。
//    衝擊先扣掉平均，所以基準模型不猜方向，只回答「可能的範圍多大」；方向交給相似走勢、Kronos、多因子去猜，再由成績板比較。
// 2. gapRisk：明天的正常波動範圍與跳空機率。
// 3. analogForecast：歷史上和最近 20 天走勢最像的時段，之後 5 天怎麼走。
// 4. eventStats：月營收公布前後、除息後的歷史反應。
// 參考：Chronos、TimesFM、Kronos 的機率預測輸出（分位數），以及 Alphalens 的事件研究。
import { rng } from './timemachine.js';

const LIM = Math.log(1.1);   // 台股單日漲跌幅上限
const clamp = (x) => Math.max(-LIM, Math.min(LIM, x));
const quant = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(q * (sorted.length - 1) + 0.5)))];
export const QS = [0.1, 0.25, 0.5, 0.75, 0.9];

// EWMA 波動：回傳每天「事前」的變異數（第 t 天用 t-1 天以前的資料）
export function ewma(rets, lambda = 0.94) {
  const n = rets.length;
  if (!n) return [];
  const k = Math.min(30, n);
  let s2 = rets.slice(0, k).reduce((a, r) => a + r * r, 0) / k || 1e-4;
  const out = new Array(n + 1);
  for (let t = 0; t < n; t++) {
    out[t] = s2;
    s2 = lambda * s2 + (1 - lambda) * rets[t] * rets[t];
  }
  out[n] = s2;   // 明天的
  return out;
}

const logRets = (daily) => {
  const r = [];
  for (let i = 1; i < daily.length; i++) if (daily[i].close > 0 && daily[i - 1].close > 0) r.push(Math.log(daily[i].close / daily[i - 1].close));
  return r;
};

export function baseForecast(daily, { H = 5, N = 4000, seed = 19, lambda = 0.94, look = 500 } = {}) {
  if (!daily || daily.length < 120) return null;
  const d = daily.slice(-(look + 1));
  const r = logRets(d);
  const s2 = ewma(r, lambda);
  let z = r.map((x, t) => x / Math.sqrt(s2[t]));
  const mu = z.reduce((a, b) => a + b, 0) / z.length;
  const sd = Math.sqrt(z.reduce((a, b) => a + (b - mu) ** 2, 0) / z.length) || 1;
  z = z.map((x) => (x - mu) / sd);             // 去掉平均（不猜方向）、標準差調成 1
  const now = s2[r.length];
  const rnd = rng(seed);
  const perDay = Array.from({ length: H }, () => new Float64Array(N));
  const day1 = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    let v = now, cum = 0;
    for (let k = 0; k < H; k++) {
      const x = clamp(z[Math.floor(rnd() * z.length)] * Math.sqrt(v));
      if (k === 0) day1[i] = x;
      cum += x;
      perDay[k][i] = cum;
      v = lambda * v + (1 - lambda) * x * x;
    }
  }
  const qd = perDay.map((a) => { const s = Array.from(a).sort((x, y) => x - y); return QS.map((q) => Math.exp(quant(s, q))); });
  const end = perDay[H - 1];
  let up = 0;
  for (const x of end) if (x > 1e-9) up++;
  const d1 = Array.from(day1).sort((x, y) => x - y);
  // 目前波動在過去一年的百分位
  const hist = s2.slice(-250).map(Math.sqrt).sort((a, b) => a - b);
  const sig = Math.sqrt(now);
  let below = 0;
  for (const x of hist) if (x < sig) below++;
  return {
    model: 'base', H, c0: daily.at(-1).close, date: daily.at(-1).time,
    q: qd[H - 1], qd, pUp: up / N,
    day1: [Math.exp(quant(d1, 0.1)), Math.exp(quant(d1, 0.9))],
    sigma: sig * 100, volPct: Math.round((below / hist.length) * 100), n: z.length,
  };
}

// 時光機用：目前波動 ÷ 抽樣期間平均波動（0.5～2.5），用來放大或縮小抽到的 K 棒
export function volScale(daily, { lambda = 0.94, look = 500 } = {}) {
  if (!daily || daily.length < 60) return 1;
  const r = logRets(daily.slice(-(look + 1)));
  const s2 = ewma(r, lambda);
  const avg = Math.sqrt(r.reduce((a, x) => a + x * x, 0) / r.length);
  return Math.max(0.5, Math.min(2.5, Math.sqrt(s2[r.length]) / (avg || 1)));
}

// 跳空：過去一年開盤相對前一天收盤的變動
export function gapRisk(daily, { look = 250 } = {}) {
  if (!daily || daily.length < 60) return null;
  const d = daily.slice(-(look + 1));
  const g = [];
  for (let i = 1; i < d.length; i++) if (d[i - 1].close > 0 && d[i].open > 0) g.push(d[i].open / d[i - 1].close - 1);
  const abs = g.map(Math.abs).sort((a, b) => a - b);
  const cnt = (th) => g.filter((x) => Math.abs(x) >= th).length;
  return {
    n: g.length, f3: cnt(0.03) / g.length, f5: cnt(0.05) / g.length,
    up3: g.filter((x) => x >= 0.03).length / g.length, dn3: g.filter((x) => x <= -0.03).length / g.length,
    med: abs[Math.floor(abs.length / 2)] * 100,
  };
}

// 相似走勢：最近 W 天的形狀（標準化後的累積報酬）和波動大小，跟過去每一段比距離，取最像的 K 段（彼此至少隔 5 天）
export function analogForecast(daily, { W = 20, H = 5, K = 15 } = {}) {
  if (!daily || daily.length < W + H + 80) return null;
  const c = daily.map((x) => x.close);
  const n = c.length;
  const shape = (end) => {
    const base = c[end - W];
    const p = [];
    for (let j = end - W + 1; j <= end; j++) p.push(Math.log(c[j] / base));
    const m = p.reduce((a, b) => a + b, 0) / W;
    let v = 0;
    for (let j = end - W + 1; j <= end; j++) { const r = Math.log(c[j] / c[j - 1]); v += r * r; }
    const sd = Math.sqrt(p.reduce((a, b) => a + (b - m) ** 2, 0) / W);
    return sd > 1e-9 ? { z: p.map((x) => (x - m) / sd), vol: Math.sqrt(v / W) } : null;
  };
  const cur = shape(n - 1);
  if (!cur) return null;
  const cand = [];
  for (let e = W; e <= n - 1 - H && e <= n - 1 - W; e++) {
    const s = shape(e);
    if (!s) continue;
    let d = 0;
    for (let j = 0; j < W; j++) d += (s.z[j] - cur.z[j]) ** 2;
    d = d / W + 0.5 * Math.log(s.vol / cur.vol) ** 2;
    cand.push({ e, d });
  }
  cand.sort((a, b) => a.d - b.d);
  const pick = [];
  for (const x of cand) {
    if (pick.every((p) => Math.abs(p.e - x.e) >= 5)) pick.push(x);
    if (pick.length >= K) break;
  }
  if (pick.length < 5) return null;
  const f = pick.map((p) => c[p.e + H] / c[p.e] - 1);
  const s = f.slice().sort((a, b) => a - b);
  const ups = f.filter((x) => x > 0).length;
  return {
    model: 'analog', H, W, k: pick.length, ups,
    pUp: (ups + 1) / (pick.length + 2),           // 樣本少，往 50% 拉一點
    med: quant(s, 0.5), q25: quant(s, 0.25), q75: quant(s, 0.75),
    fit: pick.reduce((a, p) => a + p.d, 0) / pick.length,
    cases: pick.map((p, i) => ({ date: daily[p.e].time, f: f[i], d: p.d })).sort((a, b) => (a.date < b.date ? 1 : -1)),
  };
}

// ---------------------------------------------------------------- 事件反應
const idxOnOrAfter = (daily, iso) => { for (let i = 0; i < daily.length; i++) if (daily[i].time >= iso) return i; return -1; };
const pad = (n) => String(n).padStart(2, '0');
const sum = (list) => {
  const n = list.length;
  if (!n) return { n: 0, avg: null, ups: 0, med: null };
  const s = list.slice().sort((a, b) => a - b);
  return { n, avg: list.reduce((a, b) => a + b, 0) / n, ups: list.filter((x) => x > 0).length, med: s[Math.floor(n / 2)] };
};

// 月營收：每月 10 日前公布。視窗從當月 1 日前一個交易日收盤，到 10 日後第 3 個交易日收盤，不管哪一天公布都包含在內。
// 依「年增率比上個月加速或放緩」分兩組，看股價反應。
export function revenueReaction(revenue, daily) {
  if (!revenue?.length || !daily?.length) return null;
  const by = new Map(revenue.map((r) => [r.y * 100 + r.m, r.revenue]));
  const yoy = (y, m) => { const a = by.get(y * 100 + m), b = by.get((y - 1) * 100 + m); return a && b ? a / b - 1 : null; };
  const rows = [];
  for (const r of revenue) {
    const ny = r.m === 12 ? r.y + 1 : r.y, nm = r.m === 12 ? 1 : r.m + 1;
    const s = idxOnOrAfter(daily, `${ny}-${pad(nm)}-01`) - 1;
    const t10 = idxOnOrAfter(daily, `${ny}-${pad(nm)}-10`);
    if (s < 0 || t10 < 0 || t10 + 3 >= daily.length) continue;
    const a = yoy(r.y, r.m);
    const pm = r.m === 1 ? [r.y - 1, 12] : [r.y, r.m - 1];
    const b = yoy(pm[0], pm[1]);
    rows.push({ ym: `${r.y}/${pad(r.m)}`, yoy: a, accel: a != null && b != null ? a > b : null, ret: daily[t10 + 3].close / daily[s].close - 1 });
  }
  if (rows.length < 4) return null;
  const last = revenue.reduce((a, r) => (r.y * 100 + r.m > a.y * 100 + a.m ? r : a));
  const ny = last.m >= 11 ? last.y + 1 : last.y, nm = ((last.m + 1) % 12) + 1;   // 下一次公布：最新月份的再下一個月 10 日
  return {
    all: sum(rows.map((x) => x.ret)),
    accel: sum(rows.filter((x) => x.accel === true).map((x) => x.ret)),
    slow: sum(rows.filter((x) => x.accel === false).map((x) => x.ret)),
    rows: rows.slice(-12).reverse(),
    next: `${ny}-${pad(nm)}-10`,
  };
}

// 除息：填息天數（原始收盤回到除息前一天收盤）與除息後 5 日還原報酬。raw：原始日 K
export function exdivReaction(divs, raw, daily) {
  const rows = [];
  for (const dv of divs || []) {
    if (!dv.cashDate || !(dv.cash > 0)) continue;
    const e = idxOnOrAfter(raw, dv.cashDate);
    if (e < 1 || raw[e].time !== dv.cashDate) continue;
    const pre = raw[e - 1].close;
    let fill = null;
    for (let k = 0; k < 60 && e + k < raw.length; k++) if (raw[e + k].close >= pre) { fill = k + 1; break; }
    const di = idxOnOrAfter(daily, dv.cashDate);
    const r5 = di > 0 && di + 4 < daily.length ? daily[di + 4].close / daily[di - 1].close - 1 : null;
    rows.push({ date: dv.cashDate, cash: dv.cash, yield: dv.cash / pre, fill, r5, open: e + 60 > raw.length && fill == null });
  }
  if (!rows.length) return null;
  const done = rows.filter((x) => !x.open);
  const fills = done.filter((x) => x.fill != null).map((x) => x.fill).sort((a, b) => a - b);
  return {
    n: done.length, filled: fills.length, fill30: done.filter((x) => x.fill != null && x.fill <= 30).length,
    medFill: fills.length ? fills[Math.floor(fills.length / 2)] : null,
    r5: sum(rows.filter((x) => x.r5 != null).map((x) => x.r5)),
    rows: rows.slice(-8).reverse(),
  };
}

// 外部模型（Kronos）的比例轉成價格，並做成和 baseForecast 相同的形狀
export function fromRatios(doc, id, c0) {
  const s = doc?.stocks?.[id];
  if (!s || !(c0 > 0)) return null;
  return { model: 'kronos', H: doc.horizon || 5, date: doc.date, c0, q: s.q, pUp: s.pUp, med: s.med };
}
