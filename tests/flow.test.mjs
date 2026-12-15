// 法人資金流向與排行：node tests/flow.test.mjs
import assert from 'node:assert';
import { instDays, cumulate, streakOf, ranking, flowByCat, flowByGroups } from '../lib/flow.js';

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + e.message); }
}
// 6 個交易日。A：外資連 6 天各買 100 張（股價 100）；B：投信連 3 天買 1000 張（股價 50），之前賣；
// C：三大法人每天賣 200 張（股價 20）；D：每天買 1 張的冷門股；E、F 跟 A 同類
const dates = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-14'];
const days = dates.map((date, k) => ({
  date, ok: { twI: true, otcI: true },
  i: { A: [100, 0, 0], B: [0, k >= 3 ? 1000 : -500, 0], C: [-100, -50, -50], D: [1, 0, 0], E: [50, 0, 0], F: [-10, 0, 0] },
}));
days.push({ date: '2026-12-15', ok: { twI: true }, i: { A: [1, 0, 0] } }); // 上櫃還沒抓到，不算
const market = { dates, prices: dates.map(() => ({ A: [100, 1000, 0.01], B: [50, 5000, 0.02], C: [20, 2000, -0.01], D: [10, 5, 0], E: [100, 500, 0], F: [100, 500, 0] })) };
const cat = { A: '資安', E: '資安', F: '資安', B: 'PCB', C: '航運', D: '航運' };
const catOf = (id) => cat[id];

await test('只用上市上櫃都抓到的日子', () => {
  const d = instDays([...days].reverse());
  assert.equal(d.length, 6);
  assert.equal(d.at(-1).date, '2026-12-14');
});
const D = instDays(days);
await test('累計：張數、金額、成交量、同期漲跌', () => {
  const c = cumulate(D, market, { who: 'f', n: 5 });
  assert.equal(c.A.lots, 500);
  assert.equal(c.A.amt, 500 * 1000 * 100);
  assert.equal(c.A.vol, 5000);
  assert.ok(Math.abs(c.A.ret - (1.01 ** 5 - 1)) < 1e-9);
  assert.equal(cumulate(D, market, { who: 'all', n: 1 }).C.lots, -200);
});
await test('連續天數：A 外資連 6 買、B 投信連 3 買、C 連 6 賣', () => {
  assert.equal(streakOf(D, 'A', 'f'), 6);
  assert.equal(streakOf(D, 'B', 't'), 3);
  assert.equal(streakOf(D, 'C', 'all'), -6);
  assert.equal(streakOf(D, 'B', 'f'), 0);
});
await test('排行：買超依金額、賣超、連買排除金額太小的冷門股', () => {
  const buy = ranking(D, market, { who: 'all', n: 1, side: 'buy', catOf });
  assert.deepEqual(buy.map((x) => x.id), ['B', 'A', 'E', 'D']);
  assert.equal(buy[0].cat, 'PCB');
  assert.ok(Math.abs(buy[0].pctVol - 0.2) < 1e-9);
  assert.deepEqual(ranking(D, market, { who: 'all', n: 5, side: 'sell' }).map((x) => x.id), ['C', 'F']);
  const sb = ranking(D, market, { who: 'all', side: 'sbuy' });
  assert.deepEqual(sb.map((x) => x.id), ['A', 'E', 'B']);
  assert.equal(sb[2].streak, 3);
  assert.equal(sb[2].lots, 3000);
  assert.ok(!sb.some((x) => x.id === 'D'));
  assert.deepEqual(ranking(D, market, { who: 'all', side: 'ssell' }).map((x) => x.id), ['C']); // F 連賣但金額不到 1,000 萬
});
await test('資金流向：依細分類加總，3 檔以上才成一類，列出貢獻最多的股票', () => {
  const f = flowByCat(D, market, catOf, { who: 'all', n: 5 });
  assert.deepEqual(f.map((x) => x.cat), ['資安']); // PCB、航運不到 3 檔
  const s = f[0];
  assert.equal(s.amt, (500 * 100 + 250 * 100 - 50 * 100) * 1000);
  assert.equal(s.buyN, 2);
  assert.equal(s.sellN, 1);
  assert.deepEqual(s.top.map((x) => x.id), ['A', 'E']);
});

await test('資金流向（任意族群）：題材可以重疊，結果跟細分類版一致', () => {
  const g = flowByGroups(D, market, [{ name: '資安', ids: ['A', 'E', 'F'] }, { name: '重疊', ids: ['A', 'B', 'C'] }, { name: '太少', ids: ['D'] }], { who: 'all', n: 5 });
  assert.deepEqual(g.map((x) => x.cat).sort(), ['資安', '重疊']);
  assert.equal(g.find((x) => x.cat === '資安').amt, flowByCat(D, market, catOf, { who: 'all', n: 5 })[0].amt);
});

console.log(`\n${passed} 通過，${failed} 失敗`);
process.exit(failed ? 1 : 0);
