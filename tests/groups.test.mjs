import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { groupOf, groupRows, relText, groupHTML } from '../lib/groups.js';
const doc = JSON.parse(fs.readFileSync(new URL('../data/groups.json', import.meta.url), 'utf8'));
const ids = (id) => groupOf(doc, id).members.map((m) => m.id);
test('名單：五大集團的已知成員都在（口袋證券 2026/12/18 整理的 33 檔）', () => {
  for (const s of ['2317 2258 6451 2328 2354 3413 4958 5243 6414 6456 6668', '2330 6789 3374 3443', '1229 1313 2347 3004 3005 3706 6235 7821', '3231 6669 4953 6285 6949 8272', '2382 3306 6188 4585']) {
    const list = s.split(' ');
    for (const id of list) assert.ok(ids(list[0]).includes(id), `${list[0]} 少了 ${id}`);
  }
});
test('名單：已退出或只是換股結盟的不算；每檔只屬於一個集團', () => {
  assert.ok(!ids('2330').includes('5347')); // 世界先進
  assert.ok(!ids('2317').includes('3481')); // 群創
  assert.ok(!ids('2357').includes('2395')); // 華碩與研華
  assert.ok(!ids('2352').includes('2409')); // 佳世達與友達
  const all = doc.list.flatMap((g) => g.members.map((m) => m.id));
  assert.equal(new Set(all).size, all.length);
  for (const g of doc.list) { assert.ok(g.members.length >= 2); for (const m of g.members) { assert.match(m.id, /^\d{4}$/); assert.ok(m.pct == null || (m.pct > 0 && m.pct <= 100)); } }
});
test('關係文字：母公司、直接持股、透過投資公司、人工查證', () => {
  const n = (x) => ({ 2317: '鴻海', 2330: '台積電' })[x] || x;
  const g = groupOf(doc, '2317'), at = (id) => g.members.find((m) => m.id === id);
  assert.equal(relText(at('2317'), g, n), '母公司');
  assert.match(relText(at('2258'), g, n), /^鴻海持股 \d+%$/);
  assert.match(relText(at('6451'), g, n), /^鴻海（投資公司）持股 \d+%$/);
  assert.equal(relText(at('2354'), g, n), '鴻海關聯企業');
  assert.equal(relText({ id: '1', via: '甲投資', pct: 4.5 }, { id: '9' }, n), '甲投資持股 4.5%');
});
test('搜尋與排序；沒有行情時仍可列名單', () => {
  const calc = (l) => ({ ex5: l.includes('2330') ? 9 : 1, amt: 0, members: [] });
  assert.equal(groupRows(doc, null, {})[0].r, null);
  assert.ok(groupRows(doc, null, {}).every((x) => x.g.members.length >= 3));
  assert.equal(groupRows(doc, calc, { sort: 'up' })[0].g.id, '2330');
  assert.deepEqual(groupRows(doc, null, { query: '6196' }).map((x) => x.g.id), ['2317']);
  assert.ok(groupHTML({ g: doc.list[0], r: null }, { nameOf: () => '<b>', kindOf: () => '' }).includes('&lt;b&gt;'));
});
