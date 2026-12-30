import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MAPS, LINKS, NOT_COUNTED, idsOf, countIds, mapOf, mapsOfEvent, placesOf } from '../lib/group-map.js';
import { mapHTML, placeHTML, placeLines, eventMapsHTML, recordText } from '../lib/group-ui.js';
import { EVENTS } from '../lib/event-templates.js';
import { THEMES } from '../lib/sectors.js';
import { THEME_DEFS } from '../lib/themes.js';
const co = JSON.parse(fs.readFileSync(new URL('../data/companies.json', import.meta.url))).list;

test('三份名單同一個來源：族群強弱、題材雷達、圖解的成分股一致', () => {
  for (const m of MAPS) assert.deepEqual(THEMES.find((t) => t.name === m.name).ids, countIds(m), m.name);
  assert.deepEqual(THEME_DEFS.map((d) => [d.name, d.ids]), THEMES.map((t) => [t.name, t.ids]));
  for (const d of THEME_DEFS) assert.ok(d.zh?.length && d.en?.length && Array.isArray(d.us) && d.ids.length >= 3, d.name);
  for (const [k, v] of Object.entries(NOT_COUNTED)) for (const id of v) assert.ok(idsOf(mapOf(k)).includes(id) && !THEMES.find((t) => t.name === k).ids.includes(id), k + id);
  const has = (n, id) => THEMES.find((t) => t.name === n).ids.includes(id);
  assert.ok(has('網通', '2345') && has('封測 / 先進封裝', '6223') && !has('ASIC / IP 設計服務', '2454') && !has('PCB / CCL', '1802') && has('PCB / CCL', '1303'));
  assert.ok(has('半導體材料與設備', '6488') && has('半導體材料與設備', '2404') && !has('半導體材料與設備', '5483') && !has('半導體材料與設備', '1785') && has('低軌衛星', '3491') && !has('低軌衛星', '2317'));
  assert.ok(!THEMES.some((t) => t.ids.includes('2314'))); // 台揚 2026-12-21 終止上市
  assert.ok(has('散熱', '6805') && has('手機零組件', '6805') && has('機器人', '2464') && has('機器人', '3023') && !has('機器人', '2365'));
});
test('代號存在、同族群不重複、文字不含破折號', () => {
  for (const m of MAPS) {
    const all = m.stages.flatMap((s) => s.cos);
    assert.equal(all.length, idsOf(m).length, m.name);
    for (const c of all) { assert.ok(co[c[0]], c[0]); assert.equal(c.length, 2, c[0]); }
    assert.ok(m.events.every((e) => e.length === 3 || (e.length === 4 && EVENTS.some((x) => x.id === e[3] && x.name === e[0]))), m.name); // 有對應範本的，事件名稱要一樣
  }
  assert.doesNotMatch(JSON.stringify([MAPS, LINKS]), /—|–/);
});
test('族群關係兩端都存在，每個族群都畫得出來', () => {
  for (const [a, b] of LINKS) assert.ok(mapOf(a) && mapOf(b) && a !== b, a + b);
  const opt = { esc: String, link: (x) => x, mine: new Set(['2049']), calc: null, sPct: String, tone: () => '' };
  for (const m of MAPS) assert.doesNotMatch(mapHTML(m, opt), /undefined|null|NaN/);
});
test('有行情時每段會顯示近 5 日比大盤', async () => {
  const { spreadOf } = await import('../lib/chain.js');
  const { sPct, tone } = await import('../lib/format.js');
  const m = mapOf('機器人'), ids = idsOf(m), dates = Array.from({ length: 40 }, (_, i) => `d${i}`);
  const prices = dates.map((_, t) => Object.fromEntries([...ids, '2330'].map((id, i) => [id, [100 + t * (i % 3), 1e6, 0.1 * (i % 3), 0]])));
  const html = mapHTML(m, { esc: String, link: (x) => x, mine: new Set(), calc: spreadOf({ dates, prices }), sPct, tone });
  assert.equal(html.match(/近 5 日比大盤/g)?.length, m.stages.length);
  assert.doesNotMatch(html, /NaN|undefined/);
});

