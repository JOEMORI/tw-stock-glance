// 2.2 基本面：長期歷史補齊（觀測站季報、月營收、每週本益比）、估值位置、基本面一句話、同業欄位
// node tests/fund.test.mjs。fixture 是 2026-11-21 從公開資訊觀測站、證交所、櫃買中心存下的真實回應（只留幾檔）。
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { installChrome } from '../scripts/chrome-shim.mjs';

installChrome(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tsg-fund-')), 'store.json'));
const fx = (f) => fs.readFileSync(new URL('./fixtures/' + f, import.meta.url));
const bf = await import('../lib/backfill.js');
const { financialsOf, revenueOf } = await import('../lib/exchange.js');
const { valuation, quarterly } = await import('../lib/indicators.js');
const { fundCheck, valuePrices } = await import('../lib/fund.js');
const { entryCheck } = await import('../lib/entry.js');

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + (e.stack || e.message).split('\n').slice(0, 3).join('\n       ')); }
}

console.log('解析');
await test('季報彙總：一般業、金控各自依表頭找欄，金額換成元', () => {
  const m = bf.parseMopsFin(fx('mops_fin_sii_115Q2.html').toString('utf8'));
  assert.deepEqual(m['2330'], [2404483690000, 1611606116000, 1425568793000, 49.33]);
  assert.deepEqual(m['2881'], [null, null, null, 6.67], '金控沒有營業收入、毛利欄，只取 EPS');
  assert.equal(bf.parseMopsFin(fx('mops_fin_otc_115Q2.html').toString('utf8'))['6488'][3], 11.87);
  assert.equal(bf.parseMopsFin(fx('mops_fin_empty.html').toString('utf8')), null, '查詢無資料');
});
await test('營收統計表（Big5）：當月、上月、去年當月、累計、去年累計', () => {
  const r = bf.parseMopsRev(new TextDecoder('big5').decode(fx('mops_rev_sii_115_10.html')));
  assert.equal(r.ym, '2026-10');
  assert.deepEqual(r.map['2330'], [586890319000, 511857399000, 367473051000, 4485617293000, 3130436902000]);
  assert.equal(bf.parseMopsRev(new TextDecoder('big5').decode(fx('mops_rev_otc_115_10.html'))).map['6488'][0], 4764123000);
});

console.log('要補哪些');
await test('季報過了公布期限才補；月營收過了 10 日才補；本益比每週五', () => {
  assert.equal(bf.publishedQuarters('2026-11-16').at(-1).key, '2026Q2');
  assert.equal(bf.publishedQuarters('2026-11-17').at(-1).key, '2026Q3');
  assert.equal(bf.publishedQuarters('2026-11-17')[0].key, '2023Q1');
  assert.equal(bf.publishedQuarters('2027-04-03').at(-1).key, '2026Q4');
  assert.equal(bf.publishedMonths('2026-11-12')[0], '2026-10');
  assert.equal(bf.publishedMonths('2026-11-11')[0], '2026-09');
  assert.equal(bf.publishedMonths('2026-01-20')[0], '2025-12');
  assert.equal(bf.publishedMonths('2026-11-21').length, 24);
  const w = bf.weeklyFridays('2026-11-21');
  assert.equal(w.length, 156);
  assert.equal(w[0], '2026-11-13');
  assert.ok(w.every((d) => new Date(d + 'T00:00:00Z').getUTCDay() === 5));
});

