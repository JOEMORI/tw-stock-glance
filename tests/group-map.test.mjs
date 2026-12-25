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
  for (const [k, v] of Object.entries(NOT_COUNTED)) for (const id of v) assert.ok(idsOf(mapOf(k)).includes(id) && !THEMES.find((t) => t.name === k).ids.includes(id));
  const has = (n, id) => THEMES.find((t) => t.name === n).ids.includes(id);
  assert.ok(has('散熱', '6805') && has('手機零組件', '6805') && has('機器人', '2464') && has('機器人', '3023') && !has('機器人', '2365'));
});
test('代號存在、同族群不重複、有進度就有年月、文字不含破折號', () => {
  for (const m of MAPS) {
    const all = m.stages.flatMap((s) => s.cos);
    assert.equal(all.length, idsOf(m).length, m.name);
    for (const c of all) { assert.ok(co[c[0]], c[0]); if (c[2]) assert.match(m.asOf, /^\d{4}-\d{2}$/); }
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
  const { OUTLOOK, NOW, OUTLOOK_DATE } = await import('../lib/group-outlook.js');
  assert.deepEqual(Object.keys(OUTLOOK).sort(), MAPS.map((m) => m.name).sort());
  for (const m of MAPS) {
    const o = OUTLOOK[m.name];
    assert.deepEqual(Object.keys(o.stage), m.stages.map((s) => s.name), m.name);
    assert.equal(o.dirs.length, 3);
    for (const d of o.dirs) { assert.equal(d.length, 5); assert.ok(['進行中', '驗證中', '還早'].includes(d[1])); }
    assert.ok(o.demand && o.profit && o.risk && o.src.length);
    for (const x of o.src) assert.match(x[1], /^https:\/\//);
  }
  const all = new Set(MAPS.flatMap(idsOf));
  for (const [id, n] of Object.entries(NOW)) { assert.ok(all.has(id), id); assert.match(n[0], /^20\d\d\/\d\d$/); }
  assert.doesNotMatch(JSON.stringify([OUTLOOK, NOW]), /—|–/);
  const opt = { esc: String, link: (x) => x, mine: new Set(), calc: null, sPct: String, tone: () => '' };
  const d0 = Date.parse(OUTLOOK_DATE);
  assert.doesNotMatch(mapHTML(MAPS[0], { ...opt, today: d0 }), /可能過期/);
  assert.match(mapHTML(MAPS[0], { ...opt, today: d0 + 100 * 864e5 }), /可能過期/);
});

test('大事拆解和圖解互相對得到；成績沒用的照實寫，正在發生的排最前面', () => {
  assert.deepEqual(mapsOfEvent('memup').map((x) => x.map), ['記憶體', '手機零組件']);
  assert.match(eventMapsHTML('copperup', { esc: String }), /data-map="PCB \/ CCL"[\s\S]*data-map="重電"/);
  assert.equal(eventMapsHTML('tariffdown', { esc: String }), '');
  const rec = (n, win, verdict) => ({ rec: { s: { n, win }, verdict } });
  assert.match(recordText(rec(8, 3, 'bad')), /8 次對 3 次，沒有用/); assert.equal(recordText({ rec: { s: { n: 0 } } }), '沒有過去成績'); assert.equal(recordText(null), '沒有過去成績');
  const html = mapHTML(mapOf('重電'), { esc: String, link: (x) => x, mine: new Set(), calc: null, sPct: String, tone: () => '', events: { copperup: { ...rec(9, 5, 'good'), active: { date: '2026-12-10' } }, tariffup: rec(9, 4, 'bad') } });
  assert.ok(html.indexOf('銅價大漲') < html.indexOf('美國加徵關稅')); assert.match(html, /看拆解/); assert.match(html, /沒有對應的紀錄/);
  assert.doesNotMatch(html, /undefined|null|NaN/);
});
test('個股頁：兩張圖都有的公司列兩段，沒有的回傳空白，179 檔都畫得出來', () => {
  const names = (id) => co[id]?.[0] || id, opt = { esc: String, link: names, nameOf: names, mine: new Set(['3017']), calc: null, sPct: String, tone: () => '' };
  assert.deepEqual(placesOf('6805').map((x) => x.m.name), ['散熱', '手機零組件']);
  const h = placeHTML('6805', opt);
  assert.match(h, /接頭與風扇/); assert.match(h, /摺疊轉軸/); assert.match(h, /和它有關的方向/); assert.match(h, /奇鋐<span class="muted small">（自選）/);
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
