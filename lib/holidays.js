import { fetchWithTimeout } from './net.js';
// 證交所公布的市場休市日（含補假）。每年一份，快取 7 天；颱風等臨時休市以「交易所無資料」判斷。
import { setClosed } from './time.js';

const HOUR = 3600e3, TTL = 7 * 24 * HOUR, RETRY = 3 * HOUR;
const ofYear = (map, y) => Object.keys(map || {}).some((d) => d.startsWith(y + '-'));

async function loadYear(y) {
  const key = 'hol:' + y;
  const c = (await chrome.storage.local.get(key))[key];
  const good = ofYear(c?.map, y); // 5.0.1 以前可能把隔年的表存在今年這一格，不能用
  if (c && (good || c.miss) && Date.now() < (c.next ?? c.at + TTL)) return c.map;
  const save = async (map, wait, miss) => { await chrome.storage.local.set({ [key]: { at: Date.now(), next: Date.now() + wait, map, miss } }); return map; };
  try {
    // 參數要用 date：queryYear 沒有作用，隔年的表一公布就只會拿到隔年的
    const res = await fetchWithTimeout(`https://www.twse.com.tw/rwd/zh/holidaySchedule/holidaySchedule?response=json&date=${y}0101`, {}, 15_000);
    const j = await res.json();
    const map = {};
    for (const [date, name, note] of j.data || []) {
      // 「開始交易日」「最後交易日」是有交易的日子，排除
      if (!date.startsWith(y + '-') || /開始交易|最後交易/.test(name)) continue;
      map[date] = /補假/.test(note || '') && new Date(date + 'T00:00:00Z').getUTCDay() % 6 ? name + '補假' : name;
    }
    if (ofYear(map, y)) return save(map, TTL, false);
  } catch (e) { /* 連不上，或那一年還沒公布（證交所回的是網頁不是資料） */ }
  return save(good ? c.map : {}, RETRY, !good); // 過幾小時再問，不要每次檢查都問
}

let closed = {};
export async function initHolidays() {
  const now = new Date(), y = now.getUTCFullYear(), m = now.getUTCMonth();
  // 隔年的表年底才會公布，12 月才需要；1 月還會用到去年 12 月的
  const years = m === 11 ? [y, y + 1] : m === 0 ? [y - 1, y] : [y];
  try {
    const maps = await Promise.all(years.map((x) => loadYear(x).catch(() => ({}))));
    closed = Object.assign({}, ...maps);
  } catch (e) { closed = {}; }
  setClosed(closed);
  return closed;
}
export const closedName = (date) => closed[date] || null;
