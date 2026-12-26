// 一家公司過去的重大訊息：打開「新聞公告」才查，一家一年查一次（公開資訊觀測站一次給整年的主旨）。
// 今年的 7 天內不重查，去年的查過就不再查。觀測站在擋就停，六小時內不再試。
import { mops } from './backfill.js';
const URL_H = 'https://mopsov.twse.com.tw/mops/web/ajax_t05st01', DAY = 864e5, HOLD = 6 * 3600e3;
const txt = (s) => String(s || '').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
export function parseHistory(html, id) {
  if (/查詢過於頻繁|安全性考量|FOR SECURITY/i.test(html)) throw new Error('觀測站暫時不讓查');
  const out = [];
  for (const m of html.matchAll(/<tr class='(?:even|odd)'>([\s\S]*?)<\/tr>/g)) {
    const c = [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((x) => txt(x[1])), d = (c[2] || '').match(/^(\d{2,3})\/(\d\d)\/(\d\d)$/), t = (c[3] || '').match(/^(\d\d):(\d\d):(\d\d)$/);
    if (c[0] !== id || !d || !t || !c[4]) continue;
    out.push({ d: `${+d[1] + 1911}-${d[2]}-${d[3]}`, t: `${t[1]}:${t[2]}`, stamp: t.slice(1).join(''), s: c[4].slice(0, 160) });
  }
  if (!out.length && !/查無|沒有|無符合/.test(html) && html.length < 400) throw new Error('觀測站回傳空白');
  return out;
}
export async function loadHistory(id, { now = Date.now(), fetchPage = mops } = {}) {
  const k = 'annh:' + id, { [k]: c = { y: {}, list: [] }, annHold = 0 } = await chrome.storage.local.get([k, 'annHold']), y = new Date(now + 8 * 3600e3).getUTCFullYear();
  if (now - annHold < HOLD || !/^[1-9]\d{3}$/.test(id)) return { ...c, held: now - annHold < HOLD };
  let list = c.list.slice(), changed = false;
  for (const yy of [y, y - 1]) {
    if (c.y[yy] && (yy < y || now - c.y[yy] < 7 * DAY)) continue;
    try {
      const got = (parseHistory(await fetchPage(URL_H, `encodeURIComponent=1&step=1&firstin=true&off=1&keyword4=&code1=&TYPEK2=&checkbtn=&queryName=co_id&inpuType=co_id&TYPEK=all&co_id=${id}&year=${yy - 1911}&month=&b_date=&e_date=`), id)).filter((x) => x.d.startsWith(String(yy)));
      list = [...list.filter((x) => !x.d.startsWith(String(yy))), ...got]; c.y[yy] = now; changed = true;
    } catch (e) { await chrome.storage.local.set({ annHold: now }); break; }
  }
  if (changed) { list.sort((a, b) => (b.d + b.stamp).localeCompare(a.d + a.stamp)); c.list = list; await chrome.storage.local.set({ [k]: { y: c.y, list } }); }
  return { ...c, list };
}
