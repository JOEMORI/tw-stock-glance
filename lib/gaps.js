// Yahoo 的日 K 偶爾有日期、沒有收盤價（2026-12-21 到 23 的上市 ETF、加權指數、美股指數都發生過）。
// 少一天不只是圖上缺一根：算近 N 日漲跌會錯位；缺的是最後一天時，整個停在前一天。
// 這裡把近四個月的缺口補上：台股用證交所、櫃買中心的每月成交資訊（官方數字），美股用 Yahoo 自己的小時線（收盤價差約千分之一）。
// 補到的日子存在 gap:<Yahoo 代號>，不會重查；沒補到的半小時後再試。
import { twseJSON } from './market.js';
import { yahooHourly } from './yahoo.js';

const KEEP_DAYS = 130, MAX_MONTHS = 3, RETRY = 30 * 60e3;
const num = (s) => Number(String(s ?? '').replace(/,/g, ''));
const iso = (s) => { const m = String(s).match(/(\d+)\/(\d+)\/(\d+)/); return m ? `${Number(m[1]) + 1911}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : ''; };
const byDate = (a, b) => (a[0] < b[0] ? -1 : 1);

// 官方的每月資料 → [[日期, 開, 高, 低, 收, 成交股數]]。what：'index' 加權指數、'twse' 上市、'tpex' 上櫃（成交量單位是張）
export function parseMonth(json, what) {
  const t = what === 'tpex' ? json?.tables?.[0]?.data : json?.stat === 'OK' ? json.data : null;
  return (t || []).map((r) => (what === 'index' ? [iso(r[0]), num(r[1]), num(r[2]), num(r[3]), num(r[4]), 0]
    : [iso(r[0]), num(r[3]), num(r[4]), num(r[5]), num(r[6]), num(r[1]) * (what === 'tpex' ? 1000 : 1)])).filter((r) => r[0] && r[1] > 0 && r[4] > 0);
}
const URLS = {
  index: (id, y, m) => `https://www.twse.com.tw/rwd/zh/TAIEX/MI_5MINS_HIST?date=${y}${m}01&response=json`,
  twse: (id, y, m) => `https://www.twse.com.tw/rwd/zh/afterTrading/STOCK_DAY?date=${y}${m}01&stockNo=${encodeURIComponent(id)}&response=json`,
  tpex: (id, y, m) => `https://www.tpex.org.tw/www/zh-tw/afterTrading/tradingStock?code=${encodeURIComponent(id)}&date=${y}%2F${m}%2F01&id=&response=json`,
};
// Yahoo 的價格會把之後的分割往回調整，官方的不會：分割前的缺口要除以比例
const split = (r, splits) => { const k = (splits || []).filter((s) => s.date > r[0] && s.ratio > 0).reduce((x, s) => x * s.ratio, 1); return k === 1 ? r : [r[0], ...r.slice(1, 5).map((v) => Math.round((v / k) * 1e4) / 1e4), Math.round(r[5] * k)]; };

// y：yahooChart 的結果。e：{ kind: 'tw'｜'us', id, type: 'twse'｜'tpex', symbol }
// want：希望至少到哪一天（Yahoo 連日期都還沒有時）。tail = false：最後幾天不補（一般股票由全市場明細補，見 patch.js）
export async function fillGaps(y, e, { want = '', tail = true, now = Date.now() } = {}) {
  if (e.kind !== 'tw' && e.kind !== 'us') return y;
  const since = new Date(now - KEEP_DAYS * 864e5).toISOString().slice(0, 10), have = new Set(y.rows.map((r) => r[0])), end = y.rows.at(-1)?.[0] || '';
  const miss = [...new Set([...(y.gaps || []), ...(end && want > end ? [want] : [])])].filter((d) => d >= since && !have.has(d) && (tail || d < end)).sort();
  if (!miss.length) return y;
  const key = 'gap:' + e.symbol, c = (await chrome.storage.local.get(key))[key], got = new Map((c?.rows || []).map((r) => [r[0], r])), none = new Set(c?.none || []);
  const todo = miss.filter((d) => !got.has(d) && !none.has(d));
  if (todo.length && !(c?.tried?.includes(todo.at(-1)) && now - c.at < RETRY)) {
    const seen = [];
    try {
      if (e.kind === 'us') seen.push(...await yahooHourly(e.symbol, Date.parse(todo[0]) < now - 25 * 864e5 ? '6mo' : '1mo'));
      else {
        const what = e.id === 'TAIEX' ? 'index' : e.type === 'tpex' ? 'tpex' : 'twse';
        for (const ym of [...new Set(todo.map((d) => d.slice(0, 7)))].slice(-MAX_MONTHS)) seen.push(...parseMonth(await twseJSON(URLS[what](e.id, ym.slice(0, 4), ym.slice(5, 7)), 1), what));
      }
    } catch (x) { /* 官方網站暫時沒回應，下次再補 */ }
    const at = new Map(seen.map((r) => [r[0], r])), last = seen.map((r) => r[0]).sort().at(-1) || '', first = seen.map((r) => r[0]).sort()[0] || '';
    for (const d of todo) { if (at.has(d)) got.set(d, at.get(d)); else if (d > first && d < last) none.add(d); } // 前後都有資料、就是沒有這一天：那天沒開盤
    await chrome.storage.local.set({ [key]: { at: now, tried: todo, rows: [...got.values()].filter((r) => r[0] >= since).sort(byDate), none: [...none].filter((d) => d >= since) } });
  }
  const add = miss.filter((d) => got.has(d)).map((d) => split(got.get(d), y.splits));
  return { ...y, rows: add.length ? [...y.rows, ...add].sort(byDate) : y.rows, gaps: miss.filter((d) => !got.has(d) && !none.has(d)) }; // gaps：還沒補到的
}