console.log('補齊');
await test('觀測站季報與營收：寫入 fq:、rev:，不覆蓋交易所 openapi 的最新資料，算得出單季', async () => {
  bf.setMopsGap(0);
  const calls = [];
  const empty = fx('mops_fin_empty.html');
  globalThis.fetch = async (url, opt = {}) => {
    calls.push(url);
    let body = empty;
    if (/ajax_t163sb04/.test(url) && /year=115&season=02/.test(opt.body)) body = fx(/TYPEK=sii/.test(opt.body) ? 'mops_fin_sii_115Q2.html' : 'mops_fin_otc_115Q2.html');
    if (/ajax_t163sb04/.test(url) && /TYPEK=sii&year=115&season=01/.test(opt.body)) {
      // 用 Q2 的檔造一份 Q1（EPS 減半），測單季相減
      body = Buffer.from(fx('mops_fin_sii_115Q2.html').toString('utf8').replace('第二季', '第一季').replace('49.33', '22.00'));
    }
    if (/t21sc03_115_10_0/.test(url)) body = fx(/\/sii\//.test(url) ? 'mops_rev_sii_115_10.html' : 'mops_rev_otc_115_10.html');
    if (/sii\/t21sc03_115_10_1/.test(url)) body = fx('mops_rev_sii_115_10_ky.html'); // 外國公司（-KY）另外一頁
    return { ok: true, arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) };
  };
  // 交易所 openapi 已經有的 10 月營收（應保留）
  // 測試檔只有 10 月；之後的月份先標成抓過，才不會被當成觀測站在擋
  const later = bf.publishedMonths().filter((m) => m > '2026-10').map((m) => [m, Object.fromEntries(bf.REV_PAGES.map((k) => [k, true]))]);
  await chrome.storage.local.set({ 'rev:2026-10': { 2330: [1, 2, 3, 4, 5] }, bf: { fin: {}, rev: Object.fromEntries(later), pe: {}, tries: {} } });
  const r = await bf.ensureMopsHistory();
  assert.ok(r.wrote >= 3);
  assert.equal(r.done, false, '後面幾個月連續空白，當成被擋先停');
  assert.ok(calls.some((u) => /t21sc03_115_10_0/.test(u)));
  const got = await chrome.storage.local.get(['fq:2026Q2', 'fq:2026Q1', 'rev:2026-10', 'bf']);
  assert.equal(got['fq:2026Q2']['2330'][3], 49.33);
  assert.equal(got['fq:2026Q2']['6488'][3], 11.87, '上櫃也有');
  assert.deepEqual(got['rev:2026-10']['2330'], [1, 2, 3, 4, 5], 'openapi 的資料不被覆蓋');
  assert.equal(got['rev:2026-10']['1101'][0], 16357176000, '其他股票補進來');
  assert.equal(got['rev:2026-10']['3665'][0], 11846162000, 'KY 公司在外國公司那一頁，也要補進來');
  assert.equal(got.bf.rev['2026-10'].sii1, true); assert.ok(calls.some((u) => /sii\/t21sc03_115_9_1/.test(u)));
  assert.equal(got.bf.fin['2026Q2'].sii, true);
  assert.equal(got.bf.tries['fin:2025Q4:sii'].n, 1, '沒資料的季度記一次，之後再試');
  const f = await financialsOf('2330');
  const q2 = f.rows.find((x) => x.date === '2026-06-30' && x.type === 'EPS');
  assert.equal(q2.value, 27.33, '單季 = 上半年 − 第一季');
  // 6 小時內不重試沒資料的
  calls.length = 0;
  await bf.ensureMopsHistory();
  assert.equal(calls.length, 0);
});

await test('觀測站在擋（連續空白）：停手、不記成沒資料，6 小時後接著抓', async () => {
  const calls = [], clock = Date.now, before = await chrome.storage.local.get(null);
  let open = false;
  globalThis.fetch = async (url) => {
    calls.push(url);
    const m = url.match(/\/(sii|otc)\/t21sc03_(\d+)_(\d+)_/);
    const body = open && m ? Buffer.concat([Buffer.from(`${m[2]}/${m[3]} `), Buffer.from(fx('mops_rev_sii_115_10_ky.html').toString('latin1').replaceAll('115\xa6~10', `${m[2]}\xa6~${m[3]}`), 'latin1')]) : Buffer.from('');
    return { ok: true, arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) };
  };
  const fin = Object.fromEntries(bf.publishedQuarters().map((q) => [q.key, { sii: true, otc: true }]));
  await chrome.storage.local.set({ bf: { fin, rev: {}, pe: { '2026-01-02': '2026-01-02' }, tries: {} } });
  const r = await bf.ensureMopsHistory();
  assert.equal(calls.length, 4, '連續四份空白就停'); assert.equal(r.done, false);
  let got = (await chrome.storage.local.get('bf')).bf;
  assert.deepEqual(got.tries, {}, '不記成失敗'); assert.ok(got.hold);
  assert.equal(got.pe['2026-01-02'], '2026-01-02', '不動本益比的進度');
  await bf.ensureMopsHistory(); assert.equal(calls.length, 4, '6 小時內不再問');
  open = true; Date.now = () => clock() + 7 * 3600e3;
  try { const r2 = await bf.ensureMopsHistory(); assert.equal(r2.done, true); assert.equal(r2.wrote, bf.REV_MONTHS * 4); } finally { Date.now = clock; }
  got = (await chrome.storage.local.get('bf')).bf; assert.equal(got.hold, undefined); assert.equal(Object.keys(got.rev).length, bf.REV_MONTHS);
  await chrome.storage.local.remove(Object.keys(await chrome.storage.local.get(null))); await chrome.storage.local.set(before);
});
await test('財報營收和本益比同時補：各寫各的進度，不互相蓋掉', async () => {
  await chrome.storage.local.set({ bf: { fin: {}, rev: {}, pe: {}, tries: {} } });
  const a = (await chrome.storage.local.get('bf')).bf, b = structuredClone(a);
  a.rev['2026-10'] = { sii1: true }; a.tries['fin:2025Q4:sii'] = { n: 1, at: 1 };
  b.pe['2026-01-02'] = 'na'; b.tries['pe:2026-01-09'] = { n: 1, at: 1 };
  await bf.saveBf(a, 'mops'); await bf.saveBf(b, 'pe');
  const got = (await chrome.storage.local.get('bf')).bf;
  assert.equal(got.rev['2026-10'].sii1, true); assert.equal(got.pe['2026-01-02'], 'na'); assert.deepEqual(Object.keys(got.tries).sort(), ['fin:2025Q4:sii', 'pe:2026-01-09']);
});

