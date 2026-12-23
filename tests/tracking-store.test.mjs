import test from 'node:test';
import assert from 'node:assert/strict';
const mk = () => { const d = {}; let fail = false; return { d, bad(v) { fail = v; }, area: {
  // Chrome 會把物件欄位照字母排好再還回來
  get: async (k) => { const sort = (v) => (Array.isArray(v) ? v.map(sort) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((x) => [x, sort(v[x])])) : v); return sort(structuredClone(k == null ? d : Object.fromEntries([].concat(k).filter((x) => x in d).map((x) => [x, d[x]])))); },
  set: async (o) => { if (fail) throw new Error('寫不進去'); Object.assign(d, structuredClone(o)); },
  remove: async (k) => { for (const x of [].concat(k)) delete d[x]; } } }; };
const L = mk(), S = mk();
globalThis.chrome = { storage: { local: L.area, sync: S.area } };
const T = await import('../lib/tracking.js');
const reset = (l, s) => { for (const k of Object.keys(L.d)) delete L.d[k]; for (const k of Object.keys(S.d)) delete S.d[k]; Object.assign(L.d, l); Object.assign(S.d, s); L.bad(false); };

test('搬移：從同步搬到這台，確認後才從同步刪掉；其他設定不動', async () => {
  reset({ token: 'x' }, { watchlist: ['2330'], holdings: [{ hid: 'a', shares: 1, cost: 2, id: '2330' }], plans: [{ pid: 'p', id: '2317', entry: 1 }] });
  const [h, p, h2] = await Promise.all([T.getHoldings(), T.getPlans(), T.getHoldings()]); // 頁面與背景同時讀
  assert.equal(h.length, 1); assert.equal(h2.length, 1); assert.equal(p[0].pid, 'p');
  assert.deepEqual(Object.keys(S.d), ['watchlist']); assert.equal(L.d.holdings[0].shares, 1); assert.equal(L.d.token, 'x');
});
test('搬移：這台已有的以這台為主，只補沒有的', async () => {
  reset({ holdings: [{ hid: 'a', shares: 9 }] }, { holdings: [{ hid: 'a', shares: 1 }, { hid: 'b', shares: 3 }] });
  const h = await T.getHoldings(); assert.deepEqual(h.map((x) => [x.hid, x.shares]), [['a', 9], ['b', 3]]);
  await T.setHoldings(h.filter((x) => x.hid !== 'b')); assert.deepEqual((await T.getHoldings()).map((x) => x.hid), ['a']); // 刪掉的不會跑回來
});
test('搬移失敗：同步的不刪，畫面還是讀得到', async () => {
  reset({}, { holdings: [{ hid: 'a' }], plans: [{ pid: 'p' }] }); L.bad(true);
  assert.equal((await T.getHoldings()).length, 1); assert.equal((await T.getPlans()).length, 1); assert.equal(S.d.holdings.length, 1);
  L.bad(false); assert.equal((await T.getHoldings()).length, 1); assert.equal(S.d.holdings, undefined);
});
test('計畫：60 個都存得下，同一檔同一天只留最新，滿了會說明而不是默默丟掉舊的', async () => {
  reset({}, {});
  const p = (i, date = '2026-12-23') => ({ id: String(1101 + i), name: '甲', date, entry: 1, stop: 1, target: 1, targetR: 2, holdDays: 20, risk: 1 });
  for (let i = 0; i < 60; i++) await T.savePlan(p(i));
  assert.equal((await T.getPlans()).length, 60); await T.savePlan(p(0)); assert.equal((await T.getPlans()).length, 60);
  const pid = (await T.getPlans())[5].pid; await T.removePlan(pid); assert.equal((await T.getPlans()).length, 59);
  L.d.plans = Array.from({ length: 200 }, (_, i) => ({ pid: 'x' + i, id: '1', date: 'd' + i }));
  await assert.rejects(T.savePlan(p(3)), /最多/); assert.equal(L.d.plans.length, 200);
});
test('收盤評估：結束的計畫移走，評估途中新增的不會被蓋掉', async () => {
  const bars = (from, n) => Array.from({ length: n }, (_, i) => [`2026-12-${String(from + i).padStart(2, '0')}`, 100, 101, 99, 100, 1000]);
  reset({ plans: [{ pid: 'old', id: '2330', date: '2026-12-01', entry: 200, entryMode: 'stop', stop: 190, target: 220, holdDays: 20, risk: 10 }] }, {});
  const r = await T.evaluateAll({ getData: async () => { L.d.plans.push({ pid: 'new', id: '2317', date: '2026-12-23' }); return { price: bars(1, 10) }; }, today: '2026-12-23' });
  assert.equal(r.plans[0].cur.state, 'no_entry'); assert.deepEqual(L.d.plans.map((x) => x.pid), ['new']); assert.equal(L.d.planLog.length, 1);
});
