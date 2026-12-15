import assert from 'node:assert/strict';
import { firstDailyExit, resolveDailyExitBar } from '../lib/backtest-core.js';
import { runPlan } from '../lib/timemachine.js';

assert.deepEqual(resolveDailyExitBar({ open: 85, low: 82, high: 95 }, { stop: 90, target: 110 }), {
  outcome: 'stop', price: 85, gap: true,
});
assert.deepEqual(resolveDailyExitBar({ open: 112, low: 108, high: 115 }, { stop: 90, target: 110 }), {
  outcome: 'target', price: 112, gap: true,
});
assert.deepEqual(resolveDailyExitBar({ open: 100, low: 85, high: 115 }, { stop: 90, target: 110 }), {
  outcome: 'stop', price: 90, ambiguous: true,
});
const bars = [
  { open: 100, low: 95, high: 105 },
  { open: 88, low: 85, high: 98 },
  { open: 100, low: 90, high: 115 },
];
assert.deepEqual(firstDailyExit(bars, { stop: 90, target: 110 }), {
  outcome: 'stop', price: 88, gap: true, index: 1, day: 2,
});

const plan = { entryMode: 'open', stop: 90, target: 110, risk: 10, refClose: 100, holdDays: 3 };
const result = runPlan(plan, [
  { open: 100, low: 95, high: 105, close: 102 },
  { open: 88, low: 85, high: 93, close: 90 },
]);
assert.equal(result.outcome, 'stop');
assert.equal(result.exit, 88);
assert.equal(result.gap, true);
console.log('共用回測出場規則：5 項通過');
