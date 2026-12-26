// 隔日計畫：明天怎麼買、停損在哪、目標在哪；另有五種日線型態，給時光機挑「過去同樣的日子」用。
// 改寫自 day-trader-skill（MIT，Jake Schincariol）的 trader-scanner daily 與 trader-entry / trader-exit，
// 從美股盤中 5 分 K 改成台股日 K、隔日進場。只做多。純計算，可在 Node 測試。
// K 棒格式沿用收盤速覽：{ time, open, high, low, close, volume }
import { addTicks as shift, roundTick as tick, limits } from './twrules.js';

export const MIN_BARS = 30;

export const SETUPS = [
  ['breakout_20d', '20 日新高突破', '收盤高於前 20 日所有收盤'],
  ['bull_flag', '多頭旗形', '前 10 日漲超過 10%，最近 5 日收盤在 5% 區間內整理'],
  ['reclaim_ma20', '站回月線', '昨收在 20 日均線下，今收站上'],
  ['oversold', '超賣', 'RSI 14 低於 30'],
  ['oversold_bounce', '超賣反彈', '昨日 RSI 14 低於 30，今日收紅'],
];
export const LABEL = Object.fromEntries(SETUPS.map(([k, l]) => [k, l]));

// Wilder RSI（收盤陣列，最後一個值）
export function rsiLast(c, n = 14) {
  if (c.length < n + 1) return null;
  let ag = 0, al = 0;
  for (let i = 1; i <= n; i++) { const d = c[i] - c[i - 1]; ag += Math.max(d, 0) / n; al += Math.max(-d, 0) / n; }
  for (let i = n + 1; i < c.length; i++) {
    const d = c[i] - c[i - 1];
    ag = (ag * (n - 1) + Math.max(d, 0)) / n;
    al = (al * (n - 1) + Math.max(-d, 0)) / n;
  }
  return al ? 100 - 100 / (1 + ag / al) : 100;
}

const smaLast = (arr, n) => (arr.length < n ? null : arr.slice(-n).reduce((a, b) => a + b, 0) / n);

// 14 日 ATR（Wilder）
export function atr(bars, n = 14) {
  if (bars.length < n + 1) return null;
  const tr = [];
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i], pc = bars[i - 1].close;
    tr.push(Math.max(b.high - b.low, Math.abs(b.high - pc), Math.abs(b.low - pc)));
  }
  let a = tr.slice(0, n).reduce((x, y) => x + y, 0) / n;
  for (let i = n; i < tr.length; i++) a = (a * (n - 1) + tr[i]) / n;
  return a;
}

// closes 由舊到新，至少 30 筆
export function findSetups(c) {
  const L = c.length;
  const last = c[L - 1];
  const hi20 = Math.max(...c.slice(-21, -1));
  const ma20 = smaLast(c, 20);
  const ma20Prev = smaLast(c.slice(0, -1), 20);
  const run = c[L - 6] / c[L - 16] - 1;
  const last5 = c.slice(-5);
  const rng5 = (Math.max(...last5) - Math.min(...last5)) / last;
  const r = rsiLast(c);
  const rPrev = rsiLast(c.slice(0, -1));
  const tags = [];
  if (last > hi20) tags.push('breakout_20d');
  if (run > 0.10 && rng5 < 0.05) tags.push('bull_flag');
  if (c[L - 2] < ma20Prev && last > ma20) tags.push('reclaim_ma20');
  if (r !== null && r < 30) tags.push('oversold');
  if (rPrev !== null && rPrev < 30 && last > c[L - 2]) tags.push('oversold_bounce');
  return { tags, rsi: r, atLimitUp: last >= limits(c[L - 2]).up };
}

// ---------------------------------------------------------------- 計畫
// 怎麼進場，寫法要和實際的觸發規則（timemachine.js runPlan）一致。px：價格格式
export function entryText(p, px = String) {
  const x = px(p.entry);
  if (p.entryMode === 'open') return '明天開盤買進';
  if (p.entryMode === 'limit') return `明天掛限價 ${x} 等拉回，沒跌到就不成交`;
  if (p.entrySpec === 'breakout') return `明天突破 ${x}（今天高點再高 1 檔）才買`;
  return p.entry === p.refClose ? `明天在今天收盤 ${x} 以上才買，開低沒站回就不買` : `明天漲到 ${x} 才買`;
}
export const MIN_RISK_PCT = 0.5;   // 停損距離小於 0.5% 容易被一兩檔洗掉

export function defaultStop(setups) {
  return setups && setups.some((s) => s === 'oversold' || s === 'oversold_bounce') ? 'atr:1.5' : 'low';
}

