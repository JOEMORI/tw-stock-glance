// 全市場每日籌碼存檔：證交所（上市）與櫃買中心（上櫃）每天公布「全部股票一個檔」，
// 一次請求涵蓋所有股票，自選股再多也不會多查。存在本機 arc:<日期>，保留約半年。
//   i 三大法人買賣超 [外資, 投信, 自營商]（張）        約 16:00 公布
//   v 本益比、殖利率、股價淨值比 [PER, 殖利率, PBR]     約 15:00
//   q 外資持股比例 [持股 %, 發行張數]                 約 15:00
//   m 融資融券 [融資餘額, 融券餘額, 融資限額, 資券互抵]（張）約 21:30
//   s 借券賣出餘額（張）                              約 21:30
// 個股的長期歷史（例如兩年營收、三年本益比）交易所不提供，見 api.js 的 FinMind 一次性補齊。
import { localKeys } from './storage.js';
import { twseJSON, tstToday } from './market.js';

export const KEEP_DAYS = 130;
// 第一次安裝往回補幾個交易日：法人、融資補一個月，其他補一週，本益比只要最新一天
export const BACKFILL = { i: 22, m: 22, q: 6, s: 6, v: 1 };
const PARTS = ['i', 'v', 'q', 'm', 's'];
// 台灣時間幾點之後才可能有當天資料
const READY_H = { i: 15.5, v: 14.75, q: 15, m: 21, s: 21 };

const num = (s) => {
  const t = String(s ?? '').replace(/[,%\s]/g, '');
  return t === '' || /^-+$/.test(t) ? NaN : Number(t);
};
const lots = (s) => Math.round((num(s) || 0) / 1000);
const isStock = (id) => /^[1-9]\d{3}$/.test(String(id).trim());
const ymd = (date) => date.replaceAll('-', '');
const roc = (date) => { const [y, m, d] = date.split('-'); return `${Number(y) - 1911}/${m}/${d}`; };
const twOk = (j, date) => j && /^ok$/i.test(j.stat) && j.date === ymd(date);
const tpTable = (j, date) => {
  const t = j?.tables?.[0];
  if (!t || !t.data) return null;
  if (t.date && t.date !== roc(date) && j.date !== ymd(date)) return null;
  return t;
};
const v1 = (s) => { const x = num(s); return Number.isFinite(x) && x > 0 ? x : null; };

// ---------- 解析（純函式，Node 測試用真實回應） ----------
export const parse = {
  twI(j, date) {
    if (!twOk(j, date)) return null;
    const o = {};
    for (const r of j.data || []) if (isStock(r[0])) o[r[0]] = [lots(r[4]) + lots(r[7]), lots(r[10]), lots(r[11])];
    return o;
  },
  otcI(j, date) {
    const t = tpTable(j, date);
    if (!t) return null;
    const o = {};
    for (const r of t.data) if (isStock(r[0])) o[r[0]] = [lots(r[10]), lots(r[13]), lots(r[22])];
    return o;
  },
  twM(j, date) {
    if (!twOk(j, date)) return null;
    const t = (j.tables || []).find((x) => x.fields?.[0] === '代號' && x.fields.includes('資券互抵'));
    if (!t) return null;
    const o = {};
    for (const r of t.data || []) if (isStock(r[0])) o[r[0]] = [num(r[6]) || 0, num(r[12]) || 0, num(r[7]) || null, num(r[14]) || 0];
    return o;
  },
  otcM(j, date) {
    const t = tpTable(j, date);
    if (!t) return null;
    const o = {};
    for (const r of t.data) if (isStock(r[0])) o[r[0]] = [num(r[6]) || 0, num(r[14]) || 0, num(r[9]) || null, num(r[18]) || 0];
    return o;
  },
  twV(j, date) {
    if (!twOk(j, date)) return null;
    const o = {};
    for (const r of j.data || []) if (isStock(r[0])) o[r[0]] = [v1(r[5]), v1(r[3]), v1(r[6])];
    return o;
  },
  otcV(j, date) {
    const t = tpTable(j, date);
    if (!t) return null;
    const o = {};
    for (const r of t.data) if (isStock(r[0])) o[r[0]] = [v1(r[2]), v1(r[5]), v1(r[6])];
    return o;
  },
  twQ(j, date) {
    if (!twOk(j, date)) return null;
    const o = {};
    for (const r of j.data || []) if (isStock(r[0])) o[r[0]] = [num(r[7]), lots(r[3])];
    return o;
  },
  otcQ(j, date) {
    const t = tpTable(j, date);
    if (!t) return null;
    const o = {};
    for (const r of t.data) if (isStock(r[1])) o[String(r[1]).trim()] = [num(r[7]), lots(r[3])];
    return o;
  },
  twS(j, date) {
    if (!twOk(j, date)) return null;
    const o = {};
    for (const r of j.data || []) if (isStock(r[0])) o[r[0]] = lots(r[12]);
    return o;
  },
  otcS(j, date) {
    const t = tpTable(j, date);
    if (!t) return null;
    const o = {};
    for (const r of t.data) if (isStock(r[0])) o[String(r[0]).trim()] = lots(r[12]);
    return o;
  },
};

