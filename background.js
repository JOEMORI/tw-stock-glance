// 背景：
// 1. 每個交易日台灣時間 16:40 更新自選股、關聯對象、法說會與全市場行情。
//    只有「今天新發生」的訊號才計入圖示數字與通知，持續狀態（如營收連續年增）不通知。
// 2. 每個交易日台灣時間 21:40 補抓全市場融資融券、借券與分點，算籌碼訊號（價跌資增、主力連買、隔日沖等），有新訊號就通知「晚間籌碼」。
// 3. 每週六台灣時間 09:00 更新集保大戶持股、記下各檔下週波動區間（下週週報用來對照），並通知週報已準備好。
import { getWatchlist, getSettings, getObserve, getKeywords } from './lib/storage.js';
import { classify } from './lib/intel.js';
import { collectAnnouncements } from './lib/announce.js';
import { loadStock, loadEntity, loadChips, getStockInfo } from './lib/api.js';
import { ensureArchive } from './lib/archive.js';
import { ensureWarn, warnOf, warnLine } from './lib/warn.js';
import { ensureRevenue, ensureFinancials } from './lib/exchange.js';
import { ensureMopsHistory, ensurePeHistory, readPrefix } from './lib/backfill.js';
import { analyze, weekBand, weekKeyOf, alertSignals, signalReliability, weakSignal } from './lib/indicators.js';
import { nextRefreshTime, READY, lastReadyTime } from './lib/time.js';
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
import { inSession, twClock, fetchQuotes, todayQuotes, refOf, liveBoard, planCtx, freshEvents, nextLiveTime, addTicks } from './lib/intraday.js';
import { getPlans } from './lib/tracking.js';

const DAILY = 'daily-refresh';
const WEEKLY = 'weekly-report';
const MARGIN = 'margin-refresh';
const LIVE = 'intraday-check';

function nextSaturday9(now = Date.now()) {
  const d = new Date(now);
  d.setUTCHours(1, 0, 0, 0); // 台灣時間 09:00
  while (d.getUTCDay() !== 6 || d.getTime() <= now) d.setUTCDate(d.getUTCDate() + 1);
  return d.getTime();
}

async function schedule() {
  closedNow = (await initHolidays()) || {};
  chrome.alarms.create(DAILY, { when: nextRefreshTime(Date.now()) });
  chrome.alarms.create(WEEKLY, { when: nextSaturday9() });
  chrome.alarms.create(MARGIN, { when: nextRefreshTime(Date.now(), READY.margin) });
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
    if (alarm.name === DAILY && tradingDay) await dailyRefresh();
    if (alarm.name === WEEKLY) await weeklyNotice();
    if (alarm.name === MARGIN) await noticeUpdate().catch(() => {});
    if (alarm.name === MARGIN) await scanEvents().catch(() => {}); // 大事拆解：只記錄，不通知
    if (alarm.name === MARGIN && tradingDay) await marginRefresh();
    if (alarm.name === LIVE) {
      if (inSession(Date.now(), closed, 1)) await intradayCheck().catch(() => {});
      chrome.alarms.create(LIVE, { when: nextLiveTime(Date.now(), closed) });
    }
  } finally {
    schedule();
  }
});

async function stockName(id) {
  const { stockinfo } = await chrome.storage.local.get('stockinfo');
  return stockinfo?.map?.[id]?.name || id;
}

