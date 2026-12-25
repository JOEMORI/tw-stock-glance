import { fetchWithTimeout } from './net.js';
// Google 新聞 RSS（繁中台灣版）。只在頁面中使用（需要 DOMParser）。快取 3 小時。
const TTL = 3 * 3600 * 1000;
const FORUM = /股市爆料同學會|PTT|Mobile01|Dcard|論壇/i;
// 教學、懶人包類網站會不斷「更新」舊文章，Google 新聞把更新時間當成發布時間，舊聞會冒充新聞
const EVERGREEN = /口袋證券|口袋學堂|股感|StockFeel/i;

// 標題裡有沒有這檔的代號。代號長得像年份的（例如 2027 大成鋼）要有括號才算，不然「2027 年展望」都會被當成它的新聞
export const hasCode = (title, id) => (/^20[1-4]\d$/.test(id) ? new RegExp(`[(（]\\s*${id}(\\.TWO?|-TW)?\\s*[)）]`) : new RegExp(`(?<![\\d.,])${id}(?![\\d,.]\\d|\\d)`)).test(title);

// Google 新聞的時間有時是網站重新整理的時間，不是文章真正的日期。標題裡如果寫了日期或營收月份，
// 和現在對不上就判為舊聞：
//   「3/18」「3月18日」不在 10 天前到 90 天後之間；「前2月營收」「10月營收」不是最近兩個月公布的
export function staleTitle(title, now = new Date()) {
  const tw = new Date(now.getTime() + 8 * 3600e3);
  const y = tw.getUTCFullYear(), m = tw.getUTCMonth() + 1;
  // 標題日期合理的範圍：10 天前到 90 天後（未來日期常是除息日、法說會）。前後一年都不在範圍內就是舊聞
  const today = Date.UTC(y, m - 1, tw.getUTCDate());
  const fits = (mm, dd) => [y - 1, y, y + 1].some((yy) => { const d = (Date.UTC(yy, mm - 1, dd) - today) / 86400e3; return d >= -10 && d <= 90; });
  for (const r of title.matchAll(/(?<![\d/.])(\d{1,2})[/／](\d{1,2})(?![\d/.%])|(\d{1,2})月(\d{1,2})日/g)) {
    const mm = Number(r[1] || r[3]), dd = Number(r[2] || r[4]);
    if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31 && !fits(mm, dd)) return true;
  }
  // 營收月份：某月營收在下個月 10 日前公布，所以只會出現在之後一、兩個月的新聞裡
  for (const r of title.matchAll(/(?:前)?(\d{1,2})月(?:合併)?營收/g)) {
    const mm = Number(r[1]);
    if (mm < 1 || mm > 12) continue;
    const lag = (m - mm + 12) % 12;
    if (lag === 0 || lag > 2) return true;
  }
  return false;
}

export async function googleNews(query, { days = 4, limit = 6 } = {}) {
  const key = 'gn:' + query;
  const { [key]: cached } = await chrome.storage.local.get(key);
  let items = cached && Date.now() - cached.at < TTL ? cached.items : null;
  if (!items) {
    const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query + ' when:' + days + 'd')}&hl=zh-TW&gl=TW&ceid=TW:zh-Hant`;
    try {
      const r = await fetchWithTimeout(url, { cache: 'no-store' }, 15_000);
      const doc = new DOMParser().parseFromString(await r.text(), 'text/xml');
      if (!r.ok || !doc.querySelector('rss > channel')) throw new Error('不是新聞清單'); // 查太快被擋時回的是網頁，不能當成「沒有新聞」存起來
      items = [...doc.querySelectorAll('item')].map((it) => {
        const source = it.querySelector('source')?.textContent || '';
        let title = it.querySelector('title')?.textContent || '';
        if (source && title.endsWith(' - ' + source)) title = title.slice(0, -(source.length + 3));
        const pub = new Date(it.querySelector('pubDate')?.textContent || 0);
        return { title, link: it.querySelector('link')?.textContent || '', source, date: isNaN(pub) ? '' : pub.toISOString() };
      }).filter((x) => x.title && /^https:\/\//.test(x.link) && !FORUM.test(x.source + x.title) && !EVERGREEN.test(x.source) && !staleTitle(x.title));
      await chrome.storage.local.set({ [key]: { at: Date.now(), items } });
    } catch (e) {
      items = cached?.items || [];
    }
  }
  // 快取裡舊版沒過濾到的也一起濾掉
  return items.filter((x) => !EVERGREEN.test(x.source) && !staleTitle(x.title)).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, limit);
}
