// 選股台與勝算卡共用的核心：每個月拍一張全市場快照，再拿條件去篩，看今天的名單和過去的成績。純計算，可在 Node 測試。
// 同一份程式做兩件事：scripts/build-lab.mjs 用七年資料產生 data/lab.json.gz 與 data/odds.json；
// 插件用它接上之後的月份、算今天的名單，兩邊的定義才不會不一樣。
import { rsRanks } from './pulse.js';
import { conditionScores } from './condition.js';
import { marketVols, volRank } from './risk.js';
import { adjSeries } from './sectors.js';

export const MIN_VALUE = 2e7; // 近 20 日平均成交金額（元）
export const MIN_PRICE = 10;
export const MIN_DAYS = 120;  // 掛牌滿這麼多個交易日才列入
export const COST = 0.006;    // 買賣一趟：手續費兩次加證交稅
export const SEG = 4;         // 每個月的報酬切成四段存，才算得出月中的回落
export const LIVE_FROM = '2026-12-14'; // 選股台上線時最後一次換股日；之後的月份都是上線後才發生的
const isStock = (id) => /^[1-9]\d{3}$/.test(id);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const monthBack = (ym, n) => { const k = Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1 - n; return `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}`; };

// ---------------------------------------------------------------- 時間
// 換股日：每月 13 日起第一個交易日（10 日前公布上月營收，13 日一定都看得到）
export function rebalanceDays(dates) {
  const out = [];
  let seen = '';
  dates.forEach((d, i) => { const m = d.slice(0, 7); if (m !== seen && Number(d.slice(8)) >= 13) { out.push(i); seen = m; } });
  // 資料如果從某個月 13 日之後才開始，第一個不是真正的換股日
  return out.length && out[0] === 0 ? out.slice(1) : out;
}
// 那天已經公布的最新一季（公布期限：5/15、8/14、11/14、隔年 3/31）
export function knownQuarter(date) {
  const y = Number(date.slice(0, 4)), x = date.slice(5);
  return x >= '11-15' ? `fq:${y}Q3` : x >= '08-15' ? `fq:${y}Q2` : x >= '05-16' ? `fq:${y}Q1` : x >= '04-01' ? `fq:${y - 1}Q4` : `fq:${y - 1}Q3`;
}
// 只留那天已經知道的營收（最近四個月）與財報（最近八季），避免偷看
export function knownAt(date, rev, fq) {
  const ym = monthBack(date.slice(0, 7), Number(date.slice(8)) >= 13 ? 1 : 2), q = knownQuarter(date);
  const pick = (src, ks) => Object.fromEntries(ks.filter((k) => src[k]).map((k) => [k, src[k]]));
  return { ym, rev: pick(rev, [0, 1, 2, 3].map((n) => 'rev:' + monthBack(ym, n))), fq: pick(fq, Object.keys(fq).filter((k) => k.startsWith('fq:') && k <= q).sort().slice(-8)) };
}

// ---------------------------------------------------------------- 快照
const yoy = (rev, ym, id) => { const v = rev['rev:' + ym]?.[id]; return v && v[0] >= 0 && v[2] > 0 ? (v[0] / v[2] - 1) * 100 : null; };
// 單季本業獲利（累計相減）
function singleOp(fq, id, key) {
  const v = fq[key]?.[id];
  if (!v || v[2] == null) return null;
  const s = Number(key.slice(8));
  if (s === 1) return v[2];
  const p = fq[`${key.slice(0, 8)}${s - 1}`]?.[id];
  return p && p[2] != null ? v[2] - p[2] : null;
}
const lastYear = (key) => `fq:${Number(key.slice(3, 7)) - 1}Q${key.slice(8)}`;
export const WARN = { rev: 1, op: 2, cond: 4, low: 8 }; // 營收連 2 月衰退、本業轉虧、體質分最差兩成、5 天內創 60 日新低
export const warnCount = (w) => (w & 1) + ((w >> 1) & 1) + ((w >> 2) & 1) + ((w >> 3) & 1);

