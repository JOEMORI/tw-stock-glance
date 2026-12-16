import test from 'node:test';
import assert from 'node:assert/strict';
import { timeOfDayRvol, analyzeShortTerm, analyzeSwing, backtestShortTerm, equalWeightReturnIndex } from '../lib/trading-modes.js';

const mkBar = (i, { open = 100, high = 101, low = 99, close = 100, volume = 100, slot } = {}) => ({ time: `2026-12-01T${String(1 + Math.floor(i / 12)).padStart(2, '0')}:${String((i % 12) * 5).padStart(2, '0')}:00.000Z`, slot: slot || `${String(9 + Math.floor(i / 12)).padStart(2, '0')}:${String((i % 12) * 5).padStart(2, '0')}`, open, high, low, close, volume });

test('RVOL 只與相同時間位置比較，歷史少於五日不輸出', () => {
  const current = [mkBar(0, { slot: '09:00', volume: 15 }), mkBar(1, { slot: '09:05', volume: 25 })];
  const priors = Array.from({ length: 5 }, (_, n) => [mkBar(0, { slot: '09:00', volume: 10 + n }), mkBar(1, { slot: '09:05', volume: 20 + n })]);
  const result = timeOfDayRvol(current, priors);
  assert.equal(result.n, 5);
  assert.equal(result.current, 40);
  assert.ok(result.value > 1);
  assert.equal(timeOfDayRvol(current, priors.slice(0, 4)).value, null);
});

test('短線分析獨立計算 VWAP、開盤區間及突破', () => {
  const bars = Array.from({ length: 9 }, (_, i) => mkBar(i, i < 6 ? { high: 100, low: 98, close: 99.5 } : { high: 103, low: 101, close: 102.5, volume: 200 }));
  const result = analyzeShortTerm(bars, { prevClose: 99 });
  assert.equal(result.status, 'ok');
  assert.equal(result.mode, 'short');
  assert.equal(result.breakout, true);
  assert.equal(result.openingRange.high, 100);
  assert.ok(result.vwap > 0);
  assert.equal(result.dataQuality.delayMinutes, 20);
});

test('波段分析使用日線並在樣本不足時拒絕輸出', () => {
  const daily = Array.from({ length: 80 }, (_, i) => ({ time: `2026-09-${String((i % 28) + 1).padStart(2, '0')}`, open: 100 + i, high: 102 + i, low: 99 + i, close: 101 + i, volume: 1000 }));
  const result = analyzeSwing(daily);
  assert.equal(result.status, 'ok');
  assert.equal(result.mode, 'swing');
  assert.ok(result.ma20 > result.ma60);
  assert.equal(analyzeSwing(daily.slice(0, 30)).status, 'insufficient');
});

test('短線回測下一根開盤進場、計入成本，觸及停損與目標同根時保守採停損', () => {
  const bars = Array.from({ length: 10 }, (_, i) => mkBar(i, i < 6 ? { open: 99, high: 100, low: 98, close: 99.5 } : { open: 101, high: 102, low: 100, close: 101 }));
  bars[6] = mkBar(6, { open: 100, high: 103, low: 100, close: 102 }); // 訊號棒
  bars[7] = mkBar(7, { open: 102, high: 112, low: 97, close: 105 }); // 下一根同時碰到停損與目標
  const result = backtestShortTerm([{ date: '2026-12-01', bars }], { slip: 0 });
  assert.equal(result.trades, 1);
  assert.equal(result.rows[0].outcome, 'stop');
  assert.ok(result.rows[0].netPct < 0);
  assert.match(result.caveat, /手續費/);
});


test('波段相對強弱代理使用市場或產業等權日報酬，覆蓋不足的日期不補值', () => {
  const ids = ['2330', '2303', '2454', '2317', '6669'];
  const market = {
    dates: ['2026-12-14', '2026-12-15', '2026-12-16'],
    prices: [
      Object.fromEntries(ids.map((id) => [id, [100, 1000, 0.01]])),
      Object.fromEntries(ids.map((id) => [id, [101, 1000, -0.01]])),
      { '2330': [99, 1000, 0.02] },
    ],
  };
  const sector = equalWeightReturnIndex(market, ids);
  assert.equal(sector.length, 2);
  assert.equal(sector[0].source, 'industry-equal-weight-proxy');
  assert.ok(Math.abs(sector[1].close - 99.99) < 1e-8);
  const broad = equalWeightReturnIndex(market, null, { minMarketStocks: 5 });
  assert.equal(broad.length, 2);
  assert.equal(broad[0].source, 'market-equal-weight-proxy');
});