const URL = {
  twI: (d) => `https://www.twse.com.tw/rwd/zh/fund/T86?date=${ymd(d)}&selectType=ALLBUT0999&response=json`,
  otcI: (d) => `https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade?type=Daily&sect=EW&date=${encodeURIComponent(d.replaceAll('-', '/'))}&response=json`,
  twM: (d) => `https://www.twse.com.tw/rwd/zh/marginTrading/MI_MARGN?date=${ymd(d)}&selectType=ALL&response=json`,
  otcM: (d) => `https://www.tpex.org.tw/www/zh-tw/margin/balance?date=${encodeURIComponent(d.replaceAll('-', '/'))}&response=json`,
  twV: (d) => `https://www.twse.com.tw/rwd/zh/afterTrading/BWIBBU_d?date=${ymd(d)}&selectType=ALL&response=json`,
  otcV: (d) => `https://www.tpex.org.tw/www/zh-tw/afterTrading/peQryDate?date=${encodeURIComponent(d.replaceAll('-', '/'))}&response=json`,
  twQ: (d) => `https://www.twse.com.tw/rwd/zh/fund/MI_QFIIS?date=${ymd(d)}&selectType=ALLBUT0999&response=json`,
  otcQ: (d) => `https://www.tpex.org.tw/www/zh-tw/insti/qfii?date=${encodeURIComponent(d.replaceAll('-', '/'))}&response=json`,
  twS: (d) => `https://www.twse.com.tw/rwd/zh/marginTrading/TWT93U?date=${ymd(d)}&response=json`,
  otcS: (d) => `https://www.tpex.org.tw/www/zh-tw/margin/sbl?date=${encodeURIComponent(d.replaceAll('-', '/'))}&response=json`,
};

function tstHour(now = Date.now()) {
  const d = new Date(now + 8 * 3600e3);
  return d.getUTCHours() + d.getUTCMinutes() / 60;
}

// 一天一部分（例如 i）：上市、上櫃各抓一次，合併。回傳是否完成。
async function fillPart(rec, part, date) {
  rec.ok = rec.ok || {};
  rec.tries = rec.tries || {};
  rec[part] = rec[part] || {};
  let done = true;
  for (const mk of ['tw', 'otc']) {
    const k = mk + part.toUpperCase();
    if (rec.ok[k]) continue;
    // 抓不到時 30 分鐘內不重試；過去的日子連續兩次沒有資料就放棄（可能那天該市場沒有這份報表）
    const t = rec.tries[k];
    if (t && Date.now() - t.at < 30 * 60000) { done = false; continue; }
    if (t && t.n >= 2 && date < tstToday()) { rec.ok[k] = 'na'; continue; }
    let got = null;
    try { got = parse[k](await twseJSON(URL[k](date)), date); } catch (e) { got = null; }
    if (got && Object.keys(got).length) {
      Object.assign(rec[part], got);
      rec.ok[k] = true;
    } else {
      rec.tries[k] = { at: Date.now(), n: (t?.n || 0) + 1 };
      done = false;
    }
  }
  return done;
}

