// 進場體檢：把散在各處的分析整理成一個問題的答案「現在是不是合適的進場點」。
// 規則參考開源專案（都是公開、可檢查的規則，不用 AI）：
//   daily_stock_analysis（ZhuLinsen）：離月線 5% 以上不追高，強勢股放寬到 1.5 倍；只有「靠近支撐且站穩」或「帶量突破壓力」才建議買，
//     卡在支撐與壓力中間就觀望；給理想買點、次要買點、停損、目標，並回測自己的建議。
//   twstock 四大買賣點（mlouielu/twstock）：量增收紅、量縮價不跌、3 日均價轉上、3 日均價大於 6 日均價（賣點相反）。
//   TradingView Entry Checklist：大盤寬度、14 天內財報、相對強度。
// 純計算，可在 Node 測試。K 棒：{ time, open, high, low, close, volume }（已還原除權息）
import { levels, PERIODS } from './indicators.js';
import { roundTick, roundTrip, DEFAULT_COSTS } from './twrules.js';
import { firstDailyExit } from './backtest-core.js';

const avg = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const smaAt = (c, n, i = c.length - 1) => (i + 1 >= n ? avg(c.slice(i + 1 - n, i + 1)) : null);
function atrAt(bars, i, n = 14) {
  if (i < n) return null;
  let s = 0;
  for (let k = i - n + 1; k <= i; k++) s += Math.max(bars[k].high - bars[k].low, Math.abs(bars[k].high - bars[k - 1].close), Math.abs(bars[k].low - bars[k - 1].close));
  return s / n;
}

// twstock 四大買賣點（最後一天）
export function fourPoints(bars) {
  const n = bars.length;
  if (n < 8) return null;
  const c = bars.map((b) => b.close);
  const [t, y] = [bars[n - 1], bars[n - 2]];
  const ma3 = (i) => smaAt(c, 3, i), ma6 = (i) => smaAt(c, 6, i);
  const up3 = ma3(n - 1) > ma3(n - 2) && !(ma3(n - 2) > ma3(n - 3));
  const dn3 = ma3(n - 1) < ma3(n - 2) && !(ma3(n - 2) < ma3(n - 3));
  const buy = [
    t.volume > y.volume && t.close > t.open && '量增收紅',
    t.volume < y.volume && t.close > y.open && '量縮價不跌',
    up3 && '3 日均價轉向上',
    ma3(n - 1) > ma6(n - 1) && '3 日均價在 6 日均價之上',
  ].filter(Boolean);
  const sell = [
    t.volume > y.volume && t.close < t.open && '量增收黑',
    t.volume < y.volume && t.close < y.open && '量縮價跌',
    dn3 && '3 日均價轉向下',
    ma3(n - 1) < ma6(n - 1) && '3 日均價在 6 日均價之下',
  ].filter(Boolean);
  return { buy, sell };
}

