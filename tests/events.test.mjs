import test from 'node:test';
import assert from 'node:assert/strict';
import { EVENTS, RULE, parseRss, matches, triggers, headlines, byDay, addDays, isBig } from '../lib/event-templates.js';
import { measure, summary, verdict, groupIds } from '../lib/event-track.js';

const store = {};
const history = { templates: {}, seedTo: '2026-12-21', seed: Object.fromEntries(EVENTS.map((e) => [e.id, {}])), recent: {} };
globalThis.chrome = { runtime: { getURL: (x) => x }, storage: { local: {
  get: async (k) => structuredClone(k == null ? store : Object.fromEntries([].concat(k).filter((x) => x in store).map((x) => [x, store[x]]))),
  set: async (o) => { Object.assign(store, structuredClone(o)); } } } };
globalThis.fetch = async () => ({ json: async () => history });
const { scanEvents, windows, activeEvents, record, settle, eventsFor } = await import('../lib/event-scan.js');
const ev = (id) => EVENTS.find((e) => e.id === id);

test('範本：欄位齊全，推論用到的分類和代號格式正確', () => {
  assert.equal(new Set(EVENTS.map((e) => e.id)).size, EVENTS.length);
  for (const e of EVENTS) {
    assert.ok(e.name && e.q && e.stuck && e.hurt.why && e.help.why && e.wrong.length >= 2, e.id);
    assert.ok([e.hurt, e.help].some((s) => s.cats.length || s.ids?.length), e.id);
    for (const s of [e.hurt, e.help]) for (const id of s.ids || []) assert.match(id, /^\d{4}$/);
  }
});
test('標題判斷：真的發生才算，預測、鬆綁、別國的不算', () => {
  assert.ok(matches(ev('chipban'), '美國國會通過晶片出口管制法案'));
  assert.ok(!matches(ev('chipban'), '美國放寬晶片出口管制'));
  assert.ok(matches(ev('fedhike'), '聯準會升息1碼 明年再升兩碼'));
  assert.ok(!matches(ev('fedhike'), '市場預期聯準會升息1碼機率上升'));
  assert.ok(matches(ev('fedcut'), '聯準會宣布降息1碼'));
  assert.ok(!matches(ev('fedcut'), '川普再度呼籲聯準會降息1碼'));
  assert.ok(matches(ev('housing'), '央行祭出第七波信用管制'));
  assert.ok(!matches(ev('housing'), '央行刪除第2戶限貸 信用管制鬆手'));
  assert.ok(matches(ev('tariffdown'), '川普宣布暫緩對等關稅90天'));
  assert.ok(!matches(ev('tariffdown'), '加拿大與印度達成協議調降關稅'));
});
test('觸發：4 家且 3 倍，或 20 家且 2 倍；28 天內不重複', () => {
  assert.ok(isBig(4, 1)); assert.ok(!isBig(3, 0)); assert.ok(!isBig(12, 5)); assert.ok(isBig(41, 17.5)); assert.ok(!isBig(19, 9));
  const src = (n, p = 's') => Array.from({ length: n }, (_, i) => p + i), days = { '2026-12-10': src(3), '2026-12-11': src(5), '2026-12-20': src(30) };
  assert.deepEqual(triggers(days, '2026-12-01', '2026-12-23'), [{ date: '2026-12-11', n: 5 }]); // 兩天的媒體去掉重複
  assert.equal(triggers(days, '2026-12-01', '2026-12-23', '2026-11-20').length, 1);
  assert.equal(triggers(days, '2026-12-19', '2026-12-23', addDays('2026-12-23', -RULE.cool)).length, 0);
  assert.equal(triggers({ '2026-12-10': 9 }, '2026-12-10', '2026-12-10')[0].n, 9); // 舊的日子只留家數也能算
});
const rss = (list) => '<rss>' + list.map(([d, s, t]) => `<item><title>${t} - ${s}</title><link>https://news.google.com/rss/articles/${s}</link><pubDate>${new Date(d + 'T03:00:00Z').toUTCString()}</pubDate><source url="https://x.y">${s}</source></item>`).join('') + '</rss>';
test('RSS 與代表標題：去掉媒體名、論壇不算、轉載只留一則', () => {
  const it = parseRss(rss([['2026-12-22', '甲報', '美國會通過晶片出口管制法案'], ['2026-12-22', '乙報', '美國會通過晶片出口管制法案'], ['2026-12-22', '丙報', '晶片出口管制法案衝擊AI類股 美股開低'], ['2026-12-22', 'PTT', '晶片禁令討論']]));
  assert.equal(it.length, 3); assert.equal(it[0].title, '美國會通過晶片出口管制法案'); assert.equal(it[0].date, '2026-12-22');
  const h = headlines(it, '2026-12-22'); assert.equal(h.length, 2);
  assert.deepEqual(byDay(it), { '2026-12-22': ['甲報', '乙報', '丙報'] });
});
test('要查的日期：平常只查一次，中斷後補回來，最近幾天單獨查', () => {
  assert.deepEqual(windows('2026-12-22', '2026-12-23'), [['2026-12-21', '2026-12-24']]);
  const w = windows('2026-12-05', '2026-12-23'); assert.equal(w[0][0], '2026-12-04'); assert.deepEqual(w.at(-1), ['2026-12-21', '2026-12-24']);
  for (let i = 1; i < w.length; i++) assert.equal(w[i][0], w[i - 1][1]);
  assert.ok(windows('', '2026-12-23').length <= 6);
});
test('掃描：回的是網頁不是新聞清單，停下來，不記成那幾天沒有新聞', async () => {
  const T = Date.parse('2026-12-22T08:00:00Z'); let n = 0;
  const r = await scanEvents({ now: T, gap: 0, fetchFn: async () => { n++; return { ok: true, status: 200, text: async () => '<!doctype html><html>請確認你不是機器人</html>' }; } });
  assert.equal(n, 1); assert.equal(r.failed, EVENTS.length); assert.deepEqual(store.evDays || {}, {});
  for (const k of ['evScan', 'evLog', 'evDays']) delete store[k];
});
test('掃描：抓到大事記一次；被限速就停，下次從沒查到的開始', async () => {
  const T = Date.parse('2026-12-22T08:00:00Z'), urls = [];
  const ok = (body) => ({ ok: true, status: 200, text: async () => body });
  let limit = 5;
  const fetchFn = async (u) => { const q = decodeURIComponent(u); urls.push(q); if (urls.length > limit) return { ok: false, status: 429 }; return ok(q.includes('晶片禁令') ? rss(Array.from({ length: 6 }, (_, i) => ['2026-12-22', '媒體' + i, `美國會通過晶片出口管制法案 第${i}則`])) : rss([])); };
  const a = await scanEvents({ now: T, fetchFn, gap: 0 });
  assert.equal(urls.length, 6); assert.equal(a.log.chipban.length, 1); assert.equal(a.log.chipban[0].n, 6); assert.ok(a.log.chipban[0].heads.length >= 1); assert.equal(a.failed, EVENTS.length - 5);
  assert.equal((await scanEvents({ now: T + 60e3, fetchFn, gap: 0 })).failed, a.failed); assert.equal(urls.length, 6); // 剛限速，不馬上再試
  limit = 1e9;
  const n0 = urls.length, b = await scanEvents({ now: T + 3600e3, fetchFn, gap: 0 });
  assert.equal(b.failed, 0); assert.equal(b.log.chipban.length, 1); // 同一件事不重複記
  assert.ok(!urls[n0].includes('晶片禁令')); // 上次沒查到的排前面
  assert.equal(activeEvents(b.log, history, T)[0].ev.id, 'chipban');
  // 滿 20 天就把結果存進紀錄，之後算進這種大事的成績
  assert.equal(record(ev('chipban'), history, b.log).s.n, 0);
  assert.ok(await settle(b.log, () => ({ now: { hurt: -1, help: 1, spread: 2 }, d20: { hurt: -2, help: 3, spread: 5 } })));
  const c = record(ev('chipban'), history, store.evLog); assert.equal(c.s.n, 1); assert.equal(c.s.win, 1); assert.equal(c.verdict, 'few');
  assert.ok(!(await settle(store.evLog, () => null)));
});
test('對答案：從消息後下一個交易日收盤起算，和全市場平均比', () => {
  const D = [], P = []; let d = '2026-01-01';
  for (let i = 0; i < 60; i++) { D.push(d); const day = {}; for (let k = 0; k < 10; k++) day[1101 + k] = [100, 1000, i > 31 ? (k < 2 ? -0.01 : k < 4 ? 0.01 : 0) : 0]; P.push(day); d = addDays(d, 1); }
  const r = measure({ dates: D, prices: P }, D[30], ['1101', '1102'], ['1103', '1104']);
  assert.equal(r.start, D[31]); assert.ok(r.d5.hurt < -4 && r.d5.help > 4); assert.ok(Math.abs(r.now.spread) < 1e-9); assert.equal(r.members.hurt.length, 2);
  assert.equal(measure({ dates: D, prices: P }, D.at(-1), ['1101'], []).start, null);
  assert.deepEqual(groupIds({ cats: ['記憶體'], ids: ['2303'] }, { 2408: '記憶體', '00878': '記憶體', 2330: '晶圓代工' }).sort(), ['2303', '2408']);
  const S = (l) => summary(l.map((x) => ({ d20: { spread: x, hurt: -x, help: 0 } })));
  assert.equal(verdict(S([1, 2, 3, 4])), 'few'); assert.equal(verdict(S([1, 2, 3, 4, -1])), 'good'); assert.equal(verdict(S([9, 9, -1, -1, -1])), 'bad'); assert.equal(verdict(S([0.5, 0.5, 0.5, 0.5, 0.5])), 'bad'); // 賺不過交易成本也不算
});
test('隨附的歷史資料：每種大事都有日期、認定標準和結果，總數對得起來', async () => {
  const { readFileSync } = await import('node:fs');
  const h = JSON.parse(readFileSync(new URL('../data/event-history.json', import.meta.url)));
  let n = 0, win = 0;
  for (const e of EVENTS) { const t = h.templates[e.id]; assert.ok(t?.how && t.events.length >= 3, e.id); for (const x of t.events) if (x.d20) { n++; if (x.d20.spread > 0) win++; } }
  assert.ok(Math.abs(h.total.d20.n - n) <= 3); assert.ok(Math.abs(h.total.d20.win - win) <= 6); // 個別結果只留一位小數
  assert.match(h.seedTo, /^20\d\d-\d\d-\d\d$/);
});
test('個股頁：只列這檔在受傷組或受惠組、而且推論沒被淘汰的大事', () => {
  const D = [], P = []; let d = '2026-11-01';
  for (let i = 0; i < 40; i++) { D.push(d); P.push(Object.fromEntries(['2303', '2344', '1101', '1102', '1103', '1104'].map((id) => [id, [100, 5000, i > 31 && id === '2303' ? 0.01 : 0]]))); d = addDays(d, 1); }
  const x = { ev: ev('chipban'), date: D[30], n: 9, heads: [], rec: { verdict: 'good', s: { n: 12, win: 7 } } }, fine = { 2344: '記憶體' };
  const [r] = eventsFor('2303', [x], fine, { dates: D, prices: P });
  assert.equal(r.side, 'help'); assert.equal(r.since.days, 8); assert.ok(r.since.self > r.since.group);
  assert.equal(eventsFor('1101', [x], fine, { dates: D, prices: P }).length, 0); assert.equal(eventsFor('2303', [{ ...x, rec: { verdict: 'bad', s: {} } }], fine, null).length, 0);
  assert.equal(eventsFor('2303', [x], fine, null)[0].since, null);
});
