import test from 'node:test';
import assert from 'node:assert/strict';
import { factorOf, factorTrusted } from '../lib/predict.js';
const P = (a) => a.map((ic) => ({ ic }));
test('多因子沒過關：不給分數並說明；停用與舊格式都一樣', () => {
  const bad = { status: 'ok', date: 'd', scores: { 2330: 95 }, valid: { ic: -0.0536, t: -0.67 } };
  assert.equal(factorTrusted(bad), false); assert.equal(factorOf(bad, '2330').score, null); assert.match(factorOf(bad, '2330').why, /停用/);
  assert.match(factorOf({ ...bad, status: 'disabled', scores: {} }, '2330').why, /停用/);
});
test('多因子過關會自動恢復；只有一段有效不算', () => {
  const ok = { status: 'ok', date: 'd', scores: { 2330: 95 }, valid: { ic: 0.05, t: 2.5, periods: P([0.1, 0.05, -0.01]) } };
  assert.equal(factorOf(ok, '2330').score, 95);
  assert.equal(factorOf({ ...ok, valid: { ...ok.valid, periods: P([0.2, -0.01, -0.01]) } }, '2330').score, null);
  assert.equal(factorOf({ status: 'collecting', days: 10, need: 300 }, '2330').score, null);
});
test('停用原因只列真正沒過的條件', () => {
  const why = factorOf({ status: 'ok', date: 'd', scores: {}, valid: { ic: 0.0431, t: 0.56, periods: P([0.1394, 0.0229, -0.0329]) } }, '2330').why;
  assert.match(why, /t 值 0\.56/); assert.doesNotMatch(why, /IC/); assert.doesNotMatch(why, /兩段/);
});
