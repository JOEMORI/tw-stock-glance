import { fetchWithTimeout, retrySoon } from './net.js';
// 交易所開放資料（openapi）：股票清單與產業、每月營收、停券預告。全市場一次一個檔，不分股票計次。
import { twseJSON, tstToday } from './market.js';
import { readPrefix, bumpExVer } from './backfill.js';

// 證交所、櫃買共用的產業代碼
export const INDUSTRY = {
  '01': '水泥工業', '02': '食品工業', '03': '塑膠工業', '04': '紡織纖維', '05': '電機機械', '06': '電器電纜', '08': '玻璃陶瓷',
  '09': '造紙工業', '10': '鋼鐵工業', '11': '橡膠工業', '12': '汽車工業', '14': '建材營造業', '15': '航運業', '16': '觀光餐旅',
  '17': '金融保險業', '18': '貿易百貨業', '19': '綜合', '20': '其他', '21': '化學工業', '22': '生技醫療業', '23': '油電燃氣業',
  '24': '半導體業', '25': '電腦及週邊設備業', '26': '光電業', '27': '通信網路業', '28': '電子零組件業', '29': '電子通路業',
  '30': '資訊服務業', '31': '其他電子業', '32': '文化創意業', '33': '農業科技業', '34': '電子商務', '35': '綠能環保',
  '36': '數位雲端', '37': '運動休閒', '38': '居家生活', '80': '管理股票', '91': '存託憑證',
};
const rocYmToIso = (s) => { const t = String(s).trim(); return `${Number(t.slice(0, -2)) + 1911}-${t.slice(-2)}`; };
const rocDateIso = (s) => { const t = String(s).trim(); return `${Number(t.slice(0, -4)) + 1911}-${t.slice(-4, -2)}-${t.slice(-2)}`; };
const num = (s) => { const t = String(s ?? '').replace(/,/g, '').trim(); if (t === '' || t === '-') return null; const x = Number(t); return Number.isFinite(x) ? x : null; };

async function getJSON(url) {
  const r = await fetchWithTimeout(url, { cache: 'no-store' }, 15_000);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

// ---------- 股票清單 ----------
// 公司基本資料（產業）＋每日行情（含 ETF 名稱）。回傳 { id: { name, industries, type, date } }
export function buildInfo({ twCo = [], otcCo = [], twAll = [], otcAll = [] }) {
  const map = {};
  const put = (id, name, type, ind) => {
    id = String(id || '').trim();
    if (!/^\d{4,6}[A-Z]?$/.test(id)) return;
    const e = map[id] || (map[id] = { name: String(name || id).trim(), industries: [], type, date: '' });
    if (name) e.name = String(name).trim();
    e.type = type;
    if (ind && !e.industries.includes(ind)) e.industries.push(ind);
  };
  for (const [id, name] of twAll) put(id, name, 'twse', /^00/.test(id) ? 'ETF' : null);
  for (const [id, name] of otcAll) put(id, name, 'tpex', /^00/.test(id) ? 'ETF' : null);
  for (const r of twCo) put(r['公司代號'], r['公司簡稱'], 'twse', INDUSTRY[String(r['產業別']).padStart(2, '0')] || '其他');
  for (const r of otcCo) put(r.SecuritiesCompanyCode, r.CompanyAbbreviation, 'tpex', INDUSTRY[String(r.SecuritiesIndustryCode).padStart(2, '0')] || '其他');
  return map;
}

// 櫃買每日行情要指定日期：從今天往回找最近有資料的一天
async function otcNames() {
  const d = new Date(Date.now() + 8 * 3600e3);
  for (let k = 0; k < 7; k++, d.setUTCDate(d.getUTCDate() - 1)) {
    if ([0, 6].includes(d.getUTCDay())) continue;
    const iso = d.toISOString().slice(0, 10);
    try {
      const j = await twseJSON(`https://www.tpex.org.tw/www/zh-tw/afterTrading/otc?date=${encodeURIComponent(iso.replaceAll('-', '/'))}&type=EW&response=json`);
      const rows = j.tables?.[0]?.data || [];
      if (rows.length > 300) return rows.map((r) => [r[0], r[1]]);
    } catch (e) { /* 換前一天 */ }
  }
  return [];
}

export async function fetchStockInfo() {
  const [twCo, otcCo, twAllRaw] = await Promise.all([
    getJSON('https://openapi.twse.com.tw/v1/opendata/t187ap03_L'),
    getJSON('https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O'),
    getJSON('https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL').catch(() => []),
  ]);
  const otcAll = await otcNames();
  const map = buildInfo({ twCo, otcCo, twAll: twAllRaw.map((r) => [r.Code, r.Name]), otcAll });
  if (Object.keys(map).length < 1000) throw new Error('股票清單不完整');
  return map;
}

// ---------- 每月營收 ----------
// 交易所只公布最新一個月（附上月與去年同月），每天最多檢查一次，有新月份才存。
// 回傳 { ym: 'YYYY-MM', map: { id: [當月, 上月, 去年同月, 今年累計, 去年同期累計]（元） } }
// 一個檔裡偶爾會混進別的月份，照每一列自己的年月分開；回傳 [{ ym, map }]，新的在後
const byKey = (o) => Object.keys(o).sort().map((k) => [k, o[k]]);
export function parseRevenue(rows) {
  const by = {};
  for (const r of rows || []) {
    const id = String(r['公司代號'] || '').trim();
    if (!id) continue;
    const ym = rocYmToIso(r['資料年月']);
    if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(ym)) continue;
    const map = (by[ym] ||= {});
    const k = (f) => { const x = num(r[f]); return x == null ? null : x * 1000; };
    map[id] = [k('營業收入-當月營收'), k('營業收入-上月營收'), k('營業收入-去年當月營收'), k('累計營業收入-當月累計營收'), k('累計營業收入-去年累計營收')];
  }
  return byKey(by).map(([ym, map]) => ({ ym, map }));
}

