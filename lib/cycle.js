// 產業景氣：一群公司合起來的營收、毛利率、法人、股價，整理成五種狀態。純計算，可在 Node 測試。
// 營收用「最近三個月合計」比去年同期，再和更早的三個月比，看是變好還是變差。先加總再算年增，小公司的暴增不會把整個產業拉歪。
import { singles } from './chain.js';
import { cumulate } from './flow.js';
const back = (ym, n) => { const k = +ym.slice(0, 4) * 12 + +ym.slice(5, 7) - 1 - n; return `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}`; };
const pct = (a, b) => (b > 0 ? (a / b - 1) * 100 : null);
const med = (a) => { const s = a.filter(Number.isFinite).sort((x, y) => x - y), n = s.length; return n ? (s[(n - 1) >> 1] + s[n >> 1]) / 2 : null; };

// 一家公司從 ym 往回 n 個月的 [合計, 去年同期合計]；任何一個月缺就不算
export function sum3(rev, id, ym, from = 0, n = 3) {
  let a = 0, b = 0;
  for (let i = from; i < from + n; i++) { const v = rev['rev:' + back(ym, i)]?.[id]; if (!v || v[0] == null || !(v[0] >= 0) || !(v[2] > 0)) return null; a += v[0]; b += v[2]; }
  return [a, b];
}
// 一群公司的營運。q：最新一季的序號（年*4+季-1），不給就用多數公司最新的一季
export function groupOps(ids, { rev, fq, ym, q = null }) {
  let A = 0, B = 0, C = 0, D = 0, up = 0, n = 0; const mon = [];
  for (const id of ids) {
    const x = sum3(rev, id, ym), y = sum3(rev, id, ym, 3); if (!x || !y) continue;
    n++; A += x[0]; B += x[1]; C += y[0]; D += y[1]; if (x[0] > x[1]) up++;
  }
  for (let i = 5; i >= 0; i--) { let a = 0, b = 0; for (const id of ids) { const v = rev['rev:' + back(ym, i)]?.[id]; if (v && v[0] != null && v[2] > 0) { a += v[0]; b += v[2]; } } mon.push([back(ym, i), pct(a, b)]); }
  const S = ids.map((id) => singles(fq, id).filter((s) => s.rev > 0 && s.gp != null)).filter((s) => s.length); // 金融、部分公司沒有毛利
  const ks = S.map((s) => s.at(-1).k), k = q ?? (ks.length ? med(ks) | 0 : null);
  const at = (kk) => { let g = 0, r = 0, m = 0; for (const s of S) { const a = s.find((x) => x.k === kk), z = s.find((x) => x.k === kk - 4); if (a && z) { const t = kk === k ? a : a; g += t.gp; r += t.rev; m++; } } return m >= Math.max(2, ids.length * 0.3) && r > 0 ? (g / r) * 100 : null; };
  const same = (kk) => { let g = 0, r = 0; for (const s of S) { const a = s.find((x) => x.k === k), z = s.find((x) => x.k === kk); if (a && z) { g += z.gp; r += z.rev; } } return r > 0 ? (g / r) * 100 : null; };
  const gm = k == null ? null : at(k), gy = gm == null ? null : same(k - 4), gq = gm == null ? null : same(k - 1);
  return { n, all: ids.length, ym, now: pct(A, B), was: pct(C, D), up: n ? (up / n) * 100 : null, mon, gm, dgm: gy == null || gm == null ? null : gm - gy, dgq: gq == null || gm == null ? null : gm - gq, k, ql: k == null ? '' : `${Math.floor(k / 4)}Q${(k % 4) + 1}` };
}
export const STATES = {
  grow: ['持續擴張', '連兩期營收年增一成以上，過半公司成長，毛利率沒有明顯變差'],
  up: ['營運改善', '營收成長，而且比前一期更快，或毛利率變好'],
  turn: ['初步復甦', '營收剛由減少轉為增加，或衰退明顯縮小'],
  mix: ['訊號分歧', '有好有壞，例如營收還在成長但變慢、毛利率下滑'],
  weak: ['持續疲弱', '營收比去年少，而且沒有好轉'],
};
export function stateOf(o) {
  const { now, was, up, dgm } = o; if (now == null || was == null || o.n < 3 || o.n < o.all / 2) return null; // 有營收可比的不到三家或不到一半，不下結論
  if (now > 0 && was <= 0) return 'turn';
  if (now <= 0) return now - was >= 5 ? 'turn' : 'weak';
  if (now >= 10 && was >= 10 && up >= 50 && !(dgm < -1)) return 'grow';
  if (now - was >= 3 || dgm >= 0.5) return up >= 40 ? 'up' : 'mix';
  return 'mix';
}
export { back as monthBack, med };

