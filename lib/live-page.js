// 盤中畫面的更新節奏：側邊欄和盤中頁共用。頁面看得到（或浮動小窗開著）才查，資料一變就通知畫面重畫。
import { initHolidays } from './holidays.js';
import { CLOSE_MIN } from './intraday.js';
import { Blocked, phaseOf, settle, loadMine, withRefs, refreshQuotes, refreshBase, refreshFut, fillBars, readSnap, readTicks, readBase, readFut, readBars, readIdx, refreshIndex, readPace, futMode, futMoving, quoteDate, dayQuotes, rowsOf, preRowsOf, logOf } from './live.js';
import { paceText, lagSec, lagText } from './live-calc.js';

const MIN = 60e3, KEYS = ['liveSnap', 'liveBase', 'liveFut', 'liveBars', 'liveIdx'];

// index：要不要固定更新指數走勢與成交金額（盤中頁要，側邊欄只在自己沒記到時才補）
export function startLive({ onDraw, onStatus = () => {}, visible = () => !document.hidden, index = false }) {
  const S = { closed: {}, mine: null, ph: null, snap: null, base: null, fut: null, ticks: null, bars: null, index: null, pace: null, q: {}, rows: [], log: null, idx: null };
  let dirty = true, busy = false, due = 0, drawAt = null, err = '', stop = false;

  async function pull() {
    [S.snap, S.base, S.fut, S.ticks, S.bars, S.index, S.pace] = await Promise.all([readSnap(), readBase(), readFut(), readTicks(), readBars(), readIdx(), readPace()]);
    S.ph = settle(phaseOf(Date.now(), S.closed), S.snap);
    if ((S.ph.key === 'on' || S.ph.key === 'pre') && S.snap?.date !== S.ph.D) S.snap = null; // 昨天留下來的
    if (dirty || S.mine?.D !== S.ph.D) { dirty = false; S.mine = await withRefs(await loadMine(S.ph.D)); }
  }
  async function draw() {
    await pull();
    // 收盤後、休市日：預估量要用整天的時間算，不能用現在幾點
    const q = S.q = dayQuotes(S.snap, S.mine.D), live = S.ph.key === 'on' || S.ph.key === 'pre', [y, m, d] = S.mine.D.split('-').map(Number);
    const now = live ? S.snap?.qt || Date.now() : Date.UTC(y, m - 1, d, 0, CLOSE_MIN - 480); // 盤中用報價自己的時間推估全天的量
    S.idx = q.t00?.price && q.t00.prev ? (q.t00.price / q.t00.prev - 1) * 100 : null;
    S.rows = S.ph.key === 'pre' ? preRowsOf(S.mine, S.snap) : rowsOf(S.mine, S.snap, now);
    if (S.base && !S.base.key?.startsWith(S.mine.D + '|')) S.base = null;
    S.log = logOf(S.mine, { snap: S.snap, ticks: S.ticks, bars: S.bars, index: S.index, done: !live });
    onDraw(S);
    say();
  }
  const redraw = () => { clearTimeout(drawAt); drawAt = setTimeout(() => draw().catch((e) => onStatus(e.message, true)), 60); };
  function say() {
    if (err) return onStatus(err, true);
    const t = S.snap ? new Date(S.snap.at + 8 * 3600e3).toISOString().slice(11, 19) : '', k = S.ph?.key;
    const lag = k === 'on' ? lagText(S.snap) : '';
    if (lag) onStatus(lag, lagSec(S.snap) >= 180);
    else if (k === 'on' || k === 'pre') onStatus(t ? `${t} 更新，${paceText(S.pace?.every || 20e3)}一次` : '載入中…');
    else onStatus(S.ph?.shut ? '今天沒有開盤，下面是前一個交易日' : k === 'post' ? '今天已經收盤' : k === 'early' ? '還沒開盤，8 點 30 分起看得到試撮' : '今天休市，下面是前一個交易日');
  }

  // 收盤價不會再變：那一天收盤後已經拿過，就不用再問
  const final = () => S.mine.ids.length && quoteDate(S.snap) === S.mine.D && S.snap.at > Date.parse(S.mine.D + 'T05:36:00Z') && S.mine.ids.every((id) => S.snap.asked.includes(id));
  async function step(force = false) {
    if (busy || stop) return;
    busy = true;
    try {
      await pull();
      const live = S.ph.key === 'on' || S.ph.key === 'pre', pace = S.pace?.every || 20e3;
      if (!S.mine.ids.length) { due = Date.now() + 5 * MIN; await draw(); return onStatus(''); }
      if (live || !final()) await refreshQuotes(S.mine, force ? 3e3 : live ? pace - 2e3 : 10 * MIN);
      err = '';
      due = Date.now() + (live ? pace : MIN);
      redraw();
      slow(force).catch(() => {});
    } catch (e) {
      const p = await readPace().catch(() => null);
      err = !(e instanceof Blocked) ? '連不上證交所，稍後再試' : p?.every > 20e3 ? `證交所暫時不給查，放慢到${paceText(p.every)}一次` : '證交所暫時不給查，30 秒後再試';
      due = Date.now() + Math.max(20e3, (p?.until || 0) - Date.now());
      redraw();
    } finally { busy = false; }
  }
  // 其餘的慢慢來，一樣一樣問，不擋住報價：台指期、市場與同業、指數走勢、補記事
  let slowBusy = false;
  async function slow(force) {
    if (slowBusy) return;
    slowBusy = true;
    const k = S.ph.key, live = k === 'on' || k === 'pre', mine = S.mine, ok = (p) => p.catch(() => {});
    try {
      await ok(refreshFut(futMode(Date.now(), S.closed), force ? 5e3 : futMoving(Date.now(), S.closed) ? MIN : 15 * MIN));
      if (k === 'pre') return;
      await ok(refreshBase(mine, live ? 5 * MIN : 6 * 60 * MIN));
      if (index) await ok(refreshIndex(mine.D, live ? 5 * MIN : 6 * 60 * MIN));
      await ok(fillBars(mine));
    } finally { slowBusy = false; }
  }
  const tick = () => { if (!stop && visible() && Date.now() >= due) step(); };

  chrome.storage.onChanged.addListener((ch, area) => {
    if ((area === 'session' || area === 'local') && KEYS.some((k) => ch[k])) redraw();
    if ((area === 'sync' && (ch.watchlist || ch.alerts || ch.clsOverride)) || (area === 'local' && (ch.holdings || ch.plans || ch.ivRef || Object.keys(ch).some((k) => k.startsWith('stock:') && S.mine?.refs[k.slice(6)]?.soft)))) { dirty = true; due = 0; }
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) due = 0; });
  (async () => {
    try { S.closed = (await initHolidays()) || {}; } catch (e) { /* 只看週末 */ }
    await draw().catch(() => {});
    tick();
  })();
  return { S, tick, refresh: () => step(true), draw: redraw, stop: () => { stop = true; } };
}
