// 持股風險畫面：填了持股就要算得出來。4.6.0 到 4.8.1 因為變數同名，每一檔都被當成讀不到行情
import test from 'node:test';
import assert from 'node:assert/strict';
const d = {};
const area = { get: async (k) => structuredClone(k == null ? d : Object.fromEntries([].concat(typeof k === 'object' && !Array.isArray(k) ? Object.keys(k) : k).filter((x) => x in d).map((x) => [x, d[x]]))), set: async (o) => { Object.assign(d, structuredClone(o)); }, remove: async (k) => { for (const x of [].concat(k)) delete d[x]; }, getKeys: async () => Object.keys(d) };
globalThis.chrome = { storage: { local: area, sync: { get: async () => ({}), set: async () => {}, remove: async () => {} } }, runtime: { getURL: (p) => p } };
globalThis.fetch = async () => { throw new Error('測試不連網'); };
const { renderPortfolio } = await import('../lib/portfolio-ui.js');
const day = (i) => new Date(Date.UTC(2026, 0, 1) + i * 864e5).toISOString().slice(0, 10);
const price = (seed) => { let c = 100, s = seed; return Array.from({ length: 200 }, (_, i) => { s = (s * 16807) % 2147483647; c *= 1 + (s / 2147483647 - 0.5) * 0.03; return [day(i), c, c * 1.01, c * 0.99, c, 1000]; }); };

test('兩檔持股：算得出市值與集中度，官方產業是「其他」時改用細分類', async () => {
  Object.assign(d, { holdings: [{ hid: 'a', id: '2330', name: '台積電', shares: 1000, cost: 90 }, { hid: 'b', id: '2348', name: '海悅', shares: 500, cost: 90 }] });
  for (const [id, seed] of [['2330', 7], ['2348', 11]]) d['stock:' + id] = { v: 2, id, fetchedAt: Date.now(), type: 'twse', price: price(seed), div: [], lite: true };
  const el = { innerHTML: '' };
  await renderPortfolio(el, { info: { 2330: { name: '台積電', industries: ['半導體業'] }, 2348: { name: '海悅', industries: ['其他業'] } }, fine: { 2330: '晶圓代工', 2348: '建設' }, market: null });
  assert.match(el.innerHTML, /持股市值/, el.innerHTML.slice(0, 200)); assert.match(el.innerHTML, /半導體業/); assert.match(el.innerHTML, /建設/);
  assert.doesNotMatch(el.innerHTML, /讀不到行情|沒有可計算/);
});
test('沒有持股時說明要先填', async () => { d.holdings = []; const el = { innerHTML: '' }; await renderPortfolio(el, {}); assert.match(el.innerHTML, /還沒有填持股/); });
