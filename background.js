// 背景：
// 1. 每個交易日台灣時間 16:40 更新自選股、關聯對象、法說會與全市場行情。
//    只有「今天新發生」的訊號才計入圖示數字與通知，持續狀態（如營收連續年增）不通知。
// 2. 每個交易日台灣時間 21:40 補抓全市場融資融券、借券與分點，算籌碼訊號（價跌資增、主力連買、隔日沖等），有新訊號就通知「晚間籌碼」。
// 3. 每週六台灣時間 09:00 更新集保大戶持股、記下各檔下週波動區間（下週週報用來對照），並通知週報已準備好。
// 時間到的時候 Chrome 沒開或電腦睡著，重開之後補跑（lib/jobs.js）；資料還沒公布或連不上會再試兩次。
import { getWatchlist, getSettings, getObserve, getKeywords } from './lib/storage.js';
import { classify } from './lib/intel.js';
import { scanNow } from './lib/subscriptions.js';
import { loadRemote } from './lib/remote.js';
import { collectAnnouncements } from './lib/announce.js';
import { loadStock, loadEntity, loadChips, getStockInfo } from './lib/api.js';
import { ensureArchive } from './lib/archive.js';
import { ensureWarn, warnOf, warnLine } from './lib/warn.js';
import { ensureRevenue, ensureFinancials } from './lib/exchange.js';
import { ensureMopsHistory, ensurePeHistory, readPrefix } from './lib/backfill.js';
import { analyze, weekBand, weekKeyOf, alertSignals, signalReliability, weakSignal } from './lib/indicators.js';
import { lastReadyTime } from './lib/time.js';
import { DAILY, WEEKLY, MARGIN, dueTime, nextTime, isLate, retryAt, startJob, lastTry } from './lib/jobs.js';
import { loadShareholding } from './lib/tdcc.js';
import { getRelations } from './lib/relations.js';
import { ensureMarket, ensureDetail, readDetail, readMarket } from './lib/market.js';
import { loadBroker, isForeignBroker } from './lib/broker.js';
import { instStats, marginStats, brokerStats, chipSignals, chipJournal, mergeChipData } from './lib/chips.js';
import { patchData } from './lib/patch.js';
import { collectConferences } from './lib/conferences.js';
import { collectExRights } from './lib/exright.js';
import { initHolidays, closedName } from './lib/holidays.js';
import { recordDay, itemsFromAnalysis } from './lib/journal.js';
import { newAnnouncements } from './lib/announce.js';
import { pulseOf, journalItems } from './lib/pulse.js';
import { THEMES } from './lib/sectors.js';
import { evaluateAll, getHoldings } from './lib/tracking.js';
import { fundSignals, fundItems, markFresh, trimSeen } from './lib/fund-signals.js';
import { checkUpdate } from './lib/update.js';
import { scanEvents } from './lib/event-scan.js';
import { singles } from './lib/chain.js';
import { pipelineNotice } from './lib/freshness.js';
import { loadUsEarnings } from './lib/macro.js';
import { buildBrief, rsItems, weakItems, rotationItems } from './lib/brief.js';
import { getModels, stockForecast, recordOf, forecastItems, modelVersion } from './lib/predict.js';
import { evalPreds, loadPredLog, recordPreds, forwardFromMarket, settlePreds } from './lib/predlog.js';
import { OPEN_MIN, CLOSE_MIN, inSession, twClock, todayQuotes, refOf, freshEvents, nextLiveTime } from './lib/intraday.js';
import { loadMine, withRefs, refreshQuotes, refreshBase, refreshFut, readTicks, readPace, rowsOf, preRowsOf } from './lib/live.js';
import { PRE_MIN, idxEvents, whyLive, liveNotice, preNotice, splitNotices, batchNotice, lagText } from './lib/live-calc.js';

const LIVE = 'intraday-check';

const getJobs = async () => (await chrome.storage.local.get('jobs')).jobs || {};
// 先讀再寫要排隊，兩個工作同時記才不會互相蓋掉
const setJob = (name, rec) => navigator.locks.request('tsg-jobs', async () => chrome.storage.local.set({ jobs: { ...(await getJobs()), [name]: rec } }));

