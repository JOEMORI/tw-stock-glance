// 處置股、注意股：node tests/warn.test.mjs
// 處置與櫃買注意股是 2026-12-14 晚上從 openapi 存下的真實回應；
// 證交所網站的注意股（可查期間）欄位依實際回應（編號、證券代號、證券名稱、累計次數、注意交易資訊、日期、收盤價、本益比），資料列為測試用。
import assert from 'node:assert';
import fs from 'node:fs';
import { shortReason, isListed, rocToISO, parseTwsePunish, parseTpexDisposal, parseTwseNotice, parseTwseNoticeOpen, parseTpexWarning, mergeWarn, warnOf, warnTag, warnLine, noteStreak } from '../lib/warn.js';

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + e.message); }
}
const fx = (f) => JSON.parse(fs.readFileSync(new URL('./fixtures/' + f, import.meta.url), 'utf8'));
const tw = (y, mo, d, h = 20) => Date.UTC(y, mo - 1, d, h - 8);
const punish = parseTwsePunish(fx('twse_punish_20261214.json'));
const disp = parseTpexDisposal(fx('tpex_disposal_20261214.json'));
const tpN = parseTpexWarning(fx('tpex_warning_20261214.json'));
const twN = parseTwseNotice(fx('twse_notice_range.json'));

await test('代號：股票與 ETF 要，權證、可轉債不要；民國日期三種寫法', () => {
  assert.ok(isListed('2330') && isListed('0050') && isListed('00878') && isListed('00679B'));
  assert.ok(!isListed('074198') && !isListed('81551') && !isListed('710204'));
  assert.equal(rocToISO('1151209'), '2026-12-09');
  assert.equal(rocToISO('115/12/10'), '2026-12-10');
  assert.equal(rocToISO('115.12.09'), '2026-12-09');
});
await test('證交所處置：期間、第幾次、撮合分鐘（國字）、略過權證', () => {
  assert.equal(punish.length, 5);
  const x = punish.find((r) => r.id === '6213');
  assert.equal(x.level, 2);
  assert.equal(x.mins, 2);
  assert.equal(x.start, '2026-12-08');
  assert.equal(x.end, '2026-12-16');
  assert.equal(punish.find((r) => r.id === '2485').reason, '連續三次及當日沖銷標準');
});
await test('櫃買處置：期間、撮合分鐘（數字）、可轉債略過、同一檔可能有兩段', () => {
  assert.ok(disp.every((r) => isListed(r.id)));
  const x = disp.filter((r) => r.id === '6590');
  assert.equal(x.length, 2);
  assert.deepEqual(x.map((r) => r.start).sort(), ['2026-12-10', '2026-12-15']);
  assert.equal(x[0].mins, 2);
});
await test('注意股：證交所期間查詢、櫃買近兩天、openapi 當天檔', () => {
  assert.deepEqual(twN.map((r) => r.id + '@' + r.date), ['3051@2026-12-09', '3051@2026-12-10', '3051@2026-12-11', '2348@2026-12-11', '2348@2026-12-14']);
  assert.equal(twN[3].reason, '最近六個營業日累積收盤價漲幅達30.5%（第一款）');
  assert.ok(tpN.some((r) => r.id === '1569' && r.date === '2026-12-14'));
  assert.ok(tpN.every((r) => isListed(r.id)));
  assert.deepEqual(parseTwseNoticeOpen([{ Code: '', Name: '', Date: '' }]), []);
  assert.deepEqual(parseTwseNoticeOpen([{ Code: '2330', Name: '台積電', Date: '1151214', TradingInfoForAttention: '週轉率' }])[0].date, '2026-12-14');
});
await test('合併：過期的處置拿掉；某個來源沒抓到沿用上次；注意股記日期', () => {
  const now = tw(2026, 12, 14);
  const w = mergeWarn(null, { disp: { twse: punish, tpex: disp }, notes: [...twN, ...tpN] }, now);
  assert.ok(w.disp['2485']); // 12/14 到期，當天還算
  assert.ok(!Object.values(w.disp).flat().some((x) => x.end < '2026-12-14'));
  const w2 = mergeWarn(w, { disp: { twse: null, tpex: [] }, notes: [] }, now + 3600e3);
  assert.ok(w2.disp['2485']);
  assert.ok(!w2.disp['6590']);
  assert.deepEqual(Object.keys(w2.notes).sort().slice(-2), ['2026-12-11', '2026-12-14']);
});
await test('查詢：處置中、接續處置合併、明天起處置、注意連續天數', () => {
  const now = tw(2026, 12, 14);
  const w = mergeWarn(null, { disp: { twse: punish, tpex: disp }, notes: [...twN, ...tpN] }, now);
  const a = warnOf(w, '6590', now);
  assert.equal(a.disp.now, true);
  assert.equal(a.disp.end, '2026-12-21');
  assert.deepEqual(warnTag(a, w), { t: '處置', cls: 'disp' });
  const b = warnOf(w, '1799', now);
  assert.equal(b.disp.now, false);
  assert.equal(warnTag(b, w).t, '12/15 起處置');
  assert.match(warnLine(b, w), /12\/15 起處置（12\/15～12\/21）：約每 2 分鐘撮合一次/);
  assert.equal(warnTag(warnOf(w, '6213', now), w).t, '第二次處置');
  // 海悅 12/11、12/14 連兩個公布日被列注意
  const h = warnOf(w, '2348', now);
  assert.equal(h.disp, null);
  assert.equal(noteStreak(w, '2348'), 2);
  assert.equal(warnTag(h, w).t, '連 2 天注意');
  assert.match(warnLine(h, w), /被列注意股：12\/14、12\/11.*連續 2 個公布日被列注意/);
  // 力特 12/09～12/11 注意後 12/14 起處置：只標處置
  assert.equal(warnTag(warnOf(w, '3051', now), w).t, '處置');
  assert.equal(warnOf(w, '2330', now), null);
});

await test('注意原因只留第一款', () => {
  assert.equal(shortReason('最近六個營業日(含當日)累積之最後成交價漲幅達58.92%(第一款)最近三十個營業日(含當日)起迄…'), '最近六個營業日累積之最後成交價漲幅達58.92%');
  assert.equal(shortReason('當日週轉率達10.2%（第四款）'), '當日週轉率達10.2%');
});

console.log(`\n${passed} 通過，${failed} 失敗`);
process.exit(failed ? 1 : 0);
