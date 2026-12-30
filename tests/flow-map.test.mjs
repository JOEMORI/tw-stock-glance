// 5.4.0 上下游圖：每檔都有圖、上中下游分得出來、找的那檔標得出來
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MAPS, FLOW, SHARE, countIds, idsOf, isSide, mainPlacesOf, mapOf } from '../lib/group-map.js';
import { chartsOf, chartBy, chartList, curatedChart, inChart, mapsIn, officialChart, segsOf, tierOf, TIER } from '../lib/flow-map.js';
import { flowHTML, toHTML, whereText, tagText, selectHTML, bizText, legendHTML } from '../lib/flow-ui.js';
import { officialPlaceHTML, officialLines, coHTML, placeHTML, placeLines, sideHTML, sideLines, shareText } from '../lib/group-ui.js';
import { setBuiltin, fineAll } from '../lib/classify.js';
import { sPct, tone } from '../lib/format.js';
const read = (f) => JSON.parse(fs.readFileSync(new URL(`../data/${f}`, import.meta.url)));
const chains = read('chains.json'), co = read('companies.json');
setBuiltin(co);
const fine = fineAll({}), opt = (id) => ({ chains, fine, industries: [co.list[id]?.[1]] }), of = (id) => chartsOf(id, opt(id));
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'), nameOf = (id) => co.list[id]?.[0] || id;
const calc = (ids) => ({ ex5: -3.2, members: ids.map((id, i) => ({ id, ex: [12, -5, 2, 0.01][i % 4] })) });
const ui = (o = {}) => ({ esc, nameOf, sPct, tone, mine: new Set(['2330']), calc: null, ...o });

