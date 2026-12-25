// 週報：下週大盤（主）與自選股本週轉折。純計算，可在 Node 測試。
// 大盤方向沒有方法能穩定猜準，所以每個依據都附「過去這樣判斷時，下週真的同方向的比例」，並且每週記下推估、下週對答案。
// K 棒：{ time, open, high, low, close, volume }
import { baseForecast, analogForecast } from './forecast.js';
import { priceCheck, priceVerdict } from './entry.js';
import { aggregate, levels } from './indicators.js';
import { valuePrices } from './fund.js';

const px = (v) => (v >= 100 ? v.toFixed(1) : v.toFixed(2)).replace(/\.?0+$/, '');

const H = 5; // 下週 = 未來 5 個交易日
const ma = (c, n, i) => { if (i + 1 < n) return null; let s = 0; for (let k = i - n + 1; k <= i; k++) s += c[k]; return s / n; };
const fwd = (daily, i) => (i + H < daily.length ? daily[i + H].close / daily[i].close - 1 : null);

// ---------- 依據 ----------
// 趨勢：指數在月線上且月線在季線上 → 偏多；在月線下且月線在季線下 → 偏空
export function trendSignal(daily, i = daily.length - 1) {
  const c = daily.map((x) => x.close);
  const m20 = ma(c, 20, i), m60 = ma(c, 60, i);
  if (m20 == null || m60 == null) return null;
  const s = c[i] > m20 && m20 > m60 ? 1 : c[i] < m20 && m20 < m60 ? -1 : 0;
  return { s, why: s > 0 ? '指數在月線上，月線在季線上' : s < 0 ? '指數在月線下，月線在季線下' : '指數和月線、季線糾結' };
}
// 相似走勢：過去和最近 20 天走勢最像的 15 段，之後 5 天上漲的比例
export function analogSignal(daily, i = daily.length - 1) {
  const a = analogForecast(daily.slice(0, i + 1), { W: 20, H, K: 15 });
  if (!a) return null;
  const s = a.pUp >= 0.6 ? 1 : a.pUp <= 0.4 ? -1 : 0;
  return { s, why: `最像的 ${a.k} 段裡 ${a.ups} 段之後一週上漲`, pUp: a.pUp };
}
// 大盤體質：站上月線的股票比例（全市場）。60% 以上偏多、40% 以下偏空
export function breadthSignal(bs, date) {
  const t = bs.filter((x) => x.date <= date).at(-1);
  if (!t) return null;
  const s = t.above >= 60 ? 1 : t.above <= 40 ? -1 : 0;
  return { s, why: `站上月線的股票 ${t.above.toFixed(0)}%` };
}
// 外資：近 5 個交易日全市場外資買賣超金額（張 × 收盤）
export function foreignFlow(days, market, date) {
  const ix = new Map((market?.dates || []).map((d, k) => [d, k]));
  const win = days.filter((r) => r.date <= date).slice(-5);
  if (win.length < 5) return null;
  let amt = 0;
  for (const r of win) {
    const px = market.prices[ix.get(r.date)] || market.prices.at(-1) || {};
    for (const [id, v] of Object.entries(r.i)) if (px[id]) amt += (v[0] || 0) * 1000 * px[id][0];
  }
  return amt;
}
export function foreignSignal(days, market, date) {
  const amt = foreignFlow(days, market, date);
  if (amt == null) return null;
  const yi = amt / 1e8;
  const s = yi >= 300 ? 1 : yi <= -300 ? -1 : 0;
  return { s, why: `外資近 5 日${yi >= 0 ? '買超' : '賣超'} ${Math.abs(Math.round(yi)).toLocaleString('en-US')} 億`, amt };
}

// ---------- 回測：過去每週（每 5 個交易日一次）用當時的資料判斷，對照之後 5 天指數漲跌 ----------
// sigAt(i) → { s } 或 null；只算有方向的（s ≠ 0）
export function hitRate(daily, sigAt, { from = 0, step = H } = {}) {
  let n = 0, hit = 0;
  for (let i = daily.length - 1 - H; i >= from; i -= step) {
    const r = fwd(daily, i);
    if (r == null) continue;
    const sg = sigAt(i);
    if (!sg || !sg.s) continue;
    n++;
    if (Math.sign(r) === sg.s) hit++;
  }
  return { n, hit, rate: n ? hit / n : null };
}

