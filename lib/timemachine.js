// 時光機：下單前把隔日計畫重播一萬次。
// 改寫自 day-trader-skill（MIT，Jake Schincariol）的 trader-timemachine，改成日 K：
// 從這檔股票過去兩年（已還原除權息）的日 K 抽樣，以前一日收盤為基準的比例，
// 套上台股 ±10% 漲跌停與升降單位，一天一天走到持有天數上限。
// 另外把同一套規則套在過去每個出現同樣型態的交易日，看真實結果。
// 純計算，同樣的資料與種子得到同樣的數字。K 棒格式：{ time, open, high, low, close }
import { roundTick, limits, DEFAULT_COSTS } from './twrules.js';
import { findSetups, makePlan, MIN_BARS } from './nextday.js';
import { priceCheck } from './entry.js';
import { resolveDailyExitBar } from './backtest-core.js';

export const DEFAULTS = { replays: 10000, seed: 19, bandPaths: 2000 };
export const MIN_POOL = 120;
const COIN_FLIP = 0.05, STRONG = 0.15, MANY_NEITHER = 0.40;

export function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildPool(bars) {
  const pool = [];
  for (let i = 1; i < bars.length; i++) {
    const p = bars[i - 1].close, b = bars[i];
    if (!(p > 0 && b.open > 0 && b.high > 0 && b.low > 0 && b.close > 0)) continue;
    pool.push([b.open / p, b.high / p, b.low / p, b.close / p]);
  }
  return pool;
}

// 把抽到的比例套到目前價格，夾在漲跌停內並對齊升降單位
export function makeBar(prev, r) {
  const lim = limits(prev);
  const clamp = (x) => Math.min(lim.up, Math.max(lim.down, x));
  const open = roundTick(clamp(prev * r[0]));
  const close = roundTick(clamp(prev * r[3]));
  return {
    open, close,
    high: Math.max(open, close, roundTick(clamp(prev * r[1]))),
    low: Math.min(open, close, roundTick(clamp(prev * r[2]))),
  };
}

// 對未來 K 棒執行計畫 → { outcome, R, fill, exit, day }
// outcome：target / stop / neither（持有到期以收盤出場）/ no_entry（隔日沒觸發）
export function runPlan(plan, future) {
  if (!future.length) return { outcome: 'no_entry' };
  const d1 = future[0];
  let fill;
  if (plan.entryMode === 'open') {
    if (d1.open <= plan.stop) return { outcome: 'no_entry' };   // 開盤已在停損下，不進場
    fill = d1.open;
  } else if (plan.entryMode === 'limit') {
    if (d1.open <= plan.stop) return { outcome: 'no_entry' };   // 開盤已在停損下，不進場
    if (d1.open <= plan.entry) fill = d1.open;                 // 開在買價之下，以開盤成交
    else if (d1.low <= plan.entry) fill = plan.entry;
    else return { outcome: 'no_entry' };
  } else if (d1.open >= plan.entry) fill = d1.open;            // 跳空開在觸發價之上，以開盤成交
  else if (d1.high >= plan.entry) fill = plan.entry;
  else return { outcome: 'no_entry' };
  const R = (x) => (x - fill) / plan.risk;
  const n = Math.min(plan.holdDays, future.length);
  for (let k = 0; k < n; k++) {
    const b = future[k];
    // 進場日的開盤價先於進場決策，保留原有日內觸價判斷；持倉後各日共用跳空／同日雙觸及規則。
    let hit = null;
    if (k > 0) hit = resolveDailyExitBar(b, { stop: plan.stop, target: plan.target });
    else if (b.low <= plan.stop) hit = { outcome: 'stop', price: plan.stop };
    else if (b.high >= plan.target) hit = { outcome: 'target', price: plan.target };
    if (hit) return { outcome: hit.outcome, R: R(hit.price), fill, exit: hit.price, day: k + 1, gap: !!hit.gap };
  }
  const last = future[n - 1].close;
  return { outcome: 'neither', R: R(last), fill, exit: last, day: n };
}

// 一趟來回成本換算成 R（每股）
export function costR(plan, c = DEFAULT_COSTS) {
  return (plan.entry * c.feeRate * c.discount * 2 + plan.entry * c.taxRate) / plan.risk;
}

const pct = (s, q) => (s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : null);