test('全市場每一檔都有圖，而且圖上找得到它；每張都畫得出來', () => {
  const kinds = {};
  for (const id of Object.keys(co.list)) {
    const l = of(id); assert.ok(l.length, id); assert.ok(inChart(l[0], id).length, id); kinds[l[0].kind] = (kinds[l[0].kind] || 0) + 1;
    assert.ok(whereText(l[0], id, nameOf(id)).startsWith(nameOf(id)), id); assert.ok(tagText(l, id), id);
  }
  assert.ok(kinds.map > 190 && kinds.chain > 1400, JSON.stringify(kinds));
  for (const c of [...MAPS.map(curatedChart), ...chains.list.map(officialChart)]) for (const k of [null, calc]) assert.doesNotMatch(flowHTML(c, ui({ calc: k, focus: segsOf(c)[0].ids[0] })) + toHTML(c, { esc }), /undefined|null|NaN|\[object/, c.name);
});
test('人工整理的族群：每一段都有上中下游，或寫明沒有上下游；每一層都說在做什麼', () => {
  assert.deepEqual(Object.keys(FLOW).sort(), MAPS.map((m) => m.name).sort());
  for (const m of MAPS) {
    const f = FLOW[m.name], c = curatedChart(m);
    assert.equal(segsOf(c).length, m.stages.length, m.name); assert.ok(f.to[0] && f.to[1].every(mapOf), m.name);
    if (f.flat) { assert.equal(c.cols.length, 1); assert.doesNotMatch(flowHTML(c, ui()), /fl-h"/); continue; }
    assert.equal(f.t.length, m.stages.length, m.name); assert.ok(f.t.every((t) => t in TIER) && (f.t.includes(0) || (f.from[0] && f.from[1].every(mapOf))), m.name);
    for (const x of c.cols) assert.ok(x.say, `${m.name} ${x.label}`);
  }
  assert.doesNotMatch(JSON.stringify(FLOW), /—|–/);
});
test('環球晶在材料設備的上游、台積電在晶圓代工的中游；兩張圖用上游、下游那一格互相連', () => {
  const w = of('6488')[0], t = of('2330')[0]; assert.equal(w.name, '半導體材料與設備'); assert.equal(tierOf(w, '6488'), '上游'); assert.equal(t.name, '晶圓代工'); assert.equal(tierOf(t, '2330'), '中游');
  assert.equal(whereText(w, '6488', '環球晶'), '環球晶在上游的「矽晶圓」'); assert.equal(tagText(of('6805'), '6805'), '散熱・上游、手機零組件・中游');
  assert.deepEqual(countIds(mapOf('晶圓代工')), ['2330', '2303', '5347', '6770']);
  const h = flowHTML(w, ui({ focus: '6488', calc }));
  assert.equal(h.match(/在這裡/g).length, 1); assert.equal(h.match(/fl-h on/g).length, 1); assert.match(h, /fl-h on"><b>上游/);
  assert.match(h, /<b>下游<\/b><span>誰會用到/); for (const n of ['晶圓代工', '記憶體', '封測']) assert.match(h, new RegExp(`data-map="${n}`)); assert.equal(toHTML(w, { esc }), ''); // 圖上已經有下游那一格，不再寫一次
  const f = flowHTML(t, ui({ focus: '2330', calc })); assert.match(f, /<b>上游<\/b><span>從哪裡來[\s\S]*data-map="半導體材料與設備"[\s\S]*fl-h on"><b>中游[\s\S]*<b>下游<\/b>/); assert.equal((f.match(/fl-col/g) || []).length, 3);
  assert.match(toHTML(curatedChart(mapOf('散熱')), { esc }), /最後賣給/);
});
test('跨產業的題材：每家都有衛星占比或原因；一成以上才算強弱，過半才當主業，有數字的都有期間和來源', () => {
  const m = mapOf('低軌衛星'), all = idsOf(m), s = SHARE.低軌衛星.of, words = ['沒公布', '開發中', '已接單', '小量出貨', '暫停過'];
  assert.deepEqual(Object.keys(s).sort(), all.slice().sort());
  for (const [id, x] of Object.entries(s)) { if (x[0] == null) { assert.deepEqual([x.length, words.includes(x[1])], [2, true], id); continue; } assert.equal(x.length, 5, id); assert.ok(x[1].includes(String(x[0])), id); assert.ok(['公司', '法人', '媒體'].includes(x[3])); assert.match(x[4], /^https:\/\//); assert.match(x[2], /20\d\d/); }
  assert.deepEqual(countIds(m).sort(), all.filter((id) => s[id][0] >= 10).sort()); assert.ok(countIds(m).length >= 5);
  assert.deepEqual(all.filter((id) => !isSide('低軌衛星', id)).sort(), ['3491', '7717']); assert.equal(isSide('散熱', '3017'), false);
  for (const id of all) assert.ok(shareText(id, '低軌衛星').length > 6 && !/undefined|null/.test(shareText(id, '低軌衛星')), id);
  assert.equal(shareText('3491', '散熱'), ''); assert.match(legendHTML(false, SHARE.低軌衛星), /一成以上/); assert.doesNotMatch(legendHTML(true), /一成/);
});
test('個股先看主業那張圖：仁寶先看電腦、鴻海先看 AI 伺服器、昇達科才是低軌衛星', () => {
  assert.deepEqual(['2324', '2317', '3491', '2313', '6285'].map((id) => [of(id)[0].name, of(id).at(-1).name]), [['電腦及週邊設備', '低軌衛星'], ['AI 伺服器', '低軌衛星'], ['低軌衛星', '低軌衛星'], ['PCB / CCL', '低軌衛星'], ['網通', '低軌衛星']]);
  assert.ok(!of('3105').some((c) => c.name === '太空衛星科技')); assert.deepEqual(mainPlacesOf('2324'), []); assert.equal(placeHTML('2324', ui()), '');
  const link = nameOf, o = officialPlaceHTML('2324', of('2324'), ui({ link })); assert.match(o, /仁寶在/); assert.match(o, /也在低軌衛星：仁寶在下游的「衛星研發」/); assert.match(o, /還在開發/); assert.equal(o.match(/class="gmap-place gmap-also"/g).length, 1); assert.doesNotMatch(o, /undefined|null|NaN/);
  const h = placeHTML('2317', ui({ link })); assert.match(h, /AI 伺服器：鴻海在中游/); assert.equal(h.match(/class="fl"/g).length, 1); assert.match(h, /也在低軌衛星/); // 占比小的只寫一段，不畫第二張整圖
  assert.match(sideHTML('6213', ui({ link })), /接到低軌衛星訂單[\s\S]*來源/); assert.equal(sideHTML('3491', ui({ link })), '');
  assert.match(placeLines('3491')[0], /衛星占營收 77%/); assert.match(sideLines('6285')[0], /主業不在這裡[\s\S]*占營收約 15%/); assert.equal(sideLines('2330').length, 0);
});
test('每家做什麼：按了才一家一列寫出來，沒按只放在提示文字；官方產業鏈沒有', () => {
  const c = curatedChart(mapOf('低軌衛星')), off = flowHTML(c, ui({ calc })), on = flowHTML(c, ui({ calc, roles: true }));
  assert.doesNotMatch(off, /<em>/); assert.match(off, /title="3491[^"]*微波濾波器與波導/); assert.equal((on.match(/<em>/g) || []).length, 32); assert.match(on, /class="fl roles"/); assert.match(on, /<small class="big">衛星 77%/); assert.match(on, /<small>開發中/);
  const gone = (ids) => ({ ex5: 1, members: ids.filter((id) => id !== '2312').map((id) => ({ id, ex: 1 })) }); assert.equal((flowHTML(c, ui({ calc: gone })).match(/沒有行情/g) || []).length, 1); assert.doesNotMatch(flowHTML(c, ui()), /沒有行情/); // 停止交易或下市的看得出來；行情還沒下載完時不寫
  assert.doesNotMatch(flowHTML(chartBy('D000', chains), ui({ calc, roles: true })), /<em>|fl roles/); assert.doesNotMatch(flowHTML(curatedChart(mapOf('散熱')), ui({ calc })), /<small/);
});
test('官方產業鏈：每段先列 6 家，自選股和找的那檔一定看得到；環節太多的先收起來', () => {
  const semi = chartBy('D000', chains), id = segsOf(semi).find((s) => s.name === 'IC設計').ids.at(-1), h = flowHTML(semi, ui({ focus: id, calc: (ids) => calc(ids) }));
  assert.match(h, /另外 \d+ 家/); assert.ok(h.indexOf(`title="${id}`) > 0 && !/<details class="fl-rest">(?:(?!<\/details>)[\s\S])*在這裡/.test(h));
  const pc = chartBy('F000', chains), n = segsOf(pc).length; assert.ok(n > 12);
  const p = flowHTML(pc, ui({ focus: '3338', mine: new Set() })); assert.ok((p.match(/<details class="fl-seg">/g) || []).length > n / 2); assert.match(p, /fl-seg at/);
  assert.equal(segsOf(chartBy('R300', chains)).find((s) => /交易/.test(s.name)).name, '交易撮合'); // 括號拿掉後不能只剩半截
});
test('沒有上下游的官方分類不畫箭頭；沒收錄的列同類公司；完全沒有分類也不會壞', () => {
  assert.ok(officialChart(chains.list.find((c) => c.code === '5500')).flat); assert.equal(tierOf(officialChart(chains.list.find((c) => c.code === 'T000')), '2603'), '');
  const p = of('1342')[0]; assert.equal(p.kind, 'peer'); assert.match(whereText(p, '1342', '八貫'), /八貫做的是/);
  assert.deepEqual(chartsOf('0000', { chains, fine }), []); assert.match(officialPlaceHTML('0000', [], ui()), /剛掛牌/); assert.deepEqual(chartsOf('2330', {}).map((c) => c.name), ['晶圓代工']);
  assert.equal(chartBy('沒有這個', chains), null); assert.equal(chartBy('D000', null), null);
});
test('個股頁與給 AI 的文字：不在人工整理的族群也寫得出位置', () => {
  const h = officialPlaceHTML('8044', of('8044'), ui({ biz: '電子商務<b>', nums: null })); assert.match(h, /網家的生意跨上、中、下游/); assert.ok(!h.includes('商務<b>')); assert.match(h, /#map=R300:8044/);
  assert.match(officialLines('8044', of('8044'))[0], /官方產業鏈「電子商務」：上游的「物流倉儲服務」/); assert.deepEqual(officialLines('2330', of('2330')), []);
});
test('圖旁邊的公司說明：做什麼、集團、也在哪裡', () => {
  const c = of('6805'), h = coHTML('6805', c[0], ui({ group: { name: '奇鋐集團', members: [1, 2] }, others: c.slice(1) }));
  assert.match(h, /水冷快接頭/); assert.match(h, /data-group="6805">奇鋐集團有 2 檔/); assert.match(h, /也在：.*手機零組件/); assert.match(h, /data-open="6805"/); assert.doesNotMatch(h, /undefined|null|NaN/);
  assert.equal(bizText('電子零組件製造業、除許可業務外,得經營法令非禁止或限制之業務'), '電子零組件製造業'); assert.equal(bizText(null), ''); assert.equal(bizText('字'.repeat(90)).length, 60);
});
test('產業選單：人工整理的族群在前，官方的在後；關係圖提示重疊的族群', () => {
  const g = chartList(chains); assert.equal(g[0].items.length, MAPS.length); assert.equal(g[1].items.length, chains.list.length); assert.match(selectHTML(g, 'D000', { esc }), /value="D000" selected/);
  assert.ok(mapsIn(chartBy('D000', chains)).includes('晶圓代工')); assert.deepEqual(mapsIn(curatedChart(mapOf('散熱'))), ['散熱']); assert.equal(chartList(null).length, 1);
});
