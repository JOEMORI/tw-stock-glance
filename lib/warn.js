import { fetchWithTimeout } from './net.js';
// 處置股與注意股：證交所、櫃買中心每天公布，全市場一個檔，不分股票計次。
//   處置：證交所 openapi announcement/punish、櫃買 openapi tpex_disposal_information（含處置期間、撮合間隔）
//   注意：證交所網站 announcement/notice 可查一段期間（沒有時改用 openapi 當天檔）、櫃買 openapi tpex_trading_warning_information（近兩三天）
// 處置期間要分盤撮合，單筆 10 張或累積 30 張以上要預收款券，直接影響買賣，所以標在自選股、持股和盤中頁。
// 連續 3 個營業日被列注意通常就會處置，所以注意股記下最近幾天的日期。
import { twseJSON, tstToday } from './market.js';

const KEY = 'twWarn';
const NOTE_DAYS = 12; // 注意股記最近幾個公布日
const STALE_MS = 2 * 3600e3;

// 股票與 ETF：4 碼（不以 0 開頭）或 00 開頭的 ETF；權證（6 碼）、可轉債（5 碼）不要
export const isListed = (id) => /^(?:[1-9]\d{3}|00\d{2,3}[A-Z]?)$/.test(String(id || '').trim());

// 民國日期：1151209、115/12/10、115.12.09 → 2026-12-09
export function rocToISO(s) {
  const m = String(s || '').trim().match(/^(\d{2,3})[./]?(\d{1,2})[./]?(\d{1,2})$/);
  if (!m) return '';
  return `${Number(m[1]) + 1911}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
}
// 處置期間：「115/12/10～115/12/16」「1151215~1151221」
function period(s) {
  const [a, b] = String(s || '').split(/[～~]/).map((x) => rocToISO(x.trim()));
  return a && b ? { start: a, end: b } : null;
}
const ZH = { 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
function zhNum(s) {
  if (/^\d+$/.test(s)) return Number(s);
  const m = String(s).match(/^([一二兩三四五六七八九])?十([一二三四五六七八九])?$|^([一二兩三四五六七八九])$/);
  if (!m) return null;
  if (m[3]) return ZH[m[3]];
  return (m[1] ? ZH[m[1]] : 1) * 10 + (m[2] ? ZH[m[2]] : 0);
}
// 「約每二分鐘撮合一次」「約每20分鐘撮合」→ 分鐘數
function matchMins(text) {
  const m = String(text || '').match(/約每\s*([0-9一二兩三四五六七八九十]+)\s*分鐘/);
  return m ? zhNum(m[1]) : null;
}
const clean = (s) => String(s || '').replace(/﹝/g, '（').replace(/[﹞〕]/g, '）').replace(/\s+/g, ' ').replace(/。\s*$/, '').trim();

// ---------- 解析 ----------
export function parseTwsePunish(rows) {
  const out = [];
  for (const r of rows || []) {
    const id = String(r.Code || '').trim();
    const p = period(r.DispositionPeriod);
    if (!isListed(id) || !p) continue;
    out.push({ id, name: String(r.Name || '').trim(), mkt: 'twse', ...p, level: /第二次/.test(r.DispositionMeasures) ? 2 : 1, mins: matchMins(r.Detail), reason: clean(r.ReasonsOfDisposition), date: rocToISO(r.Date) });
  }
  return out;
}
export function parseTpexDisposal(rows) {
  const out = [];
  for (const r of rows || []) {
    const id = String(r.SecuritiesCompanyCode || '').trim();
    const p = period(r.DispositionPeriod);
    if (!isListed(id) || !p) continue;
    out.push({ id, name: String(r.CompanyName || '').trim(), mkt: 'tpex', ...p, level: /第二次/.test(r.DisposalCondition) ? 2 : 1, mins: matchMins(r.DisposalCondition), reason: clean(r.DispositionReasons), date: rocToISO(r.Date) });
  }
  return out;
}
// 證交所網站的注意股（可查期間）：{ fields: [編號, 證券代號, 證券名稱, 累計次數, 注意交易資訊, 日期, 收盤價, 本益比], data: [[…]] }
export function parseTwseNotice(j) {
  const out = [];
  if (!j || !/^ok$/i.test(j.stat || '')) return out;
  const f = j.fields || [];
  const ix = (name, dflt) => { const k = f.indexOf(name); return k >= 0 ? k : dflt; };
  const iId = ix('證券代號', 1), iName = ix('證券名稱', 2), iWhy = ix('注意交易資訊', 4), iDate = ix('日期', 5);
  for (const r of j.data || []) {
    const id = String(r[iId] || '').trim();
    const date = rocToISO(r[iDate]);
    if (isListed(id) && date) out.push({ id, name: String(r[iName] || '').trim(), mkt: 'twse', date, reason: clean(r[iWhy]) });
  }
  return out;
}
// 證交所 openapi 當天檔（網站查不到時用）
export function parseTwseNoticeOpen(rows) {
  const out = [];
  for (const r of rows || []) {
    const id = String(r.Code || '').trim();
    const date = rocToISO(r.Date);
    if (isListed(id) && date) out.push({ id, name: String(r.Name || '').trim(), mkt: 'twse', date, reason: clean(r.TradingInfoForAttention) });
  }
  return out;
}
export function parseTpexWarning(rows) {
  const out = [];
  for (const r of rows || []) {
    const id = String(r.SecuritiesCompanyCode || '').trim();
    const date = rocToISO(r.Date);
    if (isListed(id) && date) out.push({ id, name: String(r.CompanyName || '').trim(), mkt: 'tpex', date, reason: clean(r.TradingInformation) });
  }
  return out;
}

// ---------- 合併與查詢 ----------
// prev：上次存的；got：這次抓到的 { disp: { twse: [...]|null, tpex: [...]|null }, notes: [...] }。某個來源沒抓到（null）就沿用上次的。
export function mergeWarn(prev, got, now = Date.now()) {
  const today = tstToday(now);
  const disp = {};
  for (const mkt of ['twse', 'tpex']) {
    const list = got.disp?.[mkt] ?? Object.values(prev?.disp || {}).flat().filter((x) => x.mkt === mkt);
    for (const x of list) if (x.end >= today) (disp[x.id] ||= []).push(x);
  }
  for (const id of Object.keys(disp)) disp[id].sort((a, b) => a.start.localeCompare(b.start));
  const notes = {};
  for (const [d, m] of Object.entries(prev?.notes || {})) notes[d] = { ...m };
  for (const x of got.notes || []) (notes[x.date] ||= {})[x.id] = x.reason;
  const keepDates = Object.keys(notes).sort().slice(-NOTE_DAYS);
  return { at: now, disp, notes: Object.fromEntries(keepDates.map((d) => [d, notes[d]])), ok: { ...(prev?.ok || {}), ...(got.ok || {}) } };
}

// 一檔的狀態：{ disp: { start, end, level, mins, reason, now: 進行中 } | null, notes: [{ date, reason }]（新到舊） }
export function warnOf(w, id, now = Date.now()) {
  if (!w || !id) return null;
  const today = tstToday(now);
  const list = (w.disp?.[id] || []).filter((x) => x.end >= today);
  let disp = null;
  if (list.length) {
    const cur = list.find((x) => x.start <= today) || list[0];
    // 接續的處置（例如再次處置）合併成一段
    let end = cur.end;
    for (const x of list) if (x.start <= addDays(end, 4) && x.end > end) end = x.end;
    const lv = Math.max(...list.map((x) => x.level || 1));
    disp = { ...cur, end, level: lv, now: cur.start <= today };
  }
  const notes = Object.keys(w.notes || {}).sort().reverse().filter((d) => w.notes[d][id] != null).map((d) => ({ date: d, reason: w.notes[d][id] }));
  return disp || notes.length ? { id, disp, notes } : null;
}
function addDays(iso, n) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const md = (iso) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;

// 短標籤（自選股列表、盤中頁）：{ t: '處置', cls: 'disp' } 或 { t: '注意', cls: 'note' }
// 注意只標最近一個公布日有被列的；連續幾天被列就寫幾天（連續 3 天通常會處置）
export function noteStreak(w, id) {
  const dates = Object.keys(w?.notes || {}).sort().reverse();
  let n = 0;
  for (const d of dates) { if (w.notes[d][id] == null) break; n++; }
  return n;
}
export function warnTag(x, w) {
  if (!x) return null;
  if (x.disp) return x.disp.now ? { t: x.disp.level > 1 ? '第二次處置' : '處置', cls: 'disp' } : { t: `${md(x.disp.start)} 起處置`, cls: 'disp' };
  const n = noteStreak(w, x.id);
  return n ? { t: n >= 2 ? `連 ${n} 天注意` : '注意', cls: 'note' } : null;
}

// 注意股原因常把好幾款串在一起（櫃買尤其長），只留第一款的內容
export function shortReason(r) {
  const t = String(r || '').split(/[（(]第[一二三四五六七八九十\d]+款[)）]/)[0].replace(/[（(]含當日[)）]/g, '').trim();
  return t.length > 30 ? t.slice(0, 30) + '…' : t;
}

// 說明句（目前股票的詳細、今天要看的事）
export function warnLine(x, w) {
  if (!x) return '';
  const streak = noteStreak(w, x.id);
  const parts = [];
  if (x.disp) {
    const d = x.disp;
    parts.push(`${d.now ? '處置中' : `${md(d.start)} 起處置`}（${md(d.start)}～${md(d.end)}${d.level > 1 ? '，第二次處置' : ''}）：${d.mins ? `約每 ${d.mins} 分鐘撮合一次，` : '分盤撮合，'}單筆 10 張或當天累計 30 張以上要先付款或交股票`);
    if (d.reason) parts.push(`原因：${shortReason(d.reason)}`);
  }
  if (x.notes.length) {
    const days = x.notes.slice(0, 5).map((r) => md(r.date)).join('、');
    const why = shortReason(x.notes[0].reason);
    parts.push(`被列注意股：${days}${why ? `（${why}）` : ''}`);
    if (!x.disp && streak >= 2) parts.push(`已連續 ${streak} 個公布日被列注意，連續 3 天通常會被處置`);
  }
  return parts.join('。');
}

// ---------- 抓取 ----------
async function getOpen(url) {
  const r = await fetchWithTimeout(url, { cache: 'no-store' }, 15_000);
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}
const ymd = (iso) => iso.replaceAll('-', '');

export async function fetchWarn(now = Date.now()) {
  const today = tstToday(now);
  const from = addDays(today, -20);
  const got = { disp: { twse: null, tpex: null }, notes: [], ok: {} };
  const jobs = [
    getOpen('https://openapi.twse.com.tw/v1/announcement/punish').then((j) => { got.disp.twse = parseTwsePunish(j); got.ok.twD = today; }),
    getOpen('https://www.tpex.org.tw/openapi/v1/tpex_disposal_information').then((j) => { got.disp.tpex = parseTpexDisposal(j); got.ok.tpD = today; }),
    getOpen('https://www.tpex.org.tw/openapi/v1/tpex_trading_warning_information').then((j) => { got.notes.push(...parseTpexWarning(j)); got.ok.tpN = today; }),
    twseJSON(`https://www.twse.com.tw/rwd/zh/announcement/notice?querytype=1&stockNo=&selectType=&startDate=${ymd(from)}&endDate=${ymd(today)}&sortKind=STKNO&response=json`)
      .then((j) => { if (!/^ok$/i.test(j?.stat || '')) throw new Error('notice'); got.notes.push(...parseTwseNotice(j)); got.ok.twN = today; })
      .catch(() => getOpen('https://openapi.twse.com.tw/v1/announcement/notice').then((j) => { got.notes.push(...parseTwseNoticeOpen(j)); got.ok.twN = today; })),
  ];
  const res = await Promise.allSettled(jobs);
  if (res.every((r) => r.status === 'rejected')) throw new Error('處置、注意股資料暫時抓不到');
  return got;
}

export async function readWarn() {
  const { [KEY]: w } = await chrome.storage.local.get(KEY);
  return w || null;
}

// 兩小時內抓過就用存的（證交所、櫃買通常傍晚公布當天的注意與處置）
export async function ensureWarn({ force = false, now = Date.now() } = {}) {
  const prev = await readWarn();
  if (!force && prev && now - prev.at < STALE_MS) return prev;
  try {
    const w = mergeWarn(prev, await fetchWarn(now), now);
    await chrome.storage.local.set({ [KEY]: w });
    return w;
  } catch (e) {
    return prev;
  }
}