// volScale：目前波動 ÷ 抽樣期間平均波動。最近特別震盪時把抽到的 K 棒放大，平靜時縮小（forecast.js 的 volScale）
export function simulate(bars, plan, opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  let pool = buildPool(bars);
  const k = o.volScale && Number.isFinite(o.volScale) ? o.volScale : 1;
  if (k !== 1) pool = pool.map((r) => r.map((x) => 1 + (x - 1) * k));
  if (pool.length < MIN_POOL) return { ok: false, error: `只有 ${pool.length} 個交易日可抽樣，至少要 ${MIN_POOL} 個` };
  const rnd = rng(o.seed);
  const counts = { target: 0, stop: 0, neither: 0, no_entry: 0 };
  const Rs = [], days = [];
  for (let i = 0; i < o.replays; i++) {
    let p = plan.refClose;
    const fut = [];
    for (let k = 0; k < plan.holdDays; k++) { const b = makeBar(p, pool[Math.floor(rnd() * pool.length)]); fut.push(b); p = b.close; }
    const r = runPlan(plan, fut);
    counts[r.outcome]++;
    if (r.outcome !== 'no_entry') { Rs.push(r.R); days.push(r.day); }
  }
  // 扇形圖：另跑一組路徑，記錄每天收盤分位數
  const rnd2 = rng(o.seed);
  const perDay = Array.from({ length: plan.holdDays + 1 }, () => []);
  for (let i = 0; i < o.bandPaths; i++) {
    let p = plan.refClose; perDay[0].push(p);
    for (let k = 1; k <= plan.holdDays; k++) { p = makeBar(p, pool[Math.floor(rnd2() * pool.length)]).close; perDay[k].push(p); }
  }
  const bands = perDay.map((a) => { a.sort((x, y) => x - y); return [0.05, 0.25, 0.5, 0.75, 0.95].map((q) => pct(a, q)); });
  const triggered = o.replays - counts.no_entry;
  const avgR = Rs.length ? Rs.reduce((a, b) => a + b, 0) / Rs.length : null;
  const cR = costR(plan, o.costs || DEFAULT_COSTS);
  const share = {};
  for (const k of Object.keys(counts)) share[k] = counts[k] / o.replays;
  return {
    ok: true, replays: o.replays, seed: o.seed, poolDays: pool.length, volScale: k, counts, triggered, share,
    avgR, avgRNet: avgR === null ? null : avgR - cR, costR: cR,
    avgDays: days.length ? days.reduce((a, b) => a + b, 0) / days.length : null,
    bands, verdict: verdict(counts, triggered, plan.targetR, avgR),
  };
}

export function verdict(counts, triggered, targetR, avgR) {
  const sides = counts.target + counts.stop;
  if (!triggered) return { line: '幾乎都沒觸發進場', notes: [] };
  if (!sides) return { line: '持有期間很少碰到停損或目標，結果由到期收盤決定', notes: [] };
  const share = counts.target / sides;
  const be = 1 / (1 + targetR);
  const gap = share - be;
  const one = Math.abs(targetR - 1) < 1e-9;
  let line;
  if (Math.abs(gap) < COIN_FLIP) line = one ? '接近擲硬幣' : '接近損益兩平';
  else if (Math.abs(gap) < STRONG) line = gap > 0 ? '略偏向目標價' : '略偏向停損';
  else line = gap > 0 ? '明顯偏向目標價' : '明顯偏向停損';
  const notes = [`先到目標的比例 ${(share * 100).toFixed(1)}%，${targetR}R 的損益兩平點是 ${(be * 100).toFixed(1)}%`];
  if (counts.neither / triggered > MANY_NEITHER) notes.push('超過四成的重播持有到期都沒碰到停損或目標，結果主要看到期收盤');
  if (avgR !== null && ((gap > 0 && avgR < 0) || (gap < 0 && avgR > 0))) notes.push(`平均 R 是 ${avgR.toFixed(2)}，方向和上面相反`);
  return { line, notes, share, breakEven: be };
}

// 歷史回測：過去每個出現同樣型態的交易日（沒給型態就每一天），用同一套規則做一次
export function history(bars, spec, setups) {
  const rows = [];
  const want = setups && setups.length ? new Set(setups) : null;
  const closes = bars.map((b) => b.close);
  for (let i = MIN_BARS - 1; i < bars.length - 1; i++) {
    if (want && !findSetups(closes.slice(0, i + 1)).tags.some((t) => want.has(t))) continue;
    const past = bars.slice(0, i + 1);
    // 用體檢價位的計畫：每一天用當天以前的 K 棒重算體檢價位
    const p = makePlan(past, { ...spec, limits: null, check: spec.check ? priceCheck(past) : null });
    if (!p.ok) continue;
    const fut = bars.slice(i + 1, i + 1 + p.holdDays);
    const r = runPlan(p, fut);
    if (r.outcome === 'no_entry') { rows.push({ date: past[i].time, outcome: 'no_entry' }); continue; }
    if (r.outcome === 'neither' && fut.length < p.holdDays) continue;   // 還沒走完持有期
    rows.push({ date: past[i].time, outcome: r.outcome, R: r.R, entry: r.fill, exit: r.exit, day: r.day });
  }
  const c = { target: 0, stop: 0, neither: 0, no_entry: 0 };
  rows.forEach((r) => c[r.outcome]++);
  const done = rows.filter((r) => r.outcome !== 'no_entry');
  return { fired: rows.length, counts: c, avgR: done.length ? done.reduce((a, r) => a + r.R, 0) / done.length : null, rows };
}
