// 大事結果：node scripts/event-results.mjs [輸出檔]。build-data.mjs 每晚也會呼叫 buildEventResults。
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { macroEvents } from '../lib/macro.js';
import { parseCbc, parseFed, parseCpi, parseNfp } from '../lib/event-results.js';

const get = async (u, o = {}) => {
  const r = await fetch(u, { ...o, headers: { 'User-Agent': 'Mozilla/5.0', ...(o.headers || {}) }, signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`${r.status} ${u}`);
  return r;
};
const bls = async (id) => {
  const j = await (await get('https://api.bls.gov/publicAPI/v1/timeseries/data/' + id)).json();
  const d = j?.Results?.series?.[0]?.data;
  if (j.status !== 'REQUEST_SUCCEEDED' || !d?.length) throw new Error('BLS：' + (j.message?.[0] || j.status));
  return d.filter((x) => /^M(0[1-9]|1[0-2])$/.test(x.period) && Number(x.value)).map((x) => ({ y: +x.year, m: +x.period.slice(1), v: +x.value }));
};
const CBC_LIST = 'https://www.cbc.gov.tw/tw/sp-news-list-1.html';
const roc = (iso) => `${+iso.slice(0, 4) - 1911}年${+iso.slice(5, 7)}月${+iso.slice(8)}日`;
const HOW = {
  async cbc(date) {
    const list = await (await get(CBC_LIST)).text();
    for (const m of list.matchAll(/<a[^>]*href="(cp-[^"]+)"[^>]*title="中央銀行理監事聯席會議決議新聞稿"/g)) {
      const url = new URL(m[1], CBC_LIST).href, html = await (await get(url)).text();
      if (html.replace(/\s/g, '').includes(roc(date) + '發布')) { const r = parseCbc(html); return r && { ...r, url }; }
    }
    return null;
  },
  async fed(date) { const url = `https://www.federalreserve.gov/newsevents/pressreleases/monetary${date.replaceAll('-', '')}a.htm`; const r = parseFed(await (await get(url)).text()); return r && { ...r, url }; },
  async cpi() { const r = parseCpi(await bls('CUUR0000SA0'), await bls('CUUR0000SA0L1E')); return r && { ...r, url: 'https://www.bls.gov/cpi/' }; },
  async nfp() { const r = parseNfp(await bls('CES0000000001'), await bls('LNS14000000')); return r && { ...r, url: 'https://www.bls.gov/news.release/empsit.nr0.htm' }; },
};
export async function buildEventResults({ today = new Date().toISOString().slice(0, 10), old = [], days = 14, log = console.log } = {}) {
  const from = new Date(Date.parse(today) - days * 864e5).toISOString().slice(0, 10);
  const rows = new Map(old.map((r) => [r.date + r.key, r]));
  for (const e of macroEvents(from, today)) {
    if (!HOW[e.key] || rows.has(e.date + e.key)) continue;
    try {
      const r = await HOW[e.key](e.date);
      // 月資料：公布的一定是上個月；還沒更新就先不寫，下次再抓
      const want = new Date(Date.UTC(+e.date.slice(0, 4), +e.date.slice(5, 7) - 2, 1)).toISOString().slice(0, 7);
      if (!r || (r.month && r.month !== want)) { log(`${e.date} ${e.t}：還沒有結果`); continue; }
      rows.set(e.date + e.key, { date: e.date, key: e.key, t: e.t, dir: r.dir, text: r.text, url: r.url });
    } catch (err) { log(`${e.date} ${e.t}：${err.message}`); }
  }
  return { updated: new Date().toISOString(), rows: [...rows.values()].sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 60) };
}
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const f = process.argv[2] || 'data/events.json';
  const old = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')).rows : [];
  const d = await buildEventResults({ old });
  fs.writeFileSync(f, JSON.stringify(d));
  console.log(d.rows);
}