// 綜合：有方向、而且過去夠準（樣本 15 次以上、對的比例 55% 以上）的依據才算票
export const TRUST = { n: 15, rate: 0.55 };
export function leanOf(signals) {
  let vote = 0;
  for (const x of signals) if (x?.s && x.bt?.n >= TRUST.n && x.bt.rate >= TRUST.rate) vote += x.s;
  return { vote, key: vote >= 2 ? 'up' : vote <= -2 ? 'down' : vote === 1 ? 'upLean' : vote === -1 ? 'downLean' : 'flat',
    label: vote >= 2 ? '偏多' : vote <= -2 ? '偏空' : vote === 1 ? '略偏多' : vote === -1 ? '略偏空' : '看不出方向' };
}

// 下週大盤：區間（80%）＋各依據＋綜合
export function weekAhead(daily, { bs = null, inst = null, market = null } = {}) {
  if (!daily || daily.length < 130) return null;
  const last = daily.at(-1);
  const f = baseForecast(daily, { H, N: 3000 });
  const from = Math.max(130, daily.length - 260);
  const dateAt = (i) => daily[i].time;
  const sigs = [];
  const add = (key, label, cur, sigAt) => { if (cur) sigs.push({ key, label, ...cur, bt: hitRate(daily, sigAt, { from }) }); };
  add('trend', '指數趨勢', trendSignal(daily), (i) => trendSignal(daily, i));
  add('analog', '相似走勢', analogSignal(daily), (i) => analogSignal(daily, i));
  if (bs?.length) add('breadth', '大盤體質', breadthSignal(bs, last.time), (i) => (bs.some((x) => x.date <= dateAt(i)) && bs[0].date <= dateAt(i) ? breadthSignal(bs, dateAt(i)) : null));
  if (inst?.length && market) add('foreign', '外資動向', foreignSignal(inst, market, last.time), (i) => foreignSignal(inst, market, dateAt(i)));
  return {
    date: last.time, close: last.close,
    lo: f ? f.c0 * f.q[0] : null, hi: f ? f.c0 * f.q[4] : null, q25: f ? f.c0 * f.q[1] : null, q75: f ? f.c0 * f.q[3] : null,
    sigma: f?.sigma ?? null, volPct: f?.volPct ?? null,
    signals: sigs, lean: leanOf(sigs),
  };
}

// 對答案：上週存的推估 vs 這週實際收盤
export function checkWeek(pred, close) {
  if (!pred || !(close > 0)) return null;
  const inRange = pred.lo != null && close >= pred.lo && close <= pred.hi;
  const ret = close / pred.close - 1;
  const dir = pred.lean?.vote > 0 ? 1 : pred.lean?.vote < 0 ? -1 : 0;
  return { ret, inRange, dir, right: dir ? Math.sign(ret) === dir : null };
}
// 推估的下一週實際收在哪裡：用指數日 K 找，不用「下一次存的紀錄」，漏開一週也不會拿兩週的漲跌去對一週的區間。那一週整週休市就不對
export function weekClose(bars, date) {
  const key = (t) => Math.floor((Date.parse(t) / 864e5 + 3) / 7), want = key(date) + 1; // 週一為一週的開始
  let c = null;
  for (const x of bars || []) if (key(x.time) === want) c = x.close;
  return c;
}
// 累積成績：[{ inRange, right }]
export function tally(checks) {
  const c = checks.filter(Boolean);
  const d = c.filter((x) => x.right != null);
  return { weeks: c.length, inRange: c.filter((x) => x.inRange).length, dirN: d.length, dirHit: d.filter((x) => x.right).length };
}

// ---------- 下週大事 ----------
// 台指期結算：每月第三個星期三，遇到休市順延到下一個交易日（isClosed：交易所公布的休市日）
export function settleDates(from, to, isClosed = () => false) {
  const out = [];
  const d0 = new Date(from + 'T00:00:00Z');
  for (let m = 0; m < 3; m++) {
    const y = d0.getUTCFullYear(), mo = d0.getUTCMonth() + m;
    const first = new Date(Date.UTC(y, mo, 1));
    const wed = 1 + ((3 - first.getUTCDay() + 7) % 7) + 14;
    const d = new Date(Date.UTC(y, mo, wed)), str = () => d.toISOString().slice(0, 10);
    while (d.getUTCDay() % 6 === 0 || isClosed(str())) d.setUTCDate(d.getUTCDate() + 1);
    const iso = str();
    if (iso >= from && iso <= to) out.push(iso);
  }
  return out;
}

