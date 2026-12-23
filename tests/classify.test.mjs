// 細分類：node tests/classify.test.mjs。fixture 是 2026-12-12 從公開資訊觀測站基本資料、櫃買中心產業價值鏈存下的真實回應，
// biz_sample.tsv 是 80 檔各產業代表股的官方產業別與主要經營業務。
import assert from 'node:assert';
import fs from 'node:fs';
import { classify, parseBiz, parseChain, CATEGORIES, catRank, setBuiltin, builtinInfo, infoFromRow, fineAll } from '../lib/classify.js';
import { peerSet, peerRows } from '../lib/sectors.js';

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + e.message); }
}
const fx = (f) => fs.readFileSync(new URL('./fixtures/' + f, import.meta.url), 'utf8');
const sample = Object.fromEntries(fx('biz_sample.tsv').trim().split('\n').map((l) => { const [id, name, ind, biz] = l.split('\t'); return [id, { name, ind, biz: (biz || '').replaceAll(' / ', '、'), chain: [] }]; }));
const cat = (id, chain = []) => classify(id, { ...sample[id], chain: chain.map(([c, s]) => ({ chain: c, seg: s })) }).cat;

console.log('解析');
await test('基本資料：公司名稱、產業類別、主要經營業務', () => {
  const b = parseBiz(fx('mops_biz_6743.html'));
  assert.equal(b.name, '安普新股份有限公司');
  assert.equal(b.ind, '其他電子業');
  assert.equal(b.biz, '耳機產品設計及製造、消費性電子產品塑膠零組件設計及製造');
  assert.match(parseBiz(fx('mops_biz_2348.html')).biz, /^不動產代銷及仲介/);
});
await test('產業價值鏈：所屬產業鏈與位置', () => {
  assert.deepEqual(parseChain(fx('tpex_chain_2344.html')).map((x) => x.seg), ['記憶體', '記憶體', '記憶體IC', '晶圓製造', 'DRAM製造']);
  assert.deepEqual(parseChain(fx('tpex_chain_6743.html'))[0], { chain: '電腦及週邊設備', seg: '其他電腦及週邊設備之零組件' });
  assert.deepEqual(parseChain(fx('tpex_chain_2348.html')), [{ chain: '其他', seg: '其他' }]);
});

console.log('官方分類太粗的');
await test('安普新：其他電子業 → 聲學；海悅：其他 → 營建房地產', () => {
  const a = classify('6743', { ...parseBiz(fx('mops_biz_6743.html')), chain: parseChain(fx('tpex_chain_6743.html')) });
  assert.equal(a.cat, '聲學');
  assert.equal(a.why, '主要業務：耳機產品設計及製造');
  assert.equal(classify('2348', { ...parseBiz(fx('mops_biz_2348.html')), chain: parseChain(fx('tpex_chain_2348.html')) }).cat, '營建房地產');
});
await test('半導體：先看產業鏈位置（記憶體、封測、晶圓製造、IC 設計）', () => {
  assert.equal(cat('2408', [['半導體', '記憶體IC'], ['半導體', 'DRAM製造']]), '記憶體');
  assert.equal(cat('3105', [['半導體', '晶圓製造']]), '晶圓代工');
  assert.equal(cat('4919', [['半導體', '消費性IC'], ['半導體', '晶圓製造']]), 'IC設計');
  assert.equal(cat('6732', [['半導體', '光源管理IC']]), 'IC設計');
  assert.equal(cat('3661'), 'IC設計', '沒有產業鏈時看主要業務');
});
await test('電子：主要業務取最前面提到的', () => {
  assert.equal(cat('2327'), '被動元件');
  assert.equal(cat('3037'), 'PCB');
  assert.equal(cat('2383'), 'PCB材料');
  assert.equal(cat('3533'), '連接器');
  assert.equal(cat('3008'), '光學鏡頭');
  assert.equal(cat('2409'), '面板');
  assert.equal(cat('2345'), '網通');
  assert.equal(cat('3017', [['電腦及週邊設備', '散熱片、風扇馬達、散熱模組']]), '散熱');
});
await test('金融、航運、電機：用公司名稱與主要業務細分', () => {
  assert.equal(cat('2881'), '金控');
  assert.equal(cat('2882'), '金控');
  assert.equal(cat('2801'), '銀行');
  assert.equal(cat('2603'), '海運');
  assert.equal(cat('2618'), '航空');
  assert.equal(cat('1519'), '重電');
  assert.equal(cat('2049'), '機械自動化', '「發電、輸電、配電機械製造業」只是營業登記項目');
});
await test('傳產直接用官方分類；多角化大型股用對照表', () => {
  assert.equal(cat('1101'), '水泥');
  assert.equal(cat('2501'), '營建房地產');
  assert.equal(cat('6446'), '生技醫療');
  assert.equal(cat('2317'), '電子代工', '鴻海申報寫連接器');
  assert.equal(cat('2059'), '機構件');
  assert.equal(cat('3711'), '封裝測試', '日月光投控申報寫一般投資業');
});
await test('你改過的分類優先；ETF；沒有資料時用官方產業別', () => {
  assert.deepEqual(classify('6743', sample['6743'], '耳機'), { cat: '耳機', src: 'override', why: '你設定的分類' });
  assert.equal(classify('0050', {}).cat, 'ETF');
  assert.equal(classify('9999', { ind: '鋼鐵工業' }).cat, '鋼鐵');
  assert.equal(classify('9998', {}).cat, '其他');
  assert.ok(CATEGORIES.includes('聲學') && CATEGORIES.includes('營建房地產'));
});
await test('80 檔樣本都有分類，而且沒有落到「其他電子」「其他」（有資料的）', () => {
  const bad = Object.entries(sample).filter(([id, s]) => s.name && ['其他電子', '其他'].includes(classify(id, s).cat));
  assert.deepEqual(bad.map(([id]) => id), []);
});

