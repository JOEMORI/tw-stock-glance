// 5.3：族群圖解的官方公告（分類、金額、金控自結每股盈餘、本機與網站合併）
// fixture 是 2026 年 11、12 月證交所、櫃買中心重大訊息的真實內容（只留幾則）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { annKind, annText, amountOf, selfEps, pickAnns, topAnn, mergeCoAnns, loadCoAnns, ANN_MAX } from '../lib/co-anns.js';
import { mapHTML, placeHTML } from '../lib/group-ui.js';
import { mapOf } from '../lib/group-map.js';

const A = JSON.parse(fs.readFileSync(new URL('./fixtures/co_anns.json', import.meta.url))), find = (id, k) => A[id].find((a) => a.s.includes(k));
test('分類：董事會資本支出、設備、併購、處分分得開，自己蓋廠的工程約不是接單', () => {
  assert.equal(annKind(find('2303', '資本預算').s), '資本支出');
  assert.equal(annKind(find('2303', '廠務設備').s), '廠房設備');
  assert.equal(annKind(find('2345', '工程承攬').s), '廠房設備');
  assert.equal(annKind(find('2330', '處分機器設備').s), '處分資產', '賣設備不能算擴產');
  assert.equal(annKind(find('2330', 'Anthropic').s), '入股併購');
  assert.equal(annKind(find('2344', '澄清').s), '澄清');
});
test('例行公告不列：財報通過、法說會、庫藏股執行進度、提醒防詐騙', () => {
  for (const [id, k] of [['2049', '財務報告'], ['2886', '投資說明會'], ['3037', '達一定標準'], ['2376', '詐騙']]) assert.equal(annKind(find(id, k).s), null, k);
  for (const s of ['公告本公司115年11月份營業收入', '本公司受邀參加Morgan Stanley論壇', '代子公司甲公告新增背書保證金額', '公告本公司發言人異動', '公告本公司取得不動產使用權資產']) assert.equal(annKind(s), null, s);
});
test('金額照公告換算；有好幾筆不同金額就不寫', () => {
  assert.equal(amountOf(find('2303', '資本預算').b), '1,389 億元');
  assert.equal(amountOf(find('2303', '廠務設備').b), '170 億元');
  assert.equal(amountOf(find('2408', '機器設備').b), '134 億元');
  assert.equal(amountOf(find('3037', '資本預算').b), '752 億元', '取預計投資金額，不取內文其他數字');
  assert.equal(amountOf(find('2449', '資本支出').b), '392 億元', '寫「同上」的從投資計畫內容找');
  assert.equal(amountOf(find('2330', 'Anthropic').b), '5 億美元', '每股 83 美元不是總額');
  assert.equal(amountOf(find('6669', '設備').b), '2,529 萬美元');
  assert.equal(amountOf(find('2383', '供營業用').b), null, 'A、B 兩筆金額不同');
  assert.equal(amountOf(''), null);
});
test('金控自結：表格與文字兩種寫法都取得到，取不到就不寫', () => {
  assert.deepEqual(selfEps(find('2880', '自結')), { month: 11, eps: 2.14 });
  assert.deepEqual(selfEps(find('2890', '自結')), { month: 11, eps: 2.63 });
  assert.deepEqual(selfEps(find('2891', '自結')), { month: 11, eps: 3.73 }, '國字月份');
  assert.equal(selfEps(find('2887', '自結')), null, '第一張表只有當月盈餘，不能當成每股盈餘');
  assert.equal(selfEps({ s: '公告本公司115年11月份自結合併盈餘', b: '某某金控 1.2 (0.3) 5.6 (0.11)' }), null, '沒寫每股就不取');
});
test('挑公告：重要的固定保留，澄清要寫出報導內容並註明不等於證實', () => {
  const l = pickAnns(A['2345']);
  assert.match(l.find((x) => x.k === '澄清').s, /^財訊快報報導「.+」，公司發了公告說明，不等於證實$/);
  assert.deepEqual(pickAnns([{ d: '2026-12-10', t: '1', s: '澄清媒體報導', b: '無' }]), [], '沒有內容的澄清不列');
  const many = [...Array(6)].map((_, i) => ({ d: `2026-12-2${i}`, t: '1', s: `公告本公司處分${'甲乙丙丁戊己'[i]}公司股權`, b: '' }));
  const k = pickAnns([...many, ...A['2891']]).map((x) => x.k);
  assert.equal(k.length, ANN_MAX); assert.equal(k[0], '自結獲利');
  assert.equal(topAnn(pickAnns(A['3037'])).k, '資本支出');
  assert.equal(annText('代子公司禮鼎半導體科技(深圳)股份有限公司公告取得機器設備'), '子公司禮鼎半導體科技(深圳)：取得機器設備');
});
test('本機和網站的合起來：不重複、重要類別各一則、電腦沒開的日子由網站補', async () => {
  const x = { d: '2026-12-20', k: '廠房設備', s: '甲' }, c1 = { d: '2026-12-01', k: '資本支出', s: '舊' }, c2 = { d: '2026-12-15', k: '資本支出', s: '新' };
  assert.deepEqual(mergeCoAnns({ 1: [x, c1] }, { 1: [x, c2], 2: [c2], 3: [] }, ['1', '2', '3']), { 1: [c2, x], 2: [c2] });
  const now = new Date().toISOString().slice(0, 10), st = { anns: { 2408: [{ ...A['2408'][0], d: now }] } };
  globalThis.chrome = { storage: { local: { get: async () => structuredClone(st), set: async (o) => Object.assign(st, o) } } };
  const got = await loadCoAnns(['2408', '2303'], async () => ({ ok: true, json: async () => ({ list: { 2303: [{ d: now, k: '資本支出', s: '乙' }, { d: '2020-01-01', k: '廠房設備', s: '太舊' }] } }) }));
  assert.equal(got['2408'][0].s, '取得機器設備（134 億元）'); assert.deepEqual(got['2303'].map((y) => y.s), ['乙'], '超過 45 天的不列');
  const off = await loadCoAnns(['2408'], async () => { throw new Error('斷線'); });
  assert.equal(off['2408'].length, 1, '網站連不上就用本機的');
  delete globalThis.chrome;
});
test('畫面：圖上每家一則，個股頁全部；沒載入公告時不亂寫', () => {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'), base = { esc, sPct: (v) => `${v}%`, tone: () => '', mine: new Set(), link: (i) => i, nameOf: (i) => i, md: (d) => d.slice(5) };
  const anns = { 2408: [{ d: '2026-12-22', k: '廠房設備', s: '取得機器設備（134 億元）' }, { d: '2026-12-20', k: '澄清', s: '<b>x' }] };
  const h = mapHTML(mapOf('記憶體'), { ...base, anns });
  assert.match(h, /gmap-ann"><span class="gmap-kind">廠房設備<\/span>12-22 取得機器設備（134 億元）/); assert.ok(!h.includes('&lt;b>x')); assert.match(h, /證交所、櫃買中心每天公布的重大訊息/);
  const p = placeHTML('2408', { ...base, anns }); assert.match(p, /近 45 天的公司公告/); assert.ok(p.includes('&lt;b>x') && !p.includes('<b>x'));
  assert.match(placeHTML('2344', { ...base, anns }), /近 45 天沒有和營運有關的公告/);
  assert.ok(!/公告取自|沒有和營運有關/.test(placeHTML('2408', base)));
});
