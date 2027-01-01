// 營運轉折與「有什麼變了」。純計算，可在 Node 測試。
// 比較的基準直接用電腦裡已有的行情、法人、營收、季報回推到那一天，不必等快照慢慢累積。
// 回推只用那一天已經公布的月營收（次月 10 日）和季報（法定期限），不會偷看後來的數字。
import { singles } from './chain.js';
import { sum3, monthBack, groupOps, stateOf, moves, strength, instShare, instCum, multi } from './cycle.js';
import { rsRanks, breadthSeries } from './pulse.js';
const yoy = (v) => (v && v[0] != null && v[2] > 0 ? (v[0] / v[2] - 1) * 100 : null), pct = (p) => (p ? (p[0] / p[1] - 1) * 100 : null);
const gm = (s) => (s?.rev > 0 && s.gp != null ? (s.gp / s.rev) * 100 : null);

// 2019 年 7 月起 87 期，每月 13 日後第一個交易日判斷、隔天收盤買、抱 60 個交易日，和同一天合格股票的平均比（未扣成本）
// [平均多幾個百分點, 贏的期數, t 值（三個錯開的樣本平均）, 平均每期裡有多少比例的股票贏過平均]；共 87 期
export const TURNS = {
  warm: ['連續回溫', '單月營收年增率連三個月往上', [3.6, 70, 4.0, 45]],
  fast: ['加速成長', '近三月營收比去年多，而且年增率比前三個月快 10 個百分點以上', [2.5, 71, 4.7, 42]],
  margin: ['毛利連升', '毛利率連兩季往上', [0.9, 54, 2.0, 40]],
  plus: ['營收轉正', '單月營收由年減變年增', [0.5, 57, 0.8, 40]],
  profit: ['本業轉盈', '單季本業由虧轉賺', [0.9, 49, 1.1, 38]],
  split: ['獲利背離', '營收比去年同季多，本業獲利反而變少', [-1.2, 27, -2.2, 36]],
};
export const TURN_N = 87;
// 有沒有用：t 值 3 以上才說「有差」，2 左右說「有一點差別」，其餘看不出來
export const turnWord = (k) => { const [a, , t] = TURNS[k][2]; return Math.abs(t) >= 3 ? 'yes' : Math.abs(t) >= 2 ? 'some' : 'no'; };

const season = (d) => { const y = +d.slice(0, 4), x = d.slice(5); return x >= '11-15' ? y * 4 + 2 : x >= '08-15' ? y * 4 + 1 : x >= '05-16' ? y * 4 : x >= '04-01' ? y * 4 - 1 : y * 4 - 2; };
// 那一天已經公布的最新月份、季別
export function knownAt(date, rev, fq, min = 1000) {
  const lim = monthBack(date.slice(0, 7), +date.slice(8) > 10 ? 1 : 2), q = season(date);
  const ym = Object.keys(rev).filter((k) => k.startsWith('rev:') && k.slice(4) <= lim && Object.keys(rev[k]).length >= min).map((k) => k.slice(4)).sort().at(-1) || null;
  return { ym, fq: Object.fromEntries(Object.entries(fq).filter(([k]) => +k.slice(3, 7) * 4 + +k.slice(8) - 1 <= q)) };
}
export function turnsOf(id, { rev, fq, ym }) {
  const mon = ym ? [0, 1, 2, 3].map((i) => yoy(rev['rev:' + monthBack(ym, i)]?.[id])) : [], now = ym ? pct(sum3(rev, id, ym)) : null, was = ym ? pct(sum3(rev, id, ym, 3)) : null;
  const q = singles(fq, id), z = q.at(-1), at = (n) => z && q.find((x) => x.k === z.k - n), p = at(1), g = [z, p, at(2)].map(gm), y = at(4), out = [];
  if (mon.length === 4 && mon.every((x) => x != null) && mon[0] > mon[1] && mon[1] > mon[2] && mon[2] > mon[3]) out.push('warm');
  if (now > 0 && was != null && now - was >= 10) out.push('fast');
  if (g.every((x) => x != null) && g[0] > g[1] && g[1] > g[2]) out.push('margin');
  if (mon[0] > 0 && mon[1] != null && mon[1] <= 0) out.push('plus');
  if (z?.op > 0 && p?.op != null && p.op < 0) out.push('profit');
  if (z && y && z.rev > y.rev && z.op != null && y.op != null && z.op < y.op) out.push('split');
  return { f: out, mon, now, was, gm: g[0], dgm: z && y && gm(z) != null && gm(y) != null ? gm(z) - gm(y) : null, ql: z?.label || '' };
}

