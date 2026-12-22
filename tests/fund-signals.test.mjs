import test from 'node:test';
import assert from 'node:assert/strict';
import { fundSignals, fundItems, markFresh, yoySeries, streakOf } from '../lib/fund-signals.js';
const rev = (v, y = 2026) => [...Array.from({ length: 12 }, (_, i) => ({ y: y - 1, m: i + 1, revenue: 100 })), ...v.map((x, i) => ({ y, m: i + 1, revenue: 100 + x }))];
test('營收年增連續為負：從最新月往回數，缺月就停', () => {
  const s = fundSignals({ revenue: rev([5, -3, -8]) }, '2026-04-12');
  assert.equal(s[0].k, 'revDown'); assert.equal(s[0].n, 2); assert.equal(s[0].fresh, true); assert.match(s[0].text, /連 2 個月為負（3 月 −8\.0%）/);
  assert.equal(fundSignals({ revenue: rev([-5, 3, -8]) }, '2026-04-12').length, 0);
  assert.equal(fundSignals({ revenue: rev([5, -3, -8]), financial: true }, '2026-04-12').length, 0);
  assert.equal(streakOf(yoySeries(rev([-1, -1, -1]).filter((x) => !(x.y === 2026 && x.m === 2))), (v) => v < 0), 1);
});
test('過了公布期就不算新的；太久沒有新資料就不提', () => {
  assert.equal(fundSignals({ revenue: rev([5, -3, -8]) }, '2026-04-25')[0].fresh, false);
  assert.equal(fundSignals({ revenue: rev([5, -3, -8]) }, '2026-07-01').length, 0);
});
test('本業轉虧：和去年同季比，一直虧的不算', () => {
  const q = (a, b) => [{ k: 2025 * 4 + 2, op: a, label: '2025 Q3' }, { k: 2026 * 4 + 2, op: b, label: '2026 Q3' }];
  assert.equal(fundSignals({ quarters: q(5, -1) }, '2026-11-20')[0].text, '2026 Q3 本業轉為虧損，去年同季有獲利');
  assert.equal(fundSignals({ quarters: q(-5, -1) }, '2026-11-20').length, 0);
  assert.equal(fundSignals({ quarters: q(5, -1) }, '2026-12-22')[0].fresh, false);
  assert.equal(fundSignals({}, '2026-12-22').length, 0);
});
test('同一期只新 3 天；持股比自選股急，之後都降到其他', () => {
  const seen = {}, s = () => fundSignals({ revenue: rev([5, -3, -8]) }, '2026-04-08');
  assert.equal(fundItems('1', '甲', markFresh('1', s(), seen, '2026-04-08'), { holding: true })[0].pri, 1);
  assert.equal(fundItems('1', '甲', markFresh('1', s(), seen, '2026-04-11'))[0].pri, 2);
  const it = fundItems('1', '甲', markFresh('1', s(), seen, '2026-04-12'), { holding: true })[0];
  assert.equal(it.pri, 4); assert.match(it.title, /71 期較差/);
});
