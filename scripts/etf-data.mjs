// 每晚整理全市場 ETF：淨值、折溢價、單位數、規模（證交所一個檔），以及台股 ETF 的成分股與每天的增減。
// 用法：node scripts/etf-data.mjs <輸出資料夾> <快取 etf.json>
// 成分股來源：元大、富邦、群益、野村、復華用投信自己的公開頁面（完整清單）；其他投信用 ETF 資訊網（只公開前 50 檔，畫面會寫占多少）。
// 拒絕程式讀取的網站就不抓，也不換方法硬試。每次請求間隔 1.5 秒以上，備援網站 4 秒。
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseAll, kindOf, diffHoldings, checkHoldings, adapters, issuerOf } from '../lib/etf-parse.js';

const UA = 'Mozilla/5.0 (compatible; tw-stock-glance; +https://github.com/JOEMORI/tw-stock-glance)';
const SITE = 'https://joemori.github.io/tw-stock-glance/data/';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export async function get(url, opt = {}, ms = 25000) {
  const r = await fetch(url, { ...opt, headers: { 'user-agent': UA, ...(opt.headers || {}) }, signal: AbortSignal.timeout(ms) });
  if (!r.ok) { const e = new Error(`HTTP ${r.status}`); e.status = r.status; throw e; }
  return r;
}
const post = (body) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