console.log('估值位置');
const iso = (t) => new Date(t).toISOString().slice(0, 10);
await test('每週只取一點；三年範圍；半年以下不判斷；虧損另外標示', () => {
  const end = Date.UTC(2026, 10, 20);
  const rows = [];
  // 兩年半前到 100 天前每週一點（本益比 10～20 循環），最近 100 天每天一點（都是 30）
  for (let t = end - 900 * 864e5; t < end - 100 * 864e5; t += 7 * 864e5) rows.push([iso(t), 10 + ((rows.length * 3) % 11), 1.5]);
  const weekly = rows.length;
  for (let t = end - 99 * 864e5; t <= end; t += 864e5) rows.push([iso(t), 30, 2]);
  const v = valuation(rows);
  assert.ok(v.per.n <= weekly + 16, '最近 100 天只算約 15 週');
  assert.equal(v.per.cur, 30);
  assert.ok(v.per.pct > 99, '30 倍是最高');
  assert.ok(v.per.years > 2.4 && v.per.years < 2.5);
  // 超過三年的點不算
  const old = [[iso(end - 1500 * 864e5), 99, 9], ...rows];
  assert.equal(valuation(old).per.max, 30);
  assert.equal(valuation(rows.slice(-100)).per, null, '不到半年');
  const loss = rows.map((r, i) => (i === rows.length - 1 ? [r[0], null, r[2]] : r));
  assert.deepEqual(valuation(loss).per, { loss: true });
});
await test('peWeekly：讀補齊的每週本益比', async () => {
  await chrome.storage.local.set({ 'pw:2024-12-27': { 2330: [27.25, 7.08] }, 'pw:2025-01-03': { 2330: [26.1, 6.9], 6488: [13, 1.9] } });
  await bf.bumpExVer();
  assert.deepEqual(await bf.peWeekly('2330'), [{ date: '2024-12-27', PER: 27.25, PBR: 7.08 }, { date: '2025-01-03', PER: 26.1, PBR: 6.9 }]);
  assert.equal((await bf.peWeekly('6488')).length, 1);
});

console.log('基本面一句話');
const qd = { 1: '03-31', 2: '06-30', 3: '09-30', 4: '12-31' };
const qRows = (list) => list.flatMap(([y, s, eps]) => [{ date: `${y}-${qd[s]}`, type: 'EPS', value: eps }, { date: `${y}-${qd[s]}`, type: 'Revenue', value: 100 }]);
const revRows = (yoys) => yoys.map((yoy, i) => ({ label: `2026/${String(i + 1).padStart(2, '0')}`, yoy }));
const grow = Object.assign(quarterly(qRows([[2025, 1, 10], [2025, 2, 10], [2025, 3, 10], [2025, 4, 10], [2026, 1, 13], [2026, 2, 13], [2026, 3, 14]])), { ytd: null });
await test('營收和 EPS 都成長：成長', () => {
  const f = fundCheck({ rev: revRows([20, 25, 30]), streak: { n: 12, dir: 1 }, q: grow, val: { per: { cur: 18, pct: 40, years: 3 } } });
  assert.equal(f.status, 'ok');
  assert.equal(f.value, '成長');
  assert.match(f.why, /營收連 12 個月年增/);
  assert.match(f.why, /2026 前 3 季 EPS 40\.00 元，年增 \+33\.3%/);
  assert.match(f.why, /本益比 18\.0 倍，在近三年中間/);
});
await test('成長但本益比在近三年最貴的一成：降為注意', () => {
  const f = fundCheck({ rev: revRows([20, 25, 30]), q: grow, val: { per: { cur: 40, pct: 95, years: 3 } } });
  assert.equal(f.status, 'warn');
  assert.equal(f.value, '成長但偏貴');
});
await test('營收和 EPS 都衰退：轉弱；虧損且營收沒成長：轉弱', () => {
  const down = Object.assign(quarterly(qRows([[2025, 1, 10], [2025, 2, 10], [2026, 1, 6], [2026, 2, 7]])), { ytd: null });
  assert.equal(fundCheck({ rev: revRows([-20, -15, -12]), q: down }).status, 'bad');
  const loss = Object.assign(quarterly(qRows([[2025, 3, -1], [2025, 4, -1], [2026, 1, -1], [2026, 2, -0.5]])), { ytd: null });
  const f = fundCheck({ rev: revRows([1, 2, 0]), q: loss });
  assert.equal(f.status, 'bad');
  assert.match(f.why, /近四季合計虧損/);
  assert.equal(fundCheck({ rev: revRows([-20, -15, -12]) }).status, 'warn', '只有營收衰退：注意，不直接轉弱');
  assert.equal(fundCheck({}).status, 'na');
});
await test('進場體檢第 9 項：基本面轉弱時，可以考慮降為先等', () => {
  const day = (i) => new Date(Date.UTC(2025, 0, 1) + i * 864e5).toISOString().slice(0, 10);
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const pull = (i) => (i < 100 ? 90 + i * 0.3 : i < 140 ? 120 + 2 * Math.sin(i / 3) : i < 175 ? 120 + (i - 140) * 0.45 : 135.75 - (i - 175) * 0.6);
  const bars = Array.from({ length: 195 }, (_, i) => { const c = pull(i); const o = c * (1 + (rnd() - 0.5) * 0.01); return { time: day(i), open: o, high: Math.max(o, c) * 1.008, low: Math.min(o, c) * 0.992, close: c, volume: 1000 }; });
  const ctx = { rs: 75, regime: { level: 'on', label: '偏積極' }, chips: { score: 0, label: '多空互見', up: [], dn: [] } };
  const good = entryCheck(bars, { ...ctx, fund: { status: 'ok', value: '成長', why: 'x' } });
  assert.equal(good.key, 'go');
  assert.equal(good.items.find((x) => x.k === 'fund').status, 'ok');
  const bad = entryCheck(bars, { ...ctx, fund: { status: 'bad', value: '轉弱', why: '營收與 EPS 都衰退' } });
  assert.equal(bad.key, 'wait');
  assert.match(bad.why, /基本面/);
  assert.equal(entryCheck(bars, ctx).items.find((x) => x.k === 'fund').status, 'na');
});

