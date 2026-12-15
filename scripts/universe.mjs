// 每日模型的股票範圍：近 20 日平均成交值前 N 名的普通股，加上題材成分股。全部是公開資料，不含任何人的自選股或持股。
// 用法：node scripts/universe.mjs <shim 快取檔> <輸出 universe.json> [N=150]
import fs from 'node:fs';
import { installChrome } from './chrome-shim.mjs';

const CACHE = process.argv[2] || '.cache/store.json';
const OUT = process.argv[3] || 'universe.json';
const N = Number(process.argv[4] || 150);
installChrome(CACHE);
const { readMarket } = await import('../lib/market.js');
const { THEMES } = await import('../lib/sectors.js');

const m = await readMarket();
const D = m.dates.length;
const val = {};
for (let t = Math.max(0, D - 20); t < D; t++) {
  for (const [id, p] of Object.entries(m.prices[t] || {})) {
    if (!/^[1-9]\d{3}$/.test(id) || !(p[0] >= 10)) continue;
    val[id] = (val[id] || 0) + p[0] * p[1] * 1000;
  }
}
const top = Object.entries(val).sort((a, b) => b[1] - a[1]).slice(0, N).map(([id]) => id);
const ids = [...new Set([...top, ...THEMES.flatMap((t) => t.ids)])];
fs.writeFileSync(OUT, JSON.stringify({ date: m.dates.at(-1), ids }));
console.log(`模型範圍：${ids.length} 檔（成交值前 ${N} 名加題材成分股）`);