async function schedule() {
  closedNow = (await initHolidays()) || {};
  const jobs = await getJobs(), now = Date.now();
  for (const name of [DAILY, MARGIN, WEEKLY]) {
    if (!jobs[name]) await setJob(name, { due: dueTime(name, now), done: true }); // 剛安裝、剛從舊版升上來：這一次由頁面自己抓，不補跑
    if (!isLate(name, jobs[name], now)) { chrome.alarms.create(name, { when: nextTime(name, now) }); continue; }
    // 要補跑的：背景程式常被喚醒，已經排在近期的就不重排，不然會一直往後延
    const at = retryAt(name, jobs[name], now), cur = await chrome.alarms.get(name);
    if (!cur || cur.scheduledTime < now - 60e3 || cur.scheduledTime > at) chrome.alarms.create(name, { when: at });
  }
  // 盤中檢查：已經排好的不重排（背景程式常被喚醒，每次重排會一直往後延）
  const cur = await chrome.alarms.get(LIVE);
  if (!cur || cur.scheduledTime < Date.now() - 60e3) chrome.alarms.create(LIVE, { when: nextLiveTime(Date.now(), closedNow) });
}
let closedNow = {};

chrome.runtime.onInstalled.addListener(schedule);
chrome.runtime.onStartup.addListener(schedule);

// 工具列圖示：平常打開小視窗；大字版裡勾了「直接打開這一頁」就改成開大字版
async function openPage(path) {
  const url = chrome.runtime.getURL(path), had = (await chrome.runtime.getContexts?.({ contextTypes: ['TAB'], documentUrls: [url] }).catch(() => [])) || [];
  if (!had.length) return chrome.tabs.create({ url });
  await chrome.tabs.update(had[0].tabId, { active: true });
  return chrome.windows.update(had[0].windowId, { focused: true });
}
async function setIcon() {
  const { easyFirst } = await chrome.storage.local.get('easyFirst');
  await chrome.action.setPopup({ popup: easyFirst ? '' : 'popup.html' });
}
chrome.action.onClicked.addListener(() => openPage('easy.html'));
chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.easyFirst) setIcon(); });
setIcon();

// 按「現在更新」後插件會重新載入、頁面跟著關掉，這裡把它打開回來
async function reopenPage() {
  const { reopen } = await chrome.storage.local.get('reopen');
  if (!reopen) return;
  await chrome.storage.local.remove('reopen');
  if (Date.now() - reopen.at < 120e3) openPage(reopen.page === 'easy.html' ? 'easy.html' : 'dashboard.html');
}
reopenPage();

// 每次背景程式啟動時重排一次（補建缺少的排程，並避開新載入的休市日）
schedule();

chrome.alarms.onAlarm.addListener(async (alarm) => {
  try {
    const closed = await initHolidays();
    const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
    const tradingDay = !closed[today] && ![0, 6].includes(new Date(today + 'T00:00:00Z').getUTCDay());
    if (alarm.name === DAILY) await runJob(DAILY, dailyRefresh);
    if (alarm.name === WEEKLY) await runJob(WEEKLY, weeklyNotice);
    if (alarm.name === MARGIN) await runJob(MARGIN, async (job) => {
      await noticeUpdate().catch(() => {});
      await scanEvents().catch(() => {}); // 大事拆解：只記錄，不通知
      await marginRefresh(job);
    });
    if (alarm.name === LIVE) {
      // 先排下一次再檢查，才能穩定每 30 秒一次；上一次還沒做完的話這次會略過
      chrome.alarms.create(LIVE, { when: nextLiveTime(Date.now(), closed) });
      const { min } = twClock();
      if (inSession(Date.now(), closed, 1) && min >= OPEN_MIN) await intradayCheck().catch(() => {});
      else if (tradingDay && min >= PRE_MIN && min < OPEN_MIN) await preOpenCheck().catch(() => {});
    }
  } finally {
    schedule();
  }
});

// 一次只跑一個工作；沒輪到的由 schedule() 一分鐘後再排。收盤整理還沒做完，就先不跑晚上的
// job：{ date: 該是哪一天的資料, last: 最後一次嘗試, done: 記成做完（要在發通知之前呼叫，中途被關掉也不會重複通知） }
// 工作丟出錯誤代表資料還沒到，稍後再試
async function runJob(name, fn) {
  await navigator.locks.request('tsg-job', { ifAvailable: true }, async (mine) => {
    if (!mine) return;
    const jobs = await getJobs(), now = Date.now();
    if (jobs[name] && !isLate(name, jobs[name], now)) return;
    if (name === MARGIN && isLate(DAILY, jobs[DAILY], now)) return;
    const rec = startJob(name, jobs[name], now);
    await setJob(name, rec);
    const done = () => setJob(name, { ...rec, done: true });
    try { await fn({ date: new Date(rec.due + 8 * 3600e3).toISOString().slice(0, 10), last: lastTry(rec), done }); await done(); } catch (e) { console.warn(name, e); }
  });
}

