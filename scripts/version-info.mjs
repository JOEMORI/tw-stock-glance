// 產生 version.json：版本號、更新紀錄的前幾點、壓縮檔的 sha256（插件按「現在更新」時核對）。node scripts/version-info.mjs <輸出檔> <壓縮檔>
import fs from 'node:fs';
import { createHash } from 'node:crypto';
const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const version = JSON.parse(read('manifest.json')).version;
const sec = read('CHANGELOG.md').split(/^## /m).find((s) => s.startsWith(version + '（')) || '';
const date = (sec.match(/（(\d{4}-\d{2}-\d{2})）/) || [])[1] || '';
const notes = [...sec.matchAll(/^- (.+)$/gm)].map((m) => m[1].split(/[。：]/)[0]).slice(0, 5);
const sha256 = process.argv[3] ? createHash('sha256').update(fs.readFileSync(process.argv[3])).digest('hex') : undefined;
fs.writeFileSync(process.argv[2], JSON.stringify({ version, date, notes, sha256 }));
console.log(version, date, notes, sha256);