// ---------------------------------------------------------------- 股價、法人、資金
const DAY = (market, n, skip = 0) => { const P = market.prices, e = P.length - skip; return P.slice(Math.max(0, e - n), e); };
const isStock = (id) => /^[1-9]\d{3}$/.test(id);
// 每檔近 n 天漲跌與成交金額（元），以及全市場平均。平均用等權，和其他頁「比大盤」的算法一致
export function moves(market, n = 20) {
  const D = DAY(market, n), out = {}, all = []; if (D.length < n) return null;
  for (const id of Object.keys(D.at(-1))) { if (!isStock(id)) continue; let r = 1, a = 0, k = 0; for (const d of D) { const p = d[id]; if (!p) continue; k++; r *= 1 + (Number.isFinite(p[2]) ? p[2] : 0); a += p[0] * p[1] * 1000; } if (k < n * 0.8) continue; out[id] = { r: (r - 1) * 100, amt: a }; all.push((r - 1) * 100); }
  return { by: out, avg: all.reduce((x, y) => x + y, 0) / (all.length || 1), amt: Object.values(out).reduce((s, x) => s + x.amt, 0) };
}
export function strength(ids, mv) { const l = ids.map((id) => mv?.by[id]).filter(Boolean); return l.length >= 2 ? { ex: l.reduce((s, x) => s + x.r, 0) / l.length - mv.avg, up: (l.filter((x) => x.r > mv.avg).length / l.length) * 100, n: l.length } : null; }
// 外資加投信近 20 天買賣超金額，占同期成交金額的比例。cum：flow.js 的 cumulate（外資、投信各一份）
export function instShare(ids, cums, mv) { let net = 0, amt = 0; for (const id of ids) { const m = mv?.by[id]; if (!m) continue; amt += m.amt; for (const c of cums) net += c[id]?.amt || 0; } return amt > 0 ? { net, pct: (net / amt) * 100 } : null; }
// 成交比重：近 20 天和更早 40 天比，錢是不是正在往這裡移動
export function flowShare(market, groups, { n = 20, base = 40 } = {}) {
  const now = DAY(market, n), old = DAY(market, base, n); if (now.length < n || old.length < base * 0.6) return [];
  const amt = (D) => { const m = {}; let t = 0; for (const d of D) for (const id in d) { if (!isStock(id)) continue; const v = d[id][0] * d[id][1] * 1000; m[id] = (m[id] || 0) + v; t += v; } return { m, t }; };
  const A = amt(now), B = amt(old), mv = moves(market, n);
  return groups.map((g) => { const s = (x) => (g.ids.reduce((a, id) => a + (x.m[id] || 0), 0) / x.t) * 100, a = s(A), b = s(B), st = strength(g.ids, mv); return { ...g, share: a, was: b, chg: b > 0 ? (a / b - 1) * 100 : null, ex: st?.ex ?? null, up: st?.up ?? null }; }).filter((x) => x.chg != null && x.ex != null);
}
export const FLOWS = { in: ['資金進來，股價也強', '成交比重增加，漲幅贏過市場'], trap: ['資金進來，股價卻弱', '成交比重增加，但漲得比市場少，常是賣壓'], calm: ['股價強，成交沒跟上', '漲幅贏過市場，成交比重減少'], out: ['資金離開', '成交比重和漲幅都落後'] };
export const flowOf = (x) => (x.chg >= 0 ? (x.ex >= 0 ? 'in' : 'trap') : x.ex >= 0 ? 'calm' : 'out');

