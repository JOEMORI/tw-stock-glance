// 整理給 AI 的文字：資料缺了不能出現 undefined，也不能帶到持股
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPack, ASKS } from '../lib/ai-pack.js';
const D = {
  name: '台積電', id: '2330', date: '2026-12-16', industry: '晶圓代工', close: '2,020', pct: 1, r5: 2, r20: -3, r60: -14.7, etf60: -19.9, rs: 60, bias20: -5, bias60: -9, sup: '1,960', res: '2,035',
  odds: { n: 766, up: 0.2, dn: 0.09, half: 0.61, all: { up: 0.3, dn: 0.2, half: 0.5 } }, cell: '走勢中等、營收連 3 個月年增逾 20%、波動小',
  revenue: [{ label: '2026/10', yoy: 40 }, { label: '2026/11', yoy: null }], quarters: [{ label: '2026 Q3', eps: 27.5, epsYoy: 68, gm: 59.5, om: 50.1 }], val: { per: 28.1, pbr: 8.9, yld: 1.1, eps4: 78.75 }, warns: [], chips: {}, events: [], anns: [], news: [],
  shares: 1000, cost: 1500, stop: 1800, // 不該出現的欄位
};
test('每一種問法都有資料、沒有空洞的字', () => {
  for (const k of Object.keys(ASKS)) {
    const t = buildPack(D, k);
    assert.match(t, /台積電（2330）/); assert.match(t, /截至 2026\/12\/16 收盤/); assert.match(t, /766 筆/); assert.match(t, /本益比 28\.1/); assert.doesNotMatch(t, /undefined|NaN|null|\[object/, k);
  }
  assert.match(buildPack(D, 'risk'), /反方/); assert.doesNotMatch(buildPack(D, 'none'), /請你做的事/); assert.equal(buildPack(D, '沒有這種'), buildPack(D, 'none'));
});
test('資料幾乎都缺時也能用；不含持股、成本、停損', () => {
  const t = buildPack({ name: '新股', id: '7777', date: '2026-12-16', close: '50' }); assert.doesNotMatch(t, /undefined|NaN|null/); assert.match(t, /資料不足/);
  const f = buildPack(D); assert.doesNotMatch(f, /1,?500|1,?800|成本|停損|股數/);
});