await test('排列：同一大類相鄰；自己取的類別排在 ETF 前面', () => {
  const order = ['金控', '聲學', 'ETF', '晶圓代工', '水泥', 'IC設計', '我的長抱'].sort((a, b) => catRank(a) - catRank(b));
  assert.deepEqual(order, ['晶圓代工', 'IC設計', '聲學', '水泥', '金控', '我的長抱', 'ETF']);
  for (const c of CATEGORIES) assert.notEqual(catRank(c), 580, c + ' 沒有排序位置');
});

await test('內建全市場資料：讀得出公司資訊，算得出每檔細分類，你改過的優先', () => {
  setBuiltin({ generated: '2026-12-12', list: {
    6743: ['安普新', '其他電子業', '耳機產品設計及製造、消費性電子產品塑膠零組件設計及製造', '電腦及週邊設備>其他電腦及週邊設備之零組件'],
    2439: ['美律', '通信網路業', '電聲產品及零組件', ''],
    2344: ['華邦電', '半導體業', '積體電路、半導體記憶零組件', '半導體>記憶體IC|半導體>晶圓製造'],
    1604: ['聲寶', '電器電纜', '電子.電化等製品之製造', ''],
    1437: ['勤益控', '其他', '一般投資業', ''],
  } });
  assert.deepEqual(builtinInfo('2344').chain, [{ chain: '半導體', seg: '記憶體IC' }, { chain: '半導體', seg: '晶圓製造' }]);
  assert.equal(builtinInfo('9999'), null);
  const f = fineAll({ 2439: '耳機' });
  assert.deepEqual(f, { 6743: '聲學', 2439: '耳機', 2344: '記憶體', 1604: '家電', 1437: '投資控股' });
  assert.equal(infoFromRow(null), null);
});

await test('同業比較：細分類有 3 檔以上就用細分類，不用官方的「其他電子業」', () => {
  // 官方「其他電子業」6 檔：3 檔聲學、3 檔別的
  const ids = ['6743', '2439', '3311', '2317', '2354', '8467'];
  const info = Object.fromEntries(ids.map((id) => [id, { name: id, industries: ['其他電子業'] }]));
  const days = 30;
  const market = { dates: Array.from({ length: days }, (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`), inst: Array.from({ length: days }, () => ({})),
    prices: Array.from({ length: days }, (_, i) => Object.fromEntries(ids.map((id, k) => [id, [100 + i + k, 1000, 0.01 * ((i + k) % 3 - 1)]]))) };
  const fine = { 6743: '聲學', 2439: '聲學', 3311: '聲學', 2317: '電子代工', 2354: '機構件', 8467: '機構件' };
  const peers = (id) => { const s = peerSet(market, info, id, fine); return { sources: s.sources, ...peerRows(market, info, id, s.ids, s.themed) }; };
  const p = peers('6743');
  assert.ok(p.sources.includes('聲學') && !p.sources.includes('其他電子業'), p.sources.join());
  const got = p.rows.map((r) => r.id);
  for (const id of ['2439', '3311', '6743']) assert.ok(got.includes(id), id);
  for (const id of ['2354', '8467']) assert.ok(!got.includes(id), '不同細分類的不算同業：' + id);
  // 細分類不到 3 檔：退回官方產業別（「其他電子業」不足 5 檔時不成組，只剩自己）
  const q = peers('2317');
  assert.ok(!q.sources.includes('電子代工'));
});

console.log(`\n${passed} 通過，${failed} 失敗`);
process.exit(failed ? 1 : 0);