// 欄位（整數，省空間）：rs 走勢 1–99；y3 近三月營收年增最低；y2 近兩月最高；cd 體質分；w 警訊；vo 波動排名；
// va 日成交（千萬元）；px 股價；bi 離月線 %；pe 本益比×10；yl 殖利率×10；pb 股價淨值比×100
export const COLS = ['rs', 'y3', 'y2', 'cd', 'w', 'vo', 'va', 'px', 'bi', 'pe', 'yl', 'pb'];
// market：{ dates, prices }；t：哪一天收盤後。known：knownAt 的結果或插件目前手上的資料；per：{ 代號: [本益比, 殖利率, 股價淨值比] }
export function snapshot(market, t, { ym, rev = {}, fq = {}, per = {}, isFin = () => false } = {}) {
  const from = Math.max(0, t - 129), w = { dates: market.dates.slice(from, t + 1), prices: market.prices.slice(from, t + 1) };
  const T = w.dates.length - 1, P = w.prices;
  if (T < 60) return null;
  const rs = rsRanks(w), cond = conditionScores(rev, fq).scores, mv = marketVols(w);
  const qs = Object.keys(fq).filter((k) => Object.keys(fq[k]).length >= 1000).sort(), q = qs.at(-1);
  const out = { d: w.dates[T], id: [], ...Object.fromEntries(COLS.map((c) => [c, []])) };
  const old = T >= MIN_DAYS - 1 ? T - MIN_DAYS + 1 : -1; // 行情不滿 120 天時不檢查掛牌多久
  for (const id of Object.keys(P[T])) {
    const c = P[T][id]?.[0];
    if (!isStock(id) || !(c >= MIN_PRICE) || !rs[id]) continue;
    let v = 0, n = 0;
    for (let i = T - 19; i <= T; i++) { const p = P[i]?.[id]; if (p) v += p[0] * p[1] * 1000; }
    if (v / 20 < MIN_VALUE) continue;
    if (old >= 0) { for (let i = 0; i <= old && !n; i++) if (P[i][id]) n = 1; if (!n) continue; }
    const s = adjSeries(w, id), fin = isFin(id), y = [0, 1, 2].map((k) => yoy(rev, monthBack(ym, k), id));
    const y2 = y[0] == null || y[1] == null ? null : Math.max(y[0], y[1]), y3 = y2 == null || y[2] == null ? null : Math.min(...y);
    let low = false;
    for (let k = 0; k < 5 && !low; k++) { const e = T - k; if (e < 59) break; let m = Infinity; for (let i = e - 59; i <= e; i++) if (s[i] < m) m = s[i]; low = s[e] <= m * (1 + 1e-9); }
    const op = q && singleOp(fq, id, q), was = q && singleOp(fq, id, lastYear(q)), cd = cond[id]?.score ?? null;
    let ma = 0;
    for (let i = T - 19; i <= T; i++) ma += s[i] / 20;
    const pv = per[id] || [], r = (x, k, hi) => (x == null || !Number.isFinite(x) ? null : clamp(Math.round(x * k), -999, hi));
    out.id.push(Number(id));
    const row = {
      rs: rs[id].rs, y3: r(y3, 1, 999), y2: r(y2, 1, 999), cd, vo: volRank(mv, mv?.map[id]), va: Math.round(v / 20 / 1e7), px: Math.round(c * 10) / 10, bi: r((s[T] / ma - 1) * 100, 1, 999),
      w: (!fin && y2 != null && y2 < 0 ? WARN.rev : 0) | (op != null && was != null && op < 0 && was >= 0 ? WARN.op : 0) | (cd != null && cd <= 20 ? WARN.cond : 0) | (low ? WARN.low : 0),
      pe: r(pv[0], 10, 99999), yl: r(pv[1], 10, 999), pb: r(pv[2], 100, 99999),
    };
    for (const k of COLS) out[k].push(row[k]);
  }
  return out;
}

// 從 a 日收盤抱到 b 日收盤，切成 SEG 段的報酬（千分之幾）。cut：每段結束在第幾天
export const cuts = (a, b) => Array.from({ length: SEG }, (_, k) => a + Math.round(((b - a) * (k + 1)) / SEG));
export function holdReturns(market, ids, a, b) {
  const end = cuts(a, b), g = end.map(() => []);
  for (const id of ids) {
    let i = a;
    end.forEach((e, k) => {
      let x = 1;
      for (; i < e; i++) { const r = market.prices[i + 1]?.[id]?.[2]; if (Number.isFinite(r) && Math.abs(r) < 0.11) x *= 1 + r; }
      g[k].push(Math.round((x - 1) * 1000));
    });
  }
  return g;
}
// 對照組 0050：close 是 [[日期, 含息還原價], …]，報酬單位同樣是千分之幾
export function etfReturns(close, dates, a, b) {
  const at = (d) => { let lo = 0, hi = close.length - 1, x = null; while (lo <= hi) { const m = (lo + hi) >> 1; if (close[m][0] <= d) { x = close[m][1]; lo = m + 1; } else hi = m - 1; } return x; };
  let p = at(dates[a]);
  return cuts(a, b).map((e) => { const q = at(dates[e]), r = p > 0 && q > 0 ? Math.round((q / p - 1) * 1e4) / 10 : 0; p = q || p; return r; });
}
// 成交日收漲停的買不到
export const lockedUp = (market, ids, e) => ids.flatMap((id, i) => (market.prices[e]?.[id]?.[2] >= 0.095 ? [i] : []));

