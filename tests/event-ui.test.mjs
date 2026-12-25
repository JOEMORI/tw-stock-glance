// 大事拆解的畫面：家裡長輩也會看，外面的字不能越加越多；要補充的放進展開區
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { EVENTS } from '../lib/event-templates.js';
import { eventCard, offHTML, warnText, pastText } from '../lib/event-ui.js';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const o = (mine = []) => ({ esc, sPct: (v, d) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(d)}%`, tone: (v) => (v > 0 ? 'up' : v < 0 ? 'down' : ''), md: (d) => `${+d.slice(5, 7)}/${+d.slice(8)}`, nameOf: (id) => ({ 3017: '奇鋐', 2344: '華邦電' })[id] || id, link: (id, n) => n, maps: () => '', mine: new Set(mine) });
const x = (ev, title = '標題') => ({ ev, date: '2026-12-23', n: 41, heads: [{ title, source: '甲報', date: '2026-12-23', link: 'https://a.b/c' }], rec: { s: { n: 12, win: 7 } } });
const r = { now: { hurt: -4.2, help: -0.04 }, last: '2026-12-24', start: '2026-12-24', soFar: { days: 3 }, d5: null, d20: null, members: { hurt: [{ id: '3017', r: -6.4 }, ...Array.from({ length: 9 }, (_, i) => ({ id: String(5000 + i), r: 1 }))], help: [{ id: '2344', r: -5.2 }] } };
const strip = (h) => h.replace(/<[^>]+>/g, '').replace(/\s/g, ''), outside = (h) => strip(h.replace(/(<details[^>]*>\s*<summary>[\s\S]*?<\/summary>)[\s\S]*?<\/details>/g, '$1'));

test('每件大事外面不超過 110 個字，而且細節預設收起來', () => {
  for (const ev of EVENTS) { const h = eventCard(x(ev), r, o()); assert.ok(outside(h).length <= 110, `${ev.name} ${outside(h).length} 字：${outside(h)}`); assert.ok(!/<details[^>]* open/.test(h)); }
  assert.match(eventCard(x(EVENTS[0]), r, o(), true), /<details[^>]* open/);
});
test('誰可能受影響：有分組就要有看得懂的寫法，沒有分組就不列', () => {
  for (const ev of EVENTS) for (const k of ['hurt', 'help']) assert.equal(!!ev[k].who, !!(ev[k].cats.length || ev[k].ids?.length), `${ev.name} ${k}`);
  assert.ok(!outside(eventCard(x(EVENTS.find((e) => e.id === 'housing')), r, o())).includes('可能受惠'));
});
test('有你的股票才寫，並說是哪一邊；沒有就不佔位置', () => {
  assert.match(outside(eventCard(x(EVENTS[0]), r, o(['3017', '2344']))), /你的股票：奇鋐（可能受傷）；華邦電（可能受惠）/);
  assert.ok(!eventCard(x(EVENTS[0]), r, o()).includes('你的股票'));
  assert.match(eventCard(x(EVENTS[0]), r, o()), /−4\.2%/); assert.ok(!/−0\.0%/.test(eventCard(x(EVENTS[0]), r, o())));
});
test('行情還沒補齊也畫得出來；新聞標題不會變成程式碼', () => {
  const h = eventCard(x(EVENTS[0], '<img src=x>'), null, o(['3017'])); assert.ok(!h.includes('<img')); assert.ok(!/undefined|NaN/.test(strip(h)));
});
test('過去猜不準的整段收起來；最上面那句照真的成績寫', () => {
  const h = offHTML([x(EVENTS[1]), x(EVENTS[2])], o()); assert.match(outside(h), /^另外2件大事/); assert.equal(offHTML([], o()), '');
  const { total } = JSON.parse(fs.readFileSync(new URL('../data/event-history.json', import.meta.url)));
  assert.match(warnText(total), /對錯各一半/); assert.match(warnText({ d20: { win: 30, n: 100 } }), /只對 30%/);
  assert.equal(pastText({ s: { n: 0 } }), '第一次遇到');
});
