// 持股頁的「曝險與股息」「決策檢討」：純計算。資料格式沿用 5.5.0，用過那一版的紀錄看得到。
import { MAPS, countIds } from './group-map.js';
import { CLIENTS } from './client-map.js';
// 同一個主題、集團、海外客戶加起來占多少。一家公司可能同時在好幾組，各組不能相加
export function clusters(rows, groups) { return groups.map(({ name, ids }) => { const s = new Set(ids), l = rows.filter((r) => s.has(r.id)); return { name, pct: l.reduce((a, r) => a + r.pct, 0), ids: l.map((r) => r.id) }; }).filter((x) => x.pct >= 0.5).sort((a, b) => b.pct - a.pct); }
export const themeSets = () => MAPS.map((m) => ({ name: m.name, ids: countIds(m) }));
export const clientSets = () => CLIENTS.map((c) => ({ name: c.name, ids: [...new Set(c.sup.map((s) => s.id))] }));
// 一筆決策賣掉之後的結果：淨損益含費用、稅與股息
export function realized(x) {
  const b = +x.buy, s = +x.sell, n = +x.shares; if (!(b > 0 && s > 0 && n > 0)) return null;
  const net = (s - b) * n - (+x.fees || 0) + (+x.cash || 0), risk = +x.stop > 0 && +x.entry > +x.stop ? (+x.entry - +x.stop) * n : 0;
  return { net, ret: (net / (b * n)) * 100, r: risk ? net / risk : null, slip: +x.entry > 0 ? (b / +x.entry - 1) * 100 : null };
}
export function reviewStats(list) {
  const c = list.map((x) => ({ x, r: realized(x) })).filter((y) => y.r), win = c.filter((y) => y.r.net > 0), avg = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
  return { n: list.length, closed: c.length, win: c.length ? (win.length / c.length) * 100 : null, gain: avg(win.map((y) => y.r.ret)), loss: avg(c.filter((y) => y.r.net <= 0).map((y) => y.r.ret)), late: c.filter((y) => +y.x.stop > 0 && +y.x.sell < +y.x.stop * 0.99).length };
}
// 接下來會領多少：已公告的除息日 × 目前股數
export function upcoming(holds, exr, today) { const n = {}; for (const h of holds) n[h.id] = (n[h.id] || 0) + +h.shares; return Object.entries(n).flatMap(([id, s]) => (exr[id] || []).filter((x) => x.date >= today).map((x) => ({ id, date: x.date, type: x.type, cash: x.cash, est: x.cash > 0 ? x.cash * s : null }))).sort((a, b) => a.date.localeCompare(b.date)); }