// spec: { entry:'breakout'|'open'|'price:X', stop:'low'|'atr:K'|'pct:X'|'ma20'|'price:X', targetR, holdDays, setups, limits }
export function makePlan(bars, spec = {}) {
  const roundTick = (p,m) => tick(p,m,spec.product), addTicks = (p,n) => shift(p,n,spec.product);
  const errors = [], warnings = [];
  if (!bars || bars.length < 20) return { ok: false, errors: ['K 棒不足 20 根'] };
  const today = bars[bars.length - 1];
  const lim = spec.limits && spec.limits.up > 0 && spec.limits.down > 0 ? spec.limits : limits(today.close, spec.product);
  const entrySpec = spec.entry || 'breakout';
  const stopSpec = spec.stop || defaultStop(spec.setups);
  const targetR = Number(spec.targetR || 2);
  const holdDays = Math.max(1, Math.min(20, parseInt(spec.holdDays || 5, 10)));

  // check：進場體檢的買點、停損、目標（spec.check = entry.js priceCheck 的結果）
  const ck = spec.check;
  let entry, entryMode;
  if (entrySpec === 'check') {
    if (!ck) return { ok: false, errors: ['日 K 不到 70 天，沒有體檢價位，請改用其他買法'] };
    entry = roundTick(ck.entry, 'up');
    entryMode = entry < today.close ? 'limit' : 'breakout';
  } else if (entrySpec === 'breakout') { entry = addTicks(today.high, 1); entryMode = 'breakout'; }
  else if (entrySpec === 'open') { entry = today.close; entryMode = 'open'; }
  else if (/^price:/.test(entrySpec)) { entry = roundTick(parseFloat(entrySpec.slice(6)), 'up'); entryMode = entry < today.close ? 'limit' : 'breakout'; }
  else return { ok: false, errors: ['看不懂的進場方式：' + entrySpec] };

  let stop;
  const [sk, sv] = stopSpec.split(':');
  if (sk === 'check') {
    if (!ck) return { ok: false, errors: ['沒有體檢價位，請改用其他停損方式'] };
    stop = ck.stop;
  } else if (sk === 'low') stop = addTicks(today.low, -1);
  else if (sk === 'atr') {
    const a = atr(bars, 14);
    if (a === null) return { ok: false, errors: ['ATR 需要至少 15 根 K 棒'] };
    stop = roundTick(entry - parseFloat(sv || '1.5') * a, 'down');
  } else if (sk === 'pct') stop = roundTick(entry * (1 - parseFloat(sv) / 100), 'down');
  else if (sk === 'ma20') stop = addTicks(smaLast(bars.map((b) => b.close), 20), -1);
  else if (sk === 'price') stop = roundTick(parseFloat(sv), 'down');
  else return { ok: false, errors: ['看不懂的停損方式：' + stopSpec] };

  if (!Number.isFinite(entry)) return { ok: false, errors: ['請輸入買價'] };
  if (!Number.isFinite(stop)) return { ok: false, errors: ['請輸入停損數值'] };
  if (!(stop < entry)) errors.push(`停損 ${stop} 沒有低於買點 ${entry}`);
  if (entry > lim.up) errors.push(`買點 ${entry} 高於明天漲停 ${lim.up}，明天不可能成交`);
  if (!(targetR > 0)) errors.push('目標倍數要大於 0');
  if (errors.length) return { ok: false, errors };

  const risk = entry - stop;
  const riskPct = (risk / entry) * 100;
  if (riskPct < MIN_RISK_PCT) return { ok: false, errors: [`停損距離只有 ${riskPct.toFixed(2)}%，太窄`] };
  // 目標：體檢模式用體檢的目標價（壓力區），其他用 R 倍數
  const useCk = spec.target === 'check' && ck?.target > entry;
  const target = useCk ? ck.target : roundTick(entry + targetR * risk, 'near');
  const tR = useCk ? Math.round(((target - entry) / risk) * 10) / 10 : targetR;

  if (entryMode === 'open') warnings.push('開盤價還不知道，實際買價與停損距離會隨開盤跳空改變');
  if (stop < lim.down) warnings.push(`停損 ${stop} 低於明天跌停 ${lim.down}，第一天跌停時可能賣不掉`);
  if (target > today.close * 1.1 ** holdDays) warnings.push(`目標價 ${target} 就算連續漲停 ${holdDays} 天也到不了，拉長持有天數或調低目標`);
  if (riskPct > 8) warnings.push(`停損距離 ${riskPct.toFixed(1)}%，接近一根跌停`);

  return {
    ok: true, warnings, date: today.time, refClose: today.close, limits: lim,
    entry, entryMode, entrySpec, stop, stopSpec, target, targetR: tR, holdDays,
    risk: Math.round(risk * 100) / 100, riskPct: Math.round(riskPct * 100) / 100,
  };
}
