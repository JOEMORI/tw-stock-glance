// 共用歷史交易出場判定。日 K 無法知道同一根 K 棒內的先後順序時，保守地先算停損。
// 開盤跳空穿越停損／目標時，以開盤價估算實際成交價。
export function resolveDailyExitBar(bar, { stop, target } = {}) {
  if (!bar || !(stop > 0) || !(target > stop)) return null;
  const open = Number(bar.open);
  const low = Number(bar.low);
  const high = Number(bar.high);
  if (Number.isFinite(open) && open <= stop) return { outcome: 'stop', price: open, gap: open < stop };
  if (Number.isFinite(open) && open >= target) return { outcome: 'target', price: open, gap: open > target };
  const hitStop = Number.isFinite(low) && low <= stop;
  const hitTarget = Number.isFinite(high) && high >= target;
  if (hitStop) return { outcome: 'stop', price: stop, ambiguous: hitTarget };
  if (hitTarget) return { outcome: 'target', price: target };
  return null;
}

export function firstDailyExit(bars, { stop, target, start = 0, end = bars?.length } = {}) {
  const a = Math.max(0, start);
  const b = Math.min(bars?.length || 0, end == null ? bars.length : end);
  for (let i = a; i < b; i++) {
    const hit = resolveDailyExitBar(bars[i], { stop, target });
    if (hit) return { ...hit, index: i, day: i - a + 1 };
  }
  return null;
}
