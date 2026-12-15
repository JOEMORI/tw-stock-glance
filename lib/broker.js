// 券商分點（主力進出）：FinMind 的分點資料要付費，這裡改用券商網站公開的「主力進出」頁面（MoneyDJ 系統，富邦、元大等都有同一套）。
// 只抓公開頁面，上市上櫃都有：
// - 期間前 15 大買超、賣超分點（近 1、5、20、60 日）與合計、平均成本
// - 近約 45 個交易日每天的主力買賣超（前 15 大買超合計減前 15 大賣超合計）
// - 單一分點在這檔股票的逐日進出（判斷是不是隔日沖）
// 頁面是 Big5 編碼，用 TextDecoder('big5') 解。主站連不上時換備援站。
import { isStale } from './time.js';

export const HOSTS = ['https://fubon-ebrokerdj.fbs.com.tw', 'https://justdata.moneydj.com', 'https://jdata.yuanta.com.tw'];
// 期間代碼：頁面網址 zco_<代號>_<代碼>.djhtm
export const PERIOD_CODE = { 1: 1, 5: 2, 10: 3, 20: 4, 40: 5, 60: 6, 120: 7, 240: 8 };
// 分點資料約晚間 18:00 後才齊（每日主力買賣超較早），以台灣時間 18:30（UTC 10:30）為界
export const BROKER_READY = [10, 30];

const num = (s) => {
  const v = Number(String(s).replace(/[,%\s]/g, ''));
  return Number.isFinite(v) ? v : null;
};
const ymd = (s) => s.replaceAll('/', '-');

