// 每晚整理期貨、匯率、貨幣、外銷訂單、出口、美債、海外客戶季報、董監持股。
// 每個來源各自獨立：抓不到就沿用上一次的，並保留原本的資料日，畫面上看得出是舊的。
// 用法：node scripts/world-data.mjs <輸出資料夾> <快取 world.json>
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib'; import * as W from '../lib/world-parse.js'; import { CLIENTS } from '../lib/client-map.js';
const sleep = (t) => new Promise((r) => setTimeout(r, t));
const get = async (u, o = {}) => { const r = await fetch(u, { ...o, headers: { 'User-Agent': 'Mozilla/5.0 (tw-stock-glance personal research)', ...(o.headers || {}) }, signal: AbortSignal.timeout(/tpex/.test(u) ? 100e3 : 40e3) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r; };
const J = (u, o) => get(u, o).then((r) => r.json()), T = (u, o) => get(u, o).then((r) => r.text());
const FX = 'https://openapi.taifex.com.tw/v1/', CBC = 'https://cpx.cbc.gov.tw/API/DataAPI/Get?FileName=', EA = 'https://service.moea.gov.tw/EE520/opendata/';
const mergeDay = (old = [], add = [], n = 260) => { const m = new Map(old.map((x) => [x[0], x])); for (const x of add) if (x) m.set(x[0], x); return [...m.values()].sort((a, b) => a[0].localeCompare(b[0])).slice(-n); };
const MOF = 'https://web02.mof.gov.tw/njswww/webMain.aspx?sys=220&ym=11000&kind=21&type=4&funid=i8121&cycle=41&outmode=12&compmode=00&outkind=1&fld0=1&codlst0=11111111111111111111111111111111111111111111111111';

// 國發會的開放資料（data.gov.tw 資料集 6099）是一個壓縮檔
const NDC = 'https://ws.ndc.gov.tw/Download.ashx?icon=.zip&n=5pmv5rCj5oyH5qiZ5Y%2BK54eI6JmfLnppcA%3D%3D&u=LzAwMS9hZG1pbmlzdHJhdG9yLzEwL3JlbGZpbGUvNTc4MS82MzkyL2VhMjM1YmQ5LWQwNTItNGE2OS1hYmZjLWQ1Yzc4NWQzZDBlMi56aXA%3D';
// 壓縮檔裡名稱符合 re 的第一個檔案，轉成文字
export function unzipText(buf, re) {
  let e = buf.length - 22; while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--; if (e < 0) throw new Error('壓縮檔不完整');
  for (let i = 0, p = buf.readUInt32LE(e + 16); i < buf.readUInt16LE(e + 10); i++) {
    const way = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), at = buf.readUInt32LE(p + 42), name = buf.toString('utf8', p + 46, p + 46 + nl);
    if (re.test(name)) { const s = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28), raw = buf.subarray(s, s + size); return (way === 8 ? zlib.inflateRawSync(raw) : raw).toString('utf8'); }
    p += 46 + nl + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  throw new Error('壓縮檔裡沒有要的檔案');
}
const TIP = 'https://taiwanindex.com.tw/news/', TIP0 = 466; // 公告是連號，從 2026 年 12 月那幾則開始往後看

// 每個來源：[代號, 名稱, 出處網址, 抓取]。回傳 { d 資料日, v 內容 }
export const SOURCES = [
  ['fut', '臺股期貨未平倉', 'https://www.taifex.com.tw/cht/3/futContractsDate', async (old) => { const r = W.parseFutures(await J(FX + 'MarketDataOfMajorInstitutionalTradersDetailsOfFuturesContractsBytheDate')); if (!r || r[1] == null) throw new Error('格式變了'); const v = mergeDay(old, [r]); return { d: v.at(-1)[0], v }; }],
  ['pcr', '選擇權賣買權比', 'https://www.taifex.com.tw/cht/3/pcRatio', async (old) => { const l = W.parsePcr(await J(FX + 'PutCallRatio')); if (!l.length) throw new Error('格式變了'); const v = mergeDay(old, l); return { d: v.at(-1)[0], v }; }],
  ['fx', '新台幣兌美元', 'https://www.cbc.gov.tw/tw/lp-645-1.html', async (old) => { const l = (await J(CBC + 'BP01D01')).data.dataSets.slice(-300).map((r) => [String(r[0]).replace(/^(\d{4})\D?(\d\d)\D?(\d\d)$/, '$1-$2-$3'), parseFloat(r[1])]).filter((x) => /^\d{4}-\d\d-\d\d$/.test(x[0]) && x[1] > 20 && x[1] < 50); if (l.length < 20) throw new Error('格式變了');
    // 央行每月整理一次，最近幾週用 Yahoo 的收盤補，央行公布後會蓋過去
    const y = await J('https://query1.finance.yahoo.com/v8/finance/chart/TWD=X?range=3mo&interval=1d').then((j) => { const r = j.chart.result[0], c = r.indicators.quote[0].close; return r.timestamp.map((t, i) => [new Date(t * 1e3 + 8 * 3600e3).toISOString().slice(0, 10), Math.round(c[i] * 1e3) / 1e3]).filter((x) => x[1] > 20 && x[1] < 50 && x[0] > l.at(-1)[0]); }).catch(() => []);
    const v = mergeDay(old, [...y, ...l]); return { d: v.at(-1)[0], v }; }],
  ['m', '貨幣供給年增率', 'https://www.cbc.gov.tw/tw/np-1166-1.html', async () => {
    const j = await J(CBC + 'EF15M01'), names = (j.data.structure?.Table1 || []).map((x) => x.data), at = (re) => names.findIndex((x) => re.test(x)) * 2 + 2, a = at(/Ｍ１Ｂ|M1B/), b = at(/Ｍ２|M2/);
    const v = j.data.dataSets.slice(-25).map((r) => [String(r[0]).replace('M', '-'), parseFloat(r[a]), parseFloat(r[b])]).filter((x) => Number.isFinite(x[1]) && Number.isFinite(x[2])); if (a < 2 || b < 2 || v.length < 12) throw new Error('格式變了'); return { d: v.at(-1)[0], v }; }],
  ['us', '美國公債殖利率', 'https://home.treasury.gov/resource-center/data-chart-center/interest-rates/TextView?type=daily_treasury_yield_curve', async (old) => { const y = new Date().getUTCFullYear(), u = (n) => `https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/${n}/all?type=daily_treasury_yield_curve&field_tdr_date_value=${n}&page&_format=csv`; let l = W.parseTreasury(await T(u(y))); if (l.length < 20 && !(old?.length > 200)) l = [...W.parseTreasury(await T(u(y - 1))), ...l]; if (!l.length) throw new Error('格式變了'); const v = mergeDay(old, l); return { d: v.at(-1)[0], v }; }],
  ['ord', '外銷訂單', 'https://www.moea.gov.tw/Mns/dos/content/Content.aspx?menu_id=6713', async () => { const v = {}; for (const [k, f] of [['all', 'b.csv'], ['ict', encodeURIComponent('經濟部統計處_外銷訂單_資訊通訊產品.csv')], ['ele', encodeURIComponent('經濟部統計處_外銷訂單_電子產品.csv')]]) { v[k] = W.parseOrders(await T(EA + f)); await sleep(800); } if (v.all.length < 13) throw new Error('格式變了'); return { d: v.all.at(-1)[0], v }; }],
  ['exp', '出口', 'https://www.mof.gov.tw/singlehtml/384fb3077bb349ea973e7fc6f13b6974?cntId=trade', async () => { const v = W.parseExports(await T(MOF), { all: /總計$/, ele: /電子零組件$/, ict: /資通與視聽產品$/, mach: /\(2\)機械$/, elec: /電機產品$/, metal: /15\.基本金屬及其製品$/, plas: /7\.塑膠、橡膠及其製品$/, text: /11\.紡織品$/, opt: /光學及精密儀器$/, trans: /17\.運輸工具$/ }); if (!(v.all?.length > 12)) throw new Error('格式變了'); return { d: v.all.at(-1)[0], v }; }],
  ['ndc', '景氣對策信號', 'https://data.gov.tw/dataset/6099', async () => { const v = W.parseLight(unzipText(Buffer.from(await (await get(NDC)).arrayBuffer()), /(^|\/)景氣指標與燈號\.csv$/)); if (v.length < 24) throw new Error('格式變了'); return { d: v.at(-1)[0], v }; }],
  ['ip', '工業生產指數', 'https://data.gov.tw/dataset/6607', async () => { const v = W.parseIp(await T(EA + 'd.csv')); if (!(v.all?.length >= 13) || !v.mfg) throw new Error('格式變了'); return { d: v.all.at(-1)[0], v }; }],
  ['idx', '指數定期審核', 'https://taiwanindex.com.tw/news', async (old) => { // 一天最多往後看 12 則，每則隔 2 秒；還沒有的編號會被轉走，就停
    const list = old?.list || []; let n = old?.n || TIP0 - 1, seen = 0;
    for (let i = 0; i < 12; i++) { const r = await fetch(TIP + (n + 1), { redirect: 'manual', headers: { 'User-Agent': 'tw-stock-glance (+https://github.com/JOEMORI/tw-stock-glance)' }, signal: AbortSignal.timeout(30e3) }); if (r.status !== 200) { if (r.status >= 400 && r.status !== 404) throw new Error(`HTTP ${r.status}`); break; } n++; seen++; for (const x of W.parseReview(await r.text(), TIP + n)) if (!list.some((y) => y.name === x.name && y.eff === x.eff)) list.push(x); await sleep(2000); }
    if (!list.length) throw new Error('沒有可以讀的公告'); list.sort((a, b) => a.eff.localeCompare(b.eff)); return { d: list.map((x) => x.ann).sort().at(-1), v: { n, list: list.slice(-120) } }; }],
  ['co', '海外客戶季報', 'https://www.sec.gov/edgar/search/', async (old) => {
    const v = {}, sec = process.env.SEC_CONTACT; let ok = 0;
    for (const c of CLIENTS) {
      const o = old?.[c.k] || {};
      try {
        const t = Math.floor(Date.now() / 1e3), p = W.parseSeries(await J(`https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/${c.k}?type=quarterlyTotalRevenue,quarterlyOperatingRevenue,quarterlyCapitalExpenditure,quarterlyInventory,quarterlyGrossProfit&period1=${t - 3 * 365 * 86400}&period2=${t}`));
        if (!p.rev.length) throw new Error('沒有營收');
        v[c.k] = Object.fromEntries(['rev', 'capex', 'inv', 'gp'].map((k) => [k, W.mergeQ(o[k], p[k])])); ok++;
        // 新一季的數字是哪一天第一次看到的，插件用來提醒「這家客戶剛公布財報」
        const was = o.rev?.at(-1)?.[0], is = v[c.k].rev.at(-1)[0]; v[c.k].since = was && is > was ? new Date().toISOString().slice(0, 10) : o.since || null;
        // 美國證管會要求程式先表明身分（名稱＋聯絡信箱）。有在儲存庫設定 SEC_CONTACT 才去要官方原始數字，沒設定就不問
        if (sec) try { const f = async (tag) => W.quarters((await J(`https://data.sec.gov/api/xbrl/companyconcept/CIK${String(c.cik).padStart(10, '0')}/us-gaap/${tag}.json`, { headers: { 'User-Agent': sec, 'Accept-Encoding': 'gzip, deflate' } })).units?.USD); const r = await f(c.k === 'NVDA' ? 'Revenues' : 'RevenueFromContractWithCustomerExcludingAssessedTax'); if (r.length) { v[c.k].rev = r.map((x) => x.slice(0, 3)); v[c.k].sec = r.at(-1)[3]; } } catch (e) { /* 官方沒回應就用 Yahoo 的 */ }
      } catch (e) { if (o.rev) v[c.k] = o; }
      await sleep(1200);
    }
    if (!ok) throw new Error('全部沒回應'); return { d: Object.values(v).map((x) => x.rev.at(-1)[0]).sort().at(-1), v }; }],
];
// 公司網站（公司基本資料裡登記的）
async function webs() {
  const [a, b] = [await J('https://openapi.twse.com.tw/v1/opendata/t187ap03_L'), await J('https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O')], out = {};
  for (const x of [...a, ...b]) { const id = String(x['公司代號'] || x.SecuritiesCompanyCode || '').trim(); let u = String(x['網址'] || x.WebAddress || '').trim(); if (!id || !u) continue; if (!/^https?:\/\//i.test(u)) u = `https://${u}`; try { const p = new URL(u); if (/\./.test(p.hostname)) out[id] = p.href; } catch (e) { /* 登記的網址寫錯 */ } }
  if (Object.keys(out).length < 1000) throw new Error('家數不足'); return out;
}
export async function run(out, cacheFile, { log = console.log, sources = SOURCES, now = () => new Date().toISOString(), restore = true } = {}) {
  let c = {}; try { c = JSON.parse(fs.readFileSync(cacheFile, 'utf8')); } catch (e) { if (restore) try { c = await J('https://joemori.github.io/tw-stock-glance/data/world.json'); log('已從網站接回總經歷史'); } catch (e2) { /* 第一次 */ } }
  for (const [k, name, url, fn] of sources) {
    const o = c[k] || {}; let err; for (let i = 0; i < 2; i++) { try { const r = await fn(o.v); c[k] = { ...r, name, url, at: now() }; err = null; break; } catch (e) { err = e; await sleep(3000); } }
    if (err) { log(`${name} 沒抓到：${err.message}${o.v ? `，沿用 ${o.d}` : ''}`); if (o.v) c[k] = { ...o, bad: now().slice(0, 10) }; } else log(`${name} ${c[k].d}`);
  }
  fs.mkdirSync(out, { recursive: true }); fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
  fs.writeFileSync(cacheFile, JSON.stringify(c)); fs.writeFileSync(path.join(out, 'world.json'), JSON.stringify(c));
  try { // 董監持股一個月一次
    const f = path.join(out, 'insiders.json'), side = cacheFile.replace(/[^/]+$/, 'insiders.json'); let old = null; try { old = JSON.parse(fs.readFileSync(side, 'utf8')); } catch (e) { /* 第一次 */ }
    const [a, b] = [await J('https://openapi.twse.com.tw/v1/opendata/t187ap11_L'), await J('https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap11_O')], r = W.parseDirectors([...a, ...b]);
    if (!r.ym || Object.keys(r.d).length < 1500) throw new Error('家數不足');
    const prev = old && old.ym !== r.ym ? { ym: old.ym, d: Object.fromEntries(Object.entries(old.d).map(([id, x]) => [id, x.slice(0, 2)])) } : old?.prev || null;
    const web = await webs().catch(() => old?.web || {});
    const o = { ym: r.ym, at: now(), d: r.d, prev, web }; fs.writeFileSync(side, JSON.stringify(o)); fs.writeFileSync(f, JSON.stringify(o)); log(`董監持股 ${r.ym}`);
  } catch (e) { log(`董監持股沒抓到：${e.message}`); try { fs.copyFileSync(cacheFile.replace(/[^/]+$/, 'insiders.json'), path.join(out, 'insiders.json')); } catch (e2) { /* 從來沒有過 */ } }
  return c;
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) await run(process.argv[2] || 'data', process.argv[3] || '.cache/world.json');
