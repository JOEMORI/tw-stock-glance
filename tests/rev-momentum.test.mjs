import test from 'node:test';
import assert from 'node:assert/strict';
import { momentumList, cohorts, latestMonth } from '../lib/rev-momentum.js';
const ids = Array.from({ length: 1200 }, (_, i) => String(1000 + i)), hot = new Set(ids.slice(0, 20));
const month = (n = 1200) => Object.fromEntries(ids.slice(0, n).map((id) => [id, [hot.has(id) ? 150 : 100, 100, 100, 0, 0]]));
const rev = { 'rev:2026-07': month(), 'rev:2026-08': month(), 'rev:2026-09': month(), 'rev:2026-10': month(30) };
const dates = []; for (let d = Date.UTC(2026, 8, 1); dates.length < 60; d += 864e5) if (new Date(d).getUTCDay() % 6) dates.push(new Date(d).toISOString().slice(0, 10));
const start = dates.findIndex((d) => d >= '2026-10-13');
const market = { dates, prices: dates.map((_, t) => Object.fromEntries(ids.map((id) => [id, [100, id === '1001' ? 1 : 1000, hot.has(id) && t > start ? 0.01 : 0]]))) };
test('最新月份要大部分公司都公布了才用', () => assert.equal(latestMonth(rev), '2026-09'));
test('清單：三個月都要超過 20%，成交太少的排除', () => {
  const r = momentumList(rev, market);
  assert.deepEqual(r.months, ['2026-07', '2026-08', '2026-09']); assert.equal(r.rows.length, 19); assert.ok(!r.rows.some((x) => x.id === '1001'));
  assert.deepEqual(r.rows[0].yoy, [50, 50, 50].map((v) => r.rows[0].yoy[0]));
});
test('對答案：次月 13 日之後才起算，還沒到期的留空，不偷看當天', () => {
  const c = cohorts(rev, market, { horizons: [10, 40] });
  assert.equal(c.length, 1); assert.equal(c[0].date, '2026-10-13'); assert.equal(c[0].ex40, null);
  const g = (1.01 ** 10 - 1) * 100; assert.ok(Math.abs(c[0].ex10 - (g - (g * 19) / 1199)) < 1e-6);
});
