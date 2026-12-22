import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCbc, parseFed, parseCpi, parseNfp, impactOf } from '../lib/event-results.js';
test('台灣央行：升息、維持不變', () => {
  assert.deepEqual(parseCbc('<p>本行重貼現率、擔保放款融通利率及短期融通利率各調升0.125個百分點，分別由年息2%、2.375%及4.25%調整為2.125%、2.5%及4.375%，自本年12月18日起實施。</p>'), { dir: 1, text: '升息半碼，重貼現率 2% → 2.125%' });
  assert.deepEqual(parseCbc('本行重貼現率、擔保放款融通利率及短期融通利率，分別維持年息2%、2.375%及4.25%。'), { dir: 0, text: '利率不變，重貼現率 2%' });
  assert.equal(parseCbc('沒有相關內容'), null);
});
test('Fed 聲明：升、降、不變', () => {
  assert.equal(parseFed('The Committee decided to raise the target range for the federal funds rate by 1/4 percentage point to 4 to 4-1/4 percent').text, '升息 1 碼，利率區間 4% 至 4.25%');
  assert.equal(parseFed('decided to lower the target range for the federal funds rate by 1/2 percentage point to 3-1/2 to 3-3/4 percent').dir, -1);
  assert.equal(parseFed('decided to maintain the target range for the federal funds rate at 4 to 4-1/4 percent').text, '利率不變，維持 4% 至 4.25%');
  assert.equal(parseFed('x'), null);
});
test('CPI 年增與非農新增', () => {
  const mk = (a, b) => [{ y: 2025, m: 11, v: 100 }, { y: 2025, m: 10, v: 100 }, { y: 2026, m: 11, v: a }, { y: 2026, m: 10, v: b }];
  assert.deepEqual(parseCpi(mk(103.1, 102.8), mk(103, 103)), { month: '2026-11', dir: 1, text: '11 月年增 3.1%（前月 2.8%），核心 3.0%' });
  assert.equal(parseNfp([{ y: 2026, m: 11, v: 160100 }, { y: 2026, m: 10, v: 160000 }], [{ y: 2026, m: 11, v: 4.3 }]).text, '11 月就業增加 10.0 萬人，失業率 4.3%');
});
test('影響到的自選股：依細分類對照，沒有相關的不列', () => {
  const f = { 2348: '營建房地產', 2330: '晶圓代工', 2881: '金控' };
  const r = impactOf('cbc', ['2348', '2330', '2881'], (x) => f[x], 1);
  assert.deepEqual(r.map((g) => g.ids), [['2881'], ['2348']]); assert.match(r[1].why, /成本增加/);
  assert.deepEqual(impactOf('cpi', ['2330'], (x) => f[x], 1), []);
  assert.deepEqual(impactOf('power', ['2330'], (x) => f[x], null)[0].why, '');
});