const isDone = (rec, part) => !!(rec?.ok?.['tw' + part.toUpperCase()] && rec?.ok?.['otc' + part.toUpperCase()]);

// dates：交易日（舊到新，通常是 ensureMarket 的 dates）。先補最新一天，再往回補到 BACKFILL 天數。
// budgetMs：這次最多花多久（背景排程有時間限制），沒補完下次繼續。
export async function ensureArchive(dates, { onProgress, budgetMs = Infinity, parts = PARTS } = {}) {
  const t0 = Date.now();
  if (!dates?.length) return { done: true, fetched: 0 };
  const today = tstToday();
  const newest = [...dates].sort().reverse();
  const jobs = [];
  for (let k = 0; k < newest.length; k++) {
    const d = newest[k];
    for (const p of parts) {
      if (k >= BACKFILL[p]) continue;
      if (d === today && tstHour() < READY_H[p]) continue;
      jobs.push([d, p]);
    }
  }
  const keys = [...new Set(jobs.map(([d]) => 'arc:' + d))];
  const have = await chrome.storage.local.get(keys);
  const todo = jobs.filter(([d, p]) => !isDone(have['arc:' + d], p));
  let n = 0, changed = false, fetched = 0;
  for (const [d, p] of todo) {
    if (Date.now() - t0 > budgetMs) return { done: false, fetched };
    onProgress?.(`下載全市場籌碼 ${++n}/${todo.length}${todo.length > 20 ? '（第一次約 4 分鐘，之後每天只補新的一天）' : ''}`);
    const key = 'arc:' + d;
    const rec = have[key] || { date: d };
    await fillPart(rec, p, d);
    have[key] = rec;
    await chrome.storage.local.set({ [key]: rec });
    changed = true;
    fetched++;
  }
  if (changed) await bump();
  await prune();
  return { done: true, fetched };
}

async function bump() {
  const { arcVer = 0 } = await chrome.storage.local.get('arcVer');
  await chrome.storage.local.set({ arcVer: arcVer + 1 });
}

async function prune() {
  const all = (await localKeys()).filter((k) => k.startsWith('arc:')).sort();
  const drop = all.slice(0, Math.max(0, all.length - KEEP_DAYS));
  if (drop.length) await chrome.storage.local.remove(drop);
}

// 讀存檔（同一個頁面內快取，版本號變了才重讀）
let memo = { ver: -1, days: [] };
export async function readArchive() {
  const { arcVer = 0 } = await chrome.storage.local.get('arcVer');
  if (memo.ver === arcVer) return memo.days;
  const keys = (await localKeys()).filter((k) => k.startsWith('arc:')).sort();
  const got = keys.length ? await chrome.storage.local.get(keys) : {};
  memo = { ver: arcVer, days: keys.map((k) => got[k]).filter(Boolean) };
  return memo.days;
}

// 單一股票的序列（只放存檔裡有的日子；每一種資料各自只取有抓到的日子）
export function seriesOf(days, id) {
  const out = { inst: [], margin: [], per: [], sbl: [], hold: [] };
  for (const r of days) {
    const has = (p) => !!r[p];
    if (has('i') && r.i[id]) { const [f, t, d] = r.i[id]; out.inst.push({ date: r.date, foreign: f, trust: t, dealer: d }); }
    if (has('m') && r.m[id]) { const [fin, short, lim, off] = r.m[id]; out.margin.push({ date: r.date, fin, short, lim, off }); }
    if (has('v') && r.v[id]) { const [per, yld, pbr] = r.v[id]; out.per.push({ date: r.date, PER: per, dividend_yield: yld, PBR: pbr }); }
    if (has('s') && r.s[id] != null) out.sbl.push({ date: r.date, bal: r.s[id] });
    if (has('q') && r.q[id]) out.hold.push({ date: r.date, pct: r.q[id][0], issued: r.q[id][1] });
  }
  return out;
}

// 最新一天的全市場外資買賣超（張），給同業比較等全市場功能用
export function latestInst(days) {
  for (let k = days.length - 1; k >= 0; k--) if (isDone(days[k], 'i')) return { date: days[k].date, map: days[k].i };
  return null;
}
