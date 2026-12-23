// 全市場籌碼歷史回填（GitHub Actions 用）：三大法人、融資融券、借券賣出，2019 年起每個交易日一份。
// 插件只存最近幾個月，不夠驗證籌碼訊號到底有沒有用；補齊後用和選股台同一套方法重驗（每月一次、含成本、和全市場平均比）。
// 每次在時間預算內由新往舊補，一個月一個檔；交易所連續不回應就停，下次再補，不重複敲。
// 用法：node scripts/chips-history.mjs <輸出資料夾> <歷史行情檔 history.json> [預算分鐘=20] [最多幾天]
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { installChrome } from './chrome-shim.mjs';

const [, , DIR, HIST, MIN = '20', MAX = '99999'] = process.argv, FROM = '2019-01-02', PARTS = ['I', 'M', 'S'];
installChrome(path.join(DIR, '.shim.json'));
const { twseJSON, tstToday } = await import('../lib/market.js');
const { ARC_URL, parse } = await import('../lib/archive.js');

const t0 = Date.now(), file = (m) => path.join(DIR, m + '.json.gz');
const open = (m) => { try { return JSON.parse(zlib.gunzipSync(fs.readFileSync(file(m)))); } catch (e) { return {}; } };
fs.mkdirSync(DIR, { recursive: true });
const days = JSON.parse(fs.readFileSync(HIST, 'utf8')).dates.filter((d) => d >= FROM && d < tstToday()).sort().reverse();
const slim = { I: (v) => v, M: (v) => v.slice(0, 2), S: (v) => v };
let got = 0, bad = 0, left = 0, cur = null, box = {}, dirty = false;
const flush = () => { if (dirty) fs.writeFileSync(file(cur), zlib.gzipSync(JSON.stringify(box), { level: 9 })); dirty = false; };
const over = () => Date.now() - t0 > Number(MIN) * 60e3 || got >= Number(MAX) || bad >= 5;
for (const d of days) {
  if (d.slice(0, 7) !== cur) { flush(); cur = d.slice(0, 7); box = open(cur); }
  const rec = (box[d] ||= {}), todo = PARTS.flatMap((p) => ['tw', 'otc'].map((m) => m + p)).filter((k) => !rec[k]);
  if (!todo.length) continue;
  if (over()) { left++; continue; }
  // 上市、上櫃是不同主機，各走各的；同一主機的間隔由 market.js 控制
  await Promise.all(['tw', 'otc'].map(async (m) => {
    for (const k of todo.filter((x) => x.startsWith(m))) {
      let v = null;
      try { v = parse[k](await twseJSON(ARC_URL[k](d)), d); bad = 0; } catch (e) { bad++; }
      if (!v || Object.keys(v).length < 200) continue;
      rec[k] = Object.fromEntries(Object.entries(v).map(([id, x]) => [id, slim[k.at(-1)](x)]));
      dirty = true;
    }
  }));
  if (PARTS.every((p) => rec['tw' + p] && rec['otc' + p])) got++; else left++;
}
flush();
fs.rmSync(path.join(DIR, '.shim.json'), { force: true });
console.log(`籌碼歷史：這次補齊 ${got} 天，還缺 ${left}／${days.length} 天，${((Date.now() - t0) / 60e3).toFixed(1)} 分鐘${bad >= 5 ? '；交易所連續不回應，先停' : ''}`);
