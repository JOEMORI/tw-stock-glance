// 族群關係檢查：圖解裡「A 會影響 B」是依產業關係寫的，這支用七年資料看股價和營收有沒有先後。
// 用法：node scripts/check-links.mjs [--write] [月營收檔.json]
//   股價：data/lab.json.gz（2019 年 7 月起，每月切四段、每段約一週，日均成交 2,000 萬以上的股票）
//   營收：選填（沒給就保留上次的營收結果），{ 'YYYY-MM': { 代號: [當月, 上月, 去年同月, …] } }，公開資訊觀測站的月營收，格式同 backfill.parseMopsRev
// 做法：族群報酬 = 成分股平均 − 同一批股票的全市場平均。B 下一期 = 常數 + β × A 這一期 + γ × B 這一期，看 β 的 t 值
//（控制 B 自己的慣性；標準誤用異質變異穩健）。兩族群共有的股票從 A 拿掉。
// 門檻先寫死再看結果：每條關係測「一週」和「一個月」兩種，等於測了近 60 次，t 要 3.1 以上才不會是碰巧（5% ÷ 56 次）。
//   lead：t ≥ 3.1、前後兩半都是正的、反方向的 t 小於 2；hint：t ≥ 2、前後兩半都是正的；其他一律「看不出先後」。
// 限制：成分股是現在的名單，過去的強弱會被「後來紅起來的公司」拉高；常數項只能扣掉平均的部分。
import fs from 'node:fs';
import zlib from 'node:zlib';
import { MAPS, LINKS, countIds } from '../lib/group-map.js';

const avg = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const med = (a) => { const s = a.slice().sort((x, y) => x - y), k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; };
export function corr(x, y) {
  const p = x.map((v, i) => [v, y[i]]).filter((r) => r[0] != null && r[1] != null), mx = avg(p.map((r) => r[0])), my = avg(p.map((r) => r[1]));
  let c = 0, a = 0, b = 0;
  for (const [u, v] of p) { c += (u - mx) * (v - my); a += (u - mx) ** 2; b += (v - my) ** 2; }
  return a && b ? c / Math.sqrt(a * b) : null;
}
const inv3 = (m) => {
  const [[a, b, c], [d, e, f], [g, h, i]] = m, A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, D = a * A + b * B + c * C;
  return [[A, -(b * i - c * h), b * f - c * e], [B, a * i - c * g, -(a * f - c * d)], [C, -(a * h - b * g), a * e - b * d]].map((r) => r.map((x) => x / D));
};
// y(下一期) 對 [1, x(這一期), y(這一期)] 的迴歸。回傳 { t, beta, n, after }；after：x 最強三成之後，y 比平常多多少
export function lead(x, y, min = 24) {
  const R = [];
  for (let i = 0; i + 1 < x.length; i++) if (x[i] != null && y[i] != null && y[i + 1] != null) R.push([1, x[i], y[i], y[i + 1]]);
  if (R.length < min) return null;
  const X = [0, 1, 2], M = X.map((a) => X.map((b) => R.reduce((s, r) => s + r[a] * r[b], 0))), I = inv3(M), xy = X.map((a) => R.reduce((s, r) => s + r[a] * r[3], 0));
  const be = X.map((a) => X.reduce((s, b) => s + I[a][b] * xy[b], 0));
  const S = X.map(() => [0, 0, 0]);
  for (const r of R) { const e = r[3] - X.reduce((s, a) => s + be[a] * r[a], 0); for (const a of X) for (const b of X) S[a][b] += e * e * r[a] * r[b]; }
  let v = 0;
  for (const a of X) for (const b of X) v += I[1][a] * S[a][b] * I[b][1];
  const cut = R.map((r) => r[1]).sort((a, b) => a - b)[Math.floor(R.length * 0.7)], hi = R.filter((r) => r[1] >= cut).map((r) => r[3]);
  return { t: be[1] / Math.sqrt(v), beta: be[1], n: R.length, after: avg(hi) - avg(R.map((r) => r[3])), times: hi.length };
}
export const verdictOf = (f, a, b, rev) => (!f || !a || !b ? 'few' : f.t >= 3.1 && a.t > 0 && b.t > 0 && !(rev?.t >= 2) ? 'lead' : f.t >= 2 && a.t > 0 && b.t > 0 ? 'hint' : 'none');
const half = (x) => [x.slice(0, x.length >> 1), x.slice(x.length >> 1)];
const test = (x, y, min) => { const [xa, xb] = half(x), [ya, yb] = half(y), f = lead(x, y, min), a = lead(xa, ya, min >> 1), b = lead(xb, yb, min >> 1), r = lead(y, x, min); return { ...f, t1: a?.t, t2: b?.t, back: r?.t, v: verdictOf(f, a, b, r) }; };

