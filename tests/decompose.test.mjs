import test from 'node:test';
import assert from 'node:assert/strict';
import { dayStats, decompose, reason } from '../lib/decompose.js';

test('漲跌拆解：三項相加等於當天漲跌，同業不含自己', () => {
  const P = {}, fine = {};
  for (let i = 0; i < 400; i++) P[1101 + i] = [100, 1000, -0.01];
  for (const [id, r] of [['2408', -0.05], ['2344', -0.03], ['2337', -0.03], ['3260', -0.03], ['8299', -0.03]]) { P[id] = [100, 1000, r]; fine[id] = '記憶體'; }
  P['0050'] = [100, 9e9, 0.5]; P['9999'] = [1, 1, 0.09];
  const st = dayStats({ dates: ['2026-12-22'], prices: [P] }, fine), x = decompose(st, '2408');
  assert.ok(Math.abs(x.mkt + x.peer + x.own - x.r) < 1e-9); assert.equal(x.n, 4); assert.ok(Math.abs(x.own + 2) < 1e-9); assert.equal(x.cat, '記憶體');
  const y = decompose(st, '1101'); assert.equal(y.peer, null); assert.ok(Math.abs(y.mkt + y.own - y.r) < 1e-9);
  assert.equal(decompose(st, '1234567'), null); assert.equal(dayStats({ dates: ['a'], prices: [{ 2330: [1, 1, 0] }] }, {}), null); assert.equal(dayStats(null), null);
});
test('主因：同方向而且占一半以上才算', () => {
  assert.equal(reason({ r: -4, mkt: -3, peer: -0.5, own: -0.5 }).k, 'mkt'); assert.equal(reason({ r: -4, mkt: 1, peer: -1, own: -4 }).k, 'own');
  assert.equal(reason({ r: 5, mkt: 0, peer: 3, own: 2 }).t, '主要是同業一起漲'); assert.equal(reason({ r: -3, mkt: -1, peer: -1, own: -1 }).k, 'mix'); assert.equal(reason({ r: -2.1, mkt: -1.3, peer: 0.4, own: -1.2 }).k, 'mix'); assert.equal(reason({ r: 0.5, mkt: 3, peer: 0, own: -2.5 }).k, 'flat');
});
