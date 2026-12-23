// 產生選股台與勝算卡用的七年資料：data/lab.json.gz（每月全市場快照）與 data/odds.json（漲跌兩成的機會）。
// 用法：node --max-old-space-size=6000 scripts/build-lab.mjs <history.json> <store.json> <per 資料夾> <0050.json>
//   history.json：{ dates, prices }，2019 年起的全市場每日行情，含後來下市的公司（scripts/history.mjs 的格式）
//   store.json：rev:<年-月>（2018 年起）與 fq:<年>Q<季>（2017 年起）的全市場檔，格式同插件的本機資料
//   per 資料夾：tw-<日期>.json、otc-<日期>.json，換股日的本益比、殖利率、股價淨值比原始回應
//   0050.json：Yahoo 財經 0050.TW 的日線（要 adjclose，含息還原）
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { rebalanceDays, knownAt, snapshot, extend, runLab, PRESETS, oddsCell, COLS } from '../lib/lab.js';
import { parse } from '../lib/archive.js';
import { isFinancial } from '../lib/quality.js';

const [H, S, PER, ETF] = process.argv.slice(2), root = new URL('..', import.meta.url).pathname;
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const market = read(H), store = read(S), info = read(path.join(root, 'data/companies.json')).list;
const D = market.dates, P = market.prices, pre = (p) => Object.fromEntries(Object.entries(store).filter(([k]) => k.startsWith(p)));
const rev = pre('rev:'), fq = pre('fq:');
const isFin = (id) => (info[id] ? isFinancial(info[id][1]) : /^(28|58|60)\d\d$/.test(id));
const y = read(ETF).chart.result[0], day = (x) => new Date((x + 28800) * 1000).toISOString().slice(0, 10);
const etf = y.timestamp.map((t, i) => [day(t), y.indicators.adjclose[0].adjclose[i]]).filter((x) => x[1] > 0);
const per = (d) => { const o = {}; for (const mk of ['tw', 'otc']) { const f = path.join(PER, `${mk}-${d}.json`); if (fs.existsSync(f)) Object.assign(o, parse[mk + 'V'](read(f), d) || {}); } return o; };
let noPer = [];
const make = (i) => {
  const d = D[i];
  if (d < '2019-07-01') return null;
  const v = per(d), s = snapshot(market, i, { ...knownAt(d, rev, fq), per: v, isFin });
  if (Object.keys(v).length < 1000) noPer.push(d);
  return s;
};
const months = extend([], market, etf, make).filter((m) => m.id.length > 300);
console.log(`${months.length} 個月，${months.reduce((s, m) => s + m.id.length, 0)} 筆，${months[0].d} 到 ${months.at(-1).d}；缺本益比的換股日 ${noPer.length} 個`);
const gz = zlib.gzipSync(JSON.stringify({ v: 1, built: D.at(-1), months }), { level: 9 });
fs.writeFileSync(path.join(root, 'data/lab.json.gz'), gz);
console.log(`lab.json.gz ${(gz.length / 1e6).toFixed(2)} MB`);

