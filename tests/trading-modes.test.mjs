import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeSwing, equalWeightReturnIndex } from '../lib/trading-modes.js';

test('波段分析使用日線並在樣本不足時拒絕輸出', () => {
  const daily = Array.from({ length: 80 }, (_, i) => ({ time: `2026-09-${String((i % 28) + 1).padStart(2, '0')}`, open: 100 + i, high: 102 + i, low: 99 + i, close: 101 + i, volume: 1000 }));
  const result = analyzeSwing(daily);
  assert.equal(result.status, 'ok');
  assert.equal(result.mode, 'swing');
  assert.ok(result.ma20 > result.ma60);
  assert.equal(analyzeSwing(daily.slice(0, 30)).status, 'insufficient');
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
