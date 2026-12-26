import { noticeRows, retrySoon } from './net.js';
import { getWatchlist, getObserve } from './storage.js';
import { getHoldings } from './tracking.js';
// 公司重大訊息：證交所、櫃買中心每天公布的開放資料（與法說會同一份來源）。
// 開放資料只有最近一兩天，所以每次收集都累積存在本機：自選股、持股、觀察清單留一年，其他公司 45 天。
// 全市場都留一年會超過 100 MB，每次打開都要讀，會很慢；其他公司的歷史在打開時再向觀測站補（ann-history.js）。
const SOURCES = [
  { url: 'https://openapi.twse.com.tw/v1/opendata/t187ap04_L', id: '公司代號' },
  { url: 'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap04_O', id: 'SecuritiesCompanyCode' },
];
const INTERVAL = 2 * 3600 * 1000;
const KEEP_DAYS = 45, KEEP_OWN = 365;
export async function ownIds() { const [w, o, h] = await Promise.all([getWatchlist().catch(() => []), getObserve().catch(() => []), getHoldings().catch(() => [])]); return [...new Set([...w, ...o, ...h.map((x) => x.id)])]; }
// 通知中心只要自己的股票近兩週的主旨，另外存一份小的，不必每次讀整份全市場公告
const mine = (anns, ids, now = Date.now()) => { const c = new Date(now - 14 * 864e5).toISOString().slice(0, 10); return { ids, anns: Object.fromEntries(ids.filter((id) => anns[id]).map((id) => [id, anns[id].filter((x) => x.d >= c).map(({ d, t, s, at }) => ({ d, t, s, at }))])) }; };
export async function myAnnouncements() {
  const ids = await ownIds(), { annsMine } = await chrome.storage.local.get('annsMine');
  if (annsMine && ids.every((id) => annsMine.ids.includes(id))) return annsMine.anns;
  const { anns = {} } = await chrome.storage.local.get('anns'), m = mine(anns, ids); await chrome.storage.local.set({ annsMine: m }).catch(() => {}); return m.anns;
}

const roc = (s) => {
  const m = String(s || '').trim().match(/^(\d{2,3})(\d{2})(\d{2})$/);
  return m ? `${Number(m[1]) + 1911}-${m[2]}-${m[3]}` : null;
};
const hm = (s) => { const t = String(s || '').trim().padStart(6, '0'); return `${t.slice(0, 2)}:${t.slice(2, 4)}`; };
const clean = (s) => String(s || '').replace(/\r?\n/g, '').replace(/\s+/g, ' ').trim();

// 回傳 { id: [{ d, t, s, b }] }，新到舊
export async function collectAnnouncements({ force = false } = {}) {
  const { anns = {}, annsAt = 0 } = await chrome.storage.local.get(['anns', 'annsAt']);
  if (!force && Date.now() - annsAt < INTERVAL) return anns;
  let failed = 0;
  for (const src of SOURCES) {
    try {
      for (const row of await noticeRows(src.url)) {
        const id = String(row[src.id] || '').trim();
        if (!/^\d{4}$/.test(id)) continue;
        const subjKey = Object.keys(row).find((k) => k.trim() === '主旨');
        const s = clean(row[subjKey]);
        const d = roc(row['發言日期']);
        if (!s || !d) continue;
        const list = anns[id] || (anns[id] = []);

        // 要解析金額或每股盈餘的公告（處分、買回、私募、合約、自結等）保留全文，其他只留前 600 字
        const full = /處分|出售|買回|庫藏|私募|增資|減資|公司債|合約|訂單|得標|承攬|更正|重編|自結/.test(s);
        const stamp = String(row['發言時間'] || '').trim();
        const item = { d, stamp, t: hm(stamp), s: s.slice(0, 160), b: String(row['說明'] || '').trim().slice(0, full ? 3000 : 600), at: Date.now() };
        if (!list.some(x => x.d === d && x.t === item.t && (x.stamp == null || x.stamp === stamp) && x.s === item.s && x.b === item.b)) list.push(item);
      }
    } catch (e) { failed++; }
  }
  const own = await ownIds(), keep = new Set(own), cut = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10), short = cut(KEEP_DAYS), long = cut(KEEP_OWN);
  for (const id of Object.keys(anns)) {
    anns[id] = anns[id].filter((x) => x.d >= (keep.has(id) ? long : short)).sort((x, y) => (x.d + x.t < y.d + y.t ? 1 : -1));
    if (!anns[id].length) delete anns[id];
  }
  await chrome.storage.local.set({ anns, annsMine: mine(anns, own), annsAt: retrySoon(failed, INTERVAL) });
  return anns;
}

// 自選股中，上次通知之後新收到的公告
export async function newAnnouncements(ids) {
  const anns = await collectAnnouncements({ force: true });
  const { annsNotified = 0 } = await chrome.storage.local.get('annsNotified');
  const out = [];
  for (const id of ids) for (const a of anns[id] || []) if (a.at > annsNotified) out.push({ id, ...a });
  await chrome.storage.local.set({ annsNotified: Date.now() });
  return annsNotified ? out : []; // 第一次啟用時不把舊公告當新的
}