export async function ensureRevenue({ force = false } = {}) {
  const { revAt = 0 } = await chrome.storage.local.get('revAt');
  if (!force && Date.now() - revAt < 12 * 3600e3) return;
  try {
    const [l, o] = await Promise.all([
      getJSON('https://openapi.twse.com.tw/v1/opendata/t187ap05_L'),
      getJSON('https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap05_O'),
    ]);
    const got = [parseRevenue(l), parseRevenue(o)];
    if (got.some((x) => !x.length)) throw new Error('營收檔是空的'); // 下次再試，不記成檢查過
    for (const p of got.flat()) {
      const key = 'rev:' + p.ym;
      const { [key]: cur = {} } = await chrome.storage.local.get(key);
      await chrome.storage.local.set({ [key]: { ...cur, ...p.map } });
    }
    await chrome.storage.local.set({ revAt: Date.now() });
    await bumpExVer();
  } catch (e) { /* 下次再試 */ }
}

// 本機累積的月營收 → [{ y, m, revenue }]（含交易所附的上月與去年同月）
export async function revenueOf(id) {
  const got = await readPrefix('rev:');
  const ks = Object.keys(got);
  const out = new Map();
  const put = (ym, v) => { if (v > 0 && !out.has(ym)) out.set(ym, v); };
  for (const k of ks.sort().reverse()) {
    const r = got[k]?.[id];
    if (!r) continue;
    const ym = k.slice(4);
    out.set(ym, r[0] || out.get(ym));
    const [y, m] = ym.split('-').map(Number);
    put(m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`, r[1]);
    put(`${y - 1}-${String(m).padStart(2, '0')}`, r[2]);
  }
  return [...out.entries()].filter(([, v]) => v > 0).map(([ym, v]) => ({ y: Number(ym.slice(0, 4)), m: Number(ym.slice(5)), revenue: v })).sort((a, b) => a.y * 100 + a.m - (b.y * 100 + b.m));
}

// 最新一個月的今年累計營收與去年同期（交易所直接公布的數字）
export async function revenueYtd(id) {
  const got = await readPrefix('rev:');
  for (const k of Object.keys(got).sort().reverse()) {
    const r = got[k]?.[id];
    if (r && r[3] > 0) return { ym: k.slice(4), cum: r[3], lyCum: r[4] || null };
  }
  return null;
}

// ---------- 停券預告（證交所） ----------
export function parseSuspension(rows) {
  return (rows || []).map((r) => ({ id: String(r.Code).trim(), date: rocDateIso(r.StartDate), end: rocDateIso(r.EndDate), reason: String(r.Reason || '').trim() }));
}
export async function loadSuspensions() {
  const { susp } = await chrome.storage.local.get('susp');
  if (susp && susp.day === tstToday()) return susp.rows;
  try {
    const j = await getJSON('https://openapi.twse.com.tw/v1/exchangeReport/BFI84U');
    if (!Array.isArray(j)) throw new Error('回應不是資料清單');
    const rows = parseSuspension(j);
    await chrome.storage.local.set({ susp: { day: tstToday(), rows } });
    return rows;
  } catch (e) {
    return susp?.rows || [];
  }
}

// ---------- 季財報（綜合損益表，交易所只公布最新一季的「今年累計」） ----------
// 一般、銀行、金控、保險、證券、其他各一份；每週檢查一次，有新的季度就存 fq:<年>Q<季>。
const FIN_KINDS = ['ci', 'basi', 'fh', 'ins', 'bd', 'mim'];
export function parseFinancials(rows) {
  const by = {};
  for (const r of rows || []) {
    const id = String(r['公司代號'] || r.SecuritiesCompanyCode || '').trim();
    const y = Number(r['年度'] || r.Year), s = Number(r['季別'] || r.Season);
    if (!id || !y || !s) continue;
    const out = (by[`${y + 1911}Q${s}`] ||= {}); // 有的公司會比別人晚一季，不能全部記成同一季
    const n = (f) => { const x = num(r[f]); return x == null ? null : x * 1000; };
    out[id] = [n('營業收入'), n('營業毛利（毛損）淨額') ?? n('營業毛利（毛損）'), n('營業利益（損失）'), num(r['基本每股盈餘（元）'])];
  }
  return byKey(by).map(([key, map]) => ({ key, map }));
}
export async function ensureFinancials({ force = false } = {}) {
  const { finAt = 0 } = await chrome.storage.local.get('finAt');
  if (!force && Date.now() - finAt < 3 * 86400e3) return;
  const urls = [
    ...FIN_KINDS.map((k) => `https://openapi.twse.com.tw/v1/opendata/t187ap06_L_${k}`),
    ...FIN_KINDS.map((k) => `https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap06_O_${k}`),
  ];
  let ok = 0;
  for (const u of urls) {
    try {
      const j = await getJSON(u);
      if (!Array.isArray(j)) throw new Error('回應不是資料清單');
      for (const p of parseFinancials(j)) {
        const key = 'fq:' + p.key;
        const { [key]: cur = {} } = await chrome.storage.local.get(key);
        await chrome.storage.local.set({ [key]: { ...cur, ...p.map } });
      }
      ok++;
    } catch (e) { /* 這一份下次再試 */ }
  }
  // 全部抓到才等三天；有的沒抓到，三小時後再試，免得少了的那幾份（例如一般公司）要等三天
  if (ok >= 2) await chrome.storage.local.set({ finAt: retrySoon(ok < urls.length, 3 * 86400e3, Date.now(), 3 * 3600e3) });
  if (ok) await bumpExVer();
}
// 單一股票：每季的累計數字換算成單季，輸出 indicators.quarterly() 吃的格式；另附最新一季的今年累計
export async function financialsOf(id) {
  const got = await readPrefix('fq:');
  const ks = Object.keys(got).sort();
  const cum = ks.map((k) => ({ y: Number(k.slice(3, 7)), s: Number(k.slice(8)), v: got[k]?.[id] })).filter((x) => x.v);
  const rows = [];
  const qEnd = (y, s) => `${y}-${['03-31', '06-30', '09-30', '12-31'][s - 1]}`;
  for (const c of cum) {
    const prev = c.s === 1 ? null : cum.find((x) => x.y === c.y && x.s === c.s - 1);
    if (c.s !== 1 && !prev) continue; // 少了前一季的累計，算不出單季
    const d = (i) => (c.v[i] == null || (prev && prev.v[i] == null) ? null : c.v[i] - (prev ? prev.v[i] : 0)); // 前一季缺這個數字就算不出單季，不能當成 0
    const date = qEnd(c.y, c.s);
    for (const [i, type] of [[0, 'Revenue'], [1, 'GrossProfit'], [2, 'OperatingIncome'], [3, 'EPS']]) { const v = d(i); if (v != null) rows.push({ date, type, value: i === 3 ? Math.round(v * 100) / 100 : v }); }
  }
  const last = cum.at(-1);
  const ytd = last ? { year: last.y, season: last.s, rev: last.v[0], eps: last.v[3], gm: last.v[0] && last.v[1] != null ? (last.v[1] / last.v[0]) * 100 : null, om: last.v[0] && last.v[2] != null ? (last.v[2] / last.v[0]) * 100 : null } : null;
  return { rows, ytd };
}
