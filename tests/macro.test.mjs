// 國際行事曆。node tests/macro.test.mjs
import assert from 'node:assert';
import { macroEvents, parseNasdaqEarnings, earningsEvents } from '../lib/macro.js';

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + e.message); }
}
const wd = (iso) => new Date(iso + 'T00:00:00Z').getUTCDay();

await test('下週（12/21–12/26）：聖誕節美股休市、聖誕夜提早收盤', () => {
  const ev = macroEvents('2026-12-21', '2026-12-26');
  assert.deepEqual(ev.map((e) => e.date + ' ' + e.t), ['2026-12-24 美股提早收盤（聖誕夜）', '2026-12-25 美股休市（聖誕節）']);
});
await test('這週（12/14–12/18）：台灣央行、日銀', () => {
  const t = macroEvents('2026-12-14', '2026-12-18').map((e) => e.t);
  assert.deepEqual(t, ['電價費率審議會', '台灣央行理監事會', '日本央行利率決議']);
});
await test('台灣央行 2027 四次，都標成國內', () => {
  const c = macroEvents('2027-01-01', '2027-12-31').filter((e) => e.t === '台灣央行理監事會');
  assert.deepEqual(c.map((e) => e.date), ['2027-03-18', '2027-06-17', '2027-09-23', '2027-12-16']);
  assert.ok(c.every((e) => e.scope === 'tw' && wd(e.date) === 4));
});
await test('電價審議會：查詢週和期間重疊才出現，放在重疊的第一天', () => {
  const w = macroEvents('2027-03-22', '2027-03-27').filter((e) => e.kind === 'policy');
  assert.equal(w.length, 1); assert.equal(w[0].date, '2027-03-22'); assert.equal(w[0].scope, 'tw');
  assert.equal(macroEvents('2027-03-15', '2027-03-20').find((e) => e.kind === 'policy').date, '2027-03-16');
  assert.equal(macroEvents('2027-04-05', '2027-04-10').filter((e) => e.kind === 'policy').length, 0);
  assert.equal(macroEvents('2027-01-01', '2027-12-31').filter((e) => e.kind === 'policy').length, 2);
});
await test('Fed 放在決議日，註明台灣時間隔天凌晨；10 月那次不做決議', () => {
  const j = macroEvents('2027-01-25', '2027-01-29');
  const fed = j.find((e) => e.kind === 'fed');
  assert.equal(fed.date, '2027-01-27');
  assert.match(fed.note, /1\/28 凌晨/);
  assert.match(macroEvents('2027-10-25', '2027-10-29').find((e) => e.kind === 'fed').t, /不做利率決議/);
  assert.equal(macroEvents('2027-12-01', '2027-12-31').filter((e) => e.kind === 'fed').length, 0);
});
await test('2027 每月一次 CPI 與非農，非農都在週五，Fed 決議都在週三', () => {
  const all = macroEvents('2027-01-01', '2027-12-31');
  assert.equal(all.filter((e) => /CPI/.test(e.t)).length, 12);
  const nfp = all.filter((e) => /非農/.test(e.t));
  assert.equal(nfp.length, 12);
  assert.ok(nfp.every((e) => wd(e.date) === 5));
  assert.ok(all.filter((e) => e.t === 'Fed 利率決議').every((e) => wd(e.date) === 3));
  assert.ok(all.filter((e) => /休市/.test(e.t)).every((e) => wd(e.date) >= 1 && wd(e.date) <= 5));
});
await test('解析 Nasdaq 財報日', () => {
  assert.deepEqual(parseNasdaqEarnings({ data: { reportText: 'Micron Technology, Inc. Common Stock is expected* to report earnings on  12/17/2026 after market close.  The report will be for the fiscal Quarter ending Nov 2026.' } }), { date: '2026-12-17', time: 'amc', quarter: '2026-Nov' });
  assert.equal(parseNasdaqEarnings({ data: { reportText: 'is expected* to report earnings on  2/4/2027 .' } }).date, '2027-02-04');
  assert.equal(parseNasdaqEarnings({ data: { reportText: "Our vendor, Zacks Investment Research, hasn't provided us with the upcoming earnings report date." } }), null);
  assert.equal(parseNasdaqEarnings(null), null);
});
await test('財報事件：依日期與代號篩選，註明是預估', () => {
  const data = { rows: [{ id: 'MU', name: '美光', date: '2026-12-17', time: 'amc' }, { id: 'MSFT', name: '微軟', date: '2027-01-27', time: '' }] };
  const ev = earningsEvents(data, '2026-12-14', '2026-12-20');
  assert.equal(ev.length, 1);
  assert.match(ev[0].note, /盤後.*預估|Nasdaq/);
  assert.equal(earningsEvents(data, '2026-01-01', '2027-12-31', new Set(['MSFT']))[0].id, 'MSFT');
  assert.deepEqual(earningsEvents(null, 'a', 'z'), []);
});

console.log(`\n${passed} 通過，${failed} 失敗`);
process.exit(failed ? 1 : 0);