// 把還沒結算的月份結掉，再接上之後的換股日。make(i)：在第 i 天拍快照（插件和產生檔案的資料來源不同）
export function extend(months, market, etf, make) {
  const out = months.slice(), D = market.dates, at = new Map(D.map((d, i) => [d, i])), priced = new Set(etf.map((r) => r[0]));
  for (const i of rebalanceDays(D)) {
    if (i + 1 >= D.length) break; // 隔天才成交，還沒到
    const last = out.at(-1);
    if (last && D[i] <= last.d) continue;
    if (last && !last.g) {
      if (!priced.has(D[i + 1])) break; // 0050 還缺結算那天的收盤價，等補到再結，不然會存進錯的數字
      const a = at.get(last.e);
      if (a == null) out.pop(); // 太久沒開，這個月的行情已經不在本機，跳過
      else out[out.length - 1] = { ...last, x: D[i + 1], g: holdReturns(market, last.id, a, i + 1), b: etfReturns(etf, D, a, i + 1) };
    }
    const s = make(i);
    if (s) out.push({ ...s, e: D[i + 1], lu: lockedUp(market, s.id, i + 1) });
  }
  return out;
}

// ---------------------------------------------------------------- 條件
const S = (v, t, f) => ({ v, t, f });
export const FIELDS = {
  rev: { label: '營收', opts: [S('', '不限'), S('u0', '連 3 個月比去年多', (m, i) => m.y3[i] != null && m.y3[i] > 0), S('u20', '連 3 個月年增逾 20%', (m, i) => m.y3[i] != null && m.y3[i] > 20), S('u50', '連 3 個月年增逾 50%', (m, i) => m.y3[i] != null && m.y3[i] > 50), S('d2', '連 2 個月比去年少', (m, i) => m.y2[i] != null && m.y2[i] < 0)] },
  rs: { label: '走勢', opts: [S('', '不限'), S('t10', '最強的 10%', (m, i) => m.rs[i] >= 90), S('t30', '最強的 30%', (m, i) => m.rs[i] >= 70), S('t50', '最強的一半', (m, i) => m.rs[i] >= 50), S('b30', '最弱的 30%', (m, i) => m.rs[i] <= 30), S('b10', '最弱的 10%', (m, i) => m.rs[i] <= 10)] },
  warn: { label: '警訊', opts: [S('', '不限'), S('0', '沒有警訊', (m, i) => m.w[i] === 0), S('2', '2 個以上', (m, i) => warnCount(m.w[i]) >= 2)] },
  cond: { label: '體質分', opts: [S('', '不限'), S('t20', '最好的 20%', (m, i) => m.cd[i] != null && m.cd[i] >= 80), S('t50', '最好的一半', (m, i) => m.cd[i] != null && m.cd[i] >= 50), S('b20', '最差的 20%', (m, i) => m.cd[i] != null && m.cd[i] <= 20)] },
  pe: { label: '本益比', opts: [S('', '不限'), ...[10, 15, 20, 30].map((x) => S(String(x), `${x} 倍以下`, (m, i) => m.pe[i] != null && m.pe[i] <= x * 10)), S('g30', '30 倍以上', (m, i) => m.pe[i] != null && m.pe[i] > 300)] },
  yl: { label: '殖利率', opts: [S('', '不限'), ...[3, 5, 7].map((x) => S(String(x), `${x}% 以上`, (m, i) => m.yl[i] != null && m.yl[i] >= x * 10))] },
  pb: { label: '股價淨值比', opts: [S('', '不限'), S('1', '1 倍以下', (m, i) => m.pb[i] != null && m.pb[i] <= 100), S('2', '2 倍以下', (m, i) => m.pb[i] != null && m.pb[i] <= 200)] },
  vo: { label: '波動', opts: [S('', '不限'), S('lo', '最小的三分之一', (m, i) => m.vo[i] != null && m.vo[i] < 100 / 3), S('mid', '中間的三分之一', (m, i) => m.vo[i] != null && m.vo[i] >= 100 / 3 && m.vo[i] < 200 / 3), S('hi', '最大的三分之一', (m, i) => m.vo[i] != null && m.vo[i] >= 200 / 3)] },
  bi: { label: '離月線', opts: [S('', '不限'), S('n5', '上下 5% 以內', (m, i) => Math.abs(m.bi[i]) <= 5), S('g10', '高出 10% 以上', (m, i) => m.bi[i] >= 10), S('l0', '跌破月線', (m, i) => m.bi[i] < 0)] },
  px: { label: '股價', opts: [S('', '不限'), ...[50, 100, 300].map((x) => S(String(x), `${x} 元以下`, (m, i) => m.px[i] <= x))] },
  va: { label: '每天成交', opts: [S('', '2,000 萬以上'), S('5', '5,000 萬以上', (m, i) => m.va[i] >= 5), S('10', '1 億以上', (m, i) => m.va[i] >= 10), S('50', '5 億以上', (m, i) => m.va[i] >= 50)] },
  top: { label: '最多幾檔', opts: [S('', '全部'), S('10', '走勢最強 10 檔'), S('20', '走勢最強 20 檔'), S('50', '走勢最強 50 檔')] },
};
export const PRESETS = [
  { k: 'plan', name: '佈局清單', spec: { rev: 'u20', rs: 't30', warn: '0' }, why: '營收連 3 個月年增逾 20%、沒有警訊、走勢在全市場前 30%。' },
  { k: 'rev', name: '只看營收', spec: { rev: 'u20' }, why: '4.9 以前的營收動能清單，拿來對照。' },
  { k: 'cheap', name: '便宜又配息多', spec: { pe: '15', yl: '5' }, why: '本益比 15 倍以下、殖利率 5% 以上。' },
  { k: 'avoid', name: '走勢最弱，先避開', spec: { rs: 'b10' }, why: '走勢在全市場最後 10%。看成績就知道為什麼要避開。' },
];
export const cleanSpec = (s) => Object.fromEntries(Object.keys(FIELDS).filter((k) => s?.[k] && FIELDS[k].opts.some((o) => o.v === s[k])).map((k) => [k, s[k]]));
export const specKey = (s) => Object.entries(cleanSpec(s)).map(([k, v]) => k + '=' + v).join('&');
export const specText = (s) => Object.entries(cleanSpec(s)).map(([k, v]) => `${FIELDS[k].label}${FIELDS[k].opts.find((o) => o.v === v).t}`).join('、') || '全部股票';