// 只用價格就能判斷的部分（歷史回測也用同一套）。回傳趨勢、乖離、支撐壓力、建議價位與結論。
export function priceCheck(bars, { lv = null, rsStrong = false } = {}) {
  const n = bars.length;
  if (n < 70) return null;
  const c = bars.map((b) => b.close);
  const t = bars[n - 1];
  const close = t.close;
  const ma20 = smaAt(c, 20), ma60 = smaAt(c, 60), ma60p = smaAt(c, 60, n - 21);
  const a = atrAt(bars, n - 1) || close * 0.02;
  lv = lv || levels(bars, PERIODS.d.k, PERIODS.d.win);
  // 趨勢：月線在季線上、季線比一個月前高、收盤在季線上（回檔到月線下但守住季線仍算多頭）
  const trend = ma20 > ma60 && ma60 > ma60p && close > ma60 ? 'up' : close < ma60 && ma60 < ma60p ? 'down' : 'side';
  const bias = (close / ma20 - 1) * 100;
  // 帶量突破：今天收盤站上前 20 日高點，且量大於 20 日均量 1.3 倍。突破後，被突破的高點變成支撐
  const prev20 = bars.slice(n - 21, n - 1);
  const hi20 = Math.max(...prev20.map((b) => b.high)), lo20 = Math.min(...prev20.map((b) => b.low));
  const vol20 = avg(prev20.map((b) => b.volume));
  const breakout = close > hi20 && t.volume >= vol20 * 1.3;
  // 不追高的界線：離月線 5%；強勢股（多頭且相對強度 80 以上）或帶量突破當天放寬到 1.5 倍
  const biasMax = (trend === 'up' && rsStrong) || breakout ? 7.5 : 5;
  // 支撐：最近的支撐區、月線、（突破時）前 20 日高點，取在現價下方最高的；壓力：現價上方最近的壓力區
  const supCands = [lv.sup?.price, ma20, breakout ? hi20 : null].filter((x) => x && x < close);
  const sup = supCands.length ? Math.max(...supCands) : null;
  const resZ = [lv.res, lv.res2].filter((z) => z && z.price > close).sort((x, y) => x.price - y.price);
  const res = resZ.length ? resZ[0].price : null; // 最近的壓力：站上它才算突破（次要買點）
  const stop = sup ? roundTick(Math.min(sup * 0.99, sup - 0.5 * a), 'down') : roundTick(close - 1.5 * a, 'down');
  // 目標：測試過兩次以上的壓力區；沒有就用近 60 日高點；再沒有（已創新高）用 3 倍 ATR 與「區間高度」（前 20 日高低差）較大者
  const strong = resZ.find((z) => z.touches >= 2);
  const hi60 = Math.max(...bars.slice(n - 60).map((b) => b.high));
  const target = roundTick(strong ? strong.price : hi60 > close + a ? hi60 : close + Math.max(3 * a, hi20 - lo20), 'near');
  const rr = close > stop ? (target - close) / (close - stop) : 0;
  // 靠近支撐：收盤在支撐上方一個 ATR（且不超過 3%）以內
  const nearSup = sup != null && close >= sup && close - sup <= Math.min(a, close * 0.03);
  // 理想買點：回到支撐附近；次要買點：站上壓力 1% 確認突破
  const ideal = sup ? roundTick(sup * 1.005, 'up') : null;
  const second = res ? roundTick(res * 1.01, 'up') : null;
  // 用理想買點時的風險報酬比；若現價已在支撐附近，就是現價
  const entry = nearSup || breakout ? close : ideal || close;
  const rrAtEntry = entry > stop ? (target - entry) / (entry - stop) : 0;
  return { close, ma20, ma60, atr: a, trend, bias, biasMax, sup, res, stop, target, rr, nearSup, breakout, ideal, second, entry, rrAtEntry, lv };
}

// 價格部分的分類（代號沿用舊名）。go：價位符合支撐或突破條件；wait：其他；no：下跌趨勢
export function priceVerdict(p) {
  if (!p) return null;
  if (p.trend === 'down') return { key: 'no', why: '股價在季線下方，季線也在往下' };
  if (p.bias > p.biasMax) return { key: 'wait', why: `離月線 ${p.bias.toFixed(1)}%，短線波動會比較大`, waitFor: 'pullback' };
  if ((p.nearSup || p.breakout) && p.rr >= 1.5) return { key: 'go', why: p.breakout ? '今天帶量突破前 20 日高點' : '回到支撐附近且站穩' };
  if (p.rr < 1) return { key: 'wait', why: '離壓力太近，往上空間小於往下風險', waitFor: 'pullback' };
  return { key: 'wait', why: '在支撐與壓力中間', waitFor: 'either' };
}

// 畫面上的狀態。2026-12-22 用全市場 1,932 天（2019-01 到 2026-12，日成交 500 萬以上）和 45 檔大型股兩年日 K 驗證過：
// 沒有一種狀態能穩定挑出會漲的股票，所以只描述現在的狀況與風險，不說該不該買。重現：scripts/check-entry.py
export const STATE = {
  down: { label: '下跌趨勢中', ev: '七年全市場實測：這種狀態之後 20 天，平均比同一天其他股票少漲 0.9%；不過約有一半的股票表現比一般好，所以是提醒，不是一定會跌。' },
  bad: { label: '多項不理想', ev: '好幾項同時不理想。這個組合沒有足夠的歷史可以驗證，請看下面是哪幾項。' },
  far: { label: '漲得急，波動大', ev: '七年全市場實測：之後 20 天平均沒有比較差，但途中跌超過 10% 的機會是 33%，一般是 21%。要買就把部位縮小。' },
  fit: { label: '沒有明顯警訊', ev: '45 檔大型股實測：照這種價位買進，扣成本後沒有比同一天買其他股票好（平均少 0.35%，63% 先碰到停損），不要只因為價位符合就買。' },
  ok: { label: '沒有明顯警訊', ev: '七年全市場實測：這種狀態之後 20 天的表現和其他股票差不多。' },
};
export const stateOf = (v, p) => (p.trend === 'down' ? 'down' : v.key === 'no' ? 'bad' : p.bias > p.biasMax ? 'far' : v.key === 'go' ? 'fit' : 'ok');

