// 大盤體質明細、資料完整度、流動性、缺一邊市場重抓、自選股讀回。node tests/market-health.test.mjs
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { installChrome } from '../scripts/chrome-shim.mjs';
installChrome(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tsg-')), 'store.json'));
const { breadthSummary, marketDataQuality, liquidity } = await import('../lib/market-health.js');
const { getWatchlist, setWatchlist } = await import('../lib/storage.js');

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + (e.stack || e.message)); }
}
const day = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [1000 + i, [10, 5, 0]]));
// 2026-12-01（二）起的平日
const D = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-07', '2026-12-08'];
const mk = (dates, n = () => 1800, closed = []) => ({ dates, prices: dates.map((d) => day(n(d))), closed });

await test('體質摘要：最後一天、5 日變化、平盤家數', () => {
  const bs = [40, 41, 42, 43, 44, 55].map((above, i) => ({ date: 'd' + i, n: 100, above, adv: 60, dec: 30, nh: 5, nl: 2 }));
  const b = breadthSummary(bs);
  assert.equal(b.change5, 15); assert.equal(b.flat, 10);
  assert.equal(breadthSummary(bs.slice(0, 5)).change5, null);
  assert.equal(breadthSummary([]), null);
});
await test('資料完整：跨週末不算缺日', () => {
  const q = marketDataQuality(mk(D), { expected: '2026-12-08' });
  assert.equal(q.status, 'ok'); assert.deepEqual(q.issues, []);
});
await test('少了整個上櫃市場會警告（外部版會顯示 100%）', () => {
  const q = marketDataQuality(mk(D, (d) => (d === '2026-12-08' ? 1000 : 1800)));
  assert.equal(q.status, 'warning'); assert.deepEqual(q.thin.map((x) => x.date), ['2026-12-08']);
});
await test('漏掉交易日會警告，休市日不會', () => {
  const ds = D.filter((d) => d !== '2026-12-03');
  assert.deepEqual(marketDataQuality(mk(ds)).missing, ['2026-12-03']);
  assert.equal(marketDataQuality(mk(ds, undefined, ['2026-12-03'])).status, 'ok');
  assert.equal(marketDataQuality(mk(ds), { isClosed: (d) => d === '2026-12-03' }).status, 'ok');
});
await test('最新行情沒跟上、完全沒資料', () => {
  assert.ok(marketDataQuality(mk(D), { expected: '2026-12-09' }).stale);
  assert.equal(marketDataQuality({ dates: [], prices: [] }).status, 'empty');
});
await test('流動性：冷清、部位偏大、正常、沒有部位', () => {
  const bars = (v) => Array.from({ length: 30 }, () => ({ close: 100, volume: v }));
  assert.equal(liquidity(bars(100), { shares: 1000 }).warnings.length, 1);
  assert.equal(liquidity(bars(1000), { shares: 30000 }).warnings.length, 1);
  const ok = liquidity(bars(1000), { shares: 1000 });
  assert.equal(ok.avgValue, 1e8); assert.equal(ok.share, 0.001); assert.equal(ok.warnings.length, 0);
  assert.equal(liquidity(bars(1000)).share, null);
  assert.equal(liquidity([]), null);
});

await test('自選股：外部 3.3 的分片清單讀回來並改回單一欄位', async () => {
  const s = chrome.storage.sync;
  await s.remove('watchlist');
  await s.set({ watchlistV2Meta: { v: 2, version: 'x', chunks: 2, count: 3 }, 'watchlistV2:x:0': ['2330', '6127'], 'watchlistV2:x:1': ['2348'] });
  assert.deepEqual(await getWatchlist(), ['2330', '6127', '2348']);
  const raw = await s.get(['watchlist', 'watchlistV2Meta', 'watchlistV2:x:0']);
  assert.deepEqual(raw, { watchlist: ['2330', '6127', '2348'] });
  await setWatchlist(['2330']);
  assert.deepEqual(await getWatchlist(), ['2330']);
});
await test('自選股：分片沒同步齊全時不刪任何東西', async () => {
  const s = chrome.storage.sync;
  await s.remove('watchlist');
  await s.set({ watchlistV2Meta: { v: 2, version: 'y', chunks: 2, count: 3 }, 'watchlistV2:y:0': ['2330', '6127'] });
  assert.deepEqual(await getWatchlist(), ['2330', '6127']);
  assert.ok((await s.get('watchlistV2Meta')).watchlistV2Meta);
  await s.remove(['watchlistV2Meta', 'watchlistV2:y:0']);
});