// 一張快照裡符合條件的列（索引）
export function pick(m, spec) {
  const fs = Object.entries(spec).map(([k, v]) => FIELDS[k]?.opts.find((o) => o.v === v)?.f).filter(Boolean);
  let out = [];
  for (let i = 0; i < m.id.length; i++) if (fs.every((f) => f(m, i))) out.push(i);
  if (spec.top) out = out.sort((a, b) => m.rs[b] - m.rs[a] || m.va[b] - m.va[a]).slice(0, Number(spec.top));
  return out;
}

// ---------------------------------------------------------------- 過去的成績
// 每個換股日收盤後選、隔天收盤買，每檔一樣重，抱到下一次；沒有符合的股票就放現金。換股的部分扣一趟成本。
function run(months, choose, cost) {
  const nav = [1], net = [], cnt = [];
  let held = new Map(), turn = 0;
  for (const m of months) {
    const lu = new Set(m.lu || []), sel = choose(m).filter((i) => !lu.has(i) || held.has(m.id[i])), w = sel.length ? 1 / sel.length : 0;
    const now = new Map(sel.map((i) => [m.id[i], w]));
    let ch = 0;
    for (const [id, x] of now) ch += Math.abs(x - (held.get(id) || 0));
    for (const [id, x] of held) if (!now.has(id)) ch += x;
    const t = ch / 2; // 買進加賣出的一半
    turn += t;
    const start = nav.at(-1) * (1 - Math.min(1, t) * cost), base = nav.at(-1);
    let v = sel.map(() => w), cash = 1 - w * sel.length;
    for (let k = 0; k < SEG; k++) { let s = cash; v = v.map((x, j) => { const y = x * (1 + m.g[k][sel[j]] / 1000); s += y; return y; }); nav.push(start * s); }
    const tot = nav.at(-1) / start;
    held = new Map(sel.map((i, j) => [m.id[i], v[j] / tot]));
    net.push(nav.at(-1) / base - 1); cnt.push(sel.length);
  }
  return { nav, net, cnt, turn: months.length > 1 ? turn / months.length : 0 };
}
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
export function tstat(a) { if (a.length < 6) return 0; const m = mean(a), sd = Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); return sd > 0 ? (m / sd) * Math.sqrt(a.length) : 0; }
export function drawdown(nav) { let hi = 0, dd = 0; for (const v of nav) { if (v > hi) hi = v; dd = Math.min(dd, v / hi - 1); } return dd; }
const perYear = (nav, n) => (n ? nav.at(-1) ** (12 / n) - 1 : 0);

