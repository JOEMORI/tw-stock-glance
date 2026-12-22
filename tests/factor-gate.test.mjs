import test from 'node:test';
import assert from 'node:assert/strict';
import { factorOf, factorTrusted } from '../lib/predict.js';
const long = { ic: 0.0787, t: 5.12, spread: 0.77, cost: 0.6 };
const ok = { status: 'ok', date: 'd', scores: { 2330: 95 }, long, valid: { ic: 0.05, days: 120 } };
test('多因子：長期驗證過關、最近 120 天沒有轉負才給分數', () => {
  assert.equal(factorOf(ok, '2330').score, 95); assert.equal(factorOf(ok, '9999').score, null);
  const neg = { ...ok, valid: { ic: -0.01, days: 120 } };
  assert.equal(factorTrusted(neg), false); assert.match(factorOf(neg, '2330').why, /停用.*最近 120 天/);
});
test('多因子：舊格式、長期沒過關、停用狀態都不給分數', () => {
  assert.match(factorOf({ ...ok, long: undefined, valid: { ic: 0.09, t: 3 } }, '2330').why, /還沒有長期驗證/);
  const why = factorOf({ ...ok, long: { ...long, spread: 0.31 } }, '2330').why; assert.match(why, /0\.31%/); assert.doesNotMatch(why, /t 值/);
  assert.equal(factorOf({ ...ok, status: 'disabled' }, '2330').score, null);
});
test('多因子：補歷史行情時顯示進度', () => assert.match(factorOf({ status: 'collecting', days: 900, need: 1800 }, '2330').why, /900／1800/));