test('未來方向：每個族群、每一段都有內容，進度用詞固定，來源有網址', async () => {
  const { OUTLOOK, NOW, NOW_IN, OUTLOOK_DATE, nowOf } = await import('../lib/group-outlook.js');
  assert.deepEqual(Object.keys(OUTLOOK).sort(), MAPS.map((m) => m.name).sort());
  for (const m of MAPS) {
    const o = OUTLOOK[m.name];
    assert.deepEqual(Object.keys(o.stage), m.stages.map((s) => s.name), m.name);
    assert.ok(o.dirs.length >= 3 && o.dirs.length <= 5, m.name);
    for (const d of o.dirs) { assert.equal(d.length, 5); assert.ok(['進行中', '驗證中', '還早'].includes(d[1])); }
    assert.ok(o.demand && o.profit && o.risk && o.src.length);
    for (const x of o.src) assert.match(x[1], /^https:\/\//);
  }
  const all = new Set(MAPS.flatMap(idsOf));
  for (const [k, l] of Object.entries(NOW_IN)) for (const id of Object.keys(l)) { assert.ok(idsOf(mapOf(k)).includes(id), k + id); assert.notDeepEqual(nowOf(id, k), nowOf(id), id); }
  for (const [id, n] of [...Object.entries(NOW), ...Object.values(NOW_IN).flatMap(Object.entries)]) {
    assert.ok(all.has(id), id); assert.equal(n.length, 4, id); assert.match(n[0], /^20\d\d\/\d\d$/);
    assert.ok(['公司', '法人', '研究機構', '媒體', '財報', '整理'].includes(n[2]), id);
    if (n[3]) assert.match(n[3], /^https:\/\//); else assert.ok(['財報', '整理'].includes(n[2]), id); // 沒有網址的一定要標成整理或財報
    assert.ok(n[1].length <= 48, `${id} 太長`);
  }
  for (const o of Object.values(OUTLOOK)) for (const x of o.src) assert.match(x[2], /^20\d\d(\/\d\d)?$/);
  assert.doesNotMatch(JSON.stringify([OUTLOOK, NOW, NOW_IN]), /—|–/);
  const opt = { esc: String, link: (x) => x, mine: new Set(), calc: null, sPct: String, tone: () => '' };
  const d0 = Date.parse(OUTLOOK_DATE);
  assert.doesNotMatch(mapHTML(MAPS[0], { ...opt, today: d0 }), /可能過期/);
  assert.match(mapHTML(MAPS[0], { ...opt, today: d0 + 100 * 864e5 }), /可能過期/);
  assert.match(mapHTML(mapOf('低軌衛星'), { ...opt, today: d0 + 100 * 864e5 }), /2026\/12\/30 整理的，已經 95 天/); assert.match(mapHTML(mapOf('低軌衛星'), opt), /衛星占營收 77%（2026 上半年，公司）/);
});

test('大事拆解和圖解互相對得到；成績沒用的照實寫，正在發生的排最前面', () => {
  assert.deepEqual(mapsOfEvent('memup').map((x) => x.map), ['網通', '記憶體', '手機零組件']);
  assert.match(eventMapsHTML('copperup', { esc: String }), /data-map="PCB \/ CCL"[\s\S]*data-map="重電"/);
  assert.equal(eventMapsHTML('tariffdown', { esc: String }), '');
  const rec = (n, win, verdict) => ({ rec: { s: { n, win }, verdict } });
  assert.match(recordText(rec(8, 3, 'bad')), /8 次對 3 次，沒有用/); assert.equal(recordText({ rec: { s: { n: 0 } } }), '沒有過去成績'); assert.equal(recordText(null), '沒有過去成績');
  const html = mapHTML(mapOf('重電'), { esc: String, link: (x) => x, mine: new Set(), calc: null, sPct: String, tone: () => '', events: { copperup: { ...rec(9, 5, 'good'), active: { date: '2026-12-10' } }, tariffup: rec(9, 4, 'bad') } });
  assert.ok(html.indexOf('銅價大漲') < html.indexOf('美國加徵關稅')); assert.match(html, /看拆解/); assert.match(html, /沒有對應的紀錄/);
  assert.doesNotMatch(html, /undefined|null|NaN/);
});
test('個股頁：兩張圖都有的公司列兩段，沒有的回傳空白，每一檔都畫得出來', () => {
  const names = (id) => co[id]?.[0] || id, opt = { esc: String, link: names, nameOf: names, mine: new Set(['3017']), calc: null, sPct: String, tone: () => '' };
  assert.deepEqual(placesOf('6805').map((x) => x.m.name), ['散熱', '手機零組件']);
  const h = placeHTML('6805', opt);
  assert.match(h, /散熱：富世達在上游的「接頭與風扇」/); assert.match(h, /手機零組件：富世達在中游的「摺疊轉軸」/); assert.match(h, /和它有關的方向/); assert.match(h, /fl-co mine" title="3017，你的自選股/);
  assert.equal(h.match(/600 萬個/g).length, 1); // 兩張圖都有，近況只寫一次
  assert.equal(placeHTML('9999', opt), ''); assert.deepEqual(placeLines('9999'), []);
  for (const id of new Set(MAPS.flatMap(idsOf))) { assert.doesNotMatch(placeHTML(id, opt), /undefined|null|NaN/, id); assert.doesNotMatch(placeLines(id).join(), /undefined|null/, id); }
  assert.match(placeLines('2464')[0], /機器人的第 2 段「減速機」（共 4 段）/);
});
test('名單改過之後，題材雷達過去每天的漲跌用新名單重算，訊號不動', async () => {
  const { rebase } = await import('../scripts/theme-radar.mjs');
  const log = { d1: { A: { sig: { rev: true }, r1: 9 }, B: { r1: 1 } }, d9: { A: { r1: 5 } } };
  const n = rebase(log, { dates: ['d0', 'd1'], prices: [{}, { 1: [10, 1, 0.02], 2: [10, 1, 0.04] }] }, [{ name: 'A', ids: ['1', '2', '3'] }]);
  assert.equal(n, 1); assert.equal(log.d1.A.r1, 3); assert.equal(log.d1.A.sig.rev, true); assert.equal(log.d1.B.r1, 1); assert.equal(log.d9.A.r1, 5);
});

test('近況逐則標新舊、附來源；沒留下出處的照實寫', async () => {
  const { isOldNow, NOW } = await import('../lib/group-outlook.js');
  assert.equal(isOldNow('2026/06', Date.UTC(2026, 11, 25)), false); // 6 月底起算還沒滿 183 天
  assert.equal(isOldNow('2026/06', Date.UTC(2027, 0, 5)), true); assert.equal(isOldNow('2026/04', Date.UTC(2026, 11, 25)), true);
  const opt = { esc: String, link: (x) => x, mine: new Set(), calc: null, sPct: String, tone: () => '' };
  const now = mapHTML(mapOf('重電'), { ...opt, today: Date.UTC(2026, 11, 25) }), later = mapHTML(mapOf('重電'), { ...opt, today: Date.UTC(2027, 3, 20) });
  assert.doesNotMatch(now, /較舊/); assert.match(later, /較舊/); assert.ok(now.includes(NOW['1513'][3]));
  assert.ok(Object.values(NOW).every((n) => n[3] || n[2] === '財報')); assert.doesNotMatch(mapHTML(mapOf('機器人'), opt), /沒留下出處/); // 每一則都有出處，財報的在公開資訊觀測站
});
test('公司旁邊的營收與毛利率：建商改看近四季、金融業不列、沒資料不出現', async () => {
  const { coNums, stageNums, whereOf } = await import('../lib/co-nums.js');
  const { sPct, tone } = await import('../lib/format.js');
  const ids = ['3017', '3324', '2348', '2881'], fill = Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [String(10000 + i), [1, 1, 1]]));
  const rev = { 'rev:2026-11': { ...fill, 3017: [150, 1, 100], 3324: [300, 1, 100], 2348: [900, 1, 100], 2881: [9, 1, 3] }, 'rev:2026-12': { 3017: [1, 1, 100] } }; // 12 月只有少數公司公布，不拿來比
  const cum = (r, g) => [r, g, g / 2, 1], fq = {};
  for (const [y, gm] of [[2025, 0.2], [2026, 0.3]]) for (let q = 1; q <= 4; q++) fq[`fq:${y}Q${q}`] = Object.fromEntries(ids.map((id) => [id, cum(100 * q * (y - 2024), 100 * q * (y - 2024) * gm)]));
  const nums = coNums(rev, fq, (id) => ({ 2348: '建材營造', 2881: '金融保險' }[id] || '其他電子'));
  assert.equal(Math.round(nums('3017').yoy), 50); assert.equal(nums('3017').ym, '2026-11'); assert.equal(Math.round(nums('3017').gm), 30); assert.equal(Math.round(nums('3017').gmChg), 10);
  assert.equal(nums('2348').yoy, null); assert.equal(Math.round(nums('2348').growth), 100); assert.equal(nums('2881'), null); assert.equal(nums('9999'), null);
  assert.equal(Math.round(stageNums(['3017', '3324'], nums).yoy), 125); assert.equal(stageNums(['3017'], nums).gm, null);
  const opt = { esc: String, link: (x) => x, nameOf: String, mine: new Set(), calc: null, sPct, tone, nums };
  const h = mapHTML(mapOf('散熱'), opt);
  assert.match(h, /11 月營收 <span class="[^"]*">\+50\.0%/); assert.match(h, /毛利率 30\.0%/); assert.match(h, /中位數/); assert.doesNotMatch(h, /undefined|null|NaN/);
  assert.match(mapHTML(mapOf('營建'), opt), /近四季營收/); assert.doesNotMatch(mapHTML(mapOf('金融'), opt), /gmap-num/);
  assert.match(placeHTML('3017', opt), /看上方/); assert.match(placeLines('3017', nums)[0], /近四季毛利率 30\.0%，比前一年 \+10\.0 個百分點/);
  assert.equal(whereOf('月產能、毛利率'), '月產能（法說會）；毛利率（看下方）'); assert.equal(whereOf('SCFI、存貨'), 'SCFI（市場行情）；存貨（季報）');
});
test('幾檔贏過大盤：平均被一兩檔拉高時要標出來', async () => {
  const { breadthOf } = await import('../lib/chain.js');
  const a = breadthOf([80, 2, 1, 0], 1.5);
  assert.equal(a.win, 2); assert.equal(a.n, 4); assert.equal(a.skew, true); assert.equal(a.mid, 0);
  assert.equal(breadthOf([90, 60, 58, 57, 55], 0).skew, false); // 整群都很強，不算少數拉高
  assert.equal(breadthOf([10, 11, 12], 0).skew, false); assert.equal(breadthOf([90, -2], 0).skew, false); assert.equal(breadthOf([], 0), null); assert.equal(breadthOf([-50, -60, -10], 0).skew, false);
});
test('族群關係的檢查：每條都有結果，寫法和結果一致；假資料測得出先後、亂數測不出', async () => {
  const { LINK_CHECK, linkNote, linkSummary } = await import('../lib/link-check.js');
  const { lead, verdictOf, revLead, revVerdict } = await import('../scripts/check-links.mjs');
  assert.deepEqual(Object.keys(LINK_CHECK.links).sort(), LINKS.map(([a, b]) => `${a}>${b}`).sort()); // 改了關係就要重跑 check-links.mjs --write
  for (const [a, b] of LINKS) { const x = LINK_CHECK.links[`${a}>${b}`], t = linkNote(a, b); assert.match(t, x.v === 'none' ? /看不出誰先動/ : x.v === 'few' ? /太少/ : /比平常多贏大盤/); assert.doesNotMatch(t, /undefined|NaN|—/); }
  assert.match(linkSummary(), /不能直接當成下游會跟漲/); assert.match(linkSummary(), /營收（/);
  for (const [a, b] of LINKS) { const x = LINK_CHECK.links[`${a}>${b}`]; assert.equal(/營收：/.test(linkNote(a, b)), ['lead', 'hint'].includes(x.rev), a + b); }
  assert.ok(revLead([...Array(40)].map((_, i) => Math.sin(i * i)), [...Array(40)].map((_, i) => Math.sin((i - 1) * (i - 1)))) > 0.9); // 下一季完全跟著上游
  assert.equal(revVerdict(0.6, 0.0001, [0.5, 0.4], [0.5], 28), 'lead'); assert.equal(revVerdict(0.5, 0.0001, [0.5, 0.03], [0.3], 28), 'hint'); assert.equal(revVerdict(0.1, 0.3, [0.1, 0.1], [0.1], 28), 'none'); assert.equal(revVerdict(null), 'few');
  let k = 7; const rnd = () => { k = (k * 16807) % 2147483647; return k / 2147483647 - 0.5; };
  const x = Array.from({ length: 300 }, rnd), y = x.map((_, i) => (i ? x[i - 1] * 0.6 : 0) + rnd() * 0.5);
  assert.ok(lead(x, y).t > 6); assert.ok(Math.abs(lead(x, Array.from({ length: 300 }, rnd)).t) < 3.1); assert.equal(lead(x.slice(0, 10), y.slice(0, 10)), null);
  assert.equal(verdictOf({ t: 3.5 }, { t: 1 }, { t: 1 }, { t: 0 }), 'lead'); assert.equal(verdictOf({ t: 3.5 }, { t: 5 }, { t: -1 }, { t: 0 }), 'none'); assert.equal(verdictOf({ t: 3.5 }, { t: 1 }, { t: 1 }, { t: 2.5 }), 'hint');
});