async function dailyRefresh() {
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
    await chrome.storage.local.set({ ivRef: { ...old, ...ivRef } });
  }
  await noticeAnnouncements(ids);
  await chrome.action.setBadgeBackgroundColor({ color: '#1A1A1A' });
  await chrome.action.setBadgeText({ text: flagged.length ? String(flagged.length) : '' });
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
    track = await evaluateAll({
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
  const brief = buildBrief(items);
  // 計畫與持股是你自己設的，不管通知開關都發；其他只在開啟通知時發
  const urgent = track.events.some((x) => x.pri <= 3) || [...fund, ...weak].some((x) => x.fresh && x.pri === 1);
  if (brief.top.length && (urgent || (notify && brief.top.some((x) => x.pri <= 3)))) {
    chrome.notifications.create('brief-' + Date.now(), {
      type: 'basic',
      iconUrl: 'icons/icon128.png',
      priority: urgent ? 2 : 0,
      title: '收盤：今天要看的三件事',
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

// 晚上融資融券公布後：補抓融資、每日主力買賣超與 1、5 日分點，算籌碼訊號，記進成績單，有新訊號就通知
async function marginRefresh() {
  const ids = await getWatchlist();
  const holds = new Set((await getHoldings().catch(() => [])).map((h) => h.id));
  const detail = await readDetail().catch(() => null);
  const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  // 晚上公布的融資融券、借券補進存檔
  try { const mk = await readMarket(); await ensureArchive(mk.dates, { budgetMs: 2 * 60000 }); } catch (e) { /* 下次再補 */ }
  const lines = [];
  for (const id of ids) {
    try {
      const raw = await loadStock(id);
      const pd = patchData(raw, detail, id);
      const a = analyze(pd);
      if (a.empty) continue;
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
  await noticeAnnouncements(ids);
  await noticeWarn(ids, holds).catch(() => {});
  if (!lines.length) return;
  const { notify } = await getSettings();
  const urgent = lines.some((x) => x.hold && x.bear);
  if (!notify && !urgent) return;
  lines.sort((x, y) => (y.hold && y.bear) - (x.hold && x.bear) || y.bear - x.bear);
  const out = [];
  for (const x of lines.slice(0, 4)) out.push(`${x.hold ? '［持有］' : ''}${await stockName(x.id)}：${x.t}`);
  chrome.notifications.create('chips-' + Date.now(), { type: 'basic', iconUrl: 'icons/icon128.png', priority: urgent ? 2 : 0, title: '晚間籌碼', message: out.join('\n').slice(0, 400) });
}

// 自選股的新公司公告（重大訊息）：不受通知開關影響，因為是第一手消息
async function noticeAnnouncements(ids) {
  let list = [];
  const watched = [...new Set([...ids, ...(await getObserve().catch(() => []))])];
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
async function weeklyNotice() {
  await loadShareholding({ force: true }).catch(() => {});
  await savePredictions().catch(() => {});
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
  if (id.startsWith('weekly-')) chrome.tabs.create({ url: chrome.runtime.getURL('weekly.html') });
  else if (easyFirst) openPage('easy.html'); // 平常用大字版的人，通知也開大字版
  else chrome.tabs.create({ url: chrome.runtime.getURL('dashboard.html') });
});

// 盤中檢查（每 3 分鐘）：持股停損、計畫價位、提醒價一定通知；跌破支撐、帶量突破、漲跌停、大漲大跌在開啟「收盤後通知」時才通知。
// 同一天同一檔同一件事只通知一次。
// 個人設定的價位，加上回測支撐（想在支撐買的人等的就是這個），不管通知設定都通知
const PERSONAL = /^(stop|pstop|ptarget|pentry|above|below|suptest)/;
async function intradayCheck() {
  const st = await getSettings();
  if (st.intraday === false) return;
  const ids = await getWatchlist();
  const holds = await getHoldings().catch(() => []);
  const plans = await getPlans().catch(() => []);
  const { trackState = {}, ivRef = {}, ivSeen = {}, stockinfo } = await chrome.storage.local.get(['trackState', 'ivRef', 'ivSeen', 'stockinfo']);
  const { alerts = {} } = await chrome.storage.sync.get('alerts');
  const today = twClock().date;
  const pc = planCtx(plans, trackState, today);
  const all = [...new Set([...holds.map((h) => h.id), ...Object.keys(pc), ...ids])];
  if (!all.length) return;
  const refs = Object.fromEntries(all.map((id) => [id, ivRef[id] || { name: stockinfo?.map?.[id]?.name || id, type: stockinfo?.map?.[id]?.type || '' }]));
  const quotes = todayQuotes(await fetchQuotes([{ id: 't00', type: 'twse' }, { id: 'o00', type: 'tpex' }, ...all.map((id) => ({ id, type: refs[id].type }))]));
  // 盤中頁的走勢曲線用：沒開頁面時也每 3 分鐘記一點
  const { ivTicks } = await chrome.storage.local.get('ivTicks');
  await chrome.storage.local.set({ ivTicks: addTicks(ivTicks, quotes) });
  const rows = liveBoard(all, refs, quotes, { holdings: holds, plans: pc, alerts });
  const { fresh, seen } = freshEvents(rows, ivSeen, today);
  await chrome.storage.local.set({ ivSeen: seen });
  const send = fresh.filter((x) => PERSONAL.test(x.ev.key) || st.notify);
  if (!send.length) return;
  send.sort((x, y) => x.ev.pri - y.ev.pri);
  const price = Object.fromEntries(rows.map((r) => [r.id, r.price]));
  chrome.notifications.create('live-' + Date.now(), {
    type: 'basic', iconUrl: 'icons/icon128.png', priority: send[0].ev.pri === 1 ? 2 : 1,
    title: '盤中提醒',
    message: send.slice(0, 5).map((x) => `${x.name} ${price[x.id] ?? ''}：${x.ev.t}`).join('\n').slice(0, 400),
  });
}