await test('只抓到上市時不存成完整的一天；上櫃恢復後補齊', async () => {
  const realFetch = globalThis.fetch, realST = globalThis.setTimeout, realNow = Date.now;
  let otcUp = false;
  const fixed = Date.UTC(2026, 11, 15, 10); // 台灣 12/15 18:00
  const t0 = realNow(); let skew = 0;
  Date.now = () => fixed + (realNow() - t0) + skew;
  globalThis.setTimeout = (fn, ms, ...a) => { if (ms < 10000) { skew += ms; return realST(fn, 0, ...a); } return realST(fn, ms, ...a); };
  const rows = (from, n, f) => Array.from({ length: n }, (_, i) => f(String(from + i)));
  globalThis.fetch = async (url) => {
    const u = new URL(url); const raw = u.searchParams.get('date') || '';
    const ymd = raw.replaceAll('/', ''); let j = {};
    if (url.includes('MI_INDEX')) j = { stat: 'OK', date: ymd, tables: [{ fields: ['證券代號', '收盤價'], data: rows(1000, 1000, (id) => [id, '', '5,000', '', '', '10', '10', '10', '10', '+', '0.1']) }] };
    else if (url.includes('afterTrading/otc')) j = otcUp ? { tables: [{ date: `${ymd.slice(0, 4) - 1911}/${ymd.slice(4, 6)}/${ymd.slice(6)}`, data: rows(3000, 800, (id) => [id, '', '10', '0.1', '10', '10', '10', '5,000']) }] } : { tables: [] };
    return { ok: true, json: async () => j };
  };
  try {
    const { ensureMarket, readMarket } = await import('../lib/market.js');
    const a = await ensureMarket();
    assert.equal(a.dates.length, 0); assert.ok(a.incomplete);
    assert.equal((await readMarket()).dates.length, 0);
    otcUp = true;
    const b = await ensureMarket();
    assert.equal(b.dates.at(-1), '2026-12-15');
    assert.equal(Object.keys(b.prices.at(-1)).length, 1800);
    // 舊版存壞的一天：這次拿掉記號，再下次補回完整
    await chrome.storage.local.set({ 'mkt:p:2026-12-14': day(1000), 'mkt:d:2026-12-15': { full: true }, 'mkt:p:2020-01-02': day(5) });
    await ensureMarket();
    const left = await chrome.storage.local.get(null);
    assert.ok(left['mkt:d:2026-12-15'], '最新一天的明細不能被清掉，不然每次打開都要重抓四個檔'); assert.ok(!left['mkt:p:2020-01-02'], '太舊的行情要清掉');
    assert.ok(!(await readMarket()).dates.includes('2026-12-14'));
    const c = await ensureMarket();
    assert.equal(Object.keys(c.prices[c.dates.indexOf('2026-12-14')]).length, 1800);
  } finally { globalThis.fetch = realFetch; globalThis.setTimeout = realST; Date.now = realNow; }
});

await test('流動性接上真正的日 K：台積電日均成交應該是上百億元', async () => {
  const { parseChart } = await import('../lib/yahoo.js');
  const { analyze } = await import('../lib/indicators.js');
  const raw = JSON.parse(fs.readFileSync(new URL('./fixtures/yahoo_2330.json', import.meta.url), 'utf8'));
  const a = analyze({ price: parseChart(raw, Date.UTC(2026, 10, 18, 12)).rows });
  const q = liquidity(a.daily, { shares: 1000 });
  assert.ok(q.avgValue > 1e10 && q.avgValue < 1e12, String(q.avgValue));
  assert.equal(q.warnings.length, 0);
});

console.log(`\n${passed} 通過，${failed} 失敗`);
process.exit(failed ? 1 : 0);
