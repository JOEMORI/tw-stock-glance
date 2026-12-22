// 產生 version.json：版本號與更新紀錄的前幾點。node scripts/version-info.mjs <輸出檔>
import fs from 'node:fs';
const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const version = JSON.parse(read('manifest.json')).version;
const sec = read('CHANGELOG.md').split(/^## /m).find((s) => s.startsWith(version + '（')) || '';
const date = (sec.match(/（(\d{4}-\d{2}-\d{2})）/) || [])[1] || '';
const notes = [...sec.matchAll(/^- (.+)$/gm)].map((m) => m[1].split(/[。：]/)[0]).slice(0, 5);
fs.writeFileSync(process.argv[2], JSON.stringify({ version, date, notes }));
console.log(version, date, notes);