export async function run(OUT, CACHE, { log = console.log, pace = 1500, slow = 4000, max = 90, budget = 7 * 60e3, restore = true } = {}) {
  const st = fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, 'utf8')) : {};
  // 快取不見時（GitHub 會清掉太久沒用的），從已經發布的網站把歷史接回來
  if (!st.hist && restore) try {
    const [h, w] = await Promise.all(['etf-hist.json', 'etf-w.json'].map((f) => get(SITE + f).then((r) => r.json())));
    st.hist = h.hist; st.div = h.div; st.w = Object.fromEntries(Object.entries(w.w).map(([k, { log: l, ...cur }]) => [k, { cur, log: l }])); log('已從網站接回 ETF 歷史');
  } catch (e) { /* 第一次執行 */ }
  st.hist ||= {}; st.w ||= {}; st.fh ||= {}; st.bad ||= {}; st.div ||= {};
  // 1. 全市場。來源沒回應或不完整就用上次的，日期會照實顯示
  let all;
  try {
    all = parseAll(await (await get('https://mis.twse.com.tw/stock/data/all_etf.txt')).json());
    if (all.length < 250) throw new Error(`只有 ${all.length} 檔`);
    st.all = all; st.at = Date.now();
  } catch (e) { if (!st.all) throw e; log(`ETF 清單沒更新（${e.message}），沿用 ${st.all[0]?.date}`); all = st.all; }
  // 除息預告：公告後才查得到，逐日累積
  for (const [u, k, d] of [['https://openapi.twse.com.tw/v1/exchangeReport/TWT48U_ALL', 'Code', 'Date'], ['https://www.tpex.org.tw/openapi/v1/tpex_exright_prepost', 'SecuritiesCompanyCode', 'ExRrightsExDividendDate']]) try {
    for (const r of await (await get(u)).json()) {
      const id = String(r[k] || '').trim(), m = String(r[d]).match(/^(\d{3})(\d\d)(\d\d)$/); if (!/^00/.test(id) || !m) continue;
      const day = `${+m[1] + 1911}-${m[2]}-${m[3]}`, cash = +r.CashDividend || null, l = (st.div[id] ||= []), o = l.find((x) => x[0] === day);
      if (o) { if (cash) o[1] = cash; } else l.push([day, cash]); l.sort((a, b) => b[0].localeCompare(a[0])); st.div[id] = l.slice(0, 30);
    }
  } catch (e) { log(`除息預告沒更新：${e.message}`); }
  const info = await get('https://openapi.twse.com.tw/v1/opendata/t187ap47_L').then((r) => r.json()).then((l) => Object.fromEntries(l.map((x) => [x['基金代號'].trim(), x]))).catch(() => st.info || {});
  st.info = Object.fromEntries(Object.entries(info).map(([k, x]) => [k, { 基金類型: x['基金類型'], 是否包含國外成分股: x['是否包含國外成分股'], '標的指數/追蹤指數名稱': x['標的指數/追蹤指數名稱'], 上市日期: x['上市日期'], 發行單位數: x['發行單位數/轉換數'] || x.發行單位數 }]));
  for (const x of all) { // 有些投信不給證交所單位數，用基金基本資料補
    if (!x.units) x.units = +st.info[x.id]?.發行單位數 || null;
    x.kind = kindOf(x.id, x.name, st.info[x.id]); x.idx = (st.info[x.id]?.['標的指數/追蹤指數名稱'] || '').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&');
    const h = (st.hist[x.id] ||= []), row = [x.date, x.units, x.nav, x.price];
    if (x.date && x.nav > 0) { const i = h.findIndex((r) => r[0] === x.date); if (i >= 0) h[i] = row; else h.push(row); h.sort((a, b) => a[0].localeCompare(b[0])); st.hist[x.id] = h.slice(-260); }
  }
  // 2. 成分股：台股 ETF，由大到小
  const want = all.filter((x) => x.kind === 'tw').map((x) => ({ ...x, aum: (x.units || 0) * (x.nav || 0) })).sort((a, b) => b.aum - a.aum);
  const A = adapters({ get, post, st }), res = { ok: 0, bad: [] };
  const until = Date.now() + budget; let n = 0;
  for (const x of want) {
    if (n >= max || Date.now() > until) break; // 時間到就停，沒輪到的下一次再抓
    const own = A[issuerOf(x.id, all)], old = st.w[x.id]?.cur;
    if (old && old.d >= x.date) { res.ok++; continue; }
    const tries = [own, x.aum >= 3e8 ? A.backup : null].filter(Boolean);
    let got = null, why = '沒有公開來源';
    for (const f of tries) {
      try { got = checkHoldings(await f(x.id, x), old); if (got) break; } catch (e) { why = e.message; }
      await wait(f === A.backup ? slow : pace);
    }
    n++;
    if (!got) { res.bad.push(`${x.id} ${why}`); st.bad[x.id] = { d: x.date, why }; continue; }
    delete st.bad[x.id];
    got.units = got.units || x.units;
    const cur = st.w[x.id] ||= {};
    if (old && old.d < got.d) { const df = diffHoldings(old, got); if (df) cur.log = [{ d: got.d, from: old.d, ...df }, ...(cur.log || [])].slice(0, 40); }
    cur.cur = got; res.ok++;
    await wait(got.s === 'ETF 資訊網' ? slow : pace);
  }
  fs.mkdirSync(path.dirname(CACHE), { recursive: true }); fs.writeFileSync(CACHE, JSON.stringify(st));
  // 3. 輸出
  const at = st.at || Date.now(), dates = all.map((x) => x.date), date = [...new Set(dates)].sort((a, b) => dates.filter((d) => d === b).length - dates.filter((d) => d === a).length)[0]; // 多數 ETF 的日期；少數債券 ETF 在台股休市日也會更新
  const write = (f, o) => fs.writeFileSync(path.join(OUT, f), JSON.stringify(o));
  write('etf.json', { at, date, list: all.map((x) => [x.id, x.name, x.iss, x.kind, x.units, x.nav, x.price, x.prem, x.idx, st.w[x.id] ? st.w[x.id].cur.d : null]) });
  write('etf-hist.json', { at, hist: Object.fromEntries(all.map((x) => [x.id, (st.hist[x.id] || []).slice(-130)])), div: st.div });
  write('etf-w.json', { at, w: Object.fromEntries(Object.entries(st.w).map(([k, v]) => [k, { ...v.cur, log: (v.log || []).slice(0, 20) }])), bad: st.bad });
  log(`ETF ${all.length} 檔（${date}），台股 ETF 成分股 ${res.ok}／${want.length} 檔；沒拿到 ${res.bad.length}：${res.bad.slice(0, 12).join('、')}`);
  return { all, st, res };
}
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) { const [, , OUT, CACHE = '.cache/etf.json'] = process.argv; fs.mkdirSync(OUT, { recursive: true }); await run(OUT, CACHE); }