// 一個月的測試：四週一組，從第 1、2、3、4 週開始切各算一次，取中位數。
// 只用一種切法時「AI 伺服器 → 散熱」的 t 是 3.61，換起點就剩 1.87 到 2.45，所以不能只看一種
const testM = (wa, wb) => {
  const l = [0, 1, 2, 3].map((o) => test(byMonth(wa, o), byMonth(wb, o), 24)).filter((x) => x.t != null && x.t1 != null && x.t2 != null);
  if (l.length < 4) return { v: 'few' };
  const g = (k) => med(l.map((x) => x[k])), o = { t: g('t'), t1: g('t1'), t2: g('t2'), back: g('back'), after: avg(l.map((x) => x.after)), times: Math.round(avg(l.map((x) => x.times))), range: l.map((x) => x.t) };
  return { ...o, v: verdictOf({ t: o.t }, { t: o.t1 }, { t: o.t2 }, { t: o.back }) };
};
// 每一段每個族群的超額報酬（%）。少於 3 檔的那段不算
export function groupSeries(months, ids) {
  const set = new Set(ids.map(Number)), out = [];
  for (const m of months) {
    if (!m.g) continue;
    const at = m.id.flatMap((id, i) => (set.has(id) ? [i] : []));
    for (const g of m.g) out.push(at.length >= 3 ? (avg(at.map((i) => g[i])) - avg(g)) / 10 : null);
  }
  return out;
}
export const byMonth = (w, off = 0) => Array.from({ length: Math.floor((w.length - off) / 4) }, (_, i) => { const p = w.slice(off + i * 4, off + i * 4 + 4); return p.some((x) => x == null) ? null : p.reduce((s, x) => s + x, 0); });
// ---------- 營收 ----------
// 每季營收年增（成分股中位數 − 全市場中位數）的變化，單位百分點。off：從第幾個月開始三個月一組
function revSeries(rev, off) {
  const ms = Object.keys(rev).sort(), yoy = [], lab = [];
  for (let i = off; i + 2 < ms.length; i += 3) {
    const q = ms.slice(i, i + 3), o = {};
    for (const id of Object.keys(rev[q[2]])) { const r = q.map((m) => rev[m][id]); if (r.every((v) => v && v[0] > 0 && v[2] > 0)) o[id] = (r.reduce((a, v) => a + v[0], 0) / r.reduce((a, v) => a + v[2], 0) - 1) * 100; }
    yoy.push(o); lab.push(q[0]);
  }
  const all = yoy.map((o) => med(Object.values(o)));
  return { lab, of: (ids) => { const l = yoy.map((o, i) => { const v = ids.map((id) => o[id]).filter((x) => x != null); return v.length >= 3 ? med(v) - all[i] : null; }); return l.slice(1).map((x, i) => (x == null || l[i] == null ? null : x - l[i])); } };
}
const rank = (a) => { const s = a.map((v, i) => [v, i]).sort((x, y) => x[0] - y[0]), r = []; for (let i = 0; i < s.length;) { let j = i; while (j < s.length && s[j][0] === s[i][0]) j++; for (let k = i; k < j; k++) r[s[k][1]] = (i + j - 1) / 2; i = j; } return r; };
// A 這一季和 B 下一季的等級偏相關（扣掉 B 自己這一季）。季數少、極端值多，所以用等級，不用迴歸的 t：
// 用迴歸時隨便配對也有 9.8% 達到 t ≥ 2（應該約 2.5%），太寬鬆
export function revLead(x, y, min = 16) {
  const p = [];
  for (let i = 0; i + 1 < x.length; i++) if (x[i] != null && y[i] != null && y[i + 1] != null) p.push([x[i], y[i + 1], y[i]]);
  if (p.length < min) return null;
  const [a, b, c] = [0, 1, 2].map((k) => rank(p.map((r) => r[k]))), ab = corr(a, b), ac = corr(a, c), bc = corr(b, c);
  return (ab - ac * bc) / Math.sqrt((1 - ac * ac) * (1 - bc * bc));
}
const med3 = (f) => { const l = [0, 1, 2].map(f).filter((v) => v != null); return l.length === 3 ? med(l) : null; }; // 三種起點取中位數
const seeded = (k) => () => { k = (k * 48271) % 2147483647; return k / 2147483647; };
const mix = (n, rnd) => { const p = [...Array(n).keys()]; for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; } return p; };
// 對照：把 A 的季別打亂 5,000 次，看碰巧能到多高。確定：機率小於 5% ÷ 條數，前後兩半和拿掉任何一年都還有 0.2 以上；跡象：機率小於 5%
export const revVerdict = (v, p, halves, years, n) => (v == null ? 'few' : p < 0.05 / n && Math.min(...halves, ...years) >= 0.2 ? 'lead' : p < 0.05 ? 'hint' : 'none');