let hostIdx = 0;
async function getText(path, { timeout = 15000 } = {}) {
  let lastErr;
  for (let k = 0; k < HOSTS.length; k++) {
    const host = HOSTS[(hostIdx + k) % HOSTS.length];
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeout);
    try {
      const r = await fetch(host + path, { signal: ctl.signal, credentials: 'omit' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const buf = await r.arrayBuffer();
      hostIdx = (hostIdx + k) % HOSTS.length; // 記住能用的站
      return new TextDecoder('big5').decode(buf);
    } catch (e) {
      lastErr = e;
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error('分點資料網站連不上（' + (lastErr?.message || '未知原因') + '）');
}

// 外資券商：名稱帶外商字樣或是知名外資券商（台灣分公司名稱）
const FOREIGN_RE = /美商|港商|新加坡商|英商|法商|德商|瑞士商|日商|摩根士丹利|摩根大通|高盛|美林|花旗|瑞銀|麥格理|野村|瑞信|匯豐|德意志|法銀|巴黎|大和|里昂|星展|台灣摩根/;
export const isForeignBroker = (name) => FOREIGN_RE.test(name || '');

// 期間前 15 大分點頁
export function parsePeriod(html) {
  const date = (html.match(/最後更新日：(\d{4}\/\d\d\/\d\d)/) || [])[1];
  if (!date) return null;
  const rows = [];
  const re = /<tr[^>]*>\s*((?:<TD[^>]*>[\s\S]*?<\/TD>\s*){10})<\/tr>/gi;
  for (const m of html.matchAll(re)) {
    const cells = [...m[1].matchAll(/<TD[^>]*>([\s\S]*?)<\/TD>/gi)].map((c) => c[1]);
    const cellOf = (i) => {
      const a = cells[i].match(/<a href="[^"]*?[?&]a=(\w+)&b=(\w+)&BHID=(\w+)"[^>]*>([^<]+)<\/a>/i);
      return a ? { name: a[4].trim(), b: a[2], bhid: a[3] } : null;
    };
    const L = cellOf(0), R = cellOf(5);
    if (!L && !R) continue;
    rows.push([
      L && { ...L, buy: num(cells[1]), sell: num(cells[2]), net: num(cells[3]), pct: num(cells[4]) },
      R && { ...R, buy: num(cells[6]), sell: num(cells[7]), net: -num(cells[8]), pct: num(cells[9]) },
    ]);
  }
  const foot = (label) => num((html.match(new RegExp(label + '<\\/td>\\s*<td[^>]*>([-\\d,.]+)', 'i')) || [])[1] ?? '');
  return {
    date: ymd(date),
    buy: rows.map((r) => r[0]).filter(Boolean),
    sell: rows.map((r) => r[1]).filter(Boolean),
    sumBuy: foot('合計買超張數'),
    sumSell: foot('合計賣超張數'),
    avgBuy: foot('平均買超成本'),
    avgSell: foot('平均賣超成本'),
  };
}

// 每日主力買賣超（股價圖下方那張圖的資料）：三段以空白分開，日期（MMDD）、收盤、主力買賣超張數。
// 日期沒有年份，以 today（YYYY-MM-DD）為準往回推：月份變大代表跨年。
export function parseBcd(text, today) {
  const parts = String(text || '').trim().split(/\s+/);
  if (parts.length < 3) return [];
  const [ds, cs, ns] = parts.map((p) => p.split(','));
  if (ds.length !== ns.length) return [];
  let y = Number(today.slice(0, 4));
  let nextMd = '9999';
  const out = [];
  for (let i = ds.length - 1; i >= 0; i--) {
    const md = ds[i];
    if (!/^\d{4}$/.test(md)) return [];
    if (i === ds.length - 1 && md > today.slice(5).replace('-', '')) y--; // 最後一天不會在未來
    else if (md > nextMd) y--;
    nextMd = md;
    out.push({ date: `${y}-${md.slice(0, 2)}-${md.slice(2)}`, close: num(cs[i]), net: num(ns[i]) });
  }
  return out.reverse();
}

// 單一分點在本股的逐日進出
export function parseDetail(html) {
  const out = [];
  const re = /<TD class="t4n0">(\d{4}\/\d\d\/\d\d)<\/TD>\s*<TD[^>]*>([-\d,]+)<\/TD>\s*<TD[^>]*>([-\d,]+)<\/TD>\s*<TD[^>]*>([-\d,]+)<\/TD>\s*<TD[^>]*>([-\d,]+)<\/TD>/gi;
  for (const m of html.matchAll(re)) out.push({ date: ymd(m[1]), buy: num(m[2]), sell: num(m[3]), net: num(m[5]) });
  return out.sort((a, b) => (a.date < b.date ? -1 : 1));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const twToday = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);

// 主要資料：每日主力買賣超與指定期間（預設 1、5、20、60 日）的前 15 大。
// 快取到下一次資料公布；已快取但少了某些期間時只補那幾頁。want：全市場最新交易日，頁面比它舊時 30 分鐘後再試。
export async function loadBroker(id, { force = false, want = null, periods = [1, 5, 20, 60] } = {}) {
  const key = 'brk:' + id;
  const { [key]: cached } = await chrome.storage.local.get(key);
  const behind = want && cached?.daily?.length && cached.daily.at(-1).date < want && Date.now() - cached.fetchedAt > 30 * 60000;
  const fresh = !force && cached && !isStale(cached.fetchedAt, Date.now(), BROKER_READY) && !behind;
  const missing = fresh ? periods.filter((n) => !cached.p?.[n]) : periods;
  if (fresh && !missing.length) return cached;
  try {
    const daily = fresh ? cached.daily : parseBcd(await getText(`/Z/ZC/ZCO/CZCO.DJBCD?A=${id}`), twToday());
    const p = fresh ? { ...cached.p } : {};
    for (const n of missing) {
      await sleep(250);
      const r = parsePeriod(await getText(`/z/zc/zco/zco_${id}_${PERIOD_CODE[n]}.djhtm`));
      if (r) p[n] = r;
    }
    if (!daily.length && !Object.keys(p).length) throw new Error('查無 ' + id + ' 的分點資料');
    const data = { id, fetchedAt: fresh ? cached.fetchedAt : Date.now(), daily, p, det: cached?.det || {} };
    await chrome.storage.local.set({ [key]: data });
    return data;
  } catch (e) {
    if (cached) return { ...cached, error: e.message };
    throw e;
  }
}

// 只抓每日主力買賣超（背景用，一檔一次請求）
export async function loadBrokerDaily(id) {
  return parseBcd(await getText(`/Z/ZC/ZCO/CZCO.DJBCD?A=${id}`), twToday());
}

// 分點逐日明細（近約半年）。同一天同一分點只抓一次。
export async function loadBranchDetail(id, br, { days = 180 } = {}) {
  const key = 'brk:' + id;
  const { [key]: cached } = await chrome.storage.local.get(key);
  const dk = br.bhid + '/' + br.b;
  const hit = cached?.det?.[dk];
  if (hit && !isStale(hit.at, Date.now(), BROKER_READY)) return hit.rows;
  const end = twToday();
  const start = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
  const f = (d) => d.split('-').map(Number).join('-');
  const rows = parseDetail(await getText(`/z/zc/zco/zco0/zco0.djhtm?A=${id}&BHID=${br.bhid}&b=${br.b}&C=1&D=${f(start)}&E=${f(end)}&ver=V3`));
  const { [key]: cur } = await chrome.storage.local.get(key);
  if (cur) {
    const det = { ...(cur.det || {}), [dk]: { at: Date.now(), rows } };
    // 只留最近用到的 12 個分點，避免快取越積越大
    const keep = Object.entries(det).sort((a, b) => b[1].at - a[1].at).slice(0, 12);
    await chrome.storage.local.set({ [key]: { ...cur, det: Object.fromEntries(keep) } });
  }
  return rows;
}

// 網站上的原始頁面（給「看原始資料」連結）
export const brokerPageUrl = (id, n = 1) => `${HOSTS[0]}/z/zc/zco/zco_${id}_${PERIOD_CODE[n]}.djhtm`;
export const branchPageUrl = (id, br) => `${HOSTS[0]}/z/zc/zco/zco0/zco0.djhtm?a=${id}&b=${br.b}&BHID=${br.bhid}`;
