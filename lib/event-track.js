// 大事拆解的對答案：受傷組、受惠組各自比全市場平均多漲或少漲多少。純計算，過去驗證（Node）和插件用同一份。
// 起算日 = 觸發日之後第一個交易日的收盤（看到新聞後真的買得到的價格）；觸發前到起算日的漲跌另外列為「當下反應」。
import { addDays } from './event-templates.js';
export const MIN_VALUE = 1e7; // 近 20 日平均成交 1,000 萬元以上才算
const isStock = (id) => /^[1-9]\d{3}$/.test(id);

export function groupIds(side, fine) {
  const s = new Set(side.ids || []);
  if (side.cats.length) for (const [id, c] of Object.entries(fine)) if (side.cats.includes(c) && isStock(id)) s.add(id);
  return [...s];
}
// 一次事件的成績。market：{ dates, prices:[{ id:[收盤, 張數, 漲跌] }] }；hurt、help：代號陣列（可以是空的）
export function measure(market, date, hurt, help, horizons = [5, 20]) {
  const D = market.dates, P = market.prices, T = D.length;
  const t0 = D.findIndex((d) => d > date);
  let prev = -1;
  for (let i = 0; i < T && D[i] < addDays(date, -1); i++) prev = i;
  if (prev < 19) return null;
  const at = t0 < 0 ? T - 1 : t0; // 還沒有起算日時，先用最新一天看當下反應
  const liq = (id) => { let v = 0; for (let i = Math.max(0, prev - 19); i <= prev; i++) { const p = P[i][id]; if (p) v += p[0] * p[1] * 1000; } return v / 20 >= MIN_VALUE && !!P[prev][id]; };
  const growth = (id, a, b) => { let g = 1; for (let i = a + 1; i <= b; i++) { const r = P[i]?.[id]?.[2]; if (Number.isFinite(r)) g *= 1 + r; } return (g - 1) * 100; };
  const all = Object.keys(P[prev]).filter((id) => isStock(id) && liq(id)), ok = new Set(all);
  const side = { hurt: hurt.filter((x) => ok.has(x)), help: help.filter((x) => ok.has(x)) };
  const span = (a, b) => {
    if (b <= a) return null; // 行情還沒更新到事件那天
    const mean = (l) => (l.length ? l.reduce((s, id) => s + growth(id, a, b), 0) / l.length : null);
    const m = mean(all), rel = (l) => (l.length ? mean(l) - m : null);
    const u = rel(side.hurt), h = rel(side.help);
    return { mkt: m, hurt: u, help: h, spread: u == null && h == null ? null : (h ?? 0) - (u ?? 0) };
  };
  const out = { start: t0 < 0 ? null : D[t0], last: D[at], n: { hurt: side.hurt.length, help: side.help.length }, now: span(prev, at) };
  for (const h of horizons) out['d' + h] = t0 >= 0 && t0 + h < T ? span(t0, t0 + h) : null;
  if (t0 >= 0 && t0 < T - 1) out.soFar = { days: T - 1 - t0, ...span(t0, T - 1) };
  out.members = Object.fromEntries(['hurt', 'help'].map((k) => [k, side[k].map((id) => ({ id, r: growth(id, prev, at), since: t0 >= 0 ? growth(id, t0, T - 1) : null, val: P[prev][id][0] * P[prev][id][1] })).sort((a, b) => b.val - a.val)]));
  return out;
}
// 多次事件的統計
export function summary(list, key = 'd20') {
  const x = list.map((e) => e[key]?.spread).filter(Number.isFinite), n = x.length;
  if (!n) return { n: 0 };
  const mean = x.reduce((a, b) => a + b, 0) / n, sd = n > 1 ? Math.sqrt(x.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1)) : 0;
  const side = (k) => { const v = list.map((e) => e[key]?.[k]).filter(Number.isFinite); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  return { n, win: x.filter((v) => v > 0).length, mean, t: sd ? (mean / sd) * Math.sqrt(n) : null, hurt: side('hurt'), help: side('help') };
}
// 留不留：滿 5 次、兩組平均相差超過一趟買賣的成本、過半次數正確 → 留；滿 5 次沒做到 → 不列股票；不滿 5 次 → 還不能判斷。
// 「平均是正的、過半正確」在看結果之前就定好；「要超過成本」是看完結果後加的，只會更嚴。
export const COST = 0.6; // 手續費 0.1425% × 2（打 6 折約 0.17%）＋證交稅 0.3%，抓整數
export const verdict = (s) => (s.n < 5 ? 'few' : s.mean > COST && s.win * 2 > s.n ? 'good' : 'bad');