if (process.argv[1]?.endsWith('check-links.mjs')) {
  const months = JSON.parse(zlib.gunzipSync(fs.readFileSync(new URL('../data/lab.json.gz', import.meta.url)))).months.filter((m) => m.g);
  const ids = Object.fromEntries(MAPS.map((m) => [m.name, countIds(m)])), revFile = process.argv.slice(2).find((x) => x.endsWith('.json'));
  const old = (await import('../lib/link-check.js')).LINK_CHECK, rev = revFile ? JSON.parse(fs.readFileSync(revFile, 'utf8')) : null, R = rev && [0, 1, 2].map((o) => revSeries(rev, o));
  const S = R && Object.fromEntries(MAPS.map((m) => [m.name, R.map((q) => q.of(ids[m.name]))])), rnd = seeded(20261225), names = MAPS.map((m) => m.name), nul = [];
  while (R && nul.length < 5000) { const [a, b] = mix(names.length, rnd).map((i) => names[i]), k = Math.min(...S[a].map((x) => x.length)), p = mix(k, rnd), v = med3((o) => revLead(p.map((i) => S[a][o][i]), S[b][o].slice(0, k))); if (v != null) nul.push(v); }
  const revPair = (a, b) => {
    const A = R.map((q) => q.of(ids[a].filter((x) => !ids[b].includes(x)))), B = S[b], v = med3((o) => revLead(A[o], B[o])), h = A[0].length >> 1;
    if (v == null) return { v: 'few' };
    const half = [[0, h], [h, 99]].map(([s, e]) => med3((o) => revLead(A[o].slice(s, e), B[o].slice(s, e), 10)) ?? -1);
    const years = [...new Set(R[0].lab.map((l) => l.slice(0, 4)))].map((y) => med3((o) => revLead(A[o].map((x, i) => (R[o].lab[i + 1].startsWith(y) ? null : x)), B[o])) ?? 1);
    const p = nul.filter((x) => x >= v).length / nul.length;
    return { v: revVerdict(v, p, half, years, LINKS.length), r: v, p, half, worst: Math.min(...years), back: med3((o) => revLead(B[o], A[o])) };
  };
  const pair = (a, b) => {
    const A = ids[a].filter((x) => !ids[b].includes(x)), wa = groupSeries(months, A), wb = groupSeries(months, ids[b]);
    return { same: corr(wa, wb), w: test(wa, wb, 60), m: testM(wa, wb) };
  };
  const f = (x, d = 2) => (x == null || Number.isNaN(x) ? '–' : (x >= 0 ? '+' : '') + x.toFixed(d));
  const all = names.flatMap((a) => names.filter((b) => b !== a).map((b) => pair(a, b)));
  const share = (k, t) => { const l = all.filter((p) => p[k]?.t != null); return `${Math.round((l.filter((p) => p[k].t >= t).length / l.length) * 1000) / 10}%（${l.length} 對）`; };
  console.log(`期間 ${months[0].d} 到 ${months.at(-1).x}，${months.length} 個月。所有族群兩兩配對，t ≥ 2 的比例：一週 ${share('w', 2)}、一個月 ${share('m', 2)}；t ≥ 3.1：一個月 ${share('m', 3.1)}`);
  if (R) console.log(`營收 ${Object.keys(rev).sort()[0]} 到 ${Object.keys(rev).sort().at(-1)}，${R[0].lab.length} 季；打亂重排時碰巧超過的門檻：5% ${f(nul.slice().sort((a, b) => a - b)[Math.floor(nul.length * 0.95)])}`);
  const links = {};
  for (const [a, b] of LINKS) {
    const p = pair(a, b), q = R ? revPair(a, b) : null, best = [['一週', p.w], ['一個月', p.m]].filter((x) => ['lead', 'hint'].includes(x[1].v)).sort((x, y) => (y[1].v === 'lead') - (x[1].v === 'lead') || y[1].t - x[1].t)[0];
    links[`${a}>${b}`] = { same: Math.round(p.same * 100) / 100, v: best ? best[1].v : p.w.v === 'few' ? 'few' : 'none', ...(best ? { in: best[0], after: Math.round(best[1].after * 10) / 10, times: best[1].times } : {}), ...(R ? (({ v, r }) => (['lead', 'hint'].includes(v) ? { rev: v, revR: Math.round(r * 100) / 100 } : { rev: v }))(q) : (({ rev: v, revR }) => (v ? { rev: v, ...(revR != null ? { revR } : {}) } : {}))(old.links[`${a}>${b}`] || {})) };
    console.log(`${a} → ${b}｜同週 ${f(p.same)}｜一週 t ${f(p.w.t)}（${f(p.w.t1)} / ${f(p.w.t2)}，反向 ${f(p.w.back)}）${p.w.v}｜一個月 t ${f(p.m.t)}（${f(p.m.t1)} / ${f(p.m.t2)}，反向 ${f(p.m.back)}）四種起點 ${(p.m.range || []).map((x) => f(x, 1)).join(' ')}，之後 ${f(p.m.after, 1)}% ${p.m.v}${q ? `｜營收 下一季 ${f(q.r)}（碰巧的機率 ${q.p?.toFixed(4)}，兩半 ${q.half?.map((x) => f(x)).join(' / ')}，拿掉一年最差 ${f(q.worst)}，反向 ${f(q.back)}）${q.v}` : ''}`);
  }
  if (process.argv.includes('--write')) {
    const file = new URL('../lib/link-check.js', import.meta.url), src = fs.readFileSync(file, 'utf8'), head = src.slice(0, src.indexOf('export const LINK_CHECK')), tail = src.slice(src.indexOf('// 一條關係的檢查結果'));
    const n = Object.values(links), meta = { from: months[0].d, to: months.at(-1).x, months: months.length, lead: n.filter((x) => x.v === 'lead').length, hint: n.filter((x) => x.v === 'hint').length, total: n.length, ...(R ? { revFrom: Object.keys(rev).sort()[0], revTo: Object.keys(rev).sort().at(-1) } : { revFrom: old.revFrom, revTo: old.revTo }), revLead: n.filter((x) => x.rev === 'lead').length, revHint: n.filter((x) => x.rev === 'hint').length };
    fs.writeFileSync(file, `${head}export const LINK_CHECK = {\n  ...${JSON.stringify(meta)},\n  links: {\n${Object.entries(links).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)},`).join('\n')}\n  },\n};\n${tail}`);
  }
}
