// 自選股警訊總表：四個警訊疊在一起看。純計算，可在 Node 測試；驗證見 scripts/check-warnings.py（同一套定義）。
import { yoySeries, fundSignals } from './fund-signals.js';

export const LOW_WIN = 60, LOW_KEEP = 5, BAD_COND = 20;
// 之後 60 個交易日和全市場平均比（百分點）；worse／months：比平均差的月份
export const EVIDENCE = {
  from: '2019 年 7 月', months: 86,
  by: { 0: { ex: 0.8, worse: 26 }, 1: { ex: -0.6, worse: 49 }, 2: { ex: -1.9, worse: 63 }, 3: { ex: -2.4, worse: 62 } },
  lose3: 55, // 3 個以上的股票，輸給一半以上股票的比例
};

// 近 5 個交易日有沒有創 60 日收盤新低。market：全市場行情 { dates, prices:[{ id:[收盤, 張數, 漲跌] }] }；用每日漲跌連乘，不受除權息影響
export function lowInfo(market, id) {
  const P = market?.prices || [], T = P.length;
  if (T < LOW_WIN + LOW_KEEP - 1) return null;
  const L = [];
  let v = 0, miss = 0;
  for (let i = T - LOW_WIN - LOW_KEEP + 1; i < T; i++) {
    const r = P[i][id]?.[2];
    if (Number.isFinite(r)) v += Math.log1p(Math.max(-0.99, r)); else miss++;
    L.push(v);
  }
  if (miss > 10) return null; // 新上市或停牌太久
  for (let k = L.length - 1; k >= L.length - LOW_KEEP; k--) if (L[k] <= Math.min(...L.slice(k - LOW_WIN + 1, k + 1)) + 1e-9) return { low: true, date: market.dates[market.dates.length - (L.length - k)] };
  return { low: false };
}

// 一檔的四格。on：true 有警訊、false 沒有、null 沒有資料
export function warnRow({ revenue, quarters, financial = false, cond = null, low = null }, today) {
  const sig = fundSignals({ revenue, quarters, financial }, today), of = (k) => sig.find((x) => x.k === k);
  const rv = of('revDown'), op = of('opLoss'), q = quarters || [], c = q.at(-1), p = c && q.find((x) => x.k === c.k - 4);
  const cells = [
    { k: 'rev', on: rv ? true : financial || !yoySeries(revenue).length ? null : false, t: rv ? `連 ${rv.n} 月衰退` : financial ? '不適用' : '' },
    { k: 'op', on: op ? true : c?.op != null && p?.op != null ? false : null, t: op ? '由賺轉虧' : '' },
    { k: 'cond', on: cond ? cond.score <= BAD_COND : null, t: cond ? `${cond.score}` : financial ? '不適用' : '' },
    { k: 'low', on: low ? low.low : null, t: low?.low ? `${low.date.slice(5).replace('-', '/').replace(/^0/, '')} 新低` : '' },
  ];
  return { cells, n: cells.filter((x) => x.on).length, known: cells.filter((x) => x.on != null).length };
}