// ---------- 自選股這週和上週比，什麼變了 ----------
// bars：日 K；cut：上週最後一個交易日的索引；ctx：{ inst: [{date, foreign}], warn: warnOf 的結果, val, per }
export function weekChanges(bars, cut, ctx = {}) {
  const out = [];
  if (!bars || cut < 70 || cut >= bars.length - 1) return out;
  const prev = bars.slice(0, cut + 1), now = bars;
  const c0 = prev.at(-1).close, c1 = now.at(-1).close;
  // 體檢結論（價格面）
  const v0 = priceVerdict(priceCheck(prev)), v1 = priceVerdict(priceCheck(now));
  if (v0 && v1 && (v0.key === 'no') !== (v1.key === 'no')) out.push({ d: v1.key === 'no' ? -1 : 1, t: v1.key === 'no' ? '轉為下跌趨勢（股價在下彎的季線下方）' : '脫離下跌趨勢（回到季線上方，或季線不再往下）' });
  // 週線支撐、壓力（用上週的週 K 算）
  const lv = levels(aggregate(prev, 'w'), 2, 52);
  if (lv.sup?.price && c0 >= lv.sup.price && c1 < lv.sup.price) out.push({ d: -1, t: `跌破週線支撐 ${px(lv.sup.price)}` });
  if (lv.res?.price && c0 <= lv.res.price && c1 > lv.res.price) out.push({ d: 1, t: `站上週線壓力 ${px(lv.res.price)}` });
  // 外資：上週和這週的買賣超方向
  const inst = ctx.inst || [];
  if (inst.length) {
    const wk1 = new Set(now.slice(cut + 1).map((x) => x.time));
    const wk0 = new Set(prev.slice(-wk1.size).map((x) => x.time));
    const f1 = inst.filter((x) => wk1.has(x.date)).reduce((s, x) => s + x.foreign, 0);
    const f0 = inst.filter((x) => wk0.has(x.date)).reduce((s, x) => s + x.foreign, 0);
    if (f0 < 0 && f1 > 0) out.push({ d: 1, t: `外資由賣轉買（上週 ${Math.round(f0).toLocaleString('en-US')} 張，這週 +${Math.round(f1).toLocaleString('en-US')} 張）` });
    if (f0 > 0 && f1 < 0) out.push({ d: -1, t: `外資由買轉賣（上週 +${Math.round(f0).toLocaleString('en-US')} 張，這週 ${Math.round(f1).toLocaleString('en-US')} 張）` });
  }
  // 注意、處置（這週新出現的）
  const w = ctx.warn;
  const wkStart = now[cut + 1].time;
  if (w?.disp && w.disp.start >= wkStart) out.push({ d: -1, t: `被列處置股（${w.disp.start.slice(5).replace('-', '/')} 起）` });
  else if (w?.notes?.some((n) => n.date >= wkStart)) out.push({ d: -1, t: `這週被列注意股 ${w.notes.filter((n) => n.date >= wkStart).length} 天` });
  // 估價：掉進便宜區間（本益比用目前的，近四季 EPS ≈ 收盤 ÷ 本益比）
  if (ctx.val && ctx.per > 0) {
    const eps4 = c1 / ctx.per;
    const z1 = valuePrices({ close: c1, eps4, val: ctx.val });
    const z0 = valuePrices({ close: c0, eps4, val: ctx.val });
    if (z0 && z1 && z0.zone !== '便宜' && z1.zone === '便宜') out.push({ d: 1, t: `掉進估價的便宜區間（便宜價 ${z1.cheap.toFixed(1)}）` });
    if (z0 && z1 && z0.zone !== '偏貴' && z1.zone === '偏貴') out.push({ d: -1, t: `進入估價的偏貴區間（偏貴價 ${z1.rich.toFixed(1)}）` });
  }
  return out;
}