// 某一天（行情的第 k 天）的樣子。groups：[{ name, ids }]；ids：要逐檔看的股票（自選與持股）；odd：金融、建商不看營運
export function dayView(market, k, { days, rev, fq, groups, ids, odd = () => false }) {
  const m = { dates: market.dates.slice(0, k + 1), prices: market.prices.slice(0, k + 1) }; if (m.dates.length < 21) return null;
  const date = m.dates.at(-1), kn = knownAt(date, rev, fq), base = { rev, fq: kn.fq, ym: kn.ym }, mv = moves(m, 20), cums = instCum(days, m), rs = m.dates.length >= 61 ? rsRanks(m) : {};
  const P = m.prices.slice(-20), ma = (id) => { let c = 1, s = 1, n = 1; for (let i = P.length - 1; i > 0; i--) { const p = P[i]?.[id]; if (!p) return null; c /= 1 + (Number.isFinite(p[2]) ? p[2] : 0); s += c; n++; } return n < 20 ? null : 1 >= s / n; };
  const b = breadthSeries({ dates: m.dates.slice(-22), prices: m.prices.slice(-22) }).at(-1) || null;
  const G = Object.fromEntries(groups.map((g) => { const l = g.ids.filter((id) => !odd(id)); return [g.name, { s: kn.ym && l.length ? stateOf(groupOps(l, base)) : null, ex: strength(g.ids, mv)?.ex ?? null, inst: cums.length ? instShare(g.ids, cums, mv)?.pct ?? null : null }]; }));
  const S = Object.fromEntries(ids.map((id) => { const x = mv?.by[id], chip = x && cums.length && x.amt > 0 ? (cums.reduce((s, c) => s + (c[id]?.amt || 0), 0) / x.amt) * 100 : null; return [id, { f: odd(id) ? [] : turnsOf(id, base).f, chip, rs: rs[id]?.rs ?? null, on: ma(id) }]; }));
  return { date, ym: kn.ym, breadth: b, G, S };
}
// 往回找基準日：上一個交易日、一週前、一個月前。找不到就回傳 -1
export function baseIndex(dates, mode) {
  const last = dates.length - 1; if (mode === 'day') return last - 1; const t = new Date(Date.parse(dates[last]) - (mode === 'month' ? 30 : 7) * 864e5).toISOString().slice(0, 10);
  let k = last; while (k >= 0 && dates[k] > t) k--; return k;
}
const RANK = { weak: 0, mix: 1, turn: 2, up: 3, grow: 4 };
export function changes(now, old) {
  const groups = [], stocks = [];
  for (const [name, x] of Object.entries(now.G)) {
    const y = old.G[name]; if (!y) continue; const why = [];
    if (x.s && y.s && x.s !== y.s) why.push({ up: RANK[x.s] > RANK[y.s], from: y.s, to: x.s });
    if (x.inst != null && y.inst != null) { if (x.inst > 0.5 && y.inst <= 0) why.push({ up: true, t: '法人由賣轉買' }); if (x.inst < -0.5 && y.inst >= 0) why.push({ up: false, t: '法人由買轉賣' }); }
    if (x.ex != null && y.ex != null) { if (x.ex > 1 && y.ex <= 0) why.push({ up: true, t: '股價由弱轉強' }); if (x.ex < -1 && y.ex >= 0) why.push({ up: false, t: '股價由強轉弱' }); }
    if (why.length) groups.push({ name, why });
  }
  for (const [id, x] of Object.entries(now.S)) {
    const y = old.S[id]; if (!y) continue; const why = x.f.filter((k) => !y.f.includes(k)).map((k) => ({ up: k !== 'split', k }));
    for (const k of y.f) if (!x.f.includes(k) && ['warm', 'fast', 'margin'].includes(k)) why.push({ up: false, t: `不再${TURNS[k][0]}` });
    if (x.chip != null && y.chip != null) { if (x.chip >= 2 && y.chip <= 0) why.push({ up: true, t: '法人由賣轉買' }); if (x.chip <= -2 && y.chip >= 0) why.push({ up: false, t: '法人由買轉賣' }); }
    if (x.on != null && y.on != null && x.on !== y.on) why.push({ up: x.on, t: x.on ? '站回月線' : '跌破月線' });
    if (x.rs != null && y.rs != null) { if (x.rs >= 70 && y.rs < 70) why.push({ up: true, t: `走勢進前三成（${x.rs}）` }); if (x.rs <= 10 && y.rs > 10) why.push({ up: false, t: '走勢掉到最弱一成' }); }
    if (why.length) stocks.push({ id, why });
  }
  return { groups, stocks };
}
// 哪些 ETF 在這段期間調整了這幾檔：[{ id, fund, d, kind }]。add、cut 是扣掉申購贖回之後的真加減碼
export function etfMoves(w, ids, since) {
  const own = new Set(ids), out = [];
  for (const [fund, h] of Object.entries(w || {})) for (const l of h.log || []) { if (l.d <= since) continue; for (const k of ['new', 'out', 'add', 'cut']) for (const r of l[k] || []) if (own.has(r[0])) out.push({ id: r[0], fund, d: l.d, kind: k, v: r[1] }); }
  return out.sort((a, b) => b.d.localeCompare(a.d) || ['new', 'out', 'add', 'cut'].indexOf(a.kind) - ['new', 'out', 'add', 'cut'].indexOf(b.kind));
}