console.log('同業欄位');
await test('fundSnapshot：最新本益比、最新月營收年增、今年累計 EPS 年增', async () => {
  await chrome.storage.local.set({
    'arc:2026-11-20': { date: '2026-11-20', v: { 2330: [25.5, 1.2, 7.1] } }, arcVer: 99,
    'fq:2025Q2': { 2330: [1, 1, 1, 30] },
  });
  await bf.bumpExVer();
  const s = await bf.fundSnapshot(['2330', '9999']);
  assert.equal(s['2330'].pe, 25.5);
  assert.equal(s['2330'].revYm, '2026-10');
  assert.ok(Math.abs(s['2330'].revYoy - ((1 / 3 - 1) * 100)) < 1e-9, '用 openapi 的當月與去年當月');
  assert.equal(s['2330'].epsSpan, '2026 前 2 季');
  assert.ok(Math.abs(s['2330'].epsYoy - ((49.33 - 30) / 30) * 100) < 1e-9);
  assert.deepEqual(s['9999'], { pe: null, revYoy: null, revYm: null, epsYoy: null, epsSpan: null });
  assert.ok((await revenueOf('1101')).length >= 3, '補進來的月營收讀得到（含上月、去年同月）');
});


await test('本益比河流圖估價：近四季 EPS × 近三年本益比位置；虧損改用淨值比；營收成長另算一組', () => {
  const val = { per: { cur: 20, q1: 15, med: 18, q3: 22, years: 3 }, pbr: { cur: 2, q1: 1.5, med: 1.8, q3: 2.4, years: 3 } };
  const v = valuePrices({ close: 100, eps4: 5, val, revYoy: 20 });
  assert.equal(v.how, 'per');
  assert.deepEqual([v.cheap, v.fair, v.rich], [75, 90, 110]);
  assert.equal(v.zone, '合理偏高');
  assert.ok(Math.abs(v.vsFair + 10) < 1e-9);
  assert.ok(Math.abs(v.growth.fair - 108) < 1e-9);
  assert.equal(valuePrices({ close: 100, eps4: 5, val, revYoy: 5 }).growth, undefined);
  const loss = valuePrices({ close: 100, eps4: -1, val: { per: { loss: true }, pbr: val.pbr } });
  assert.equal(loss.how, 'pbr');
  assert.ok(Math.abs(loss.fair - 90) < 1e-9); // 每股淨值 50 × 1.8
  assert.equal(valuePrices({ close: 100, eps4: 1, val: { per: val.per } }), null); // 本益比 100 倍、沒有淨值比
  assert.ok(valuePrices({ close: 100, eps4: 5, val, industry: '航運業' }).cyclical);
  assert.ok(Math.abs(valuePrices({ close: 100, eps4: 5, val, revYoy: 120 }).growth.g - 50) < 1e-9);
});

console.log(`\n${passed} 通過，${failed} 失敗`);
process.exit(failed ? 1 : 0);
