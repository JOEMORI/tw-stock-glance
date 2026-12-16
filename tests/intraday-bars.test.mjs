import test from 'node:test';
import assert from 'node:assert/strict';
import { parseYahooIntradayBars, splitSessions } from '../lib/intraday.js';

test('Yahoo 5 分鐘 parser 保留 OHLCV、台灣時段 slot 與延遲標籤', () => {
  const result = parseYahooIntradayBars({ chart: { result: [{
    timestamp: [Date.UTC(2026, 11, 16, 1, 0) / 1000, Date.UTC(2026, 11, 16, 1, 5) / 1000],
    meta: { chartPreviousClose: 99 }, indicators: { quote: [{ open: [100, 101], high: [102, 103], low: [99, 100], close: [101, 102], volume: [1000, 1200] }] },
  }] } });
  assert.equal(result.bars.length, 2);
  assert.equal(result.bars[0].slot, '09:00');
  assert.equal(result.bars[1].close, 102);
  assert.equal(result.bars[1].volume, 1200);
  assert.equal(result.delayMinutes, 20);
});

test('60 天分日：不完整的歷史日排除，今天分開放（4.0 會把半天當整天，量比虛增）', () => {
  const day = (d, n) => Array.from({ length: n }, (_, i) => { const t = Date.UTC(2026, 11, d, 1, 0) + i * 3e5; return { time: new Date(t).toISOString(), slot: new Date(t + 8 * 3600e3).toISOString().slice(11, 16), close: 10, volume: 1 }; });
  const s = splitSessions([...day(14, 54), ...day(15, 12), ...day(16, 20)]);
  assert.equal(s.current.date, '2026-12-16'); assert.deepEqual(s.history.map((x) => x.date), ['2026-12-14']); assert.equal(s.dropped, 1);
});