// 完整體檢。ctx 由畫面提供：rs（1 到 99）、regime（大盤體質）、chips（籌碼總評）、events（14 天內本股事件）、
// revenue（月營收年增序列）、four（四大買賣點，可省略）
export const ITEM_LABEL = { trend: '趨勢', bias: '離月線', rr: '風險報酬', vol: '量價', chips: '籌碼', market: '大盤', rs: '相對強度', fund: '基本面', events: '近期事件' };
export function entryCheck(bars, ctx = {}) {
  const rsVal = ctx.rs ?? null;
  const p = priceCheck(bars, { lv: ctx.levels, rsStrong: rsVal != null && rsVal >= 80 });
  if (!p) return null;
  const four = ctx.four || fourPoints(bars);
  const items = [];
  const it = (k, status, value, why) => items.push({ k, label: ITEM_LABEL[k], status, value, why });
  const pct = (x) => (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(1) + '%';

  it('trend', p.trend === 'up' ? 'ok' : p.trend === 'down' ? 'bad' : 'warn',
    p.trend === 'up' ? '多頭' : p.trend === 'down' ? '空頭' : '盤整',
    p.trend === 'up' ? '收盤在月線與季線上，季線往上' : p.trend === 'down' ? '收盤在季線下，季線往下；逆勢買進容易越攤越平' : '還沒形成明確方向，等站穩月線、季線');
  it('bias', p.bias > p.biasMax || p.bias < -8 ? 'warn' : 'ok', pct(p.bias),
    p.bias > p.biasMax ? `高於月線超過 ${p.biasMax}%，短線容易大漲大跌` : p.bias < -8 ? '跌離月線很遠，等止跌再看' : '和月線距離正常');
  it('rr', p.rr >= 2 ? 'ok' : p.rr >= 1 ? 'warn' : 'bad', p.rr > 0 ? p.rr.toFixed(1) + ' 倍' : '–',
    p.res ? `上看壓力 ${p.res.toFixed(2)}，下看停損 ${p.stop.toFixed(2)}；可能賺的至少要是可能賠的 2 倍` : `上方沒有明顯壓力，以 3 倍 ATR 估目標`);
  if (four) {
    const b = four.buy.length, s = four.sell.length;
    it('vol', b >= 3 && s <= 1 ? 'ok' : s >= 3 ? 'bad' : 'warn', `買點 ${b}／賣點 ${s}`,
      [...four.buy.map((x) => '✓' + x), ...four.sell.map((x) => '✗' + x)].join('、') || '沒有明顯的量價訊號');
  }
  const ch = ctx.chips;
  if (ch) it('chips', ch.score >= 2 ? 'ok' : ch.score <= -2 ? 'bad' : 'warn', ch.label,
    [...ch.up.map((x) => '＋' + x.t), ...ch.dn.map((x) => '－' + x.t)].slice(0, 3).join('；') || '沒有明顯籌碼訊號');
  else it('chips', 'na', '–', '籌碼資料累積中');
  const rg = ctx.regime;
  if (rg) it('market', rg.level === 'on' ? 'ok' : rg.level === 'off' ? 'bad' : 'warn', rg.label,
    rg.level === 'off' ? '多數股票在月線下，波動大，部位建議打 5 折' : rg.level === 'neutral' ? '大盤中性，部位建議打 75 折' : '多數股票在月線上');
  else it('market', 'na', '–', '大盤資料載入中');
  if (rsVal != null) it('rs', rsVal >= 70 ? 'ok' : rsVal >= 40 ? 'warn' : 'bad', `${rsVal} 分`,
    rsVal >= 70 ? '近 60 日比七成以上的股票強' : rsVal >= 40 ? '強弱和大盤差不多' : '比多數股票弱，弱勢股反彈常不持久');
  else it('rs', 'na', '–', '全市場資料累積中');
  const fd = ctx.fund;
  if (fd && fd.status !== 'na') it('fund', fd.status, fd.value, fd.why);
  else it('fund', 'na', '–', '營收與財報資料累積中');
  const ev = ctx.events || [];
  it('events', ev.length ? 'warn' : 'ok', ev.length ? `${ev.length} 件` : '無',
    ev.length ? ev.slice(0, 3).map((e) => `${e.date.slice(5).replace('-', '/')} ${e.t}`).join('、') + '；事件前後波動大，可等事件過後再進' : '14 天內沒有法說會、財報、除權息');

  // 結論：價格面先決定，再看其他項目扣分
  let v = priceVerdict(p);
  const bads = items.filter((x) => x.status === 'bad').map((x) => x.label);
  if (v.key === 'go' && bads.length) v = { key: 'wait', why: `${v.why}，但${bads.join('、')}不理想`, waitFor: 'confirm' };
  if (v.key !== 'no' && bads.length >= 3) v = { key: 'no', why: `${bads.join('、')}都不理想` };
  const factor = rg ? (rg.level === 'off' ? 0.5 : rg.level === 'neutral' ? 0.75 : 1) : 1;
  const state = stateOf(v, p);
  const label = STATE[state].label;
  let how = '';
  if (v.key === 'go') how = `進場參考 ${p.entry.toFixed(2)}，跌破 ${p.stop.toFixed(2)} 停損，目標 ${p.target.toFixed(2)}`;
  else if (v.key === 'wait') {
    const parts = [];
    if (p.ideal && v.waitFor !== 'confirm') parts.push(`回到 ${p.ideal.toFixed(2)} 附近（支撐）且站穩`);
    if (p.second && v.waitFor !== 'pullback') parts.push(`收盤站上 ${p.second.toFixed(2)}（突破壓力）且帶量`);
    if (v.waitFor === 'confirm') parts.push('不理想的項目改善');
    if (!p.ideal && v.waitFor !== 'confirm') parts.unshift('止跌、出現新的支撐');
    how = parts.length ? '等' + parts.join('，或') : '';
  }
  return { ...v, state, label, ev: STATE[state].ev, how, items, price: p, four, factor, ok: items.filter((x) => x.status === 'ok').length, scored: items.filter((x) => x.status !== 'na').length };
}

// 歷史回測（只用價格條件，籌碼與大盤沒有足夠歷史）：過去每一天若價位符合條件（go），
// 照當天的停損與目標，之後 20 個交易日內先碰到哪一個。對照所有日子隨便買的結果。
export function entryBacktest(bars, { hold = 20, look = 500, step = 1, costs = DEFAULT_COSTS } = {}) {
  const n = bars.length;
  if (n < 200) return null;
  const from = Math.max(120, n - look - hold);
  const go = [], all = [];
  for (let i = from; i < n - hold; i += step) {
    const sub = bars.slice(0, i + 1);
    const p = priceCheck(sub);
    if (!p) continue;
    const v = priceVerdict(p);
    // 與時光機共用同一套日 K 出場規則：跳空以開盤價估算，同日同時觸及停損與目標採保守停損。
    const exit = firstDailyExit(bars, { stop: p.stop, target: p.target, start: i + 1, end: i + hold + 1 });
    const res = exit?.outcome || 'none';
    const exitPrice = exit?.price ?? bars[i + hold].close;
    const tradeRet = (exitPrice / p.close - 1) * 100;
    // 以一張（1,000 股）計算來回手續費與賣出證交稅；自選折數／最低手續費由呼叫端帶入。
    const tradeRetNet = roundTrip(p.close, exitPrice, 1000, costs).net / (p.close * 1000) * 100;
    const r20 = (bars[i + hold].close / p.close - 1) * 100;
    all.push({ res, r20, tradeRet, tradeRetNet, exitPrice, gap: !!exit?.gap });
    if (v.key === 'go') go.push({ i, date: bars[i].time, res, r20, tradeRet, tradeRetNet, exitPrice, gap: !!exit?.gap });
  }
  const sum = (arr) => arr.length ? {
    n: arr.length,
    target: arr.filter((x) => x.res === 'target').length / arr.length,
    stop: arr.filter((x) => x.res === 'stop').length / arr.length,
    r20: avg(arr.map((x) => x.r20)),
    tradeRet: avg(arr.map((x) => x.tradeRet ?? x.r20)),
    tradeRetNet: avg(arr.map((x) => x.tradeRetNet ?? x.tradeRet ?? x.r20)),
    win20: arr.filter((x) => x.r20 > 0).length / arr.length,
    gapExits: arr.filter((x) => x.gap).length,
  } : { n: 0 };
  // 同一波連續好幾天都是 go 時，只算第一天，避免重複計算
  const firsts = go.filter((x, k) => k === 0 || x.i - go[k - 1].i > 3);
  return { hold, go: sum(firsts), goDays: go.length, all: sum(all), last: go.slice(-5).map((x) => x.date) };
}