let memoBase = null;
export function runLab(months, spec, { cost = COST } = {}) {
  const M = months.filter((m) => m.g), n = M.length;
  if (n < 12) return null;
  const s = cleanSpec(spec), a = run(M, (m) => pick(m, s), cost);
  // 全部股票平均與 0050 只跟月份有關，換條件不用重算
  const key = `${n}|${M[0].d}|${M.at(-1).d}|${cost}`;
  if (memoBase?.key !== key) {
    const z = run(M, (m) => m.id.map((_, i) => i), cost), e = [1], en = [];
    for (const m of M) { const b = e.at(-1); for (const r of m.b) e.push(e.at(-1) * (1 + r / 1000)); en.push(e.at(-1) / b - 1); }
    memoBase = { key, avg: { nav: z.nav, net: z.net }, etf: { nav: e, net: en } };
  }
  const { avg, etf } = memoBase, ex0 = a.net.map((x, i) => x - etf.net[i]), exA = a.net.map((x, i) => x - avg.net[i]), h = n >> 1;
  const side = (v) => ({ ann: perYear(v.nav, n), dd: drawdown(v.nav) });
  const years = {};
  M.forEach((m, i) => { const y = m.x.slice(0, 4), r = (years[y] ||= { p: 1, e: 1, a: 1 }); r.p *= 1 + a.net[i]; r.e *= 1 + etf.net[i]; r.a *= 1 + avg.net[i]; });
  const cmp = (ex) => ({ m: mean(ex), t: tstat(ex), win: ex.filter((x) => x > 0).length, h1: mean(ex.slice(0, h)), h2: mean(ex.slice(h)) });
  return {
    n, from: M[0].e, to: M.at(-1).x, dates: [M[0].e, ...M.flatMap((m) => Array.from({ length: SEG }, (_, k) => (k === SEG - 1 ? m.x : null)))],
    list: { nav: a.nav, ...side(a) }, etf: { nav: etf.nav, ...side(etf) }, avg: { nav: avg.nav, ...side(avg) },
    vs0050: cmp(ex0), vsAvg: cmp(exA), cnt: mean(a.cnt), empty: a.cnt.filter((x) => !x).length, turn: a.turn,
    years: Object.entries(years).map(([y, r]) => ({ y, p: r.p - 1, e: r.e - 1, a: r.a - 1 })),
    live: M.map((m, i) => ({ d: m.d, p: a.net[i], e: etf.net[i], a: avg.net[i], n: a.cnt[i] })).filter((x) => x.d >= LIVE_FROM),
  };
}
// 試了 k 種條件之後，t 值要多大才算數（常態雙尾 5% 除以次數）
export function needT(k) {
  const p = 0.025 / Math.max(1, k), t = Math.sqrt(-2 * Math.log(p));
  return t - (2.515517 + 0.802853 * t + 0.010328 * t * t) / (1 + 1.432788 * t + 0.189269 * t * t + 0.001308 * t ** 3);
}

