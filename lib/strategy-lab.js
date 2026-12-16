// 策略研究室：「收盤突破前 N 日最高價」的歷史回測。純計算，可在 Node 測試。
// 概念來自外部改版 3.3.0 的 backtestBreakout，規則重寫：
//   訊號日收盤後才知道有突破，所以隔天「開盤價」買進，買進當天算第 1 天，第 H 天收盤賣出。隔夜跳空不算進獲利。
//   持有期間不再進場，每筆都不重疊。隔天一開盤就鎖漲停視為買不到。
//   用還原除權息的兩年日 K；單日變動超過漲跌幅上限的區段（減資、面額變更）不採用。
//   對照組：同一天隨便買同一批股票（多檔），或同一檔的任何一天（單檔），扣同樣成本。
import { roundTrip, DEFAULT_COSTS } from './twrules.js';

export const RULES = [[20, 5], [20, 10], [60, 5], [60, 10]]; // [突破天數, 持有天數]，四組一起列，避免只挑好看的
export const SLIP = 0.001;       // 單邊滑價 0.1%
export const MIN_TRADES = 30;    // 較舊、較新兩段都要有這麼多筆
export const MIN_WEEKS = 20;     // 訊號至少分布在 20 個不同的週
export const MIN_T = 2.5;        // 四組一起比，門檻比單一檢定的 2 高
const POOL = 8;                  // 同一天至少有 8 檔才用「同一天隨便買」對照

const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const weekOf = (iso) => Math.floor((Date.parse(iso + 'T00:00:00Z') / 86400000 + 3) / 7);

// 第 i 天收盤後決定買，隔天開盤進、第 hold 天收盤出的淨報酬；買不到或資料異常回傳 null
export function tradeAt(bars, i, hold, costs = DEFAULT_COSTS, slip = SLIP) {
  const buy = bars[i + 1], sell = bars[i + hold];
  if (!buy || !sell || !(buy.open > 0)) return null;
  if (buy.low === buy.high && buy.open >= bars[i].close * 1.09) return null; // 一價鎖漲停
  for (let k = i + 1; k <= i + hold; k++) if (Math.abs(bars[k].close / bars[k - 1].close - 1) > 0.11) return null;
  const a = buy.open * (1 + slip), b = sell.close * (1 - slip);
  return (roundTrip(a, b, 1000, costs).net / (a * 1000)) * 100;
}

// stocks：[{ id, bars }]；回傳每組規則的結果
export function runLab(stocks, { rules = RULES, costs = DEFAULT_COSTS, slip = SLIP } = {}) {
  const set = (stocks || []).filter((s) => s.bars?.length >= 120);
  const dates = [...new Set(set.flatMap((s) => s.bars.map((b) => b.time)))].sort();
  const rows = rules.map(([look, hold]) => {
    const trades = [], byDate = new Map(), own = new Map();
    for (const { id, bars } of set) {
      const all = [];
      let free = 0; // 上一筆賣出那天收盤後才能再看訊號
      for (let i = look; i + hold < bars.length; i++) {
        const r = tradeAt(bars, i, hold, costs, slip);
        if (r == null) continue;
        const date = bars[i].time;
        all.push(r);
        if (!byDate.has(date)) byDate.set(date, []);
        byDate.get(date).push(r);
        if (i < free) continue;
        let hi = 0, odd = false;
        for (let k = i - look; k < i; k++) {
          if (bars[k].high > hi) hi = bars[k].high;
          if (Math.abs(bars[k + 1].close / bars[k].close - 1) > 0.11) odd = true;
        }
        if (odd || !(bars[i].close > hi)) continue;
        trades.push({ id, date, ret: r });
        free = i + hold;
      }
      own.set(id, mean(all));
    }
    const pooled = set.length >= POOL;
    for (const t of trades) {
      const day = byDate.get(t.date);
      t.base = pooled && day.length >= POOL ? mean(day) : own.get(t.id);
      t.excess = t.ret - t.base;
    }
    trades.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    // 依日期切：整段期間較舊的 60% 與較新的 40%
    const cut = dates[Math.floor(dates.length * 0.6)] || '';
    const older = trades.filter((t) => t.date < cut), newer = trades.filter((t) => t.date >= cut);
    // 同一週的訊號常常同漲同跌，先合成每週一個數字再看是否穩定大於 0
    const wk = new Map();
    for (const t of trades) { const k = weekOf(t.date); if (!wk.has(k)) wk.set(k, []); wk.get(k).push(t.excess); }
    const w = [...wk.values()].map(mean), wm = mean(w);
    const sd = w.length > 1 ? Math.sqrt(w.reduce((s, x) => s + (x - wm) ** 2, 0) / (w.length - 1)) : null;
    const t = sd > 0 ? wm / (sd / Math.sqrt(w.length)) : null;
    const side = (a) => ({ n: a.length, ret: mean(a.map((x) => x.ret)), excess: mean(a.map((x) => x.excess)) });
    const out = {
      look, hold, n: trades.length, weeks: w.length, t,
      win: trades.length ? trades.filter((x) => x.ret > 0).length / trades.length : null,
      ret: mean(trades.map((x) => x.ret)), base: mean(trades.map((x) => x.base)), excess: mean(trades.map((x) => x.excess)),
      worst: trades.length ? Math.min(...trades.map((x) => x.ret)) : null,
      older: side(older), newer: side(newer), pooled,
    };
    return { ...out, verdict: judge(out) };
  });
  return { stocks: set.length, skipped: (stocks || []).length - set.length, from: dates[0] || null, to: dates.at(-1) || null, rows };
}

export function judge(r) {
  if (r.older.n < MIN_TRADES || r.newer.n < MIN_TRADES || r.weeks < MIN_WEEKS) return { key: 'few', label: '樣本不足' };
  if (r.excess > 0 && r.older.excess > 0 && r.newer.excess > 0 && r.ret > 0 && r.t >= MIN_T) return { key: 'ok', label: '前後段都有效' };
  if (r.excess <= 0) return { key: 'bad', label: '沒有比隨便買好' };
  return { key: 'weak', label: '優勢不穩定' };
}