// 轉折：和三個月前比，換了狀態，或法人、股價剛轉向。列出原因，不給分數
export function turns(now, old, { inst, instOld, st, stOld } = {}) {
  const s1 = stateOf(now), s0 = old && stateOf(old), good = [], bad = [];
  if (s0 && s1) {
    if (now.now > 0 && old.now <= 0) good.push('營收由減少轉為增加'); if (now.now <= 0 && old.now > 0) bad.push('營收由增加轉為減少');
    if (now.dgm != null && old.dgm != null && now.k !== old.k) { if (now.dgm > 0.3 && old.dgm <= 0) good.push('毛利率由退步轉為進步'); if (now.dgm < -0.3 && old.dgm >= 0) bad.push('毛利率由進步轉為退步'); }
  }
  if (inst && instOld) { if (inst.pct > 0.5 && instOld.pct <= 0) good.push('法人由賣轉買'); if (inst.pct < -0.5 && instOld.pct >= 0) bad.push('法人由買轉賣'); }
  if (st && stOld) { if (st.ex > 1 && stOld.ex <= 0) good.push('股價由弱轉強'); if (st.ex < -1 && stOld.ex >= 0) bad.push('股價由強轉弱'); }
  return { from: s0, to: s1, changed: !!(s0 && s1 && s0 !== s1), good, bad };
}
// 過去準不準（scripts/check-cycle.mjs，2019/7～2026/9，28 個官方產業別，之後三個月和全市場平均比，百分點；win 是贏過平均的比例）
// 用官方產業別驗證，不用自己整理的 18 個主題：主題是 2026 年才挑的，拿來算過去會太好看
export const PAST = { grow: [0.0, 47], up: [-1.3, 38], turn: [-0.5, 45], mix: [-2.1, 36], weak: [-2.6, 34], base: [-1.3, 40], better: [-1.2, 43], worse: [-2.8, 36], in: [0.4, 45], trap: [-3.7, 31], shareUp: [-0.6, 41] };
// 個股多重訊號（2022/10～2026/9，之後三個月比全市場平均多幾個百分點、贏過平均的比例、分前後兩半）
export const PAST_MULTI = { all: [4.3, 43, 4.3, 5.2, 1189], F: [2.0, 41], C: [1.3, 41], T: [3.2, 42], FT: [4.1, 42], none: [-1.6, 36] };

// 多重訊號：基本面、籌碼、技術三件事同時轉好的公司
//   基本面：近三月營收比去年多、而且比前一期快，毛利率也比去年同季高
//   籌碼：近 20 天外資加投信買超，占成交金額 2% 以上
//   技術：走勢（近 60 日為主）排在全市場前三成，而且在月線之上
export function multi(ids, { rev, fq, ym, mv, cums, rs, ma }) {
  const out = [];
  for (const id of ids) {
    const m = mv?.by[id]; if (!m || m.amt / 20 < 2e7) continue;
    const a = sum3(rev, id, ym), b = sum3(rev, id, ym, 3), q = singles(fq, id), z = q.at(-1), y = z && q.find((x) => x.k === z.k - 4);
    const now = a ? pct(...a) : null, was = b ? pct(...b) : null, g = (s) => (s?.rev > 0 && s.gp != null ? (s.gp / s.rev) * 100 : null), dgm = z && y && g(z) != null && g(y) != null ? g(z) - g(y) : null;
    const net = cums.reduce((s, c) => s + (c[id]?.amt || 0), 0), chip = cums.length && m.amt > 0 ? (net / m.amt) * 100 : null, r = rs?.[id]?.rs ?? null, on = ma?.(id);
    out.push({ id, now, was, dgm, chip, rs: r, on, r20: m.r, F: now != null && was != null && dgm != null ? now > 0 && now > was && dgm > 0 : null, C: chip == null ? null : chip >= 2, T: r == null || on == null ? null : r >= 70 && on });
  }
  return out;
}

// 外資、投信在這段行情最後 n 個交易日的買賣超。日期要對得上：法人資料比行情晚公布，直接取「最後 20 筆」會和股價差一天。
// 名單裡沒有這檔、但上市上櫃都抓到了，代表那天法人沒有交易，算 0，不是缺資料。回傳 [] 代表天數不夠
export function instCum(days, market, n = 20) {
  const want = new Set(market.dates.slice(-n)), d = days.filter((x) => want.has(x.date));
  return d.length >= n * 0.75 ? ['f', 't'].map((who) => cumulate(d, market, { who, n })) : [];
}
