import { fetchWithTimeout } from './net.js';
// Yahoo 財經日 K：台股（上市 .TW、上櫃 .TWO）、美股、匯率、黃金、加權指數都用同一個介面。
// 不用註冊、沒有每小時查詢上限；一次請求就拿到兩年日 K 與除息紀錄。
// 這不是 Yahoo 正式公開的介面，格式改了就要修這個檔案（解析集中在 parseChart）。
const BASE = 'https://query1.finance.yahoo.com/v8/finance/chart/';

// 插件內的對象 → Yahoo 代號。type：'twse' 上市、'tpex' 上櫃
export function yahooSymbol(kind, id, type) {
  if (kind === 'us') return id;
  if (kind === 'fx') return id === 'USD' ? 'TWD=X' : `${id}TWD=X`;
  if (kind === 'gold') return 'GC=F';
  if (id === 'TAIEX') return '^TWII';
  return `${id}.${type === 'tpex' ? 'TWO' : 'TW'}`;
}

const r4 = (x) => Math.round(x * 1e4) / 1e4;
// 回傳 { rows: [[date, open, high, low, close, volume(股)]], gaps: [有日期、沒有收盤價的日子], divs: [{ date, cash }], splits: [{ date, ratio }], name }
// 交易時間內最後一根是盤中資料（還沒收盤），去掉，插件只看收盤後的資料。
export function parseChart(json, now = Date.now()) {
  const res = json?.chart?.result?.[0];
  if (!res) {
    const msg = json?.chart?.error?.description || '查無資料';
    throw new Error(msg);
  }
  const off = res.meta?.gmtoffset ?? 0;
  const day = (t) => new Date((t + off) * 1000).toISOString().slice(0, 10);
  const q = res.indicators?.quote?.[0] || {};
  const ts = res.timestamp || [];
  const rows = [], empty = new Set();
  for (let i = 0; i < ts.length; i++) {
    const c = q.close?.[i];
    if (!(c > 0)) { empty.add(day(ts[i])); continue; }
    const o = q.open?.[i] > 0 ? q.open[i] : c;
    rows.push([day(ts[i]), r4(o), r4(Math.max(q.high?.[i] || c, o, c)), r4(Math.min(q.low?.[i] || c, o, c)), r4(c), Math.round(q.volume?.[i] || 0)]);
  }
  const tp = res.meta?.currentTradingPeriod?.regular;
  if (tp && rows.length && now / 1000 < tp.end + 15 * 60 && now / 1000 >= tp.start && rows.at(-1)[0] === day(tp.start)) rows.pop();
  // 同一天重複（偶爾最後一根會和前一根同一天）只留後面那根
  const dedup = [];
  for (const r of rows) { if (dedup.length && dedup.at(-1)[0] === r[0]) dedup.pop(); dedup.push(r); }
  for (const r of dedup) empty.delete(r[0]);
  if (tp && now / 1000 < tp.end + 15 * 60) empty.delete(day(tp.start)); // 今天還沒收盤，不是漏掉
  const ev = res.events || {};
  const divs = Object.values(ev.dividends || {}).map((d) => ({ date: day(d.date), cash: Math.round(d.amount * 1e4) / 1e4 })).sort((a, b) => (a.date < b.date ? -1 : 1));
  const splits = Object.values(ev.splits || {}).map((s) => ({ date: day(s.date), ratio: s.numerator / s.denominator })).sort((a, b) => (a.date < b.date ? -1 : 1));
  return { rows: dedup, gaps: [...empty].sort(), divs, splits, name: res.meta?.shortName || res.meta?.longName || '', currency: res.meta?.currency || '' };
}

let last = 0;
export async function yahooChart(symbol, { range = '2y', events = true } = {}) {
  // 連續查很多檔時稍微間隔，避免被 Yahoo 暫時擋下
  const wait = last + 250 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  last = Date.now();
  const url = `${BASE}${encodeURIComponent(symbol)}?range=${range}&interval=1d${events ? '&events=div%7Csplit' : ''}`;
  let lastErr;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetchWithTimeout(url, { cache: 'no-store', credentials: 'omit' }, 15_000);
      if (r.status === 404) return parseChart(await r.json());
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return parseChart(await r.json());
    } catch (e) {
      lastErr = e;
      if (/查無|Not Found|No data/i.test(e.message)) throw e;
      await new Promise((res) => setTimeout(res, 1500 * (i + 1)));
    }
  }
  throw new Error('Yahoo 財經暫時連不上（' + (lastErr?.message || '') + '）');
}

// 小時線併成日線（近一個月），日線缺某天的收盤價時拿來補。收盤價是最後一個小時的成交，和正式收盤價差約千分之一
export async function yahooHourly(symbol, range = '1mo') {
  const r = await fetchWithTimeout(`${BASE}${encodeURIComponent(symbol)}?range=${range}&interval=1h`, { cache: 'no-store', credentials: 'omit' }, 15_000);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const res = (await r.json())?.chart?.result?.[0], q = res?.indicators?.quote?.[0] || {}, off = res?.meta?.gmtoffset ?? 0, by = new Map();
  (res?.timestamp || []).forEach((t, i) => {
    const c = q.close?.[i];
    if (!(c > 0)) return;
    const d = new Date((t + off) * 1000).toISOString().slice(0, 10), x = by.get(d), hi = q.high?.[i] || c, lo = q.low?.[i] || c, v = q.volume?.[i] || 0;
    by.set(d, x ? [d, x[1], Math.max(x[2], hi), Math.min(x[3], lo), r4(c), x[5] + v] : [d, r4(q.open?.[i] || c), hi, lo, r4(c), v]);
  });
  const tp = res?.meta?.currentTradingPeriod?.regular;
  if (tp && Date.now() / 1000 < tp.end + 15 * 60) by.delete(new Date((tp.start + off) * 1000).toISOString().slice(0, 10));
  return [...by.values()].map((x) => [x[0], x[1], r4(x[2]), r4(x[3]), x[4], x[5]]);
}

// Yahoo 除息 → 插件的股利格式（股票股利 Yahoo 以分割處理、價格已調整，不另外還原）
export const yahooDivs = (divs) => divs.map((d) => ({ cashDate: d.date, cash: d.cash, stockDate: '', stock: 0 }));
