// 全市場歷史行情回填（GitHub Actions 用）：重驗訊號和重做選股台的資料檔需要好幾年的全市場資料，插件本身只存 180 天。
// 每次執行在時間預算內往回補，交易所有限速，所以要分好幾次（每天兩次）慢慢補齊，之後每天只補新的一天。
// 用法：node scripts/history.mjs <歷史檔> <shim 快取檔> [天數=760] [預算分鐘=15]
// 歷史檔格式與插件的全市場行情相同：{ dates: [...], prices: [{ id: [收盤, 張數, 當日報酬] }] }，另存 miss（抓不到的次數，兩次以上視為休市）
import fs from 'node:fs';
import path from 'node:path';
import { installChrome } from './chrome-shim.mjs';

const FILE = process.argv[2] || '.cache/history.json';
const CACHE = process.argv[3] || '.cache/store.json';
const DAYS = Number(process.argv[4] || 760);
const BUDGET = Number(process.argv[5] || 15) * 60e3;
installChrome(CACHE);
const { fetchPrices, tstToday, readMarket } = await import('../lib/market.js');

const t0 = Date.now();
let h = { byDate: {}, miss: {} };
try {
  const raw = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  h = { byDate: Object.fromEntries(raw.dates.map((d, i) => [d, raw.prices[i]])), miss: raw.miss || {} };
} catch (e) { h = { byDate: {}, miss: {} }; }
// 休市判斷：兩次（不同次執行）都抓不到才算休市，避免交易所限速時被誤記
const none = new Set(Object.entries(h.miss).filter(([, n]) => n >= 2).map(([d]) => d));

// 插件那份最近 61 天先併進來，省下重抓
const m = await readMarket().catch(() => null);
for (let i = 0; i < (m?.dates?.length || 0); i++) if (!h.byDate[m.dates[i]] && m.prices[i]) h.byDate[m.dates[i]] = m.prices[i];

// 要補的日子：今天往回 DAYS 個平日，扣掉已有與已知休市日，由新到舊
const want = [];
const d = new Date(tstToday() + 'T00:00:00Z');
while (want.length < DAYS) {
  const w = d.getUTCDay();
  const iso = d.toISOString().slice(0, 10);
  if (w !== 0 && w !== 6) want.push(iso);
  d.setUTCDate(d.getUTCDate() - 1);
}
const todo = want.filter((x) => !h.byDate[x] && !none.has(x));
let got = 0, skipped = 0, failed = 0;
// 交易所每次回應要幾秒，一天一天等太慢：同時處理 3 天。請求之間仍由 market.js 保持 2 秒間隔，不會打太快。
const queue = todo.slice();
async function worker() {
  while (queue.length && Date.now() - t0 < BUDGET) {
    const date = queue.shift();
    try {
      const p = await fetchPrices(date);
      const n = p ? Object.keys(p).length : 0;
      // 上市約 1000 檔、上櫃約 800 檔；只有一半代表其中一個市場沒抓到，下次重抓
      if (n >= 1300) { h.byDate[date] = p; got++; delete h.miss[date]; }
      else if (!n && date < tstToday()) { h.miss[date] = (h.miss[date] || 0) + 1; skipped++; }
      else failed++;
    } catch (e) {
      failed++;
      if (failed > 30) { console.log('  連續失敗太多，交易所可能在限速，下次再補'); queue.length = 0; }
    }
    if ((got + skipped) % 20 === 0) process.stdout.write(`  已補 ${got} 天、休市 ${skipped} 天\r`);
  }
}
await Promise.all([worker(), worker(), worker()]);
const keep = new Set(want);
const dates = Object.keys(h.byDate).filter((x) => keep.has(x)).sort();
fs.mkdirSync(path.dirname(FILE), { recursive: true });
fs.writeFileSync(FILE, JSON.stringify({ dates, prices: dates.map((x) => h.byDate[x]), miss: Object.fromEntries(Object.entries(h.miss).filter(([d]) => keep.has(d))) }));
const left = want.filter((x) => !h.byDate[x] && !none.has(x)).length;
console.log(`歷史行情：共 ${dates.length} 天，這次補 ${got} 天（失敗 ${failed}），還缺 ${left} 天，${((Date.now() - t0) / 60e3).toFixed(1)} 分鐘`);
