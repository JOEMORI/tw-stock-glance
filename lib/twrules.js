// 台股交易規則：升降單位、漲跌停、手續費與證交稅、部位試算。
// 純計算，不碰瀏覽器 API，可在 Node 測試。價格以「分」整數運算避免浮點誤差。

const cents = (x) => Math.round(x * 100);
const fromCents = (c) => c / 100;

// 股票升降單位（元）。ETF 不在範圍內。
export function tickSize(price) {
  if (price < 10) return 0.01;
  if (price < 50) return 0.05;
  if (price < 100) return 0.1;
  if (price < 500) return 0.5;
  if (price < 1000) return 1;
  return 5;
}

// 對齊升降單位。mode: 'down' 向下、'up' 向上、'near' 四捨五入。
// 不可先把價格四捨五入到分再取檔，否則 33.495 會先變 33.50（用櫃買全部上櫃股票比對時抓到的錯）。
export function roundTick(price, mode = 'near') {
  const pc = price * 100;
  const snap = (tc) => {
    const q = pc / tc;
    const r = mode === 'down' ? Math.floor(q + 1e-7) : mode === 'up' ? Math.ceil(q - 1e-7) : Math.round(q);
    return r * tc;
  };
  const tc = cents(tickSize(price));
  let out = snap(tc);
  const t2 = cents(tickSize(fromCents(out)));
  if (t2 !== tc) out = snap(t2);   // 取整後落到另一個級距，改用該級距
  return fromCents(Math.round(out));
}

// 往上 / 往下 n 檔
export function addTicks(price, n) {
  let p = roundTick(price, n >= 0 ? 'up' : 'down');
  const step = n >= 0 ? 1 : -1;
  for (let i = 0; i < Math.abs(n); i++) {
    const t = step > 0 ? tickSize(p) : tickSize(fromCents(cents(p) - 1));
    p = fromCents(cents(p) + step * cents(t));
  }
  return p;
}

// 次一交易日漲跌停（±10%）：漲停向下取檔、跌停向上取檔
export function limits(refPrice) {
  const rc = cents(refPrice);
  return { up: roundTick((rc * 11) / 1000, 'down'), down: roundTick((rc * 9) / 1000, 'up') };
}

// 手續費 0.1425% × 折數，最低 minFee 元；賣出證交稅 0.3%（現股，非當沖）
export const DEFAULT_COSTS = { feeRate: 0.001425, discount: 0.6, minFee: 20, taxRate: 0.003 };

export function fee(amount, c = DEFAULT_COSTS) {
  return amount > 0 ? Math.max(c.minFee, Math.floor(amount * c.feeRate * c.discount)) : 0;
}
export function tax(sellAmount, c = DEFAULT_COSTS) {
  return Math.floor(sellAmount * c.taxRate);
}
export function roundTrip(buyPrice, sellPrice, shares, c = DEFAULT_COSTS) {
  const buy = buyPrice * shares;
  const sell = sellPrice * shares;
  const costs = fee(buy, c) + fee(sell, c) + tax(sell, c);
  return { gross: sell - buy, costs, net: sell - buy - costs };
}

// 依單筆最大虧損算股數。lotMode: 'lot' 只買整張、'odd' 允許零股
export function sizePosition({ entry, stop, maxLoss, capital, lotMode = 'lot', costs = DEFAULT_COSTS }) {
  if (!(entry > stop)) return { shares: 0, reason: '停損須低於進場價' };
  const unit = lotMode === 'lot' ? 1000 : 1;
  const lossFor = (sh) => -roundTrip(entry, stop, sh, costs).net;
  const maxByCash = Math.floor(capital / (entry * unit + 0.0001)) * unit;
  let sh = Math.min(Math.floor(maxLoss / ((entry - stop) * unit)) * unit, maxByCash);
  while (sh > 0 && lossFor(sh) > maxLoss) sh -= unit;
  if (sh <= 0) {
    return {
      shares: 0,
      reason: lotMode === 'lot'
        ? `一張碰到停損約虧 ${Math.round(lossFor(1000)).toLocaleString('en-US')} 元，超過單筆上限 ${Math.round(maxLoss).toLocaleString('en-US')} 元；設定裡可以改成允許零股`
        : '資金或單筆上限不足以買進一股',
    };
  }
  return { shares: sh, cost: entry * sh, lossAtStop: lossFor(sh) };
}