// 勝算卡：換股日隔天收盤算起 60 個交易日，收盤曾經漲、跌超過兩成的比例，以及最後贏過一半股票的比例
const rows = [];
for (const m of months) {
  const a = D.indexOf(m.e), n = 60;
  if (a + n >= D.length) continue;
  const f = m.id.map((id) => { let x = 1, hi = 0, lo = 0; for (let t = a + 1; t <= a + n; t++) { const r = P[t]?.[id]?.[2]; if (Number.isFinite(r) && Math.abs(r) < 0.11) x *= 1 + r; hi = Math.max(hi, x - 1); lo = Math.min(lo, x - 1); } return [x - 1, hi, lo]; });
  const med = f.map((v) => v[0]).sort((p, q) => p - q)[f.length >> 1];
  m.id.forEach((id, i) => { const c = oddsCell({ rs: m.rs[i], y3: m.y3[i], y2: m.y2[i], vo: m.vo[i], fin: isFin(String(id)) }); if (c) rows.push([m.d, c.join(''), f[i][1] >= 0.2 ? 1 : 0, f[i][2] <= -0.2 ? 1 : 0, f[i][0] > med ? 1 : 0, f[i][0]]); });
}
const tally = (list) => { const o = {}; for (const r of list) { const x = (o[r[1]] ||= [0, 0, 0, 0]); x[0]++; x[1] += r[2]; x[2] += r[3]; x[3] += r[4]; } return o; };
const avg = (list, k) => list.reduce((s, r) => s + r[k], 0) / list.length, all = (l) => ({ up: +avg(l, 2).toFixed(4), dn: +avg(l, 3).toFixed(4), half: +avg(l, 4).toFixed(4) });
// 檢查：只用 2022 年 9 月以前的資料估，再看 2023 年以後實際的比例，由低到高分五組
const tr = rows.filter((r) => r[0] < '2022-10'), te = rows.filter((r) => r[0] >= '2023-01'), T = tally(tr), A = all(tr), check = {};
[['up', 1, 2], ['dn', 2, 3], ['half', 3, 4]].forEach(([k, j, col]) => {
  const e = te.map((r) => { const x = T[r[1]] || [0, 0, 0, 0]; return [(x[j] + 50 * A[k]) / (x[0] + 50), r[col]]; }).sort((p, q) => p[0] - q[0]), n = e.length;
  check[k] = [0, 1, 2, 3, 4].map((g) => { const s = e.slice(Math.floor((n * g) / 5), Math.floor((n * (g + 1)) / 5)); return [+(s.reduce((q, v) => q + v[0], 0) / s.length).toFixed(3), +(s.reduce((q, v) => q + v[1], 0) / s.length).toFixed(3)]; });
});
// 走勢最弱 10% 的股票：60 個交易日後比同一天全部股票的平均差多少（三件事的警訊用這個數字）
const byM = {};
for (const r of rows) (byM[r[0]] ||= []).push(r);
const ex = Object.values(byM).map((l) => { const w = l.filter((r) => r[1][0] === '0'); return w.length >= 5 ? avg(w, 5) - avg(l, 5) : null; }).filter((v) => v != null);
const t3 = [0, 1, 2].map((k) => { const a = ex.filter((_, i) => i % 3 === k), m = a.reduce((s, v) => s + v, 0) / a.length; return (m / Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1))) * Math.sqrt(a.length); });
const weak = { ex: +((ex.reduce((s, v) => s + v, 0) / ex.length) * 100).toFixed(2), months: ex.length, worse: ex.filter((v) => v < 0).length, t: +(t3.reduce((s, v) => s + v, 0) / 3).toFixed(2) };
const odds = { weak, from: months[0].e, to: D.at(-1), days: 60, n: rows.length, all: all(rows), check: { train: tr.length, test: te.length, ...check }, cells: tally(rows) };
fs.writeFileSync(path.join(root, 'data/odds.json'), JSON.stringify(odds));
console.log(JSON.stringify({ weak: odds.weak, all: odds.all, n: odds.n, check: odds.check }));
console.log('最少的格子', Object.entries(odds.cells).sort((p, q) => p[1][0] - q[1][0]).slice(0, 5).map(([k, v]) => `${k}:${v[0]}`).join(' '), '共', Object.keys(odds.cells).length, '格');
const pct = (x) => `${(x * 100).toFixed(1)}%`;
for (const p of [{ name: '全部', spec: {} }, ...PRESETS]) { const r = runLab(months, p.spec); console.log(`${p.name}：年化 ${pct(r.list.ann)}、最深 ${pct(r.list.dd)}｜0050 ${pct(r.etf.ann)}、${pct(r.etf.dd)}｜平均 ${pct(r.avg.ann)}、${pct(r.avg.dd)}｜比 0050 每月 ${pct(r.vs0050.m)}（t ${r.vs0050.t.toFixed(2)}，贏 ${r.vs0050.win}/${r.n}）｜比平均 ${pct(r.vsAvg.m)}（t ${r.vsAvg.t.toFixed(2)}，前段 ${pct(r.vsAvg.h1)}、後段 ${pct(r.vsAvg.h2)}）｜每月 ${r.cnt.toFixed(0)} 檔、換手 ${pct(r.turn)}`); }
if (process.env.DUMP) fs.writeFileSync(process.env.DUMP, JSON.stringify(months));
console.log('欄位', COLS.join(' '), '換股日', rebalanceDays(D).length);
