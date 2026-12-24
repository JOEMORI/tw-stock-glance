import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MAPS, LINKS, idsOf, mapOf, mapHTML } from '../lib/group-map.js';
import { THEMES } from '../lib/sectors.js';
const co = JSON.parse(fs.readFileSync(new URL('../data/companies.json', import.meta.url))).list;

test('17 個族群都有圖解，成分股都有放進去', () => {
  const skip = { 機器人: ['2365'] }; // 昆盈的機器人業務說不清楚，不寫
  for (const t of THEMES) {
    const m = mapOf(t.name);
    assert.ok(m, t.name);
    assert.deepEqual(t.ids.filter((id) => !idsOf(m).includes(id) && !(skip[t.name] || []).includes(id)), [], t.name);
  }
});
test('代號存在、同族群不重複、有進度就有年月、文字不含破折號', () => {
  for (const m of MAPS) {
    const all = m.stages.flatMap((s) => s.cos);
    assert.equal(all.length, idsOf(m).length, m.name);
    for (const c of all) { assert.ok(co[c[0]], c[0]); if (c[2]) assert.match(m.asOf, /^\d{4}-\d{2}$/); }
    assert.ok(m.events.every((e) => e.length === 3));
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
