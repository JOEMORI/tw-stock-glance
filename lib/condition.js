// 體質分：最近的營收、毛利率、本業獲利是在變好還是變差，和全市場其他公司比的排名（1 到 99）。
// 用途是避開變差的公司，不是挑會漲的股票。純計算，可在 Node 測試；驗證見 scripts/check-condition.py。
import { singles } from './chain.js';

// 最新一個「大部分公司都公布了」的月份；月初只有少數公司公布時先用上個月
export function latestMonth(rev, min = 1000) {
  return Object.keys(rev).filter((k) => k.startsWith('rev:') && Object.keys(rev[k]).length >= min).map((k) => k.slice(4)).sort().at(-1) || null;
}
export const PARTS = { revMin3: '近三月營收年增最低', revAcc: '營收年增加速', opChg: '本業獲利增減', gmChg: '毛利率比去年同季' };
const back = (ym, n) => { const k = Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5)) - 1 - n; return `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}`; };
const yoy = (rev, ym, id) => { const v = rev['rev:' + ym]?.[id]; return v && v[0] != null && v[2] > 0 ? (v[0] / v[2] - 1) * 100 : null; };
// 百分位（0 到 1，同值取平均）
export function rankPct(map) {
  const e = Object.entries(map).filter(([, v]) => Number.isFinite(v)).sort((a, b) => a[1] - b[1]), out = {};
  for (let i = 0; i < e.length;) { let j = i; while (j < e.length && e[j][1] === e[i][1]) j++; for (let k = i; k < j; k++) out[e[k][0]] = (i + j + 1) / 2 / e.length; i = j; }
  return out;
}
// rev：{ 'rev:年-月': … }；fq：{ 'fq:年Q季': … }。四項都有資料的公司才排名（金融股沒有毛利，不列入）
export function conditionScores(rev, fq) {
  const ym = latestMonth(rev);
  if (!ym) return { ym: null, scores: {} };
  const months = [0, 1, 2, 3].map((n) => back(ym, n));
  const raw = { revMin3: {}, revAcc: {}, opChg: {}, gmChg: {} }, q = {};
  // 大部分公司都公布了的最新一季；季報公布期間不拿剛公布的少數公司和別人的上一季比
  const latestQ = Object.keys(fq).filter((k) => k.startsWith('fq:') && Object.keys(fq[k]).length >= 1000).sort().at(-1);
  if (!latestQ) return { ym, scores: {} };
  const qk = Number(latestQ.slice(3, 7)) * 4 + Number(latestQ.slice(8)) - 1;
  for (const id of Object.keys(rev['rev:' + ym])) {
    if (!/^[1-9]\d{3}$/.test(id)) continue;
    const y = months.map((m) => yoy(rev, m, id));
    if (y.some((v) => v == null)) continue;
    const s = singles(fq, id), c = s.find((x) => x.k === qk), p = s.find((x) => x.k === qk - 4);
    if (!c || !p || !(p.rev > 0) || !(c.rev > 0) || [c.op, p.op, c.gp, p.gp].some((v) => v == null)) continue;
    raw.revMin3[id] = Math.min(y[0], y[1], y[2]);
    raw.revAcc[id] = y[0] - (y[1] + y[2] + y[3]) / 3;
    raw.opChg[id] = ((c.op - p.op) / p.rev) * 100;
    raw.gmChg[id] = (c.gp / c.rev - p.gp / p.rev) * 100;
    q[id] = c.label;
  }
  const pct = Object.fromEntries(Object.keys(raw).map((k) => [k, rankPct(raw[k])]));
  const avg = Object.fromEntries(Object.keys(raw.revMin3).map((id) => [id, Object.keys(raw).reduce((s, k) => s + pct[k][id], 0) / 4]));
  const all = rankPct(avg), scores = {};
  for (const id of Object.keys(avg)) scores[id] = { score: Math.max(1, Math.min(99, Math.round(all[id] * 100))), q: q[id], parts: Object.fromEntries(Object.keys(raw).map((k) => [k, { v: raw[k][id], pct: Math.round(pct[k][id] * 100) }])) };
  return { ym, n: Object.keys(avg).length, scores };
}
