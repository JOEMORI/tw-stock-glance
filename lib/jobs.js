// 背景排程有沒有漏掉。Chrome 關著或電腦睡著時，鬧鐘不會響；重開之後照原本的寫法會直接排到下一次，那天的收盤通知就沒了。
// 這裡記下每個工作「上一次該跑的時間」做完了沒，沒做完就補跑。純計算，可在 Node 測試。
import { READY, lastReadyTime, nextRefreshTime } from './time.js';

export const DAILY = 'daily-refresh';
export const WEEKLY = 'weekly-report';
export const MARGIN = 'margin-refresh';
const MIN = 60e3, LATE = 10 * MIN; // 比資料公布晚 10 分鐘才跑，和 nextRefreshTime 一致
const TRIES = 3, WAIT = [0, 10 * MIN, 35 * MIN]; // 資料還沒公布或連不上：隔 10 分鐘、再隔 35 分鐘各試一次
const READY_OF = { [DAILY]: READY.main, [MARGIN]: READY.margin };
const twDate = (t) => new Date(t + 8 * 3600e3).toISOString().slice(0, 10);

const saturday9 = (now) => { const d = new Date(now); d.setUTCHours(1, 0, 0, 0); while (d.getUTCDay() !== 6 || d.getTime() > now) d.setUTCDate(d.getUTCDate() - 1); return d.getTime(); };
// 最近一次該跑的時間（鬧鐘偶爾早幾秒響，所以往後看一分鐘）、下一次該跑的時間
export const dueTime = (name, now = Date.now()) => (name === WEEKLY ? saturday9(now + MIN) : lastReadyTime(now + MIN - LATE, READY_OF[name]) + LATE);
export const nextTime = (name, now = Date.now()) => (name === WEEKLY ? saturday9(now + MIN) + 7 * 864e5 : nextRefreshTime(now + MIN, READY_OF[name]));
export const dueDate = (name, now) => twDate(dueTime(name, now));

// 現在要不要補跑。rec：{ due, done, tries, at }；沒有紀錄（剛安裝、從舊版升上來）視為做過了
export function isLate(name, rec, now = Date.now()) {
  if (!rec) return false;
  const due = dueTime(name, now);
  if (rec.due > due || (rec.due === due && (rec.done || rec.tries >= TRIES))) return false;
  if (name === WEEKLY) return now - due < 48 * 3600e3; // 週一開盤前補跑還來得及；再晚就混到這一週的資料
  // 隔天 08:30 到當天資料出來之前不補：馬上就有新的，而且盤中跳出「收盤」通知會看錯日子
  const next = nextTime(name, now), sod = Date.parse(twDate(now) + 'T00:30:00Z');
  return !(twDate(next) === twDate(now) && now >= sod);
}
// 該補跑的話，什麼時候跑：第一次馬上（一分鐘後，等網路連上），失敗過的隔一段時間
export function retryAt(name, rec, now = Date.now()) {
  const again = rec.due === dueTime(name, now) && rec.tries ? rec.at + WAIT[Math.min(rec.tries, WAIT.length - 1)] : 0;
  return Math.max(now + MIN, again);
}
export const startJob = (name, rec, now = Date.now()) => { const due = dueTime(name, now); return { due, tries: (rec?.due === due ? rec.tries || 0 : 0) + 1, at: now }; };
export const lastTry = (rec) => rec.tries >= TRIES;
