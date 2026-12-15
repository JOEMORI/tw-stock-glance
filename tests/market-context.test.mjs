import assert from 'node:assert/strict';
import { breadthSeries, regime, regimeAt } from '../lib/pulse.js';
import { marketContextForecast, foreignPriceDivergence } from '../lib/market-context.js';

const dates = Array.from({ length: 180 }, (_, i) => new Date(Date.UTC(2025, 0, 1) + i * 86400000).toISOString().slice(0, 10));
const ids = Array.from({ length: 50 }, (_, i) => String(1000 + i));
const prices = [];
const closes = Object.fromEntries(ids.map((id) => [id, 100]));
for (let t = 0; t < dates.length; t++) {
  const row = {};
  for (let j = 0; j < ids.length; j++) {
    const id = ids[j];
    const marketRet = Math.floor(t / 45) % 2 === 0 ? 0.0022 : -0.0018;
    const stockTilt = j === 0 ? 0.0009 : j < 6 ? 0.0005 : ((j % 7) - 3) * 0.00005;
    const ret = t === 0 ? 0 : marketRet + stockTilt;
    closes[id] *= 1 + ret;
    row[id] = [closes[id], 1000, ret];
  }
  prices.push(row);
}
const market = { dates, prices };
const breadth = breadthSeries(market);
assert.deepEqual(regime(breadth), regimeAt(breadth, breadth.length - 1));

const ctx = marketContextForecast(market, '1000', ids.slice(1, 6));
assert.ok(ctx);
assert.equal(ctx.status, 'ok');
assert.ok(ctx.n >= 8);
assert.ok(ctx.excess.n >= 8);
assert.ok(ctx.stock.median != null);
assert.equal(ctx.groupAvailable, true);
assert.ok(ctx.condition.includes('市場'));

const lastDates = dates.slice(-5);
market.instDates = lastDates;
market.inst = lastDates.map(() => ({ '1000': -100 }));
for (const row of prices.slice(-5)) row['1000'][2] = 0.01;
const div = foreignPriceDivergence(market, '1000');
assert.ok(div);
assert.equal(div.kind, 'distribution');
assert.ok(div.flowRatio < 0);
console.log('市場環境條件樣本、族群相對表現、外資背離：9 項通過');
