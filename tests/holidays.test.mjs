import test from 'node:test';
import assert from 'node:assert/strict';

// 證交所的休市表：date 參數決定年份；沒公布的年份回空的
const T = {
  2026: [['2026-01-01', '中華民國開國紀念日', '依規定放假1日。'], ['2026-01-02', '國曆新年開始交易日', ''], ['2026-04-06', '兒童節及民族掃墓節', '4月5日適逢星期日，於4月6日（星期一）補假。'], ['2026-12-25', '行憲紀念日', '依規定放假1日。']],
  2027: [['2027-01-01', '中華民國開國紀念日', '依規定放假1日。'], ['2027-02-01', '農曆春節前最後交易日', ''], ['2027-02-02', '市場無交易，僅辦理結算交割作業。', '']],
};
const store = {};
globalThis.chrome = { storage: { local: { get: async (k) => (k in store ? { [k]: structuredClone(store[k]) } : {}), set: async (o) => { Object.assign(store, structuredClone(o)); } } } };
let asked = [], down = false, only = null, html = null;
globalThis.fetch = async (u) => {
  asked.push(String(u));
  if (down) throw new Error('連不上');
  const y = only || new URL(u).searchParams.get('date')?.slice(0, 4);
  return new Response(html === y ? '<html>因為安全性考量</html>' : JSON.stringify({ stat: 'ok', data: T[y] || [] }));
};
const RealDate = Date;
let now = RealDate.parse('2026-12-25T01:05:00Z');
globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } };
const { initHolidays, closedName } = await import('../lib/holidays.js');

test('今年和隔年的休市日都要有，開始交易日、最後交易日不算休市', async () => {
  const c = await initHolidays();
  assert.equal(c['2026-12-25'], '行憲紀念日');
  assert.equal(closedName('2026-12-25'), '行憲紀念日');
  assert.equal(c['2026-04-06'], '兒童節及民族掃墓節補假');
  assert.ok(c['2027-02-02']);
  assert.ok(!c['2026-01-02'] && !c['2027-02-01']);
  assert.ok(asked.every((u) => /date=202[67]0101/.test(u)));
});

test('以前存錯年份的快取不能用，要重抓', async () => {
  for (const k in store) delete store[k];
  store['hol:2026'] = { at: now - 3600e3, map: { '2027-01-01': '中華民國開國紀念日' } };
  assert.equal((await initHolidays())['2026-12-25'], '行憲紀念日');
});

test('好的快取七天內不重抓；連不上時沿用舊的，三小時後才再問', async () => {
  asked = [];
  await initHolidays();
  assert.equal(asked.length, 0);
  now = RealDate.parse('2026-12-31T01:00:00Z'); down = true;
  store['hol:2026'] = { at: now - 9 * 86400e3, map: { '2026-12-25': '行憲紀念日' } }; // 舊版存的格式
  assert.equal((await initHolidays())['2026-12-25'], '行憲紀念日');
  assert.equal(asked.length, 1);
  await initHolidays();
  assert.equal(asked.length, 1);
  down = false; now += 4 * 3600e3;
  assert.ok((await initHolidays())['2026-01-01']);
});

test('隔年還沒公布（證交所回網頁）：不影響今年，也不會每次檢查都問', async () => {
  for (const k in store) delete store[k];
  now = RealDate.parse('2026-12-10T01:00:00Z');
  html = '2027';
  assert.equal((await initHolidays())['2026-12-25'], '行憲紀念日');
  asked = []; await initHolidays(); assert.equal(asked.length, 0);
  html = null; now += 4 * 3600e3;
  assert.ok((await initHolidays())['2027-01-01']);
});

test('平常只問今年；1 月多問去年', async () => {
  for (const k in store) delete store[k];
  now = RealDate.parse('2027-01-05T01:00:00Z'); asked = [];
  const c = await initHolidays();
  assert.ok(c['2026-12-25'] && c['2027-01-01']);
  assert.deepEqual(asked.map((u) => u.match(/date=(\d{4})/)[1]), ['2026', '2027']);
  now = RealDate.parse('2027-07-05T01:00:00Z'); asked = [];
  await initHolidays();
  assert.deepEqual(asked.map((u) => u.match(/date=(\d{4})/)[1]), ['2027']);
});

test('交易所不管問哪一年都回隔年的表時，不會把隔年的存成今年的', async () => {
  for (const k in store) delete store[k];
  now = RealDate.parse('2026-12-25T01:05:00Z');
  only = '2027';
  const c = await initHolidays();
  assert.ok(!c['2026-12-25'] && c['2027-01-01']);
  assert.deepEqual(store['hol:2026'].map, {});
  only = null;
});