const mdOf = (d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`;
async function stockName(id) {
  const { stockinfo } = await chrome.storage.local.get('stockinfo');
  return stockinfo?.map?.[id]?.name || id;
}

async function dailyRefresh(job) {
  await initHolidays();
  const ids = await getWatchlist();
  const { alerts = {} } = await chrome.storage.sync.get('alerts');
  const flagged = [];
  const alerted = [];
  // 先抓交易所全市場資料與最新一天明細，FinMind 若尚未更新就用交易所資料補
  let detail = null;
  let mk = null;
  try {
    mk = await ensureMarket();
    detail = await ensureDetail(mk.dates.at(-1));
    // 全市場籌碼存檔（法人、本益比、外資持股）與月營收、季財報：一天一個檔，跟自選股數量無關
    await getStockInfo().catch(() => {});
    await ensureArchive(mk.dates, { budgetMs: 2 * 60000 }).catch(() => {});
    await Promise.all([ensureRevenue().catch(() => {}), ensureFinancials().catch(() => {})]);
    // 長期歷史（季報、月營收、三年本益比）：第一次沒補完就每天補一段
    await Promise.all([ensureMopsHistory({ budgetMs: 90000 }).catch(() => {}), ensurePeHistory({ budgetMs: 90000 }).catch(() => {})]);
  } catch (e) {
    // 交易所連不上時，畫面打開時會再補
  }
  // 當天的行情還沒抓到（網路剛連上、交易所沒回應、臨時休市）：先不整理，免得拿前一天的訊號再通知一次
  if (!job.last && !(detail?.date >= job.date)) throw new Error('當天的行情還沒有');
  // 大盤體質、相對強度、題材輪動：只用全市場行情，不增加查詢
  let pulse = null;
  try { pulse = pulseOf(mk, THEMES); } catch (e) { /* 行情不足時略過 */ }
  const revNews = [];
  const { revSeen = {} } = await chrome.storage.local.get('revSeen');
  // 預測：模型資料、成績板（決定哪些模型可以進三件事）
  const models = await getModels().catch(() => ({}));
  let pev = null;
  try { if (mk) { const log = await loadPredLog(), fwd = forwardFromMarket(mk); pev = evalPreds(log, fwd); await settlePreds(log, fwd); } } catch (e) { /* 略過 */ }
  const preds = {};
  const fcItems = [];
  const { stockinfo: si0 } = await chrome.storage.local.get('stockinfo');
  const ivRef = {};
  let traded = detail?.date >= job.date; // 這一天真的有開盤
  for (const id of ids) {
    try {
      const raw = await loadStock(id, { force: true });
      // 月營收：比上次看到的月份新，就列入通知（第一次只記錄、不通知）
      const rv = raw.revenue || [];
      const lr = rv.at(-1);
      if (lr) {
        const key = lr.y + '-' + lr.m;
        if (revSeen[id] && revSeen[id] !== key) {
          const ly = rv.find((x) => x.y === lr.y - 1 && x.m === lr.m);
          const pm = rv.at(-2);
          revNews.push({ id, m: lr.m, v: lr.revenue, yoy: ly ? (lr.revenue / ly.revenue - 1) * 100 : null, mom: pm ? (lr.revenue / pm.revenue - 1) * 100 : null });
        }
        revSeen[id] = key;
      }
      const a = analyze(patchData(raw, detail, id));
      const rf = refOf(a, si0?.map?.[id]?.name || id);
      if (rf) ivRef[id] = { ...rf, type: si0?.map?.[id]?.type || '' };
      if (a.empty || a.last.time < job.date) continue; // 這檔最後一天不是今天（停牌、臨時休市）：訊號是舊的
      traded = true;
      const al = alertSignals(a, alerts[id]).events;
      if (al.length) alerted.push({ id, t: al.map((x) => x.t).join('、'), close: a.last.close });
      // 指標成績單：記下今天收盤時的指標（只記最新交易日）
      if (!a.empty && detail && a.last.time === detail.date) {
        const tx = detail.idx?.taiex;
        const extra = pulse && pulse.date === a.last.time ? journalItems(pulse.rs[id], pulse.regime) : {};
        await recordDay(a.last.time, id, { ...itemsFromAnalysis(a), ...extra }, tx ? (tx[1] >= 0 ? 'u' : 'd') : null).catch(() => {});
        try {
          const fc = stockForecast(id, a, raw, models);
          const r = recordOf(fc);
          if (r && Object.keys(r).length) preds[id] = r;
          fcItems.push(...forecastItems(id, si0?.map?.[id]?.name || id, fc, pev));
        } catch (e) { /* 預測失敗不影響其他 */ }
      }
      // 只通知在本股歷史上有效或樣本不足的訊號；無效、沒有方向的不通知
      const rel = a.empty ? null : signalReliability(a.daily);
      const evs = a.empty ? [] : a.events.filter((e) => !weakSignal(rel, e) && e.key !== 'ma20up' && e.key !== 'ma20down'); // 月線穿越：七年實測之後 20 天只差 0.2% 到 0.4%，不通知
      if (evs.length || al.length) flagged.push({ id, signals: [...al, ...evs].map((s) => s.t), alert: al.length > 0 });
      for (const e of await getRelations(id)) await loadEntity(e).catch(() => {});
    } catch (e) {
      // 單檔失敗不影響其他檔，畫面打開時會再試
    }
  }
  await collectConferences({ force: true }).catch(() => {});
  await collectExRights({ force: true }).catch(() => {});
  await chrome.storage.local.set({ revSeen });
  await job.done();
  if (detail?.date) await recordPreds(detail.date, preds, { version: modelVersion(models) }).catch(() => {});
  if (revNews.length) {
    const fmtRev = (v) => (v >= 1e8 ? (v / 1e8).toFixed(2) + ' 億' : Math.round(v / 1e4).toLocaleString('en-US') + ' 萬');
    const pc = (x) => (x == null ? '–' : (x > 0 ? '+' : '') + x.toFixed(1) + '%');
    const lines = [];
    for (const x of revNews) lines.push(`${await stockName(x.id)} ${x.m} 月營收 ${fmtRev(x.v)}，年增 ${pc(x.yoy)}、月增 ${pc(x.mom)}`);
    chrome.notifications.create('rev-' + Date.now(), { type: 'basic', iconUrl: 'icons/icon128.png', title: '月營收公布', message: lines.join('\n') });
  }
  // 盤中參考價位（昨收、支撐、壓力、均量）：明天盤中檢查用
  if (Object.keys(ivRef).length) {
    const { ivRef: old = {} } = await chrome.storage.local.get('ivRef');
    await chrome.storage.session?.remove('liveRefs'); // 早上補跑時，已經算好的支撐壓力要用新資料重算
    await chrome.storage.local.set({ ivRef: { ...old, ...ivRef } });
  }
  await refreshRemote();
  await noticeAnnouncements(ids);
  await chrome.action.setBadgeBackgroundColor({ color: '#1A1A1A' });
  await chrome.action.setBadgeText({ text: flagged.length ? String(flagged.length) : '' });
  if (!traded) return; // 臨時休市，或試了三次都沒有當天的行情：不拿前一天的再通知一次
  const { notify } = await getSettings();
  // 自訂價位提醒：不管通知設定都發，因為是你自己設的
  if (alerted.length) {
    const lines = [];
    for (const x of alerted.slice(0, 4)) lines.push(`${await stockName(x.id)} 收 ${x.close}：${x.t}`);
    chrome.notifications.create('alert-' + Date.now(), { type: 'basic', iconUrl: 'icons/icon128.png', priority: 2, title: '價位提醒', message: lines.join('\n') });
  }
  // 計畫與持股追蹤：收盤判定觸發、停損、目標、到期，檢查持股風險
  const { stockinfo } = await chrome.storage.local.get('stockinfo');
  const names = Object.fromEntries(Object.entries(stockinfo?.map || {}).map(([k, v]) => [k, v.name]));
  const nameOf = (id) => names[id] || id;
  const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  let track = { events: [] };
  try {
    const anns = await collectAnnouncements().catch(() => ({}));
    track = await evaluateAll({ commit: true,
      getData: (id) => loadStock(id, { lite: !ids.includes(id), want: detail?.date }),
      patch: (id, d) => patchData(d, detail, id), analyzeFn: analyze, anns, names, today,
    });
  } catch (e) { /* 追蹤失敗不影響其他通知 */ }
  // 今天要看的三件事：持股、計畫、大盤、強度、題材、自選股訊號放在一起排序
  // 營收連續衰退、本業轉虧：自選股與持股自動檢查
  const fund = [];
  try {
    const fq = await readPrefix('fq:'), { fundSeen = {} } = await chrome.storage.local.get('fundSeen');
    const held = new Set((await getHoldings().catch(() => [])).map((h) => h.id));
    for (const id of new Set([...held, ...ids])) {
      const raw = await loadStock(id, { lite: !ids.includes(id), want: detail?.date }).catch(() => null);
      fund.push(...fundItems(id, nameOf(id), markFresh(id, fundSignals({ revenue: raw?.revenue, quarters: singles(fq, id), financial: /金融/.test((stockinfo?.map?.[id]?.industries || []).join()) }, today), fundSeen, today), { holding: held.has(id) }));
    }
    await chrome.storage.local.set({ fundSeen: trimSeen(fundSeen, today) });
  } catch (e) { /* 基本面檢查失敗不影響其他通知 */ }
  const items = [...track.events, ...fund, ...fcItems], weak = [];
  // 每晚整理的資料落後太多：放進收盤通知，免得一直看著舊資料
  try { const late = pipelineNotice((await loadUsEarnings())?.updated, lastReadyTime(), closedName); if (late.level) items.push({ pri: 2, kind: '資料', text: `每晚整理的資料已 ${late.behind} 個交易日沒更新，題材與模型是舊的` }); } catch (e) { /* 略過 */ }
  if (pulse) {
    items.push(...rsItems(ids, pulse.rs, pulse.rsPrev, nameOf));
    // 走勢掉到最弱的 10%：持股和自選股都看，剛掉進去就通知
    const { rsLow = {} } = await chrome.storage.local.get('rsLow'), held = new Set((await getHoldings().catch(() => [])).map((h) => h.id));
    weak.push(...weakItems([...new Set([...held, ...ids])], pulse.rs, rsLow, pulse.date, { held, nameOf }));
    items.push(...weak);
    await chrome.storage.local.set({ rsLow });
    items.push(...rotationItems(pulse.rotation));
  }
  for (const f of flagged) items.push({ pri: f.alert ? 2 : 3, kind: '自選股', id: f.id, name: nameOf(f.id), text: `${nameOf(f.id)}：${f.signals.slice(0, 2).join('、')}`, reasons: f.signals.slice(0, 2).map((g) => ({ g })) });
  if (mk?.dates?.at(-1) === job.date) try {
    const changes = await scanNow(mk,stockinfo?.map || {});
    if (notify && changes.length) chrome.notifications.create('scans-'+Date.now(), {
      type:'basic', iconUrl:'icons/icon128.png', title:'選股訂閱有變化',
      message:changes.map(s=>s.name+' 新進 '+s.added.length+'、退出 '+s.left.length).join('\n').slice(0,390)
    });
  } catch { /* 保留前次快照 */ }
  const brief = buildBrief(items);
  // 計畫與持股是你自己設的，不管通知開關都發；其他只在開啟通知時發
  const urgent = track.events.some((x) => x.pri <= 3) || [...fund, ...weak].some((x) => x.fresh && x.pri === 1);
  if (brief.top.length && (urgent || (notify && brief.top.some((x) => x.pri <= 3)))) {
    chrome.notifications.create('brief-' + Date.now(), {
      type: 'basic',
      iconUrl: 'icons/icon128.png',
      priority: urgent ? 2 : 0,
      title: today === job.date ? '收盤：今天要看的三件事' : `${mdOf(job.date)} 收盤：要看的三件事`, // 隔天才補跑的要寫清楚是哪一天
      message: brief.top.map((x, i) => `${i + 1}. ${x.text}`).join('\n').slice(0, 400),
    });
  }
}

// 處置股：持股被處置一定通知（處置期間要分盤撮合、大額要預收款券），自選股看通知設定。同一段處置只通知一次。
async function noticeWarn(ids, holds) {
  const w = await ensureWarn({ force: true });
  if (!w) return;
  const { warnSeen = {} } = await chrome.storage.local.get('warnSeen');
  const { notify } = await getSettings();
  const out = [];
  for (const id of new Set([...holds, ...ids])) {
    const x = warnOf(w, id);
    if (!x?.disp || warnSeen[id] === x.disp.start) continue;
    warnSeen[id] = x.disp.start;
    if (holds.has(id) || notify) out.push(`${holds.has(id) ? '［持有］' : ''}${await stockName(id)}：${warnLine({ ...x, notes: [] }, w)}`);
  }
  for (const id of Object.keys(warnSeen)) if (!w.disp[id]) delete warnSeen[id];
  await chrome.storage.local.set({ warnSeen });
  if (out.length) chrome.notifications.create('warn-' + Date.now(), { type: 'basic', iconUrl: 'icons/icon128.png', priority: 2, title: '處置股', message: out.join('\n').slice(0, 400) });
}

// GitHub 每晚整理的 ETF、總經、海外客戶，先抓好放著，打開頁面就有
const refreshRemote = () => Promise.all(['etf', 'etf-hist', 'etf-w', 'world', 'insiders'].map((k) => loadRemote(k).catch(() => null)));
// 晚上融資融券公布後：補抓融資、每日主力買賣超與 1、5 日分點，算籌碼訊號，記進成績單，有新訊號就通知
async function marginRefresh(job) {
  const ids = [...new Set([...await getWatchlist(), ...(await getHoldings().catch(() => [])).map(h => h.id)])];
  const holds = new Set((await getHoldings().catch(() => [])).map((h) => h.id));
  const detail = await readDetail().catch(() => null);
  const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  // 晚上公布的融資融券、借券補進存檔
  try { const mk = await readMarket(); await ensureArchive(mk.dates, { budgetMs: 2 * 60000 }); } catch (e) { /* 下次再補 */ }
  const { [`arc:${job.date}`]: arc } = await chrome.storage.local.get(`arc:${job.date}`);
  if (!job.last && !(arc?.ok?.twM && arc.ok.otcM)) throw new Error('當天的融資融券還沒有');
  const lines = [];
  for (const id of ids) {
    try {
      const raw = await loadStock(id);
      const pd = patchData(raw, detail, id);
      const a = analyze(pd);
      if (a.empty || a.last.time < job.date) continue; // 不是今天的資料就不再通知一次
      let brk = null;
      try { brk = await loadBroker(id, { periods: [1, 5], want: a.last.time }); } catch (e) { /* 分點網站連不上 */ }
      const ext = await loadChips(id).catch(() => null);
      const { instD, mg } = mergeChipData(pd, ext);
      const sig = chipSignals({
        inst: instStats(instD, a.daily, { hold: ext?.hold || [], issued: ext?.hold?.at(-1)?.issued || null }),
        margin: marginStats(mg, a.daily, { today, sbl: ext?.sbl || [], susp: ext?.susp || [] }),
        broker: brk ? brokerStats(brk, a.daily, { isForeign: isForeignBroker }) : null,
        lastDate: a.last.time,
      });
      await recordDay(a.last.time, id, chipJournal(sig)).catch(() => {});
      const ev = sig.filter((x) => x.kind === 'event' && x.d);
      if (ev.length) lines.push({ id, hold: holds.has(id), bear: ev.some((x) => x.d < 0), t: ev.slice(0, 2).map((x) => x.t).join('、') });
    } catch (e) { /* 單檔失敗略過 */ }
  }
  await job.done();
  await refreshRemote();
  await noticeAnnouncements(ids);
  await noticeWarn(ids, holds).catch(() => {});
  if (!lines.length) return;
  const { notify } = await getSettings();
  const urgent = lines.some((x) => x.hold && x.bear);
  if (!notify && !urgent) return;
  lines.sort((x, y) => (y.hold && y.bear) - (x.hold && x.bear) || y.bear - x.bear);
  const out = [];
  for (const x of lines.slice(0, 4)) out.push(`${x.hold ? '［持有］' : ''}${await stockName(x.id)}：${x.t}`);
  chrome.notifications.create('chips-' + Date.now(), { type: 'basic', iconUrl: 'icons/icon128.png', priority: urgent ? 2 : 0, title: `${today === job.date ? '' : `${mdOf(job.date)} `}晚間籌碼`, message: out.join('\n').slice(0, 400) });
}

// 自選股的新公司公告（重大訊息）：不受通知開關影響，因為是第一手消息
async function noticeAnnouncements(ids) {
  let list = [];
  const watched = [...new Set([...ids, ...(await getHoldings().catch(() => [])).map(h => h.id), ...(await getObserve().catch(() => []))])];
  // newAnnouncements 會更新「上次通知時間」，所以先記下時間，再找全市場的關鍵字公告
  const { annsNotified: since = 0 } = await chrome.storage.local.get('annsNotified');
  try { list = await newAnnouncements(watched); } catch (e) { return; }
  try {
    const kws = await getKeywords();
    const anns = await collectAnnouncements();
    const hits = [];
    if (since && kws.length) for (const [id, l] of Object.entries(anns)) for (const a of l) if (a.at > since && !watched.includes(id) && classify(a, kws)?.kw?.length) hits.push({ id, ...a });
    if (hits.length) {
      const lines = [];
      for (const x of hits.slice(0, 4)) lines.push(`${await stockName(x.id)}：${x.s.slice(0, 40)}`);
      chrome.notifications.create('kw-' + Date.now(), { type: 'basic', iconUrl: 'icons/icon128.png', title: `市場：關鍵字公告 ${hits.length} 則`, message: lines.join('\n') });
    }
  } catch (e) { /* 略過 */ }
  if (!list.length) return;
  const lines = [];
  for (const x of list.slice(0, 4)) lines.push(`${await stockName(x.id)}：${x.s.slice(0, 40)}`);
  chrome.notifications.create('ann-' + Date.now(), { type: 'basic', iconUrl: 'icons/icon128.png', title: `公司公告 ${list.length} 則`, message: lines.join('\n') });
}

// 記下本週末各檔的下週波動區間，下週的週報拿來對照實際收盤
async function savePredictions() {
  const preds = {};
  let wk = null;
  for (const id of await getWatchlist()) {
    try {
      const a = analyze(await loadStock(id));
      const b = !a.empty && weekBand(a.daily);
      if (b) { preds[id] = b; wk = weekKeyOf(b.date); }
    } catch (e) { /* 略過 */ }
  }
  if (wk) await chrome.storage.local.set({ ['wkPred:' + wk]: preds });
}

async function noticeUpdate() {
  const u = await checkUpdate({ current: chrome.runtime.getManifest().version, force: true });
  const { updNotified } = await chrome.storage.local.get('updNotified');
  if (!u || updNotified === u.version) return;
  await chrome.storage.local.set({ updNotified: u.version });
  chrome.notifications.create('upd-' + u.version, { type: 'basic', iconUrl: 'icons/icon128.png', title: `台股收盤速覽有新版 ${u.version}`, message: `${u.notes.slice(0, 3).join('、')}\n點這裡打開，按「現在更新」就好` });
}
async function weeklyNotice(job) {
  await loadShareholding({ force: true }).catch(() => {});
  await savePredictions().catch(() => {});
  await job.done();
  const { notify } = await getSettings();
  if (!notify) return;
  chrome.notifications.create('weekly-' + Date.now(), {
    type: 'basic',
    iconUrl: 'icons/icon128.png',
    title: '本週報告已準備好',
    message: '點這裡查看自選股週表現、族群輪動、關聯變化與下週行事曆。',
  });
}

chrome.notifications.onClicked.addListener(async (id) => {
  const { easyFirst } = await chrome.storage.local.get('easyFirst');
  if (id.startsWith('scans-')) chrome.tabs.create({url:chrome.runtime.getURL('radar.html#pick=sub')});
  else if (id.startsWith('weekly-')) chrome.tabs.create({ url: chrome.runtime.getURL('weekly.html') });
  else if (easyFirst) openPage('easy.html'); // 平常用大字版的人，通知也開大字版
  else if (id.startsWith('live-')) openPage('intraday.html');
  else chrome.tabs.create({ url: chrome.runtime.getURL('dashboard.html') });
});

// 盤中檢查（每 30 秒）：持股停損、計畫價位、提醒價、回測支撐、大盤急跌一定通知；
// 跌破支撐、帶量突破、漲跌停、大漲大跌在開啟「收盤後通知」時才通知。同一天同一檔同一件事只通知一次。
// 每則寫三件事：發生什麼、是市場還是它自己、過去碰到同樣情況收盤怎麼了。急的馬上發，不急的十分鐘內併成一則。
const PERSONAL = /^(stop|pstop|ptarget|pentry|above|below|suptest|idx)/;
const pctOf = (q) => (q?.price && q.prev ? (q.price / q.prev - 1) * 100 : null);
async function intradayCheck() {
  return navigator.locks.request('tsg-check', { ifAvailable: true }, async (mineNow) => {
    if (!mineNow) return;
    const st = await getSettings();
    if (st.intraday === false) return;
    const mine = await withRefs(await loadMine());
    if (!mine.ids.length) return;
    // 側邊欄或盤中頁剛問過就直接用；被交易所擋而放慢時，背景也跟著慢
    const snap = await refreshQuotes(mine, Math.max(25e3, (await readPace()).every - 5e3)), q = todayQuotes(snap.q);
    if (!Object.keys(q).length) return; // 沒開盤（颱風天）：交易所回的是前一天的
    const rows = rowsOf(mine, snap);
    const ix = idxEvents(q.t00, (await readTicks())?.d?.t00 || [], snap.qt || Date.now());
    if (ix.length) rows.unshift({ id: 't00', name: '大盤', price: q.t00.price, chgPct: pctOf(q.t00), events: ix });
    const { ivSeen = {} } = await chrome.storage.local.get('ivSeen');
    const { fresh, seen } = freshEvents(rows, ivSeen, twClock().date);
    if (fresh.length) await chrome.storage.local.set({ ivSeen: seen });
    // 已經漲停、跌停的，不用再說突破壓力、跌破支撐
    const limit = new Set(rows.filter((r) => r.events.some((e) => e.key.startsWith('limit'))).map((r) => r.id));
    await notifyLive(fresh.filter((x) => (PERSONAL.test(x.ev.key) || st.notify) && !(limit.has(x.id) && /^(res|sup)/.test(x.ev.key))), rows, mine, pctOf(q.t00), lagText(snap));
  });
}
async function notifyLive(fresh, rows, mine, idx, lag) {
  const box = chrome.storage.session || chrome.storage.local, c = twClock(), { livePend } = await box.get('livePend');
  const { now, batch, pend } = splitNotices(fresh, livePend, Date.now(), c.date, c.min >= CLOSE_MIN);
  if (fresh.length || batch.length) await box.set({ livePend: pend });
  if (!now.length && !batch.length) return;
  // 市場與同業的平均要問好幾次才算得出來，所以有事要通知時才去算（十分鐘內算過就用舊的），最多等 40 秒
  const base = await Promise.race([refreshBase(mine, 10 * 60e3).catch(() => null), new Promise((r) => { setTimeout(() => r(null), 40e3); })]);
  const by = Object.fromEntries(rows.map((r) => [r.id, r]));
  const show = (id, n, urgent) => chrome.notifications.create(`live-${id}-${Date.now()}`, { type: 'basic', iconUrl: 'icons/icon128.png', priority: urgent ? 2 : 1, title: n.title, message: n.message.slice(0, 400) });
  const one = (x, urgent) => { if (by[x.id]) show(x.id, liveNotice(by[x.id], x.evs, x.id === 't00' ? null : whyLive(by[x.id].chgPct, base, x.id, idx), lag), urgent); };
  for (const x of now.slice(0, 4)) one(x, x.evs.some((e) => e.pri === 1));
  const rest = [...now.slice(4), ...batch];
  if (rest.length === 1) one(rest[0], false);
  else if (rest.length) show('more', batchNotice(rest, by, idx, base, lag), false);
}
// 開盤前（08:56）：試撮碰到停損、計畫價、提醒價、支撐壓力，或台指期大漲大跌，通知一則
async function preOpenCheck() {
  const st = await getSettings(), today = twClock().date;
  const { ivPre } = await chrome.storage.local.get('ivPre');
  if (st.intraday === false || ivPre === today) return;
  const mine = await withRefs(await loadMine());
  if (!mine.ids.length) return;
  const snap = await refreshQuotes(mine, 20e3), fut = await refreshFut('day', 30e3);
  const n = preNotice(preRowsOf(mine, snap), fut?.date === today ? fut : null, { all: st.notify });
  await chrome.storage.local.set({ ivPre: today });
  if (n) chrome.notifications.create('live-pre-' + Date.now(), { type: 'basic', iconUrl: 'icons/icon128.png', priority: 1, title: n.title, message: n.message.slice(0, 400) });
}
