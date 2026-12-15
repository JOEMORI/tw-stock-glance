// 基本面一句話：營收、EPS、本益比位置合在一起，也是進場體檢的第 9 項。
// 規則（都是看得到的數字，不用模型）：
//   營收：近 3 個月年增平均，≥ +5% 算成長、≤ −5% 算衰退，中間算持平
//   EPS：今年累計對去年同期（沒有時用最新一季年增），門檻同上；近四季或今年累計虧損算衰退
//   兩項都成長或一項成長一項持平 → 成長；兩項都衰退、或虧損且營收沒有成長 → 轉弱；其他 → 普通
//   本益比在近三年最貴的一成時，「成長」降為「成長但偏貴」（好消息可能已反映在股價）
import { epsYears } from './indicators.js';

const sp = (x) => (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(1) + '%';
const lvl = (x) => (x == null ? null : x >= 5 ? 1 : x > -5 ? 0 : -1);
export const yrsText = (v) => (v.years >= 2.9 ? '近三年' : `近 ${Math.max(0.5, v.years).toFixed(1)} 年`);

// rev：revenueSeries() 的結果（含 yoy）；streak：連續年增減 { n, dir }；q：quarterly() 的結果（含 all、ytd）；val：valuation()
export function fundCheck({ rev = [], streak = null, q = null, val = null } = {}) {
  const parts = [];
  // 營收
  const ys = (rev || []).filter((r) => r.yoy != null).slice(-3);
  const rev3 = ys.length ? ys.reduce((t, r) => t + r.yoy, 0) / ys.length : null;
  if (rev3 != null) {
    if (streak && streak.n >= 3) parts.push(`營收連 ${streak.n} 個月年${streak.dir > 0 ? '增' : '減'}（近 ${ys.length} 個月平均 ${sp(rev3)}）`);
    else parts.push(`近 ${ys.length} 個月營收年增平均 ${sp(rev3)}`);
  }
  // EPS
  const list = q && Array.isArray(q.all || q) ? q.all || q : [];
  const ey = q ? epsYears(list, q.ytd || null) : null;
  const y0 = ey?.years?.[0];
  const span = (r) => `${r.year} ${r.full ? '全年' : `前 ${r.upTo} 季`}`;
  let epsYoy = null;
  if (y0 && y0.yoy != null) {
    epsYoy = y0.yoy;
    parts.push(`${span(y0)} EPS ${y0.eps.toFixed(2)} 元，年增 ${sp(y0.yoy)}`);
  } else if (list.length && list.at(-1).epsYoy != null) {
    epsYoy = list.at(-1).epsYoy;
    parts.push(`${list.at(-1).label} EPS ${list.at(-1).eps.toFixed(2)} 元，年增 ${sp(epsYoy)}`);
  } else if (y0) parts.push(`${span(y0)} EPS ${y0.eps.toFixed(2)} 元`);
  const loss = (ey?.ttm != null && ey.ttm <= 0) || !!(y0 && y0.eps < 0);
  if (loss && ey?.ttm != null && ey.ttm <= 0) parts.push(`近四季合計虧損 ${Math.abs(ey.ttm).toFixed(2)} 元`);
  const revS = lvl(rev3);
  const epsS = loss ? -1 : lvl(epsYoy);
  // 本益比位置
  const v = val?.per;
  let expensive = false;
  if (v && !v.loss && v.pct != null) {
    const word = v.pct >= 80 ? '偏高' : v.pct <= 20 ? '偏低' : '中間';
    parts.push(`本益比 ${v.cur.toFixed(1)} 倍，在${yrsText(v)}${word}（${Math.round(v.pct)}% 位置）`);
    expensive = v.pct >= 90;
  }
  const ss = [revS, epsS].filter((x) => x != null);
  let status, value;
  if (!ss.length) { status = 'na'; value = '–'; }
  else if ((revS === -1 && epsS === -1) || (loss && revS !== 1)) { status = 'bad'; value = '轉弱'; }
  else if (ss.includes(1) && !ss.includes(-1)) { status = 'ok'; value = '成長'; }
  else if (ss.every((x) => x === 0)) { status = 'warn'; value = '持平'; }
  else if (ss.every((x) => x === -1)) { status = 'warn'; value = '轉弱'; }
  else { status = 'warn'; value = '有好有壞'; }
  if (status === 'ok' && expensive) { status = 'warn'; value = '成長但偏貴'; }
  let why = parts.join('，') || '營收與財報資料累積中';
  if (expensive) why += '；本益比在近三年最貴的一成，好消息可能已反映在股價';
  return { status, value, why, parts, rev3, epsYoy, loss, expensive };
}
