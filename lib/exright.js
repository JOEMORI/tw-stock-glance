import { fetchRows, retrySoon } from './net.js';
// 除權息預告表：證交所（上市）與櫃買中心（上櫃）開放資料，公告後到除權息日之間都查得到。
// 比 Yahoo 的除息紀錄更早出現新公告。可在 service worker 與頁面中使用。
const SOURCES = [
  { url: 'https://openapi.twse.com.tw/v1/exchangeReport/TWT48U_ALL', date: 'Date', id: 'Code', type: 'Exdividend', cash: 'CashDividend' },
  { url: 'https://www.tpex.org.tw/openapi/v1/tpex_exright_prepost', date: 'ExRrightsExDividendDate', id: 'SecuritiesCompanyCode', type: 'ExRrightsExDividend', cash: 'CashDividend' },
];
const TTL = 12 * 3600 * 1000;
const roc = (s) => { const m = String(s || '').match(/^(\d{2,3})(\d{2})(\d{2})$/); return m ? `${Number(m[1]) + 1911}-${m[2]}-${m[3]}` : null; };

export async function collectExRights({ force = false } = {}) {
  const { exr } = await chrome.storage.local.get('exr');
  if (!force && exr && Date.now() - exr.at < TTL) return exr.map;
  // 一個市場一份，抓不到的那一份沿用上次的，不會因為網站暫時沒回應就整個清掉
  const by = SOURCES.map((_, i) => exr?.by?.[i] || (exr?.map && !exr.by ? exr.map : {}));
  let failed = 0;
  for (const [i, src] of SOURCES.entries()) {
    const map = {};
    try {
      for (const row of await fetchRows(src.url)) {
        const id = String(row[src.id] || '').trim();
        const date = roc(row[src.date]);
        if (!/^(?:[1-9]\d{3}|00\d{2,4}[A-Z]?)$/.test(id) || !date) continue;
        const t = String(row[src.type] || '');
        const cash = Number(row[src.cash]) || 0;
        (map[id] = map[id] || []).push({ date, type: /權息/.test(t) ? '除權息' : /權/.test(t) ? '除權' : '除息', cash });
      }
      by[i] = map;
    } catch (e) { failed++; }
  }
  const map = { ...by[1], ...by[0] };
  await chrome.storage.local.set({ exr: { at: retrySoon(failed, TTL), map, by } });
  return map;
}