// 開發時已經試過約三十種組合，使用者再試的次數加上去；試愈多，最好的那組愈可能只是湊巧
export const TRIED = 30;
export function verdict(r, tried = 0) {
  const need = needT(TRIED + tried), z = r.vs0050, a = r.vsAvg, both = a.h1 > 0 === a.h2 > 0, out = [];
  const same = Math.abs(z.m) < 0.001 || z.m > 0 !== r.list.ann > r.etf.ann; // 每月平均和累積結果方向不同時，也只能說差不多
  out.push(z.m > 0 && z.t >= need ? { k: 'good', t: '比 0050 好，而且差距不太像運氣。' }
    : z.t <= -2 ? { k: 'bad', t: `輸給 0050${z.t <= -need ? '，而且輸得很穩定' : ''}。` }
      : same ? { k: 'mid', t: '和 0050 差不多。' }
        : z.m > 0 ? { k: 'mid', t: '平均比 0050 好，但差距還在運氣的範圍內，不能當作以後會贏。' } : { k: 'mid', t: '沒有贏過 0050。' });
  out.push(a.m > 0 && a.t >= need ? { k: 'good', t: `比全部股票的平均好${both ? '，前半段和後半段都成立' : '，但主要靠其中一段'}。` }
    : a.m < 0 && a.t <= -need ? { k: 'bad', t: '比全部股票的平均差，而且很穩定，適合拿來避開。' }
      : { k: 'mid', t: a.m > 0.001 ? '比全部股票的平均好一點，但可能只是運氣。' : a.m < -0.001 ? '比全部股票的平均差一點，但可能只是運氣。' : '和全部股票的平均差不多。' });
  if (r.empty) out.push({ k: 'note', t: `有 ${r.empty} 個月沒有符合的股票，那些月當作放現金。` });
  if (r.cnt < 10) out.push({ k: 'note', t: `平均每個月只有 ${r.cnt < 1 ? '不到 1' : Math.round(r.cnt)} 檔，成績容易被一兩檔左右。` });
  return out;
}
// 還沒到下次換股日的這個月，到最新一天為止的報酬（沒扣成本）
export function openMonth(months, market, etf, spec) {
  const m = months.at(-1), a = m && !m.g ? market.dates.indexOf(m.e) : -1, b = market.dates.length - 1;
  if (a < 0) return null;
  const lu = new Set(m.lu || []), sel = pick(m, cleanSpec(spec)), buy = sel.filter((i) => !lu.has(i)), ids = sel.map((i) => String(m.id[i]));
  const total = (list) => { if (!list.length || b <= a) return null; const g = holdReturns(market, list.map((i) => m.id[i]), a, b); return mean(list.map((_, j) => g.reduce((x, s) => x * (1 + s[j] / 1000), 1) - 1)); };
  return { d: m.d, e: m.e, to: market.dates[b], ids, p: total(buy), a: total(m.id.map((_, i) => i)), e50: b > a && [a, b].every((k) => etf?.some((r) => r[0] === market.dates[k])) ? etfReturns(etf, market.dates, a, b).reduce((x, r) => x * (1 + r / 1000), 1) - 1 : null };
}

// ---------------------------------------------------------------- 勝算卡
// 三件事各分幾格：走勢五格、營收三格、波動三格。金融股的月營收含投資損益，連續衰退不算
export const oddsCell = ({ rs, y3, y2, vo, fin = false }) => (rs == null || vo == null ? null
  : [rs <= 10 ? 0 : rs <= 30 ? 1 : rs < 70 ? 2 : rs < 90 ? 3 : 4, y3 != null && y3 > 20 ? 2 : !fin && y2 != null && y2 < 0 ? 0 : 1, vo < 100 / 3 ? 0 : vo < 200 / 3 ? 1 : 2]);
const RS_T = ['走勢在最弱的 10%', '走勢偏弱', '走勢中等', '走勢偏強', '走勢在最強的 10%'], REV_T = ['營收連 2 個月比去年少', '營收普通', '營收連 3 個月年增逾 20%'], VO_T = ['波動小', '波動中等', '波動大'];
export const cellText = (c) => [RS_T[c[0]], REV_T[c[1]], VO_T[c[2]]].join('、');
// table：data/odds.json。樣本少的格子往全部平均靠一點（加 50 筆平均值）
export function oddsOf(table, cell) {
  const r = cell && table?.cells?.[cell.join('')];
  if (!r) return null;
  const [n, up, dn, half] = r, a = table.all, mix = (k, p) => (k + 50 * p) / (n + 50);
  return { n, cell, up: mix(up, a.up), dn: mix(dn, a.dn), half: mix(half, a.half), all: a };
}
