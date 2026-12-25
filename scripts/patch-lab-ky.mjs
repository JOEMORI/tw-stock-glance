// 一次性修補（5.3）：data/lab.json.gz 的營收欄位原本缺外國公司（-KY）。
// 每日行情要在 GitHub 上才有，這裡不重做快照，只用同一套公式重算「看營收與財報」的四欄：y3、y2、cd（體質分）、w 的前三個警訊。
// 走勢、波動、成交、報酬、本益比這些欄位不動；w 的「創 60 日新低」也沿用原值。
// 用法：node scripts/patch-lab-ky.mjs <store.json> [沒有 KY 的 store.json]   加 --write 才寫檔
//   store.json：rev:<年-月> 與 fq:<年>Q<季>。第二個檔用來驗證：不含 KY 時應該算得出原本的數字
import fs from 'node:fs';
import zlib from 'node:zlib';
import { knownAt, WARN } from '../lib/lab.js';
import { conditionScores } from '../lib/condition.js';
import { isFinancial } from '../lib/quality.js';

const file = new URL('../data/lab.json.gz', import.meta.url), lab = JSON.parse(zlib.gunzipSync(fs.readFileSync(file)));
const info = JSON.parse(fs.readFileSync(new URL('../data/companies.json', import.meta.url))).list;
const isFin = (id) => (info[id] ? isFinancial(info[id][1]) : /^(28|58|60)\d\d$/.test(id)), ky = (id) => /-KY/.test(info[id]?.[0] || '');
const back = (ym, n) => { const k = Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5)) - 1 - n; return `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}`; };
const clampR = (x, hi) => (x == null || !Number.isFinite(x) ? null : Math.max(-999, Math.min(hi, Math.round(x))));
const single = (fq, id, key) => { const v = fq[key]?.[id]; if (!v || v[2] == null) return null; const s = Number(key.slice(8)); if (s === 1) return v[2]; const p = fq[`${key.slice(0, 8)}${s - 1}`]?.[id]; return p && p[2] != null ? v[2] - p[2] : null; };
export function redo(m, store) {
  const pre = (p) => Object.fromEntries(Object.entries(store).filter(([k]) => k.startsWith(p))), { ym, rev, fq } = knownAt(m.d, pre('rev:'), pre('fq:'));
  const cond = conditionScores(rev, fq).scores, q = Object.keys(fq).filter((k) => Object.keys(fq[k]).length >= 1000).sort().at(-1), last = `fq:${Number(q.slice(3, 7)) - 1}Q${q.slice(8)}`;
  const yoy = (k, id) => { const v = rev['rev:' + back(ym, k)]?.[id]; return v && v[0] >= 0 && v[2] > 0 ? (v[0] / v[2] - 1) * 100 : null; };
  const o = { y3: [], y2: [], cd: [], w: [] };
  m.id.forEach((n, i) => {
    const id = String(n), y = [0, 1, 2].map((k) => yoy(k, id)), y2 = y[0] == null || y[1] == null ? null : Math.max(y[0], y[1]), y3 = y2 == null || y[2] == null ? null : Math.min(...y);
    const op = single(fq, id, q), was = single(fq, id, last), cd = cond[id]?.score ?? null;
    o.y3.push(clampR(y3, 999)); o.y2.push(clampR(y2, 999)); o.cd.push(cd);
    o.w.push((m.w[i] & WARN.low) | (!isFin(id) && y2 != null && y2 < 0 ? WARN.rev : 0) | (op != null && was != null && op < 0 && was >= 0 ? WARN.op : 0) | (cd != null && cd <= 20 ? WARN.cond : 0));
  });
  return o;
}
const [A, B] = process.argv.slice(2).filter((x) => x.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(f, 'utf8')));
const from = process.argv.find((x) => x.startsWith('--from='))?.slice(7) || '';
const tally = (store, only) => { const t = { n: 0, y3: 0, y2: 0, cd: 0, cdNear: 0, w: 0 }; for (const m of lab.months) { if (m.d < from) continue; const o = redo(m, store); m.id.forEach((id, i) => { if (!only(String(id))) return; t.n++; t.y3 += o.y3[i] !== m.y3[i]; t.y2 += o.y2[i] !== m.y2[i]; t.cd += o.cd[i] !== m.cd[i]; t.cdNear += Math.abs((o.cd[i] ?? -99) - (m.cd[i] ?? -99)) > 1; t.w += o.w[i] !== m.w[i]; }); } return t; };
if (B) console.log('驗證（不含 KY 重算，和原檔不同的筆數）', JSON.stringify(tally(B, () => true)));
if (A) {
  console.log('加入 KY 後改變的筆數：KY', JSON.stringify(tally(A, ky)), '其他', JSON.stringify(tally(A, (id) => !ky(id))));
  let n = 0, c = 0;
  for (const m of lab.months) { if (m.d < from) continue; const o = redo(m, A); m.id.forEach((id, i) => { if (ky(String(id))) { n++; c += o.y3[i] != null; } }); Object.assign(m, o); }
  console.log(`KY ${n} 筆裡有營收的 ${c} 筆`);
  if (process.argv.includes('--write')) { fs.writeFileSync(file, zlib.gzipSync(JSON.stringify(lab), { level: 9 })); console.log('已寫入'); }
}
