import { initScale, uiScale } from './lib/ui.js';
import { initShell } from './lib/shell.js';
initScale();
initShell();
import { getWatchlist, setWatchlist, getSettings, setSettings, getObserve, setObserve, getKeywords } from './lib/storage.js';
import { buildIntel } from './lib/intel.js';
import { loadStock, getCachedStock, getStockInfo, loadEntity, loadEntityLong, pruneCaches, loadFinancials, loadChips } from './lib/api.js';
import { ensureArchive } from './lib/archive.js';
import { readWarn, ensureWarn, warnOf, warnTag, warnLine } from './lib/warn.js';
import { entryCheck, entryBacktest, priceCheck } from './lib/entry.js';
import { PLAN_FORM, PLAN_SETTINGS, planCosts, isDefault, formSpec, priceRows, priceTableHTML, planSize, planWarnings, planHTML } from './lib/plan-ui.js';
import { fundCheck, yrsText, valuePrices } from './lib/fund.js';
import { loadQuality, earningsQuality, isFinancial } from './lib/quality.js';
import { loadChains, drivers, singles, spreadOf } from './lib/chain.js';
import { ensureMopsHistory, ensurePeHistory, readPrefix } from './lib/backfill.js';
import { ensureRevenue, ensureFinancials } from './lib/exchange.js';
import { loadBroker, loadBranchDetail, isForeignBroker, brokerPageUrl, branchPageUrl } from './lib/broker.js';
import { instStats, marginStats, brokerStats, chipSignals, chipVerdict, chipJournal, chipBriefItems, dayTraderScore, DT_LABEL, mergeChipData } from './lib/chips.js';
import { signalReliability, weakSignal, SIGNAL_DIR, epsYears, analyze, aggregate, sma, levels, breakouts, PERIODS, priceDigits, streak, kd, rsi, macd, alertSignals, quarterly } from './lib/indicators.js';
import { loadEvidence, saveEvidence, deleteEvidence, validateEvidence, evidenceOf } from './lib/evidence.js';
import { getRelations, addRelation, removeRelation, relationMetrics, entityKey, getHidden, hasBuiltin } from './lib/relations.js';
import { ensureMarket, readMarket, ensureDetail, readDetail } from './lib/market.js';
import { patchData } from './lib/patch.js';
import { loadIndex } from './lib/indexes.js';
import { reviewStock, H as REVIEW_H } from './lib/review.js';
import { recordDay, loadJournal, itemsFromAnalysis, scorecard, JKEYS, MIN_N } from './lib/journal.js';
import { THEMES, sectorTable, rankBy, peerSet, peerRows, marketSeries } from './lib/sectors.js';
import { collectConferences } from './lib/conferences.js';
import { loadCalendar, addCustomEvent, removeCustomEvent } from './lib/calendar.js';
import { loadShareholding, holdingSeries } from './lib/tdcc.js';
import { googleNews, hasCode } from './lib/gnews.js';
import { initHolidays, closedName } from './lib/holidays.js';
import { marketNotice, pipelineNotice, ACTIONS_URL } from './lib/freshness.js';
import { loadUsEarnings } from './lib/macro.js';
import { loadForeignHolding } from './lib/qfii.js';
import { collectAnnouncements } from './lib/announce.js';
import { lastReadyTime } from './lib/time.js';
import { $, esc, fmtP, fmtInt, sInt, sPct, tone, arrow, md, fmtCorr, palette, segHTML } from './lib/format.js';
import { pulseOf, journalItems } from './lib/pulse.js';
import { evaluateAll, getHoldings, savePlan, CLOSED, PLAN_STATE } from './lib/tracking.js';
import { buildBrief, rsItems, weakItems, rotationItems } from './lib/brief.js';
import { findSetups, makePlan } from './lib/nextday.js';
import { simulate } from './lib/timemachine.js';
import { volScale } from './lib/forecast.js';
import { liquidity } from './lib/market-health.js';
import { renderTimeMachine, drawFan } from './lib/timemachine-ui.js';
import { runStrategyLab } from './lib/lab-ui.js';
import { renderMonitor } from './lib/monitor-ui.js';
import { conditionScores, PARTS as COND_PARTS } from './lib/condition.js';
import { marketVols, dropRisk, volRank } from './lib/risk.js';
import { oddsCell, oddsOf, cellText } from './lib/lab.js';
import { loadOdds, loadEtf, etfChange } from './lib/lab-data.js';
import { getModels, stockForecast, recordOf, forecastItems, modelVersion } from './lib/predict.js';
import { evalPreds, loadPredLog, recordPreds, forwardFromMarket, MODELS as PMODELS, verdictOf, MIN_N as PRED_MIN } from './lib/predlog.js';
import { SECTIONS, loadLayout, applyHidden } from './lib/layout.js';
import { classify, ensureClassInfo, readClassInfo, CATEGORIES, catRank, loadBuiltin, builtinInfo, fineAll } from './lib/classify.js';
import { installStockSuggest } from './lib/stock-suggest.js';
import { initPeers } from './lib/peers-ui.js';
import { placeHTML, placeLines, officialPlaceHTML, officialLines, sideLines } from './lib/group-ui.js';
import { chartsOf } from './lib/flow-map.js';
import { tagText } from './lib/flow-ui.js';
import { shortName } from './lib/group-net.js';
import { loadCoAnns } from './lib/co-anns.js';
import { loadHistory } from './lib/ann-history.js';
import { build as buildTimeline, timelineHTML } from './lib/timeline.js';
import { loadRemote } from './lib/remote.js';
import { dataStatus, statusHTML } from './lib/data-status.js';
import { LEVELS } from './lib/tdcc.js';
import { coNums } from './lib/co-nums.js';
import { countIds, isSide, mapOf, mainPlacesOf } from './lib/group-map.js';
import { fundSignals, fundItems, markFresh, trimSeen } from './lib/fund-signals.js';
import { dayStats, decompose } from './lib/decompose.js';
import { loadEventHistory, getEventLog, activeEvents, eventsFor } from './lib/event-scan.js';
import { renderUpdate, watchUpdate, updateText } from './lib/update-ui.js';
import { buildPack, ASKS } from './lib/ai-pack.js';
import { makeBackup, applyBackup, checkBackup, summarize, toBlob, fromFile } from './lib/backup.js';
import { loadEventResults, impactOf } from './lib/event-results.js';

const LC = window.LightweightCharts;

// 可點的股票名稱：點了開啟該股的速覽
const stockLink = (id, name, cls = '') => `<a href="#${esc(id)}" class="stock-link ${cls}" data-open="${esc(id)}">${esc(name || id)}</a>`;

const state = {
  watch: [], info: {}, data: {}, an: {}, cur: null, period: 'd', settings: null, chart: null, busy: false,
  chips: {}, brk: {}, chipErr: {}, chipTab: 'inst', brkPer: 1, brkSel: null,
  rel: {}, market: null, secMode: 'theme', secPeriod: 'r5', secSel: null,
  sh: null, gn: {}, relNews: {}, cal: {}, relM: {}, confs: {}, ind: 'none', cmp: 'none', cmpData: {}, alerts: {}, hist: {}, fin: {},
};

function nameOf(id) {
  return state.info[id]?.name || id;
}

function setStatus(text, isErr = false) {
  const el = $('status');
  el.textContent = text;
  el.classList.toggle('err', isErr);
}

// ---------- 自選股 ----------
// 自選股只用一張總表呈現；頂端固定列的股票按鈕用來在看細節時快速切換
function renderWatch() {
  const ord = displayOrder();
  const ids = state.watch.includes(state.cur) || !state.cur ? ord : [...ord, state.cur];
  $('pills').innerHTML = ids.map((id) => {
    const a = state.an[id];
    const pct = a && !a.empty ? `<span class="num ${tone(a.chg)}">${sPct(a.pct, 1)}</span>` : '';
    const extra = state.watch.includes(id) ? '' : ' extra';
    return `<button type="button" class="pill${extra}" data-pick="${esc(id)}" aria-current="${id === state.cur}">${esc(nameOf(id))}${pct}</button>`;
  }).join('');
  renderOverview();
}

$('pills').addEventListener('click', (e) => {
  const b = e.target.closest('[data-pick]');
  if (b) openStock(b.dataset.pick, true);
});

$('ovList').addEventListener('click', async (e) => {
  // 修改分類：就地換成輸入框（可以選現有類別，也可以自己打）
  const ed = e.target.closest('[data-cls]');
  if (ed) {
    e.stopPropagation();
    const id = ed.dataset.cls;
    const box = ed.closest('[data-cls-box]');
    box.innerHTML = `<input class="cls-in" list="clsCats" value="${esc(clsOf(id).cat)}" aria-label="${esc(nameOf(id))} 的分類"><button type="button" class="btn" data-cls-save="${esc(id)}">儲存</button>${state.clsOv?.[id] ? `<button type="button" class="link-btn" data-cls-auto="${esc(id)}">改回自動判斷</button>` : ''}`;
    const inp = box.querySelector('input');
    inp.focus(); inp.select();
    inp.addEventListener('keydown', (k) => { if (k.key === 'Enter') saveClsOverride(id, inp.value.trim()); if (k.key === 'Escape') renderOverview(); });
    return;
  }
  const sv = e.target.closest('[data-cls-save]');
  if (sv) { e.stopPropagation(); saveClsOverride(sv.dataset.clsSave, sv.closest('[data-cls-box]').querySelector('input').value.trim()); return; }
  const au = e.target.closest('[data-cls-auto]');
  if (au) { e.stopPropagation(); saveClsOverride(au.dataset.clsAuto, null); return; }
  if (e.target.closest('[data-cls-box]')) return;
  const grp = e.target.closest('[data-grp]');
  if (grp) {
    const closed = { ...(state.ui?.ovClosed || {}) };
    closed[grp.dataset.grp] = !closed[grp.dataset.grp];
    saveUi('ovClosed', closed);
    renderOverview();
    return;
  }
  const del = e.target.closest('[data-del]');
  if (del) {
    e.stopPropagation();
    const id = del.dataset.del;
    state.watch = state.watch.filter((x) => x !== id);
    await setWatchlist(state.watch);
    if (state.cur === id && state.watch.length) selectStock(state.watch[0]);
    else renderWatch();
    renderMain();
    return;
  }
  if (e.target.closest('a, button')) return;
  const tr = e.target.closest('[data-row]');
  if (tr) openStock(tr.dataset.row, true);
});

// 側欄收合：狀態記在本機
function setSide(collapsed) {
  document.body.classList.toggle('side-collapsed', collapsed);
  chrome.storage.local.set({ sideCollapsed: collapsed }); // K 線圖會自動依新寬度重排
}
$('sideToggle').addEventListener('click', () => setSide(true));
$('sideOpen').addEventListener('click', () => setSide(false));
chrome.storage.local.get('sideCollapsed').then(({ sideCollapsed }) => document.body.classList.toggle('side-collapsed', !!sideCollapsed));

// 個股分頁：一次只看一組（走勢與體檢、籌碼、基本面與估價、新聞公告、同業與關聯、訊號準不準）。每次打開都從走勢開始
function setTab(t) {
  state.tab = t;
  for (const sec of document.querySelectorAll('#main > section[data-tab]')) sec.classList.toggle('tab-off', sec.dataset.tab !== t);
  for (const b of document.querySelectorAll('.tabs [data-tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === t));
  if (t === 'news') { renderAnns(); loadTimeline(state.cur); }
  if (t === 'fund') renderQuality(); // 財報三表只在打開這頁時查
  if (t === 'rel') renderRel(); // 只在打開這頁時算
  if (t === 'chart') window.dispatchEvent(new Event('resize')); // K 線圖藏起來時寬度是 0，切回來重排
}
document.querySelector('.tabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tab]');
  if (!b) return;
  setTab(b.dataset.tab);
  document.querySelector('.jump').scrollIntoView({ behavior: 'smooth', block: 'start' });
});
setTab('chart');

$('addForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = $('addMsg');
  const id = resolveStock($('addInput').value);
  if (!id) return (msg.textContent = '找不到「' + $('addInput').value.trim() + '」，請輸入代號或完整名稱');
  if (state.watch.includes(id)) return (msg.textContent = id + ' 已在自選股');
  if (Object.keys(state.info).length && !state.info[id]) return (msg.textContent = '查無代號 ' + id);
  state.watch.push(id);
  await setWatchlist(state.watch);
  refreshClass([id]);
  $('addInput').value = '';
  msg.textContent = '已加入 ' + nameOf(id);
  selectStock(id);
  await loadOne(id, false);
});

// 代號或名稱轉成代號：接受「2330」「2330 台積電」「台積電」，名稱只有一個符合時才採用
function resolveStock(text) {
  const t = String(text || '').trim();
  if (!t) return null;
  const m = t.toUpperCase().match(/^(\d{4,6}[A-Z]?)\b/);
  if (m) return m[1];
  const ids = Object.keys(state.info);
  const exact = ids.filter((id) => state.info[id]?.name === t);
  if (exact.length) return exact[0];
  const part = ids.filter((id) => (state.info[id]?.name || '').includes(t) && /^\d{4,6}[A-Z]?$/.test(id));
  return part.length === 1 ? part[0] : null;
}
function fillStockList() {
  const ids = Object.keys(state.info).filter((id) => /^\d{4,6}[A-Z]?$/.test(id));
  $('stockList').innerHTML = ids.map((id) => `<option value="${id} ${esc(state.info[id].name)}"></option>`).join('');
}
$('findForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const id = resolveStock($('findInput').value);
  if (!id) return setStatus('找不到「' + $('findInput').value.trim() + '」', true);
  $('findInput').value = '';
  $('findInput').blur();
  openStock(id);
});
// 從下拉選單點選時直接開啟
$('findInput').addEventListener('input', (e) => {
  if (e.inputType === 'insertReplacementText' || !e.inputType) { const id = resolveStock(e.target.value); if (id && /\s/.test(e.target.value)) $('findForm').requestSubmit(); }
});
// 鍵盤：← → 切換自選股，/ 跳到查詢框
document.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea, select, [contenteditable]') || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === '/') { e.preventDefault(); $('findInput').focus(); return; }
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  if (!state.watch.length) return;
  const ord = displayOrder();
  const i = ord.indexOf(state.cur);
  const n = ord.length;
  const next = ord[i < 0 ? 0 : (i + (e.key === 'ArrowRight' ? 1 : -1) + n) % n];
  e.preventDefault();
  openStock(next, false);
});

function selectStock(id) {
  state.cur = id;
  history.replaceState(null, '', '#' + id);
  renderWatch();
  renderMain();
  loadRelations(id);
  if (!state.an[id]) loadOne(id, false);
  if (state.scoreCur) renderScore();
  loadFin(id);
  state.brkSel = null;
  ensureChips(id);
}

// 從族群、同業、強勢股、關聯、行事曆點進來的股票（可以不在自選股）
const isStockId = (id) => /^\d{4,6}[A-Z]?$/.test(id || '');
function openStock(id, scroll = true) {
  if (!isStockId(id)) return;
  if (id !== state.cur) selectStock(id);
  if (scroll) document.getElementById('secChart').scrollIntoView({ behavior: 'smooth' });
}
document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-open]');
  if (!a) return;
  e.preventDefault();
  openStock(a.dataset.open);
});
// 網址 # 只記錄股票代號；區塊跳轉不改網址，避免把區塊名稱當成股票代號
// #2330/bt、#2330/mon 直接開到「訊號準不準」的那一格；#2330/fund 開到該分頁
const readHash = () => { const [id, sub] = decodeURIComponent(location.hash.slice(1)).split('/'); return { id: isStockId(id) ? id : null, sub: sub || '' }; };
function openSub(sub) {
  if (['ind', 'pred', 'rev', 'bt', 'mon'].includes(sub)) { setTab('score'); $('scoreTab').querySelector(`[data-v="${sub}"]`).click(); } else if (['chips', 'fund', 'news', 'rel', 'score'].includes(sub)) setTab(sub); else return;
  document.querySelector('.jump').scrollIntoView({ block: 'start' });
}
$('chartKey').addEventListener('click', (e) => { const b = e.target.closest('[data-sub]'); if (b) openSub(b.dataset.sub); });
window.addEventListener('hashchange', () => { const h = readHash(); if (h.id) openStock(h.id); openSub(h.sub); });
$('sWatch').addEventListener('click', async () => {
  if (state.watch.includes(state.cur)) return;
  state.watch.push(state.cur);
  await setWatchlist(state.watch);
  renderWatch();
  renderMain();
  await loadOne(state.cur, false); // 補抓完整資料（含新聞）
  loadOverviewCal();
});

// ---------- 關聯脈絡 ----------
async function loadRelations(id) {
  const list = await getRelations(id);
  // 有來源證據的關係：同一家公司已在清單裡就附在那張卡片，否則自己成一張
  for (const ev of evidenceOf(await loadEvidence().catch(() => []), id)) {
    const hit = list.find((e) => e.kind === ev.kind && e.id === ev.other);
    if (hit) (hit.evidence ||= []).push(ev);
    else list.push({ kind: ev.kind, id: ev.other, name: ev.name || state.info[ev.other]?.name || ev.other, rel: ev.label, why: '', evidence: [ev], evOnly: true });
  }
  state.rel[id] = list.map((e) => ({ e, series: state.rel[id]?.find((r) => entityKey(r.e) === entityKey(e))?.series || null, err: null }));
  renderRelations();
  for (const r of state.rel[id]) {
    if (r.series) continue;
    try {
      r.series = await entitySeries(r.e);
    } catch (err) {
      r.err = err.message;
    }
    if (state.cur === id) renderRelations();
  }
  await injectAuto(id);
  loadCal(id);
  loadRelNews(id);
}

// 沒有內建關聯的股票：從全市場找近 60 日走勢最接近的同業，自動列為關聯（用全市場行情，不另外查詢）
async function injectAuto(id) {
  const m = state.market;
  if (!m || m.dates.length < 30 || hasBuiltin(id) || !state.rel[id]) return;
  const hidden = await getHidden(id);
  const have = new Set(state.rel[id].map((r) => entityKey(r.e)));
  const set = peerSet(m, state.info, id), p = { sources: set.sources, ...peerRows(m, state.info, id, set.ids) };
  const top = p.rows.filter((r) => !r.self && r.corr != null && r.corr >= 0.3).sort((x, y) => y.corr - x.corr).slice(0, 3);
  for (const t of top) {
    const e = { kind: 'tw', id: t.id, name: t.name, rel: '高相關同業（自動）', why: `近 60 日走勢相關 ${t.corr.toFixed(2)}，同屬${p.sources.join('、')}`, auto: true };
    if (have.has(entityKey(e)) || hidden.has(entityKey(e))) continue;
    state.rel[id].push({ e, series: marketSeries(m, t.id), err: null });
  }
  if (state.cur === id) renderRelations();
}

function evHTML(v) {
  const src = `${v.sourceName}《${v.sourceTitle}》${v.publishedAt ? ' ' + v.publishedAt.replaceAll('-', '/') : ''}`;
  return `<span class="rel-evi"><b>${esc(v.label)}</b>${v.product ? `・${esc(v.product)}` : ''}${v.share != null ? `・占營收 ${v.share}%` : ''} <span class="tag small">${v.status === 'verified' ? '已核實' : '有來源，未核實'}</span><q>${esc(v.excerpt)}</q><span class="muted small">${v.sourceUrl ? `<a href="${esc(v.sourceUrl)}" target="_blank" rel="noopener noreferrer">${esc(src)}</a>` : esc(src)} <button type="button" class="link-btn" data-ev-del="${esc(v.id)}">刪除這筆來源</button></span></span>`;
}
function renderRelations() {
  const id = state.cur;
  if (!state.rel[id]) {
    $('relations').innerHTML = '<span class="empty">關聯資料載入中</span>';
    $('relNote').textContent = '';
    return;
  }
  const list = state.rel[id];
  const a = state.an[id];
  const ss = a && !a.empty ? a.daily.map((x) => [x.time, x.close]) : null;
  const rows = list.map((r) => ({ ...r, m: ss && r.series ? relationMetrics(ss, r.series, r.e.kind) : null }));
  state.relM[id] = rows;
  $('relations').innerHTML = rows.length
    ? rows.map(({ e, m, err }) => {
        const where = e.kind === 'us' ? '美股' : e.kind === 'fx' ? '匯率' : e.id === 'TAIEX' ? '指數' : '台股';
        const unit = e.kind === 'us' ? ' <span class="rel-unit">美元</span>' : e.kind === 'fx' ? ' <span class="rel-unit">台幣</span>' : '';
        const dg = e.kind === 'fx' ? 3 : e.id === 'TAIEX' ? 2 : null;
        const price = m
          ? `<span class="rel-price num">${fmtP(m.value, dg ?? priceDigits(m.value))}${unit}<span class="rel-chg ${tone(m.r1)}">${arrow(m.r1)}${sPct(m.r1)}</span></span>`
          : `<span class="rel-price muted small">${err ? esc(err) : '載入中'}</span>`;
        const meta = m
          ? `<span class="rel-meta num"><span>${e.kind === 'us' ? '美股 ' : ''}${md(m.date)} 收盤</span><span>5 日 <span class="${tone(m.r5)}">${sPct(m.r5, 1)}</span></span><span>相關 ${fmtCorr(m.corr)}（上週 ${fmtCorr(m.corrPrev)}）</span></span>`
          : '';
        const clickable = e.kind !== 'tw' || e.id === 'TAIEX';
        return `<div class="rel${clickable ? ' rel-click' : ''}"${clickable ? ` data-ent="${esc(JSON.stringify({ kind: e.kind, id: e.id, name: e.name, q: e.q || e.kw }))}" title="點開看走勢"` : ''}><span class="rel-tag">${esc(e.rel)} · ${where}</span>${e.kind === 'fx' || e.id === 'TAIEX' || e.auto || e.evOnly ? '' : `<span class="rel-src" title="${e.builtin ? '建立插件時依公司法說會與新聞整理，不是公司逐條確認的名單' : '你自己加的'}">${e.builtin ? '整理自法說會與新聞' : '你自己加的'}</span>`}<span class="rel-name">${e.kind === 'tw' && e.id !== 'TAIEX' ? stockLink(e.id, e.name) : esc(e.name || e.id)} <span class="rel-id num">${esc(e.id)}</span></span>${price}${meta}${e.why ? `<span class="rel-why">${esc(e.why)}</span>` : ''}${(e.evidence || []).map(evHTML).join('')}${e.evOnly ? '' : `<button type="button" class="rel-del" data-key="${esc(entityKey(e))}" aria-label="移除關聯 ${esc(e.name || e.id)}">×</button>`}</div>`;
      }).join('')
    : '<span class="empty">尚未設定關聯對象，可在下方新增</span>';
  const scored = rows.filter((r) => r.m && r.m.corr != null && r.e.kind !== 'fx').sort((x, y) => y.m.corr - x.m.corr);
  const top = scored[0];
  const weak = scored.filter((r) => Math.abs(r.m.corr) < 0.2).map((r) => r.e.name || r.e.id);
  $('relNote').textContent = top
    ? `近 60 日與 ${top.e.name || top.e.id} 連動最明顯（相關 ${fmtCorr(top.m.corr)}）。` + (weak.length ? `${weak.join('、')} 的相關係數低於 0.2，日常股價幾乎不跟著它走，關係較偏基本面而非短線連動。` : '')
    : '';
  renderHighlights();
  journalToday();
  // 關聯載入後，比較選單補上關聯對象；之前選的對象這時才出現就重畫
  const had = $('cmpSel').value;
  const pick = fillCmpSel();
  if (pick?.key !== had && a && !a.empty) renderChart(a);
}

$('relations').addEventListener('click', async (e) => {
  const ev = e.target.closest('[data-ev-del]');
  if (ev) { await deleteEvidence(ev.dataset.evDel); loadRelations(state.cur); return; }
  const b = e.target.closest('[data-key]');
  if (!b) {
    const t = e.target.closest('[data-ent]');
    if (t && !e.target.closest('a')) openEntity(JSON.parse(t.dataset.ent));
    return;
  }
  await removeRelation(state.cur, b.dataset.key);
  state.rel[state.cur] = (state.rel[state.cur] || []).filter((r) => entityKey(r.e) !== b.dataset.key);
  renderRelations();
});

$('relForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const kind = $('relKind').value;
  const id = $('relId').value.trim().toUpperCase();
  const rel = $('relRel').value.trim();
  if (!id || !rel) return;
  if (kind === 'tw' && !/^\d{4,6}[A-Z]?$/.test(id) && id !== 'TAIEX') return ($('relMsg').textContent = '台股請輸入數字代號');
  const name = $('relName').value.trim() || (kind === 'tw' ? state.info[id]?.name : '') || id;
  const ent = { kind, id, name, rel, why: $('relWhy').value.trim() };
  // 有填來源就一起檢查，不完整先提醒，不會存一半
  let evidence = null;
  if (['evSource', 'evTitle', 'evUrl', 'evExcerpt', 'evNote', 'evDate', 'evProduct', 'evShare'].some((k) => $(k).value.trim())) {
    evidence = { companyId: state.cur, relatedId: id, relatedName: name, relation: $('evType').value, sourceName: $('evSource').value, sourceTitle: $('evTitle').value, sourceUrl: $('evUrl').value, publishedAt: $('evDate').value, product: $('evProduct').value, revenueShare: $('evShare').value, excerpt: $('evExcerpt').value, verificationNote: $('evNote').value, status: $('evNote').value.trim() ? 'verified' : 'needs-review' };
    const c = validateEvidence(evidence);
    if (!c.valid) return ($('relMsg').textContent = c.errors.join('；'));
  }
  $('relMsg').textContent = '查詢 ' + id + ' 中';
  try {
    await loadEntity(ent);
  } catch (err) {
    return ($('relMsg').textContent = '查不到 ' + id + '：' + err.message);
  }
  await addRelation(state.cur, ent);
  if (evidence) await saveEvidence(evidence);
  $('relMsg').textContent = '已加入 ' + name;
  e.target.reset();
  loadRelations(state.cur);
});

// ---------- 同業與集團（lib/peers-ui.js） ----------
const peersUI = initPeers({ state, nameOf, stockLink });
// 在產業的位置（lib/flow-map.js 決定用哪張圖）
// 月營收年增與近四季毛利率：只讀已經存下來的財報
async function numsNow() {
  const [rev, fq] = await Promise.all([readPrefix('rev:'), readPrefix('fq:')]);
  if (state.numsRev !== rev || state.numsFq !== fq || state.numsInfo !== state.info) { state.nums = coNums(rev, fq, (x) => (state.info[x]?.industries || []).join('、')); state.numsRev = rev; state.numsFq = fq; state.numsInfo = state.info; }
  return state.nums;
}
// 這檔可以看的圖：人工整理的族群優先，沒有的用官方產業鏈，再沒有就列同類公司
async function chartsNow(id) {
  if (!state.chains) [state.chains] = await Promise.all([loadChains(), loadBuiltin()]);
  return chartsOf(id, { chains: state.chains, fine: (state.fine ||= fineAll(state.clsOv || {})), industries: state.info[id]?.industries || [] });
}
async function renderPlace() {
  const id = state.cur, m = state.market;
  if (!id || state.tab !== 'rel') return;
  const day = m?.dates?.length >= 30 ? `${m.dates.at(-1)}:${m.dates.length}` : null;
  const [nums, anns, charts] = await Promise.all([numsNow().catch(() => null), loadCoAnns([id]).catch(() => null), chartsNow(id).catch(() => [])]);
  if (id !== state.cur) return;
  if (day && state.placeCalc?.day !== day) state.placeCalc = { day, calc: spreadOf(m) };
  $('placeNote').textContent = day ? `行情 ${md(m.dates.at(-1))}` : '';
  const opt = { esc, sPct, tone, md, anns, nameOf, nums, mine: new Set(state.watch), calc: day ? state.placeCalc.calc : null, biz: builtinInfo(id)?.biz || '', short: shortName, mapCalc: day ? (n) => state.placeCalc.calc(countIds(mapOf(n))) : null, link: (x) => stockLink(x, nameOf(x)),
    tile: (x, cls, inner, title) => `<a href="#${esc(x)}" class="${cls}" data-open="${esc(x)}" title="${esc(title)}">${inner}</a>` };
  $('placeBody').innerHTML = mainPlacesOf(id).length ? placeHTML(id, opt) : officialPlaceHTML(id, charts, opt);
}
function renderRel() { renderPlace(); peersUI.render(); }
async function paintPlaceTag() {
  const id = state.cur, b = $('sPlace');
  if (!id) { b.hidden = true; return; }
  const l = await chartsNow(id).catch(() => []);
  if (id !== state.cur) return;
  b.hidden = !l.length;
  b.textContent = l.length ? `產業關係：${tagText(l, id, shortName)}` : '';
}
$('sPlace').addEventListener('click', () => { setTab('rel'); document.querySelector('.jump').scrollIntoView({ behavior: 'smooth', block: 'start' }); });

function applyPulse() {
  try { state.pulse = pulseOf(state.market, THEMES); } catch (e) { state.pulse = null; }
  renderOverview();
  renderHighlights();
  renderBrief();
}
// 0050 含息走勢：個股旁邊的對照
const refreshEtf = () => loadEtf(state.market?.dates?.at(-1) || '').then((x) => { state.etf = x; if (state.an[state.cur] && !state.an[state.cur].empty) renderStats(state.an[state.cur]); }).catch(() => {});
async function loadMarket() {
  state.market = await readMarket();
  refreshEtf();
  // 先用本機已有的全市場行情算大盤體質與相對強度，補齊後再算一次
  applyPulse();
  try {
    state.market = await ensureMarket({ onProgress: (t) => { if (!state.busy) setStatus(t); } });
    if (state.market.incomplete) setStatus(`全市場行情已有 ${state.market.dates.length} 天，部分日期下載失敗（交易所暫時限流），下次打開會自動補齊`);
  } catch (e) {
    setStatus('全市場行情：' + e.message, true);
  }
  renderRel();
  renderMarketStrip();
  applyPulse();
  refreshEtf();
  // 最新交易日明細（開高低收、三大法人）：Yahoo 還沒更新時補上自選股的最新一天
  try { applyDetail(await ensureDetail(state.market.dates.at(-1))); } catch (e) { /* 下次再補 */ }
  // 全市場籌碼存檔（法人、融資、本益比、借券、外資持股）與月營收、季財報：全市場一天一個檔，跟自選股數量無關
  await refreshArchive();
  journalToday();
  renderObsSide();
  radarBadge();
  // 外資持股放在全市場行情之後下載，避免同時查證交所被限流
  const ld = latestDate();
  if (ld) loadForeignHolding(ld).then((v) => { state.qfii = v || false; renderChips(); }).catch(() => {});
  if (state.cur) injectAuto(state.cur);
}

// 大盤概況：加權、櫃買、漲跌家數、外資買賣超（約略）、前一晚美股半導體、匯率
// 指數用交易所的日資料（收盤後約 14:30 就有），較長的歷史用 Yahoo
function mergeIdx(rows, id) {
  const ex = state.idxRows?.[id];
  if (!ex || !ex.length) return rows;
  if (!rows || !rows.length) return ex;
  return [...rows.filter((r) => r[0] < ex[0][0]), ...ex];
}
// 關聯對象的收盤序列；加權、櫃買指數用交易所最新資料接在較長的歷史後面
async function entitySeries(e) {
  if (e.kind !== 'tw' || (e.id !== 'TAIEX' && e.id !== 'TPEx')) return loadEntity(e);
  const ex = (await loadIndex(e.id)) || [];
  let base = [];
  try { base = await loadEntity(e); } catch (err) { if (!ex.length) throw err; }
  const exS = ex.map((x) => [x[0], x[4]]);
  return exS.length ? [...base.filter((x) => x[0] < exS[0][0]), ...exS] : base;
}
async function loadMarketStrip(force = false) {
  state.idxRows = state.idxRows || {};
  for (const [key, id] of [['taiex', 'TAIEX'], ['tpex', 'TPEx']]) {
    const rows = await loadIndex(id, { force });
    if (rows) { state.idxRows[id] = rows; state.mkt = state.mkt || {}; state.mkt[key] = rows.map((r) => [r[0], r[4]]); renderMarketStrip(); if (key === 'taiex') renderWatch(); }
  }
  const ents = [
    { key: 'taiex', e: { kind: 'tw', id: 'TAIEX' } },
    { key: 'tpex', e: { kind: 'tw', id: 'TPEx' } },
    { key: 'soxx', e: { kind: 'us', id: 'SOXX' } },
    { key: 'usd', e: { kind: 'fx', id: 'USD' } },
  ];
  state.mkt = state.mkt || {};
  for (const x of ents) {
    if (state.idxRows[x.e.id]) continue; // 交易所已有指數資料
    try { state.mkt[x.key] = await loadEntity(x.e); } catch (e) { /* 單項失敗略過 */ }
    renderMarketStrip();
  }
  if (state.cur) renderHighlights();
  // 匯率與原物料（第二列）
  for (const x of COMMOD) {
    try { state.mkt[x.key] = await loadEntity(x.e); } catch (e) { /* 單項失敗略過 */ }
    renderMarketStrip();
  }
}
// 匯率與原物料（都來自 Yahoo 財經）；黃金用國際金價，白銀、銅、原油用美國 ETF 代表
const COMMOD = [
  { key: 'jpy', label: '日圓／台幣', dg: 4, e: { kind: 'fx', id: 'JPY', name: '日圓／台幣', q: '日圓 匯率' } },
  { key: 'eur', label: '歐元／台幣', dg: 3, e: { kind: 'fx', id: 'EUR', name: '歐元／台幣', q: '歐元 匯率' } },
  { key: 'cny', label: '人民幣／台幣', dg: 3, e: { kind: 'fx', id: 'CNY', name: '人民幣／台幣', q: '人民幣 匯率' } },
  { key: 'gold', label: '黃金（美元／盎司）', dg: 2, e: { kind: 'gold', id: 'GOLD', name: '國際金價', q: '國際金價 黃金' } },
  { key: 'slv', label: '白銀（SLV）', dg: 2, e: { kind: 'us', id: 'SLV', name: '白銀 ETF（SLV）', q: '白銀 價格' } },
  { key: 'cper', label: '銅（CPER）', dg: 2, e: { kind: 'us', id: 'CPER', name: '銅 ETF（CPER）', q: '銅價' } },
  { key: 'uso', label: '原油（USO）', dg: 2, e: { kind: 'us', id: 'USO', name: '原油 ETF（USO）', q: '國際油價 原油' } },
];

function renderMarketStrip() {
  const m = state.mkt || {};
  const chg = (s, dg = 2) => {
    if (!s || s.length < 2) return '–';
    const n = s.length;
    const d = s[n - 1][1] - s[n - 2][1];
    const r = (s[n - 1][1] / s[n - 2][1] - 1) * 100;
    return `<b>${fmtP(s[n - 1][1], dg)}</b> <span class="${tone(r)}">${arrow(r)}${d > 0 ? '+' : d < 0 ? '−' : ''}${fmtP(Math.abs(d), dg)}（${sPct(r)}）</span>`;
  };
  let taiex = m.taiex;
  const dx = state.detail?.idx?.taiex;
  if (dx && (!taiex?.length || state.detail.date > taiex.at(-1)[0])) taiex = [['', dx[0] - dx[1]], [state.detail.date, dx[0]]]; // 用交易所公布的漲跌點數
  const items = [['加權指數', chg(taiex), { kind: 'tw', id: 'TAIEX', name: '加權指數' }], ['櫃買指數', chg(m.tpex), { kind: 'tw', id: 'TPEx', name: '櫃買指數' }]];
  const mk = state.market;
  if (mk && mk.dates.length) {
    const last = mk.prices[mk.prices.length - 1];
    let up = 0, dn = 0, flat = 0;
    for (const v of Object.values(last)) { const r = v[2]; if (r > 0) up++; else if (r < 0) dn++; else flat++; }
    items.push([`漲跌家數 ${md(mk.dates.at(-1))}`, `<span class="up">漲 ${up}</span> · <span class="down">跌 ${dn}</span> · 平 ${flat}`]);
    const inst = mk.inst[mk.inst.length - 1];
    if (inst && mk.instDates.at(-1) === mk.dates.at(-1)) {
      let v = 0;
      for (const [id, net] of Object.entries(inst)) if (last[id]) v += net * last[id][0];
      const yi = v / 1e5;
      items.push(['外資買賣超（約）', `<b class="${tone(yi)}">${sInt(yi)} 億</b>`]);
    }
  }
  if (m.soxx) items.push(['美股半導體 ETF 前一晚', chg(m.soxx), { kind: 'us', id: 'SOXX', name: '美股半導體 ETF（SOXX）', q: '費城半導體 OR SOXX 半導體股' }]);
  if (m.usd) items.push(['美元／台幣', chg(m.usd, 3), { kind: 'fx', id: 'USD', name: '美元／台幣', q: '新台幣 匯率 美元' }]);
  const html = (list) => list.map(([k, v, e]) => (e
    ? `<button type="button" class="it it-click" data-ent="${esc(JSON.stringify(e))}" title="點開看走勢"><span>${k}</span><span>${v}</span></button>`
    : `<span class="it"><span>${k}</span><span>${v}</span></span>`)).join('');
  $('market').innerHTML = html(items);
  const c2 = COMMOD.filter((x) => m[x.key]).map((x) => [x.label, chg(m[x.key], x.dg), x.e]);
  $('market2').innerHTML = c2.length ? '<span class="mkt-h">匯率與原物料</span>' + html(c2) : '';
}

// ---------- 資料 ----------
const patchOne = (id, data) => patchData(data, state.detail, id);
function analyzeOne(id) {
  const data = state.data[id];
  if (!data) return;
  const pd = patchOne(id, data);
  const a = withAlerts(analyze(pd), id);
  if (a && pd.patched) a.patched = pd.patched;
  state.an[id] = a;
}
// 交易所明細到手後，重算所有已載入的股票
function applyDetail(d) {
  if (!d) return;
  state.detail = d;
  for (const id of Object.keys(state.data)) analyzeOne(id);
  renderWatch();
  renderOverview();
  renderAsOf();
  if (state.cur) renderMain();
  renderMarketStrip();
}

// 存檔、營收、財報更新後重新組合每檔資料（不必重抓股價）
async function reassemble() {
  state.peerFund = {};
  for (const id of Object.keys(state.data)) { const c = await getCachedStock(id); if (c) { state.data[id] = c; analyzeOne(id); } }
  renderWatch(); renderOverview(); if (state.cur) renderMain(); journalToday(); renderBrief();
}
async function refreshArchive() {
  // 營收與財報（交易所開放資料，幾秒就好）不必等籌碼存檔（第一次要幾分鐘），先做先顯示
  const side = (async () => {
    const before = await chrome.storage.local.get(['revAt', 'finAt']);
    await Promise.all([ensureRevenue(), ensureFinancials()]);
    const after = await chrome.storage.local.get(['revAt', 'finAt']);
    if (before.revAt !== after.revAt || before.finAt !== after.finAt) {
      state.fin = {};
      await reassemble();
      prefetchFin();
    }
    // 三年季報與兩年月營收（公開資訊觀測站，和證交所不同主機，可以同時補；第一次約 4 分鐘）
    const h = await ensureMopsHistory({ onProgress: (t) => { state.bfMsg = t; renderFundNote(); } });
    state.bfMsg = '';
    renderFundNote();
    if (h.wrote) {
      state.fin = {};
      state.peerFund = {};
      await reassemble();
      prefetchFin();
    }
  })().catch(() => {});
  try {
    const r = await ensureArchive(state.market?.dates || [], { onProgress: (t) => { if (!state.busy) setStatus(t); } });
    if (r.fetched || !state.arcDone) {
      state.arcDone = true;
      await reassemble();
      if (!state.busy) setStatus('全市場籌碼已更新');
    }
  } catch (e) { /* 下次再補 */ }
  // 三年本益比（每週一天）：等籌碼存檔補完再查證交所，避免一起被限流
  try {
    const r = await ensurePeHistory({ onProgress: (t) => { state.peMsg = t; if (!state.busy) setStatus(t); renderFundNote(); } });
    state.peMsg = '';
    renderFundNote();
    if (r.wrote) {
      await reassemble();
      if (!state.busy) setStatus(r.done ? '三年本益比已補齊' : '本益比歷史補了一部分，下次打開繼續');
    }
  } catch (e) { /* 下次再補 */ }
  await side;
}

async function loadOne(id, force) {
  try {
    const data = await loadStock(id, { force, lite: !state.watch.includes(id), want: state.detail?.date });
    state.data[id] = data;
    analyzeOne(id);
    if (data.error && state.an[id]?.patched) return null; // Yahoo 失敗但交易所已補上最新一天
    return data.error ? id + '：' + data.error + '（顯示上次資料）' : null;
  } catch (e) {
    return nameOf(id) + '：' + e.message;
  } finally {
    renderWatch();
    if (id === state.cur) renderMain();
  }
}

async function refreshAll(force) {
  if (state.busy) return;
  state.busy = true;
  $('refresh').disabled = true;
  const errors = [];
  // 目前看的股票先更新，其餘兩檔一組同時更新
  const order = [...state.watch].sort((x, y) => (x === state.cur ? -1 : y === state.cur ? 1 : 0));
  let done = 0;
  setStatus(`更新中 0/${order.length}`);
  for (let i = 0; i < order.length; i += 2) {
    const res = await Promise.all(order.slice(i, i + 2).map((id) => loadOne(id, force).finally(() => setStatus(`更新中 ${++done}/${order.length}`))));
    for (const err of res) if (err) errors.push(err);
  }
  state.busy = false;
  $('refresh').disabled = false;
  const times = Object.values(state.data).map((d) => d.fetchedAt).filter(Boolean);
  const t = times.length ? new Date(Math.max(...times)) : null;
  if (errors.length) setStatus(errors[0] + (errors.length > 1 ? ` 等 ${errors.length} 項` : ''), true);
  else {
    const last = latestDate();
    const gap = marketNotice(last, lastReadyTime(), closedName).status;
    setStatus((t ? '更新於 ' + t.toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' }) : '') + (gap ? `・${gap}` : ''));
  }
  renderStale();
  renderAsOf();
  renderOverview();
  loadOverviewCal();
  renderBrief();
}

// 資料落後就直接寫在最上面，不要讓人看著舊資料做決定
async function renderStale() {
  const last = latestDate(), exp = lastReadyTime();
  const out = [];
  if (last) out.push(marketNotice(last, exp, closedName).text);
  const e = await loadUsEarnings().catch(() => null); // 每晚都會重寫，拿它的時間當作排程有沒有跑
  const p = pipelineNotice(e?.updated, exp, closedName);
  if (p.text) out.push(`${p.text}<a href="${ACTIONS_URL}" target="_blank" rel="noopener">看排程狀態</a>`);
  const list = out.filter(Boolean);
  $('staleBar').hidden = !list.length;
  $('staleBar').innerHTML = list.map((x) => `<p>${x}</p>`).join('');
}
function latestDate() {
  const dates = Object.values(state.an).filter((a) => a && !a.empty).map((a) => a.last.time);
  return dates.length ? dates.sort().at(-1) : null;
}
function renderAsOf() {
  const d = latestDate();
  $('asof').textContent = d ? d.replaceAll('-', '/') : '';
}

// 近 n 個交易日的報酬（%，已還原除息）
const backPct = (a, n) => { const d = a?.daily, L = d?.length || 0; return L > n ? (d[L - 1].close / d[L - 1 - n].close - 1) * 100 : null; };

function renderStats(a) {
  const dg = priceDigits(a.last.close);
  const ps = a.priceStreak, r60 = backPct(a, 60), e60 = etfChange(state.etf, a.daily?.at(-61)?.time, a.last.time);
  const stats = [
    ['資料日期', a.last.time.replaceAll('-', '/'), ''],
    ['昨收', fmtP(a.prev.close, dg), ''],
    ['振幅', sPct(((a.last.high - a.last.low) / a.prev.close) * 100).replace('+', ''), ''],
    ['成交量 / 昨量（張）', fmtInt(a.last.volume) + ' / ' + fmtInt(a.prev.volume), ''],
    ['連漲連跌', ps.dir === 0 ? '平盤' : (ps.dir > 0 ? '連漲 ' : '連跌 ') + ps.n + ' 天', tone(ps.dir)],
    ...(r60 == null ? [] : e60 == null ? [['近 60 日', sPct(r60, 1), tone(r60)]] : [['近 60 日（0050）', `${sPct(r60, 1)}（${sPct(e60, 1)}）`, tone(r60)]]),
  ];
  $('stats').innerHTML = stats.map(([k, v, c]) => `<div class="stat"><span class="muted small">${k}</span><b class="${c}">${esc(v)}</b></div>`).join('');
}

// ---------- 主畫面 ----------
function renderMain() {
  const id = state.cur;
  const a = id ? state.an[id] : null;
  if (!id) {
    $('sName').textContent = '請先新增自選股';
    return;
  }
  const info = state.info[id];
  $('sName').textContent = nameOf(id);
  $('sWatch').hidden = state.watch.includes(id);
  $('sObs').hidden = state.watch.includes(id) || (state.observe || []).includes(id);
  paintPlaceTag();
  $('sMeta').textContent = [id, info ? (info.type === 'twse' ? '上市' : info.type === 'tpex' ? '上櫃' : info.type) : '', info?.industries?.join('、')].filter(Boolean).join(' · ');
  // 還沒有這檔的行情時把下面整個藏起來，免得新的名稱底下還是前一檔的內容
  document.body.classList.toggle('no-stock', !a || !!a.empty);
  if (!a || a.empty) {
    $('sClose').textContent = '';
    $('sChg').className = 'muted';
    $('sChg').textContent = a?.empty ? '查無行情資料' : '資料載入中，約數秒';
    renderKeyNums();
    return;
  }
  const dg = priceDigits(a.last.close);
  $('sClose').textContent = fmtP(a.last.close, dg);
  $('sChg').className = 'num ' + tone(a.chg);
  $('sChg').textContent = `${arrow(a.chg)}${a.chg > 0 ? '+' : a.chg < 0 ? '−' : ''}${fmtP(Math.abs(a.chg), dg)}（${sPct(a.pct)}）`;

  renderStats(a);
  renderKeyNums();

  renderChart(a);
  renderChips();
  renderRevenue(a);
  renderNews(a);
  renderRelations();
  renderRel();
  renderCalendar();
  renderValuation(a);
  renderShareholding();
  renderHighlights();
  renderReview();
  renderEntry();
  renderForecast();
  renderAlertForm();
  renderFinancials();
  renderFund();
}

function renderChart(a) {
  const cfg = PERIODS[state.period];
  const c = aggregate(a.daily, state.period);
  const dg = priceDigits(a.last.close);
  const col = palette();
  if (state.chart) state.chart.remove();
  const el = $('chart');
  el.classList.toggle('with-ind', state.ind !== 'none');
  $('indSeg').innerHTML = segHTML([{ l: '無', v: 'none' }, { l: 'KD', v: 'kd' }, { l: 'MACD', v: 'macd' }, { l: 'RSI', v: 'rsi' }], state.ind);
  const chart = LC.createChart(el, {
    autoSize: true,
    layout: { background: { type: 'solid', color: '#FFFFFF' }, textColor: '#5C5C5C', fontFamily: getComputedStyle(document.body).fontFamily, fontSize: Math.round(12 * uiScale()) },
    grid: { vertLines: { color: '#F3F1EC' }, horzLines: { color: '#F3F1EC' } },
    rightPriceScale: { borderColor: '#E2E0DA' },
    timeScale: { borderColor: '#E2E0DA', rightOffset: 4 },
    crosshair: { mode: LC.CrosshairMode.Normal },
    localization: { locale: 'zh-TW', dateFormat: 'yyyy/MM/dd' },
  });
  state.chart = chart;
  const priceFormat = { type: 'price', precision: dg, minMove: Math.pow(10, -dg) };
  const candle = chart.addSeries(LC.CandlestickSeries, {
    upColor: col.up, downColor: col.down, wickUpColor: col.up, wickDownColor: col.down, borderVisible: false, priceFormat, priceLineVisible: false,
  });
  candle.setData(c.map((x) => ({ time: x.time, open: x.open, high: x.high, low: x.low, close: x.close })));
  candle.priceScale().applyOptions({ scaleMargins: { top: 0.06, bottom: 0.24 } });

  const vol = chart.addSeries(LC.HistogramSeries, { priceScaleId: 'vol', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false });
  chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
  vol.setData(c.map((x) => ({ time: x.time, value: x.volume, color: (x.close >= x.open ? col.up : col.down) + '73' })));

  const maMaps = cfg.ma.map((n, i) => {
    const s = chart.addSeries(LC.LineSeries, { color: col.ma[i], lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, priceFormat });
    const data = sma(c, n);
    s.setData(data);
    return { n, map: new Map(data.map((d) => [d.time, d.value])) };
  });

  // 預測錐：日 K 才畫，往右延伸 5 個交易日（基準 80% 區間與中位數；有 Kronos 時加畫它的中位數路徑）
  const fc = state.period === 'd' ? fcOf(state.cur) : null;
  if (fc?.base) {
    const fut = [];
    const t = new Date(c.at(-1).time + 'T00:00:00Z');
    while (fut.length < fc.base.H) { t.setUTCDate(t.getUTCDate() + 1); const d = t.toISOString().slice(0, 10); if (t.getUTCDay() % 6 && !closedName(d)) fut.push(d); }
    const c0 = c.at(-1).close;
    const mk = (pick, opt) => {
      const s = chart.addSeries(LC.LineSeries, { lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, priceFormat, ...opt });
      s.setData([{ time: c.at(-1).time, value: c0 }, ...fut.map((tm, k) => ({ time: tm, value: c0 * pick(k) }))]);
    };
    mk((k) => fc.base.qd[k][0], { color: '#9A968C', lineStyle: LC.LineStyle.Dotted });
    mk((k) => fc.base.qd[k][4], { color: '#9A968C', lineStyle: LC.LineStyle.Dotted });
    mk((k) => fc.base.qd[k][2], { color: '#5C5C5C', lineStyle: LC.LineStyle.Dashed });
    const kl = fc.kronosLine;
    if (kl) {
      const sr = chart.addSeries(LC.LineSeries, { color: '#D97706', lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, priceFormat });
      sr.setData([{ time: kl.date, value: kl.c0 }, ...kl.pts.map((p, k) => ({ time: p.time || fut[k - kl.ago], value: p.value }))].filter((p) => p.time && p.time >= c[0].time));
    }
  }
  const lv = levels(c, cfg.k, cfg.win);
  // 圖內不放文字：價格標在右側價格軸，名稱（壓力、支撐）貼在價格軸外側
  const tags = [];
  const line = (z, name, strong) => { if (!z) return; candle.createPriceLine({ price: z.price, color: strong ? '#1A1A1A' : '#9A968C', lineWidth: 1, lineStyle: strong ? LC.LineStyle.Dashed : LC.LineStyle.Dotted, axisLabelVisible: true, title: '' }); tags.push({ price: z.price, name, strong }); };
  line(lv.res, '壓力', true); line(lv.sup, '支撐', true); line(lv.res2, '壓力 2', false); line(lv.sup2, '支撐 2', false);
  const placeTags = () => {
    const box = $('lvTags');
    const pos = tags.map((t) => ({ ...t, y: candle.priceToCoordinate(t.price) })).filter((t) => t.y != null).sort((x, y) => x.y - y.y);
    // 標籤太近時往下推，避免重疊
    const h = 20 * uiScale();
    for (let i = 1; i < pos.length; i++) if (pos[i].y - pos[i - 1].y < h) pos[i].y = pos[i - 1].y + h;
    box.innerHTML = pos.map((t) => `<span class="${t.strong ? 'on' : ''}" style="top:${t.y - h / 2}px">${t.name}</span>`).join('');
  };
  state.placeTags = placeTags;
  chart.timeScale().subscribeVisibleLogicalRangeChange(() => requestAnimationFrame(placeTags));
  const bk = breakouts(c, cfg.look);
  // 標記一律不加文字，滑到那根 K 棒時在上方資訊列說明
  const marks = bk.map((b) => ({
    time: b.time,
    position: b.type === 'up' ? 'aboveBar' : 'belowBar',
    color: b.type === 'up' ? col.up : col.down,
    shape: b.type === 'up' ? 'arrowUp' : 'arrowDown',
  }));
  const evAt = new Map();
  const note = (t, txt) => evAt.set(t, [...(evAt.get(t) || []), txt]);
  for (const b of bk) note(b.time, b.type === 'up' ? '▲ 帶量突破' : '▼ 跌破');
  for (const ev of chartEvents(a, c)) { marks.push({ time: ev.time, position: 'belowBar', color: '#5C5C5C', shape: 'circle', size: 0.6 }); note(ev.time, '● ' + ev.text); }
  marks.sort((x, y) => (x.time < y.time ? -1 : x.time > y.time ? 1 : 0));
  LC.createSeriesMarkers(candle, marks);
  const n = c.length;
  const indLegend = addIndicator(chart, c, col, dg);
  chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, n - cfg.show), to: n + 3 });
  requestAnimationFrame(() => requestAnimationFrame(placeTags));

  const legend = (i) => {
    const x = c[i];
    if (!x) return;
    const pc = i > 0 ? c[i - 1].close : x.open;
    const mas = maMaps.map((m, k) => { const v = m.map.get(x.time); return `<span class="m${k + 1}">MA${m.n} ${v == null ? '–' : fmtP(v, dg)}</span>`; }).join('');
    $('legend').innerHTML = `<span>${x.time.replaceAll('-', '/')}</span><span>開 <b>${fmtP(x.open, dg)}</b></span><span>高 <b>${fmtP(x.high, dg)}</b></span><span>低 <b>${fmtP(x.low, dg)}</b></span><span>收 <b class="${tone(x.close - pc)}">${fmtP(x.close, dg)}</b></span><span>量 <b>${fmtInt(x.volume)}</b> 張</span>${mas}${evAt.has(x.time) ? `<span class="ev">${esc(evAt.get(x.time).join('、'))}</span>` : ''}`;
  };
  legend(n - 1);
  indLegend(c[n - 1]?.time);
  chart.subscribeCrosshairMove((p) => {
    const i = p && p.logical != null ? Math.round(p.logical) : n - 1;
    const k = i >= 0 && i < n ? i : n - 1;
    legend(k);
    indLegend(c[k]?.time);
  });

  drawCompare(chart, c, cfg, dg);
  // 圖例：每種線是什麼。預測線只在日 K 畫
  const unit = { d: '日', w: '週', m: '月' }[state.period] || '日';
  const sw = (style, color, w = 2) => `<i class="ck-sw" style="border-top:${w}px ${style} ${color}"></i>`;
  const maName = (n) => (state.period === 'd' && n === 20 ? '20 日線（月線）' : state.period === 'd' && n === 60 ? '60 日線（季線）' : `${n} ${unit}線`);
  const keyRows = [`<div class="ck-row"><span class="ck-h">均線</span>${cfg.ma.map((n, i) => `<span>${sw('solid', `var(--ma${i + 1})`)}${maName(n)}</span>`).join('')}<span class="ck-h2">壓力支撐</span><span>${sw('dashed', '#1A1A1A', 1)}第一道</span><span>${sw('dotted', '#9A968C', 1)}第二道</span></div>`];
  if (fc?.base) keyRows.push(`<div class="ck-row"><span class="ck-h">未來 5 天預測</span><span>${sw('dotted', '#9A968C', 2)}80% 機率範圍（只看過去波動）</span><span>${sw('dashed', '#5C5C5C', 1)}範圍的中間值</span>${fc.kronosLine ? `<span>${sw('solid', '#D97706', 3)}Kronos 模型預測路徑（${md(fc.kronosLine.date)} 收盤後算的）</span>` : ''}<span class="muted">${fc.kronosLine ? '兩組預測方向不同時，代表方向不明確；' : ''}準不準看<button type="button" class="link-btn" data-sub="pred">預測模型的成績</button></span></div>`);
  $('chartKey').innerHTML = keyRows.join('');
  $('chartNote').textContent = (a.patched ? `最新一天（${md(a.patched)}）的行情與三大法人來自交易所，Yahoo 尚未更新。` : '') + `價格已還原除權息。壓力與支撐取自最近 ${cfg.win} 根 K 棒的轉折點。▲ 帶量突破${cfg.lookText}高點，▼ 跌破${cfg.lookText}低點，● 除權息、法說會、關聯公司財報；滑到 K 棒上看說明。`;
}

// ---------- 美股、匯率、指數走勢視窗 ----------
$('market2').addEventListener('click', (e) => {
  const t = e.target.closest('[data-ent]');
  if (t) openEntity(JSON.parse(t.dataset.ent));
});
$('market').addEventListener('click', (e) => {
  const t = e.target.closest('[data-ent]');
  if (t) openEntity(JSON.parse(t.dataset.ent));
});
$('entClose').addEventListener('click', () => $('entDlg').close());
$('entDlg').addEventListener('click', (e) => { if (e.target === $('entDlg')) $('entDlg').close(); });
$('entDlg').addEventListener('close', () => { if (state.entChart) { state.entChart.remove(); state.entChart = null; } });
$('entSeg').addEventListener('click', (e) => {
  const b = e.target.closest('[data-v]');
  if (!b || !state.ent) return;
  state.entRange = b.dataset.v;
  drawEntity();
});

async function openEntity(e) {
  state.ent = { e, rows: null };
  state.entRange = state.entRange || '1y';
  const kindText = e.kind === 'us' ? '美國 ETF／股票' : e.kind === 'fx' ? '匯率' : e.kind === 'gold' ? '走勢圖以黃金 ETF（GLD）代表' : '指數';
  $('entName').innerHTML = `${esc(e.name || e.id)} <span class="muted small">${esc(e.id)} · ${kindText}</span>`;
  $('entQuote').textContent = '載入中';
  $('entStats').innerHTML = '';
  $('entNote').textContent = '';
  $('entNews').innerHTML = '<li class="empty">載入中</li>';
  if (!$('entDlg').open) $('entDlg').showModal();
  try {
    state.ent.rows = await loadEntityLong(e);
  } catch (err) {
    if (!state.idxRows?.[e.id]) { $('entQuote').textContent = '載入失敗：' + err.message; return; }
    state.ent.rows = null;
  }
  if (e.kind === 'tw' && state.idxRows?.[e.id]) state.ent.rows = mergeIdx(state.ent.rows, e.id);
  if (state.ent?.e !== e) return;
  drawEntity();
  googleNews(e.q || e.name || e.id, { days: 7, limit: 8 })
    .then((items) => { if (state.ent?.e === e) $('entNews').innerHTML = items.length ? items.map((n) => `<li><a href="${esc(n.link)}" target="_blank" rel="noopener">${esc(n.title)}</a> <span class="muted small">${esc(n.source || '')} ${n.date ? md(toLocal(n.date)) : ''}</span></li>`).join('') : '<li class="empty">近 7 天沒有相關新聞</li>'; })
    .catch(() => { $('entNews').innerHTML = '<li class="empty">新聞載入失敗</li>'; });
}

function drawEntity() {
  const { e, rows } = state.ent || {};
  if (!rows || !rows.length) return;
  const ranges = [{ l: '3 個月', v: '3m', n: 63 }, { l: '1 年', v: '1y', n: 250 }, { l: '2 年', v: '2y', n: 1e9 }];
  $('entSeg').innerHTML = segHTML(ranges.map(({ l, v }) => ({ l, v })), state.entRange);
  const fx = e.kind === 'fx';
  const dg = fx ? 3 : 2;
  const n = rows.length;
  const last = rows[n - 1];
  const prev = rows[n - 2] || last;
  const d = last[4] - prev[4];
  const r = (last[4] / prev[4] - 1) * 100;
  $('entQuote').innerHTML = `<b class="ent-px">${fmtP(last[4], dg)}</b> <span class="${tone(r)}">${arrow(r)}${d > 0 ? '+' : d < 0 ? '−' : ''}${fmtP(Math.abs(d), dg)}（${sPct(r)}）</span> <span class="muted small">${last[0].replaceAll('-', '/')} ${e.kind === 'us' ? '美國時間收盤' : '收盤'}</span>`;
  const ch = (k) => (n > k ? (last[4] / rows[n - 1 - k][4] - 1) * 100 : null);
  const yr = rows.slice(-250);
  const hi = Math.max(...yr.map((x) => x[2]));
  const lo = Math.min(...yr.map((x) => x[3]));
  const rel = (state.relM[state.cur] || []).find((x) => x.e.kind === e.kind && x.e.id === e.id);
  const stats = [['5 日', ch(5)], ['20 日', ch(20)], ['60 日', ch(60)], ['1 年', ch(250)]].map(([k, v]) => [k, sPct(v, 1), tone(v)]);
  stats.push(['52 週高／低', `${fmtP(hi, dg)} / ${fmtP(lo, dg)}`, '']);
  stats.push(['距 52 週高', sPct((last[4] / hi - 1) * 100, 1), '']);
  if (rel?.m) stats.push([`與 ${nameOf(state.cur)} 相關`, fmtCorr(rel.m.corr), '']);
  $('entStats').innerHTML = stats.map(([k, v, c]) => `<div class="stat"><span class="muted small">${k}</span><b class="${c}">${esc(v)}</b></div>`).join('');
  const show = ranges.find((x) => x.v === state.entRange).n;
  const data = rows.slice(-show);
  if (state.entChart) state.entChart.remove();
  const col = palette();
  const chart = LC.createChart($('entChart'), {
    autoSize: true,
    layout: { background: { type: 'solid', color: '#FFFFFF' }, textColor: '#5C5C5C', fontFamily: getComputedStyle(document.body).fontFamily, fontSize: Math.round(12 * uiScale()) },
    grid: { vertLines: { color: '#F3F1EC' }, horzLines: { color: '#F3F1EC' } },
    rightPriceScale: { borderColor: '#E2E0DA' },
    timeScale: { borderColor: '#E2E0DA' },
    localization: { locale: 'zh-TW', dateFormat: 'yyyy/MM/dd' },
  });
  state.entChart = chart;
  const priceFormat = { type: 'price', precision: dg, minMove: Math.pow(10, -dg) };
  if (fx) {
    const s = chart.addSeries(LC.LineSeries, { color: '#1A1A1A', lineWidth: 2, priceFormat, priceLineVisible: false });
    s.setData(data.map((x) => ({ time: x[0], value: x[4] })));
  } else {
    const s = chart.addSeries(LC.CandlestickSeries, { upColor: col.up, downColor: col.down, borderUpColor: col.up, borderDownColor: col.down, wickUpColor: col.up, wickDownColor: col.down, priceFormat, priceLineVisible: false });
    s.setData(data.map((x) => ({ time: x[0], open: x[1] || x[4], high: x[2] || x[4], low: x[3] || x[4], close: x[4] })));
    const ma = chart.addSeries(LC.LineSeries, { color: col.ma[1], lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
    const m20 = [];
    for (let i = 19; i < rows.length; i++) { let t = 0; for (let k = i - 19; k <= i; k++) t += rows[k][4]; m20.push({ time: rows[i][0], value: t / 20 }); }
    ma.setData(m20.filter((x) => x.time >= data[0][0]));
  }
  chart.timeScale().fitContent();
  $('entNote').textContent = (e.kind === 'gold' ? '上方價格與圖為黃金 ETF（GLD，美元），漲跌幅與金價接近；國際金價每盎司報價見大盤概況列。' : '') + (e.kind === 'us' ? '美股收盤在台灣時間清晨，對台股的影響反映在當天開盤。' : '') + (fx ? '數字變大代表台幣貶值（1 單位外幣換更多台幣），對出口與外銷占比高的公司通常有利。' : '藍線為 20 日均線。') + '資料來源 Yahoo 財經（櫃買指數為櫃買中心）。';
}

// ---------- 疊加比較 ----------
// 在 K 線上疊一條大盤或關聯對象的走勢，從圖上第一天起換算到本股價位，看同期誰強誰弱
function cmpChoices(id) {
  const otc = state.info[id]?.type === 'tpex';
  const idx = otc ? { kind: 'tw', id: 'TPEx', name: '櫃買指數' } : { kind: 'tw', id: 'TAIEX', name: '加權指數' };
  const out = [{ key: 'none', label: '無' }, { key: 'idx', label: idx.name, e: idx }];
  for (const r of state.rel[id] || []) if (r.e.kind !== 'fx' && r.e.id !== 'TAIEX') out.push({ key: entityKey(r.e), label: (r.e.name || r.e.id) + (r.e.kind === 'us' ? '（美股）' : ''), e: r.e });
  return out;
}
// 填選單；選過的對象這檔沒有時先顯示「無」，但保留選擇，換到有的股票時繼續疊加
function fillCmpSel() {
  const ch = cmpChoices(state.cur);
  const cur = ch.some((x) => x.key === state.cmp) ? state.cmp : 'none';
  $('cmpSel').innerHTML = ch.map((x) => `<option value="${esc(x.key)}"${x.key === cur ? ' selected' : ''}>${esc(x.label)}</option>`).join('');
  return ch.find((x) => x.key === cur);
}
function drawCompare(chart, c, cfg, dg) {
  const pick = fillCmpSel();
  const leg = $('cmpLegend');
  leg.innerHTML = '';
  if (!pick || !pick.e) return;
  const ck = pick.e.kind + ':' + pick.e.id;
  let rows = state.cmpData[ck];
  if (rows && (pick.e.id === 'TAIEX' || pick.e.id === 'TPEx')) rows = mergeIdx(rows, pick.e.id);
  // 加權指數用交易所最新一天補上（Yahoo 可能還沒更新）
  const dx = state.detail?.idx?.taiex;
  if (rows && pick.e.id === 'TAIEX' && dx && state.detail.date > rows.at(-1)[0]) rows = [...rows, [state.detail.date, dx[0], dx[0], dx[0], dx[0]]];
  if (!rows) {
    leg.textContent = '比較資料載入中';
    loadEntityLong(pick.e)
      .then((r) => { state.cmpData[ck] = r; const a = state.an[state.cur]; if (a && !a.empty && state.cmp === pick.key) renderChart(a); })
      .catch((err) => { leg.textContent = '比較資料載入失敗：' + err.message; });
    return;
  }
  // 對齊：日 K 時美股用前一晚收盤；週 K、月 K 取該期最後一天的收盤
  const daily = state.period === 'd';
  const vals = [];
  let j = -1;
  for (let i = 0; i < c.length; i++) {
    const end = daily ? c[i].time : c[i + 1]?.time || '9999';
    const ok = (d) => (daily ? (pick.e.kind === 'us' ? d < end : d <= end) : d < end);
    while (j + 1 < rows.length && ok(rows[j + 1][0])) j++;
    vals.push(j >= 0 ? rows[j][4] : null);
  }
  let b = Math.max(0, c.length - cfg.show);
  while (b < c.length && vals[b] == null) b++;
  if (b >= c.length - 1) return (leg.textContent = '比較對象在這段期間沒有資料');
  const f = c[b].close / vals[b];
  const line = chart.addSeries(LC.LineSeries, { color: '#0E7C86', lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, priceFormat: { type: 'price', precision: dg, minMove: Math.pow(10, -dg) } });
  line.setData(c.map((x, i) => (vals[i] == null ? null : { time: x.time, value: vals[i] * f })).filter(Boolean));
  const rc = (c.at(-1).close / c[b].close - 1) * 100;
  const re = (vals.at(-1) / vals[b] - 1) * 100;
  leg.innerHTML = `<span><i class="cmp-dot"></i>${esc(pick.label)}</span><span>從 ${c[b].time.replaceAll('-', '/')} 起：對方 <b class="${tone(re)}">${sPct(re, 1)}</b></span><span>本股 <b class="${tone(rc)}">${sPct(rc, 1)}</b></span><span class="muted">${rc - re >= 0 ? '本股較強' : '本股較弱'} ${Math.abs(rc - re).toFixed(1)} 個百分點（已換算到本股價位）</span>`;
}
$('cmpSel').addEventListener('change', (e) => {
  state.cmp = e.target.value;
  try { chrome.storage.local.set({ cmp: state.cmp }); } catch (err) { /* 略過 */ }
  const a = state.an[state.cur];
  if (a && !a.empty) renderChart(a);
});

// K 線上的事件：除權息、本股法說會、關聯公司財報（只標已發生的，未來事件看行事曆）
function chartEvents(a, c) {
  const out = [];
  const barTime = (date) => { let t = null; for (const x of c) { if (x.time <= date) t = x.time; else break; } return t; };
  const add = (date, text) => { if (date > a.last.time || date < c[0].time) return; const t = barTime(date); if (t) out.push({ time: t, text }); };
  for (const e of a.exDiv || []) add(e.time, e.cash ? '除息' : '除權');
  for (const cf of state.confs[state.cur] || []) add(cf.date, '法說會');
  for (const r of state.rel[state.cur] || []) for (const ev of r.e.events || []) add(ev.date, (r.e.name || r.e.id) + '財報');
  return out;
}

// 副圖指標：KD（9,3,3）、MACD（12,26,9）、RSI（6、12）
function addIndicator(chart, c, col, dg) {
  const none = () => { $('indLegend').innerHTML = ''; };
  if (state.ind === 'none') { none(); return none; }
  const opt = (color) => ({ color, lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
  const ref = (s, v) => s.createPriceLine({ price: v, color: '#B9B5AC', lineWidth: 1, lineStyle: LC.LineStyle.Dotted, axisLabelVisible: false });
  let fmt = () => '';
  if (state.ind === 'kd') {
    const d = kd(c);
    const k = chart.addSeries(LC.LineSeries, opt(col.ma[0]), 1);
    const dd = chart.addSeries(LC.LineSeries, opt(col.ma[1]), 1);
    k.setData(d.map((x) => ({ time: x.time, value: x.k })));
    dd.setData(d.map((x) => ({ time: x.time, value: x.d })));
    ref(k, 80); ref(k, 20);
    const m = new Map(d.map((x) => [x.time, x]));
    fmt = (t) => { const x = m.get(t); return x ? `<span class="m1">K ${x.k.toFixed(1)}</span><span class="m2">D ${x.d.toFixed(1)}</span><span>80 以上偏熱、20 以下偏冷</span>` : ''; };
  } else if (state.ind === 'rsi') {
    const r6 = rsi(c, 6);
    const r12 = rsi(c, 12);
    const a1 = chart.addSeries(LC.LineSeries, opt(col.ma[0]), 1);
    const a2 = chart.addSeries(LC.LineSeries, opt(col.ma[1]), 1);
    a1.setData(r6);
    a2.setData(r12);
    ref(a1, 70); ref(a1, 30);
    const m6 = new Map(r6.map((x) => [x.time, x.value]));
    const m12 = new Map(r12.map((x) => [x.time, x.value]));
    fmt = (t) => `<span class="m1">RSI6 ${m6.get(t)?.toFixed(1) ?? '–'}</span><span class="m2">RSI12 ${m12.get(t)?.toFixed(1) ?? '–'}</span><span>70 以上偏熱、30 以下偏冷</span>`;
  } else if (state.ind === 'macd') {
    const d = macd(c);
    const h = chart.addSeries(LC.HistogramSeries, { priceLineVisible: false, lastValueVisible: false }, 1);
    h.setData(d.map((x) => ({ time: x.time, value: x.osc, color: (x.osc >= 0 ? col.up : col.down) + '99' })));
    const l1 = chart.addSeries(LC.LineSeries, opt(col.ma[0]), 1);
    const l2 = chart.addSeries(LC.LineSeries, opt(col.ma[1]), 1);
    l1.setData(d.map((x) => ({ time: x.time, value: x.dif })));
    l2.setData(d.map((x) => ({ time: x.time, value: x.macd })));
    const m = new Map(d.map((x) => [x.time, x]));
    const p = Math.max(dg, 2);
    fmt = (t) => { const x = m.get(t); return x ? `<span class="m1">DIF ${x.dif.toFixed(p)}</span><span class="m2">MACD ${x.macd.toFixed(p)}</span><span class="${tone(x.osc)}">OSC ${x.osc.toFixed(p)}</span>` : ''; };
  }
  try { chart.panes()[1]?.setHeight(140); } catch (e) { /* 舊版圖表元件沒有分割窗格 */ }
  return (t) => { $('indLegend').innerHTML = fmt(t); };
}

$('indSeg').addEventListener('click', (e) => {
  const b = e.target.closest('[data-v]');
  if (!b) return;
  state.ind = b.dataset.v;
  chrome.storage.local.set({ ind: state.ind });
  const a = state.an[state.cur];
  if (a && !a.empty) renderChart(a);
});

// 外資持股：交易所每日公布；投信、自營商不公布持股
function foreignHoldHTML(id) {
  const q = state.qfii;
  const h = q?.map?.[id];
  if (!h) return `<div class="hold-box"><span class="muted small">外資持股：${q ? (q.partial ? '交易所暫時無回應，下次打開再補' : '交易所無此股資料') : q === false ? '交易所暫時無回應，下次打開再試' : '載入中'}；投信、自營商持股交易所不公布</span></div>`;
  const p = q.prev?.[id];
  const dlt = p ? h[0] - p[0] : null;
  return `<div class="hold-box">
    <div class="kv"><span>外資持股</span><span class="num"><b>${fmtInt(h[0])} 張</b>（${h[1].toFixed(2)}%）</span></div>
    ${dlt != null ? `<div class="kv"><span>較 ${md(q.prevDate)}</span><span class="num ${tone(dlt)}">${sInt(dlt)} 張</span></div>` : ''}
    <div class="kv"><span>發行張數</span><span class="num">${fmtInt(h[2])} 張</span></div>
    <span class="muted small num">資料日期 ${md(q.date)} · 投信、自營商持股交易所不公布，只有每日買賣超</span></div>`;
}

// ---------- 籌碼分析：法人、信用交易、分點 ----------
// 基本資料（法人、融資約 100 天）跟著個股一起抓；延伸資料（法人與融資 400 天、借券、外資持股比例、停券）與分點打開個股才抓
const chipLoading = new Set();
const fmLoading = new Set();
function chipOf(id) {
  const a = state.an[id];
  const raw = state.data[id];
  if (!a || a.empty || !raw) return null;
  const ext = state.chips[id] || null;
  const { instD, mg } = mergeChipData(patchOne(id, raw), ext);
  const q = state.qfii?.map?.[id];
  const issued = ext?.hold?.at(-1)?.issued || (q ? q[2] : null);
  const inst = instStats(instD, a.daily, { issued, hold: ext?.hold || [] });
  const margin = marginStats(mg, a.daily, { sbl: ext?.sbl || [], susp: ext?.susp || [], today: tstDate() });
  const broker = state.brk[id] ? brokerStats(state.brk[id], a.daily, { isForeign: isForeignBroker }) : null;
  const signals = chipSignals({ inst, margin, broker, lastDate: a.last.time });
  return { inst, margin, broker, signals, verdict: chipVerdict(signals), ext };
}
function chipFact(id) {
  const c = chipOf(id);
  if (!c) return null;
  const st = c.broker?.streak;
  const parts = [];
  if (st && st.n >= 2 && c.broker.date === state.an[id].last.time) parts.push(`<span class="${tone(st.dir)}">主力連 ${st.n} ${st.dir > 0 ? '買' : '賣'}</span>`);
  if (Math.abs(c.verdict.score) >= 2) parts.push(`<span class="${tone(c.verdict.score)}">${c.verdict.label}</span>`);
  return parts.join(' · ') || null;
}

async function readCachedBrokers() {
  const ids = [...new Set([state.cur, ...state.watch].filter(Boolean))];
  try {
    const got = await chrome.storage.local.get([...ids.map((id) => 'brk:' + id), ...ids.map((id) => 'chips:' + id)]);
    for (const id of ids) {
      if (got['brk:' + id]) state.brk[id] = got['brk:' + id];
      if (got['chips:' + id]) state.chips[id] = got['chips:' + id];
    }
  } catch (e) { /* 沒有快取 */ }
}

async function ensureChips(id) {
  if (!id || chipLoading.has(id)) return;
  chipLoading.add(id);
  try {
    if (state.cur === id) renderChips();
    await Promise.all([
      (fmLoading.add(id), loadChips(id)).then((c) => { state.chips[id] = c; delete state.chipErr[id + ':fm']; }).catch((e) => { state.chipErr[id + ':fm'] = e.message; }).finally(() => fmLoading.delete(id)),
      loadBroker(id, { want: state.market?.dates?.at(-1) || state.detail?.date }).then((b) => { state.brk[id] = b; delete state.chipErr[id + ':brk']; }).catch((e) => { state.chipErr[id + ':brk'] = e.message; }),
    ]);
    if (state.cur === id) { renderChips(); renderHighlights(); }
    renderOverview();
    await loadTopDetails(id);
  } finally {
    chipLoading.delete(id);
  }
}
// 今日前 5 大買超分點的逐日明細：判斷是不是隔日沖（一家一家抓，不同時打太多請求）
async function loadTopDetails(id, n = 5) {
  const list = (state.brk[id]?.p?.[1]?.buy || []).slice(0, n);
  if (!list.length) return;
  for (const br of list) {
    try { await loadBranchDetail(id, br); } catch (e) { break; }
  }
  const { ['brk:' + id]: b } = await chrome.storage.local.get('brk:' + id);
  if (b) state.brk[id] = b;
  if (state.cur === id) { renderChips(); renderHighlights(); }
  renderBrief();
  journalToday();
}
// 自選股的每日主力買賣超與 1、5 日前 15 大（一檔 3 次請求，快取到隔天）
let brkPreloaded = false;
async function preloadBrokers() {
  if (brkPreloaded) return;
  brkPreloaded = true;
  const want = state.market?.dates?.at(-1) || state.detail?.date;
  for (const id of state.watch) {
    if (id === state.cur) continue;
    try { state.brk[id] = await loadBroker(id, { want, periods: [1, 5] }); } catch (e) { /* 單檔失敗略過 */ }
  }
  renderOverview();
  renderBrief();
  journalToday();
}

$('chipSeg').addEventListener('click', (e) => {
  const b = e.target.closest('[data-v]');
  if (!b) return;
  state.chipTab = b.dataset.v;
  for (const x of $('chipSeg').querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === b));
  renderChips();
});
$('chipBody').addEventListener('click', async (e) => {
  const per = e.target.closest('[data-bp]');
  if (per) {
    state.brkPer = Number(per.dataset.bp);
    renderChips();
    const id = state.cur;
    if (!state.brk[id]?.p?.[state.brkPer]) {
      try { state.brk[id] = await loadBroker(id, { periods: [state.brkPer] }); } catch (err) { /* 顯示舊的 */ }
      if (state.cur === id) renderChips();
    }
    return;
  }
  const br = e.target.closest('[data-br]');
  if (br) {
    const [bhid, b, name] = br.dataset.br.split('|');
    const id = state.cur;
    state.brkSel = { bhid, b, name, loading: true };
    renderChips();
    try {
      await loadBranchDetail(id, { bhid, b });
      const { ['brk:' + id]: d } = await chrome.storage.local.get('brk:' + id);
      if (d) state.brk[id] = d;
      state.brkSel = { bhid, b, name };
    } catch (err) {
      state.brkSel = { bhid, b, name, err: err.message };
    }
    if (state.cur === id) renderChips();
  }
});

const bp = (n) => (n == null ? '–' : (n * 100).toFixed(0) + '%');
function miniBars(rows, k, { title = (x) => '', h = 56 } = {}) {
  const max = Math.max(1, ...rows.map((x) => Math.abs(x[k] || 0)));
  return `<div class="bars" style="height:${h}px"><span class="mid"></span>${rows.map((x) => {
    const v = x[k] || 0;
    const hh = (Math.abs(v) / max) * 50;
    return `<div class="col" title="${esc(title(x))}"><span style="top:${v >= 0 ? 50 - hh : 50}%;height:${hh}%;background:var(--${v >= 0 ? 'up' : 'down'})"></span></div>`;
  }).join('')}</div>`;
}
function sparkSVG(series, lines) {
  if (series.length < 2) return '';
  const W = 300, H = 64;
  const pts = (k) => {
    const v = series.map((x) => x[k]);
    const lo = Math.min(...v), hi = Math.max(...v);
    return v.map((y, i) => `${((i / (v.length - 1)) * W).toFixed(1)},${(hi > lo ? H - 4 - ((y - lo) / (hi - lo)) * (H - 8) : H / 2).toFixed(1)}`).join(' ');
  };
  return `<svg viewBox="0 0 ${W} ${H}" class="spark" preserveAspectRatio="none" role="img" aria-label="近 ${series.length} 日融資與融券餘額走勢（各自縮放）">${lines.map(([k, cls]) => `<polyline class="${cls}" fill="none" stroke-width="1.6" vector-effect="non-scaling-stroke" points="${pts(k)}"/>`).join('')}</svg>`;
}

function renderChips() {
  const id = state.cur;
  const a = state.an[id];
  if (!a || a.empty) { $('chipSum').innerHTML = ''; $('chipBody').innerHTML = '<span class="empty">載入中</span>'; return; }
  const c = chipOf(id);
  if (!c) return;
  const v = c.verdict;
  $('chipSum').innerHTML = `<div class="row-between"><b class="chip-v ${tone(v.score >= 2 ? 1 : v.score <= -2 ? -1 : 0)}">${v.label}</b><span class="muted small">${v.up.length} 個偏多、${v.dn.length} 個偏空訊號${c.signals.length ? '，明細在上方「今日訊號」的籌碼列' : ''}</span></div>`;
  const tab = state.chipTab;
  if (tab === 'big') {
    $('chipBody').innerHTML = '<div class="row-between"><span class="muted small">集保結算所每週公布的股權分散表</span><span id="shDate" class="muted small num"></span></div><div id="shareholding" class="chip-kv"></div>';
    return renderShareholding();
  }
  $('chipBody').innerHTML = tab === 'margin' ? marginHTML(c, id) : tab === 'broker' ? brokerHTML(c, a, id) : instHTML(c, id);
}

function loadNote(id, kind) {
  if (fmLoading.has(id)) return '<span class="muted small">延伸資料下載中…</span>';
  const err = state.chipErr[id + ':' + kind];
  return err ? `<span class="muted small">籌碼資料暫時讀不到（${esc(err)}），稍後自動再試</span>` : '';
}

function instHTML(c, id) {
  const i = c.inst;
  if (!i) return '<span class="empty">沒有法人資料</span>';
  const n60 = i.w60.n;
  const st = (s) => (s.n >= 2 ? `<span class="${tone(s.dir)}">連 ${s.n} ${s.dir > 0 ? '買' : '賣'}</span>` : '–');
  const rows = [['外資', 'f', 'foreign', i.fs], ['投信', 't', 'trust', i.ts], ['自營商', 'd', 'dealer', i.ds]];
  const tbl = `<div class="table-box"><table class="tbl num chip-tbl"><thead><tr><th class="l">法人（張）</th><th>${md(i.date)}</th><th>5 日</th><th>20 日</th><th>${n60} 日</th><th>20 日佔成交量</th><th>連續</th></tr></thead><tbody>${rows.map(([l, k, kk, s]) => `<tr><td class="l">${l}</td><td class="${tone(i.last[kk])}">${sInt(i.last[kk])}</td><td class="${tone(i.w5[k])}">${sInt(i.w5[k])}</td><td class="${tone(i.w20[k])}">${sInt(i.w20[k])}</td><td class="${tone(i.w60[k])}">${sInt(i.w60[k])}</td><td>${k === 'd' ? '–' : sPct(i.w20[k + 'Pct'], 1)}</td><td>${st(s)}</td></tr>`).join('')}</tbody></table></div>`;
  const t = (x) => `${md(x.date)}`;
  const bars = `<div class="chip-bars"><div><span class="muted small">外資 近 ${i.recent.length} 日</span>${miniBars(i.recent, 'foreign', { title: (x) => `${t(x)} 外資 ${sInt(x.foreign)} 張` })}</div><div><span class="muted small">投信 近 ${i.recent.length} 日</span>${miniBars(i.recent, 'trust', { title: (x) => `${t(x)} 投信 ${sInt(x.trust)} 張` })}</div></div>`;
  const cost = (l, x) => (x ? `<div class="kv"><span>${l}近 20 日買超均價</span><span class="num">${fmtP(x.cost)}（現價 <b class="${tone(x.gap)}">${sPct(x.gap, 1)}</b>）</span></div>` : '');
  const ty = i.tuyang === 1 ? '<span class="up">同買</span>' : i.tuyang === -1 ? '<span class="down">同賣</span>' : i.tuyang === 0 ? '對作（方向相反）' : '量不大，不判斷';
  const kv = `${cost('外資', i.fCost)}${cost('投信', i.tCost)}
    <div class="kv"><span>土洋（外資與投信，${md(i.date)}）</span><span>${ty}</span></div>
    ${i.trustShare != null ? `<div class="kv"><span>投信 ${n60} 日累計買超佔股本</span><span class="num ${i.trustShare >= 2 ? 'up' : ''}">${i.trustShare.toFixed(2)}%</span></div>` : ''}
    ${i.holdTrend ? `<div class="kv"><span>外資持股比例</span><span class="num">${i.holdTrend.pct.toFixed(2)}%（較 ${md(i.holdTrend.from)} <b class="${tone(i.holdTrend.chg)}">${i.holdTrend.chg >= 0 ? '+' : '−'}${Math.abs(i.holdTrend.chg).toFixed(2)}</b> 個百分點）</span></div>` : ''}`;
  const evLine = (l, e) => {
    if (!e) return '';
    const p = (x, w) => (x.avg != null ? `${w}後 5 日平均 <b class="${tone(x.avg)}">${sPct(x.avg, 1)}</b>（${x.n} 次，上漲 ${bp(x.win)}）` : `${w}樣本不足（${x.n} 次）`);
    return `<li>${l}：${p(e.buy, '大買')}；${p(e.sell, '大賣')}</li>`;
  };
  const ev = i.fEvent || i.tEvent;
  const evHTML = ev ? `<div class="chip-ev"><span class="muted small">本股歷史：法人買賣超佔成交量排在自己前 10% 的日子，之後 5 個交易日的表現（約 ${ev.total} 個交易日；所有日子平均 ${sPct(ev.base, 1)}，上漲 ${bp(ev.baseWin)}）</span><ul>${evLine('外資', i.fEvent)}${evLine('投信', i.tEvent)}</ul></div>` : '<span class="muted small">歷史資料下載後會顯示：這檔過去法人大買、大賣之後 5 天的表現</span>';
  const grow = i.days < 60 ? `<span class="muted small">法人資料存在本機、每天累積，目前 ${i.days} 個交易日；滿 60 天後異常買賣超等訊號才會出現。</span>` : '';
  return `${tbl}${bars}<div class="chip-kv">${kv}</div>${evHTML}${foreignHoldHTML(id)}${grow}${loadNote(id, 'fm')}`;
}

const DIV = {
  chase: ['價漲資增', '漲勢有散戶融資追價，籌碼較不穩'],
  clean: ['價漲資減', '上漲時融資退場，籌碼沉澱，通常較健康'],
  catch: ['價跌資增', '下跌時散戶用融資攤平或接刀，賣壓可能還沒出完'],
  flush: ['價跌資減', '融資認賠或斷頭出場，籌碼在清洗'],
  flat: ['沒有明顯背離', '股價或融資變化不大'],
};
function marginHTML(c, id) {
  const m = c.margin;
  if (!m) return '<span class="empty">無資料（部分股票不能信用交易）</span>';
  const ch = (x) => `<span class="${tone(x.lots)}">${sInt(x.lots)} 張（${sPct(x.pct, 1)}）</span>`;
  const dv = (d, n) => `<li><b>${n} 日 ${DIV[d.key][0]}</b>：股價 ${sPct(d.p, 1)}、融資 ${sPct(d.f, 1)}。<span class="muted">${DIV[d.key][1]}</span></li>`;
  const e = m.est;
  const sb = m.sbl;
  return `<div class="chip-cols">
    <div class="chip-kv">
      <div class="kv"><span>融資餘額</span><span class="num"><b>${fmtInt(m.last.fin)} 張</b></span></div>
      <div class="kv"><span>　5 日／20 日</span><span class="num">${ch(m.fin5)}／${ch(m.fin20)}</span></div>
      ${m.util != null ? `<div class="kv"><span>融資使用率</span><span class="num ${m.util >= 50 ? 'down' : ''}">${m.util.toFixed(1)}%</span></div>` : ''}
      <div class="kv"><span>融券餘額</span><span class="num"><b>${fmtInt(m.last.short)} 張</b></span></div>
      <div class="kv"><span>　5 日／20 日</span><span class="num">${ch(m.short5)}／${ch(m.short20)}</span></div>
      <div class="kv"><span>券資比</span><span class="num">${m.ratio == null ? '–' : m.ratio.toFixed(1) + '%'}${m.ratio20 != null ? `（20 日前 ${m.ratio20.toFixed(1)}%）` : ''}</span></div>
      ${m.dayTrade != null ? `<div class="kv"><span>資券互抵佔成交量</span><span class="num">${m.dayTrade.toFixed(1)}%</span></div>` : ''}
    </div>
    <div class="chip-kv">
      ${e ? `<div class="kv"><span>融資估計成本</span><span class="num">${fmtP(e.cost)}（現價 <b class="${tone(e.gap)}">${sPct(e.gap, 1)}</b>）</span></div>
      <div class="kv"><span>融資估計維持率</span><span class="num ${e.ratio < 140 ? 'down' : ''}">${Math.round(e.ratio)}%</span></div>
      <div class="kv"><span>　估計追繳價（維持率 130%）</span><span class="num">${fmtP(e.callPrice)}</span></div>` : '<span class="muted small">融資估計成本要約 120 個交易日的資料，下載後顯示</span>'}
      ${sb ? `<div class="kv"><span>借券賣出餘額</span><span class="num"><b>${fmtInt(sb.bal)} 張</b>${sb.days != null ? `（約 ${sb.days.toFixed(1)} 天成交量）` : ''}</span></div>
      <div class="kv"><span>　5 日／20 日</span><span class="num">${ch(sb.c5)}／${ch(sb.c20)}</span></div>` : ''}
      ${m.susp ? `<div class="kv"><span>暫停融券賣出</span><span class="num">${md(m.susp.date)}～${md(m.susp.end)}（${esc(m.susp.reason || '')}）</span></div>` : ''}
    </div>
  </div>
  <div class="chip-spark">${sparkSVG(m.series, [['fin', 'ln-fin'], ['short', 'ln-short']])}<div class="muted small"><i class="lg ln-fin"></i>融資餘額 <i class="lg ln-short"></i>融券餘額（近 ${m.series.length} 日，各自縮放）</div></div>
  <ul class="chip-div">${dv(m.div5, 5)}${dv(m.div20, 20)}</ul>
  ${m.squeeze ? '<p class="small"><b class="up">軋空條件</b>：券資比 30% 以上、融券還在增加、股價上漲，空方回補可能推升股價。</p>' : ''}
  ${m.series.length < 60 ? `<span class="muted small">融資融券存在本機、每天累積，目前 ${m.series.length} 個交易日。</span>` : ''}
  <span class="muted small num">資料日期 ${m.date.replaceAll('-', '/')}，融資融券約晚間 21:30 公布。融資估計成本是用融資增加那幾天的收盤價加權推算，維持率以融資六成估算，只供參考。</span>
  ${loadNote(id, 'fm')}`;
}

function brokerHTML(c, a, id) {
  const raw = state.brk[id];
  if (!raw) {
    const err = state.chipErr[id + ':brk'];
    return err ? `<span class="empty">分點資料暫時抓不到：${esc(err)}</span>` : '<span class="empty">分點資料下載中…</span>';
  }
  const b = c.broker;
  const s = b.series;
  const per = state.brkPer;
  const p = b.per[per];
  const head = s.length ? `<div class="chip-bars one"><div><span class="muted small">每日主力買賣超（前 15 大買超分點合計減前 15 大賣超分點合計），近 ${s.length} 日</span>${miniBars(s, 'net', { title: (x) => `${md(x.date)} 主力 ${sInt(x.net)} 張（佔成交量 ${sPct(x.pct, 1)}）`, h: 64 })}</div></div>
    <div class="chip-kv">
      <div class="kv"><span>主力 ${md(b.date)}</span><span class="num ${tone(s.at(-1).net)}">${sInt(s.at(-1).net)} 張（佔成交量 ${sPct(s.at(-1).pct, 1)}）</span></div>
      <div class="kv"><span>主力連續</span><span>${b.streak.n >= 2 ? `<b class="${tone(b.streak.dir)}">連 ${b.streak.n} ${b.streak.dir > 0 ? '買' : '賣'}</b>` : '–'}</span></div>
      <div class="kv"><span>主力 5 日／20 日</span><span class="num"><span class="${tone(b.s5.net)}">${sInt(b.s5.net)}</span>／<span class="${tone(b.s20.net)}">${sInt(b.s20.net)}</span> 張</span></div>
    </div>` : '';
  const seg = `<div class="seg sm" role="group" aria-label="分點期間">${[1, 5, 20, 60].map((n) => `<button type="button" data-bp="${n}" aria-pressed="${n === per}">${n === 1 ? '近 1 日' : '近 ' + n + ' 日'}</button>`).join('')}</div>`;
  let body = '';
  if (!p) body = '<span class="empty">這個期間的分點資料下載中…</span>';
  else {
    const mark = (x) => [x.foreign ? '<span class="mk">外資</span>' : '', x.dt && x.dt.verdict !== 'few' ? `<span class="mk ${x.dt.verdict === 'flip' ? 'warn' : ''}" title="近半年在本股大買 ${x.dt.n} 次，隔天賣掉一半以上 ${x.dt.flip} 次">${DT_LABEL[x.dt.verdict]}</span>` : ''].join('');
    const cell = (x) => (x ? `<td class="l"><button type="button" class="linkish" data-br="${esc(x.bhid)}|${esc(x.b)}|${esc(x.name)}">${esc(x.name)}</button>${mark(x)}</td><td class="${tone(x.net)}">${sInt(x.net)}</td><td>${x.pct == null ? '–' : x.pct.toFixed(1) + '%'}</td>` : '<td class="l"></td><td></td><td></td>');
    const n = Math.max(p.buy.length, p.sell.length);
    const rowsH = Array.from({ length: n }, (_, k) => `<tr>${cell(p.buy[k])}${cell(p.sell[k])}</tr>`).join('');
    body = `<div class="chip-kv chip-cols">
        <div>
          <div class="kv"><span>籌碼集中度（${per} 日）</span><span class="num ${tone(p.conc)}">${p.conc == null ? '–' : sPct(p.conc, 1)}</span></div>
          <div class="kv"><span>前 15 大合計買超／賣超</span><span class="num">${fmtInt(p.sumBuy)}／${fmtInt(p.sumSell)} 張</span></div>
        </div>
        <div>
          <div class="kv"><span>主力買超均價</span><span class="num">${fmtP(p.avgBuy)}（現價 <b class="${tone(p.buyGap)}">${sPct(p.buyGap, 1)}</b>）</span></div>
          <div class="kv"><span>外資券商在前 15 大合計</span><span class="num ${tone(p.fNet)}">${sInt(p.fNet)} 張</span></div>
        </div>
      </div>
      <div class="table-box scroll-box"><table class="tbl num chip-tbl"><thead><tr><th class="l">買超分點</th><th>張</th><th>佔成交</th><th class="l">賣超分點</th><th>張</th><th>佔成交</th></tr></thead><tbody>${rowsH}</tbody></table></div>
      <span class="muted small num">分點資料日期 ${md(p.date)}${p.date !== a.last.time ? `（行情已到 ${md(a.last.time)}，分點約晚上 6 點後更新）` : ''}</span>`;
  }
  const sel = state.brkSel;
  let selHTML = '';
  if (sel) {
    const rows = raw.det?.[sel.bhid + '/' + sel.b]?.rows;
    if (sel.loading) selHTML = `<div class="chip-sel"><b>${esc(sel.name)}</b> <span class="muted small">下載中…</span></div>`;
    else if (sel.err) selHTML = `<div class="chip-sel"><b>${esc(sel.name)}</b> <span class="muted small">抓不到：${esc(sel.err)}</span></div>`;
    else if (rows) {
      const dt = dayTraderScore(rows, a.daily.map((x) => x.time));
      const r60 = rows.slice(-60);
      const net = r60.reduce((t, x) => t + x.net, 0);
      let q = 0, v = 0;
      const ci = new Map(a.daily.map((x) => [x.time, x.close]));
      for (const x of r60) if (x.net > 0 && ci.has(x.date)) { q += x.net; v += x.net * ci.get(x.date); }
      selHTML = `<div class="chip-sel">
        <div class="row-between"><b>${esc(sel.name)}${isForeignBroker(sel.name) ? '（外資券商）' : ''}</b><a class="small" href="${esc(branchPageUrl(id, sel))}" target="_blank" rel="noopener">原始資料</a></div>
        ${miniBars(r60, 'net', { title: (x) => `${md(x.date)} 買 ${fmtInt(x.buy)} 賣 ${fmtInt(x.sell)}，淨 ${sInt(x.net)} 張` })}
        <div class="kv"><span>近 ${r60.length} 個有進出的日子合計</span><span class="num ${tone(net)}">${sInt(net)} 張</span></div>
        ${q > 0 ? `<div class="kv"><span>買超均價</span><span class="num">${fmtP(v / q)}（現價 ${sPct((a.last.close / (v / q) - 1) * 100, 1)}）</span></div>` : ''}
        <div class="kv"><span>操作習性</span><span>${dt && dt.verdict !== 'few' ? `<b>${DT_LABEL[dt.verdict]}</b>：近半年在本股大買 ${dt.n} 次，隔天賣掉一半以上 ${dt.flip} 次（${bp(dt.rate)}）` : `樣本不足（大買 ${dt?.n || 0} 次）`}</span></div>
      </div>`;
    }
  }
  return `${head}<div class="row-between">${seg}<a class="small" href="${esc(brokerPageUrl(id, per))}" target="_blank" rel="noopener">原始資料</a></div>${body}${selHTML}
    <p class="muted small">資料來源：富邦證券「主力進出」公開頁面（MoneyDJ），只有前 15 大買超與賣超分點，不是全部分點。點分點名稱看它在本股的逐日進出。「隔日沖」是看該分點近半年在本股大買後，隔天賣掉一半以上的比例（六成以上）；今日前 5 大買超分點會自動判斷。外資券商是依名稱辨識。</p>`;
}

function renderRevenue(a) {
  const r = a.revenue;
  if (!r.length) {
    $('revBars').innerHTML = '<span class="empty">無資料</span>';
    $('revNums').innerHTML = '';
    return;
  }
  const max = Math.max(...r.map((x) => x.revenue));
  $('revBars').innerHTML = r.map((x, i) => `<span class="${i === r.length - 1 ? 'last' : ''}" style="height:${((x.revenue / max) * 100).toFixed(1)}%" title="${x.label} ${(x.revenue / 1e6).toFixed(1)} 百萬 年增 ${sPct(x.yoy, 1)}"></span>`).join('');
  const l = r.at(-1);
  $('revFrom').textContent = r[0].label;
  $('revTo').textContent = l.label;
  $('revYoy').textContent = '';
  const s = a.revenueStreak;
  $('revNote').textContent = ((s.n >= 2 ? `連續 ${s.n} 個月年${s.dir > 0 ? '增' : '減'}` : '') + revReactionText(state.cur)).replace(/^。/, '');
  // 數字：最新月的月增、年增、今年累計；12 個月明細（新到舊）
  const yi = (v) => (v == null ? '–' : (v / 1e8).toLocaleString('en-US', { minimumFractionDigits: v >= 1e10 ? 1 : 2, maximumFractionDigits: v >= 1e10 ? 1 : 2 }));
  const pv = r.at(-2);
  const mom = pv && pv.key === (l.key % 100 === 1 ? l.key - 89 : l.key - 1) ? (l.revenue / pv.revenue - 1) * 100 : null;
  const ytd = state.data[state.cur]?.revYtd;
  const ytdOk = ytd && ytd.ym === l.label.replace('/', '-');
  const ytdYoy = ytdOk && ytd.lyCum ? (ytd.cum / ytd.lyCum - 1) * 100 : null;
  const k = (t, v, cls = '') => `<div class="rv-k"><span class="muted small">${t}</span><b class="num ${cls}">${v}</b></div>`;
  const byKey = new Map(r.map((x) => [x.key, x]));
  $('revNums').innerHTML = `<div class="rv-grid">
      ${k(`${l.label} 營收`, yi(l.revenue) + ' 億')}
      ${k('月增', mom == null ? '–' : sPct(mom, 1), tone(mom))}
      ${k('年增', l.yoy == null ? '–' : sPct(l.yoy, 1), tone(l.yoy))}
      ${ytdOk ? k(`今年 1～${Number(l.label.slice(5))} 月累計`, yi(ytd.cum) + ' 億') : ''}
      ${ytdOk ? k('累計年增', ytdYoy == null ? '–' : sPct(ytdYoy, 1), tone(ytdYoy)) : ''}
    </div>
    <details class="fin-more"><summary class="small">每月明細</summary>
    <table class="tbl num fin-tbl"><thead><tr><th class="l">月份</th><th>營收（億）</th><th>月增</th><th>年增</th></tr></thead><tbody>${r.slice().reverse().map((x) => {
      const p = byKey.get(x.key % 100 === 1 ? x.key - 89 : x.key - 1);
      const m = p ? (x.revenue / p.revenue - 1) * 100 : null;
      return `<tr><td class="l">${x.label}</td><td>${yi(x.revenue)}</td><td class="${tone(m)}">${m == null ? '–' : sPct(m, 1)}</td><td class="${tone(x.yoy)}">${x.yoy == null ? '–' : sPct(x.yoy, 1)}</td></tr>`;
    }).join('')}</tbody></table></details>`;
}
// 營收公布前後的歷史反應（每月 1 日前到 10 日後 3 個交易日）
function revReactionText(id) {
  const r = fcOf(id)?.rev;
  if (!r || r.all.n < 6) return '';
  const g = (x, name) => (x.n >= 3 ? `${name} ${x.n} 次平均 ${sPct(x.avg * 100, 1)}（漲 ${x.ups} 次）` : '');
  return `。過去 ${r.all.n} 次營收公布前後，股價平均 ${sPct(r.all.avg * 100, 1)}、上漲 ${r.all.ups} 次` + [g(r.accel, '；年增加速時'), g(r.slow, '，放緩時')].join('');
}

// 事件時間軸（lib/timeline.js）：逐日收到的公告、觀測站補的一兩年主旨、行事曆、營收公布、自己的筆記
function renderAnns() {
  const id = state.cur, h = state.annh?.[id], ui = (state.tl ||= { type: '', n: 20 }); if (!id) return;
  const rev = (state.an[id]?.revenue || []).slice(-14).map((r) => { const y = Math.floor(r.key / 100), m = r.key % 100, d = `${m === 12 ? y + 1 : y}-${String((m % 12) + 1).padStart(2, '0')}-10`; return { d: d > twToday() ? twToday() : d, s: `${y} 年 ${m} 月營收 ${fmtInt(r.revenue / 1e8)} 億元${r.yoy == null ? '' : `，比去年同月 ${sPct(r.yoy, 1)}`}` }; });
  const list = buildTimeline({ anns: (state.anns || {})[id] || [], hist: h?.list || [], cal: (state.cal[id] || []).filter((c) => c.who?.id === id && c.who.self !== false), revenue: rev, notes: (state.theses || []).filter((n) => n.id === id), today: twToday() });
  $('tlNote').textContent = h?.list?.length ? `公告回補到 ${h.list.at(-1).d.slice(0, 7).replace('-', ' 年 ')} 月` : h === undefined ? '' : h?.held ? '觀測站暫時不讓查，六小時後再補歷史公告' : '';
  $('anns').innerHTML = timelineHTML(list, { esc, md, type: ui.type, q: $('tlQ').value, n: ui.n, today: twToday() });
  const web = state.ins?.web?.[id], y = +twToday().slice(0, 4) - 1911, L = (u, s) => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${s}</a>`;
  $('tlDocs').innerHTML = /^[1-9]\d{3}$/.test(id) ? `官方文件：${[L(`https://doc.twse.com.tw/server-java/t57sb01?step=1&colorchg=1&co_id=${id}&year=${y}&seamon=&mtype=A`, `${y} 年財報與附註`), L(`https://doc.twse.com.tw/server-java/t57sb01?step=1&colorchg=1&co_id=${id}&year=${y - 1}&seamon=&mtype=F`, '年報與股東會'), L('https://mopsov.twse.com.tw/mops/web/t100sb07_1', '法說會簡報（到觀測站輸入代號）'), web ? L(web, '公司網站') : ''].filter(Boolean).join('、')}` : '';
}
const twToday = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
async function loadTimeline(id) { // 打開「新聞公告」才查，一檔最多兩次
  if (state.annh?.[id] !== undefined || !/^[1-9]\d{3}$/.test(id)) return; (state.annh ||= {})[id] = null; $('tlNote').textContent = '補歷史公告中';
  const h = await loadHistory(id).catch(() => null); state.annh[id] = h || { list: [], held: true }; if (state.cur === id) renderAnns();
}
async function saveNotes(fn) { const { theses = [] } = await chrome.storage.local.get('theses'); state.theses = fn(theses); await chrome.storage.local.set({ theses: state.theses }); renderAnns(); }
$('tlQ').addEventListener('input', () => { (state.tl ||= { type: '' }).n = 20; renderAnns(); });
$('tlForm').addEventListener('submit', (e) => { e.preventDefault(); const f = e.target.elements, text = f.text.value.trim(); if (!text) return; saveNotes((l) => [{ key: crypto.randomUUID(), id: state.cur, date: twToday(), due: f.due.value, rule: 'manual', text }, ...l]); e.target.reset(); $('tlAdd').open = false; });
$('anns').addEventListener('click', (e) => {
  const ty = e.target.closest('[data-ty]'); if (ty) { state.tl = { type: ty.dataset.ty, n: 20 }; renderAnns(); return; }
  if (e.target.closest('[data-tlmore]')) { state.tl.n += 40; renderAnns(); return; }
  const d = e.target.closest('[data-ndel]'); if (d) { if (!d.dataset.sure) { d.dataset.sure = 1; d.textContent = '確定刪除？'; return; } saveNotes((l) => l.filter((x) => x.key !== d.dataset.ndel)); return; }
  const o = e.target.closest('[data-done]'); if (o) { const f = document.createElement('form'); f.className = 'tl-done'; f.innerHTML = '<label class="sr" for="tlDone">檢討</label><input id="tlDone" required maxlength="1000" placeholder="結果怎樣，當初想的對不對"><button class="btn" type="submit">存起來</button>'; o.replaceWith(f); f.elements[0].focus(); f.addEventListener('submit', (ev) => { ev.preventDefault(); const t = f.elements[0].value.trim(); if (t) saveNotes((l) => l.map((x) => (x.key === o.dataset.done ? { ...x, done: `${twToday()} ${t}` } : x))); }); }
});
$('dataStatus').addEventListener('toggle', async (e) => { if (e.target.open) e.target.querySelector('div').innerHTML = await dataStatus().then(statusHTML).catch((x) => `讀取失敗：${esc(x.message)}`); });
chrome.storage.local.get('theses').then(({ theses = [] }) => { state.theses = theses; });
// 董監與大股東持股、質押（每月）
function insiderHTML(id) {
  const x = state.ins?.d?.[id], p = state.ins?.prev?.d?.[id]; if (!x) return ''; const [h, pl, r] = x, ym = state.ins.ym.replace('-', ' 年 ') + ' 月', ch = p ? h - p[0] : null, cp = p ? pl - p[1] : null, say = (v, a, b) => (v == null || Math.abs(v) < 1 ? '' : `，比 ${+state.ins.prev.ym.slice(5)} 月${v > 0 ? a : b} ${fmtInt(Math.abs(v))} 張`);
  return `<h4 class="tr-sub">董監事與大股東 <small class="muted">${ym}底申報</small></h4><div class="kv"><span>合計持股</span><span class="num"><b>${fmtInt(h)} 張</b>${say(ch, '增加', '減少')}</span></div><div class="kv"><span>其中拿去質押</span><span class="num"><b class="${r >= 30 ? 'warn-t' : ''}">${r}%</b>（${fmtInt(pl)} 張）${say(cp, '增加', '減少')}</span></div><span class="muted small">${r >= 50 ? '超過一半的持股拿去借錢，股價大跌時可能被追繳，賣壓要小心。' : r >= 30 ? '質押偏高，股價大跌時留意追繳。' : '質押不高。'}</span>`;
}

// ---------- 新聞：去重、標出相關自選股 ----------
const normT = (t) => String(t || '').replace(/\s*[-|｜]\s*[^-|｜]{1,20}$/, '').replace(/[\s「」『』【】（）()［］\[\]、，。：:！!？?…．.‧·%+\-－—"'“”]/g, '');
function bigrams(t) { const b = new Set(); for (let i = 0; i < t.length - 1; i++) b.add(t.slice(i, i + 2)); return b; }
function similar(a, b) {
  if (a.n === b.n) return true;
  let inter = 0;
  for (const x of a.g) if (b.g.has(x)) inter++;
  return inter / Math.min(a.g.size, b.g.size) >= 0.6;
}
// 把多個來源的新聞合併：同一件事只留最早一則，記下其他媒體數與相關的自選股
function mergeNews(items) {
  const names = state.watch.map((id) => [id, nameOf(id).replace(/-KY$/, '')]);
  const out = [];
  for (const n of items
    .filter((x) => /^https?:\/\//.test(x.link || '') && !/股市爆料同學會/.test(x.title))
    .map((x) => ({ ...x, date: x.date && x.date.includes('T') ? toLocal(x.date) : x.date }))
    .sort((x, y) => (x.date < y.date ? -1 : 1))) {
    const key = { n: normT(n.title) };
    key.g = bigrams(key.n);
    if (key.n.length < 6) continue;
    const tags = new Set(n.ids || []);
    for (const [id, nm] of names) if (n.title.includes(nm) || hasCode(n.title, id)) tags.add(id);
    const dup = out.find((o) => similar(o.key, key));
    if (dup) { dup.more++; for (const t of tags) dup.tags.add(t); if (n.source && !dup.srcs.includes(n.source)) dup.srcs.push(n.source); continue; }
    out.push({ ...n, key, tags, more: 0, srcs: [n.source].filter(Boolean) });
  }
  return out.sort((x, y) => (x.date < y.date ? 1 : -1));
}
// 個股新聞查詢：公司名加上股票相關字，避免同名的建案、飯店、診所等新聞
const ownQuery = (id) => `"${nameOf(id).replace(/-KY$/, '')}" (${id} OR 股價 OR 營收 OR 外資 OR 法說 OR 財報 OR 股東 OR 訂單)`;
// 標題要直接提到這檔（名稱或代號），且不是港股、促銷等同名新聞
const NEWS_OFF = /港股|香港|\(H\)|樓盤|呎價|房兩房|優惠|門票|必食|診所|飯店|酒店/;
function aboutStock(n, id) {
  const nm = nameOf(id).replace(/-KY$/, '');
  return (n.title.includes(nm) || hasCode(n.title, id)) && !NEWS_OFF.test(n.title);
}
function newsItems(id) {
  return [...(state.data[id]?.news || []), ...(state.gn[id] || [])].filter((n) => aboutStock(n, id)).map((n) => ({ ...n, ids: [id] }));
}
function renderNews() {
  renderAnns(); if (state.tab === 'news') loadTimeline(state.cur);
  renderEvBox();
  if (state.newsMode === 'rel') return renderRelNews();
  const all = state.newsMode === 'all';
  const ids = all ? state.watch : [state.cur];
  const raw = ids.flatMap(newsItems);
  const list = mergeNews(raw).slice(0, all ? 20 : 10);
  const dupN = raw.length - mergeNews(raw).length;
  $('newsNote').textContent = all ? `自選股 ${state.watch.length} 檔近期新聞合併，重複報導已合成一則${dupN > 0 ? `（合併掉 ${dupN} 則）` : ''}。` : dupN > 0 ? `已合併 ${dupN} 則重複報導。` : '';
  $('news').innerHTML = list.length
    ? list.map((n) => {
        const tags = [...n.tags].filter((t) => all || t !== state.cur).map((t) => `<button type="button" class="ntag" data-open="${t}">${esc(nameOf(t))}</button>`).join('');
        return `<li><span class="ntags">${tags}</span><a href="${esc(n.link)}" target="_blank" rel="noopener noreferrer">${esc(n.title)}</a><span class="muted small num">${esc((n.date || '').slice(5, 16).replace('-', '/'))} · ${esc(n.srcs.join('、') || n.source || '')}${n.more ? ` · 另有 ${n.more} 則相同報導` : ''}</span></li>`;
      }).join('')
    : '<li class="empty">近一週沒有直接提到這檔的新聞</li>';
}
$('newsSeg').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-v]');
  if (!b) return;
  state.newsMode = b.dataset.v;
  $('newsSeg').querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  renderNews();
  if (state.newsMode === 'all') {
    // 其他自選股的 Google 新聞還沒載入的補上
    for (const id of state.watch) {
      if (state.gn[id]) continue;
      try { state.gn[id] = await googleNews(ownQuery(id), { days: 7, limit: 10 }); } catch (err) { state.gn[id] = []; }
      if (state.newsMode === 'all') renderNews();
    }
  }
});
$('news').addEventListener('click', (e) => {
  const t = e.target.closest('.ntag[data-open]');
  if (t) openStock(t.dataset.open);
});

// ---------- 週期切換 ----------
document.querySelector('[data-p]').parentElement.addEventListener('click', (e) => {
  const b = e.target.closest('[data-p]');
  if (!b) return;
  state.period = b.dataset.p;
  document.querySelectorAll('.seg [data-p]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  const a = state.an[state.cur];
  if (a && !a.empty) renderChart(a);
});

// ---------- 設定 ----------
function applyConvention() {
  document.documentElement.dataset.convention = state.settings.convention;
}

document.querySelector('.settings').addEventListener('toggle', (e) => {
  if (!e.target.open) return;
  $('setConvention').value = state.settings.convention;
  $('setNotify').checked = !!state.settings.notify;
  $('setIntraday').checked = state.settings.intraday !== false;
  $('setToken').value = state.settings.token || '';
  const hid = new Set(state.settings.hidden || []);
  $('setSecs').innerHTML = SECTIONS.map(({ id, label }) => `<label class="check"><input type="checkbox" data-sec="${id}"${hid.has(id) ? '' : ' checked'}> ${label}</label>`).join('');
});

// ---------- 備份與還原 ----------
$('bkOut').addEventListener('click', async () => {
  $('bkMsg').textContent = '整理中…';
  try {
    const b = await makeBackup({ withHoldings: $('bkHold').checked, version: chrome.runtime.getManifest().version });
    const { blob, ext } = await toBlob(b);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `台股收盤速覽備份-${tstDate()}.${ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    $('bkMsg').textContent = `已下載（${(blob.size / 1e6).toFixed(1)} MB）：${summarize(b)}`;
  } catch (e) { $('bkMsg').textContent = '備份失敗：' + e.message; }
});
$('bkIn').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const b = await fromFile(file);
    const err = checkBackup(b);
    if (err) throw new Error(err);
    if (!confirm(`還原 ${b.at.slice(0, 10)} 的備份？\n${summarize(b)}\n\n自選股會合併，每日紀錄只補這台沒有的；其他設定會換成備份檔裡的。`)) { $('bkMsg').textContent = '沒有還原'; return; }
    const r = await applyBackup(b);
    $('bkMsg').textContent = `還原完成，補回 ${r.days} 筆每日紀錄，重新載入中…`;
    setTimeout(() => location.reload(), 1200);
  } catch (x) { $('bkMsg').textContent = '還原失敗：' + x.message; }
});

$('saveSettings').addEventListener('click', async () => {
  await setSettings({ convention: $('setConvention').value, notify: $('setNotify').checked, intraday: $('setIntraday').checked, token: $('setToken').value, hidden: [...$('setSecs').querySelectorAll('input[data-sec]')].filter((x) => !x.checked).map((x) => x.dataset.sec) });
  state.settings = await getSettings();
  applyConvention();
  applyHidden(document, state.settings.hidden);
  document.querySelector('.settings').open = false;
  renderWatch();
  renderMain();
});

// 新版提醒：打開就查，不等資料下載。設定裡也有「檢查更新」
$('verNow').textContent = chrome.runtime.getManifest().version;
watchUpdate($('updBar')).catch(() => {});
$('verCheck').addEventListener('click', async () => {
  $('verCheck').disabled = true;
  $('verMsg').textContent = '檢查中';
  const r = await renderUpdate($('updBar'), { force: true }).catch(() => ({ state: 'offline' }));
  $('verMsg').textContent = updateText(r);
  $('verCheck').disabled = false;
  if (!$('updBar').hidden) $('updBar').scrollIntoView({ behavior: 'smooth', block: 'center' });
});
$('refresh').addEventListener('click', async () => {
  renderUpdate($('updBar'), { force: true }).catch(() => {});
  loadMarketStrip(true);
  const mk = loadMarket();
  await refreshAll(true);
  await mk;
});

// 計畫頁新增或移除持股、計畫時，重算三件事
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'local' || !(changes.holdings || changes.plans)) return;
  state.holdings = await getHoldings().catch(() => []);
  renderOverview();
  renderHighlights();
  renderBrief();
});

// 背景更新完成時同步畫面
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'local' || state.busy) return;
  let changed = false;
  for (const [key, { newValue }] of Object.entries(changes)) {
    if (!key.startsWith('stock:') || !newValue) continue;
    const id = key.slice(6);
    if (state.data[id]?.fetchedAt === newValue.fetchedAt) continue;
    const c = await getCachedStock(id);
    if (!c) continue;
    state.data[id] = c;
    analyzeOne(id);
    changed = true;
  }
  if (!changed) return;
  renderWatch();
  renderMain();
  renderAsOf();
});


// ---------- 持股 ----------
function toLocal(iso) {
  // Google 新聞時間轉成台灣時間字串 YYYY-MM-DD HH:MM
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t + 8 * 3600e3).toISOString().slice(0, 16).replace('T', ' ') : '';
}

// ---------- 關聯行事曆 ----------
const WD = ['日', '一', '二', '三', '四', '五', '六'];
async function loadCal(id) {
  try {
    state.cal[id] = await loadCalendar({ id, name: nameOf(id), industries: state.info[id]?.industries }, (state.rel[id] || []).map((r) => r.e), { divs: state.data[id]?.div });
  } catch (e) {
    state.cal[id] = [];
  }
  if (state.cur === id) { renderCalendar(); renderEntry(); }
}

// 行事曆上的自家事件附上歷史反應
function calReaction(c) {
  const f = fcOf(state.cur);
  if (!f) return '';
  if (/營收公布/.test(c.t) && f.rev && f.rev.all.n >= 6) return `過去 ${f.rev.all.n} 次公布前後平均 ${sPct(f.rev.all.avg * 100, 1)}，上漲 ${f.rev.all.ups} 次`;
  if (c.t === '除息' && f.exdiv && f.exdiv.n) return `過去 ${f.exdiv.n} 次除息，${f.exdiv.fill30} 次在 30 個交易日內填息${f.exdiv.medFill ? `（中位數 ${f.exdiv.medFill} 天）` : ''}`;
  return '';
}
function renderCalendar() {
  const list = state.cal[state.cur];
  if (!list) {
    $('calendar').innerHTML = '<span class="empty">行事曆載入中</span>';
    $('calNote').textContent = '';
    return;
  }
  const today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
  $('calendar').innerHTML = list.length
    ? list.map((c) => {
        const wd = WD[new Date(c.date + 'T00:00:00Z').getUTCDay()];
        const days = Math.round((Date.parse(c.date) - Date.parse(today)) / 86400000);
        const when = days < 0 ? '已過' : days === 0 ? '今天' : days === 1 ? '明天' : `${days} 天後`;
        const del = c.uid ? `<button type="button" class="rel-del cal-del" data-uid="${esc(c.uid)}" aria-label="刪除事件">×</button>` : '';
        const note = [c.note, c.src ? '來源：' + c.src : '', c.who.self && days >= 0 ? calReaction(c) : ''].filter(Boolean).join('，');
        return `<div class="cal-row${days < 0 ? ' past' : ''}"><span class="cal-date num">${md(c.date)}（${wd}）<br><span class="muted small">${when}</span></span><span class="cal-who"><span class="ntag${c.who.self ? ' self' : ''}">${esc(c.who.rel)}</span><span class="cal-name">${!c.who.self && /^\d{4}$/.test(c.who.id) ? stockLink(c.who.id, c.who.name) : esc(c.who.name)}</span></span><span class="cal-what"><b>${esc(c.t)}</b>${note ? `<span class="muted small">${esc(note)}</span>` : ''}</span>${del}</div>`;
      }).join('')
    : '<span class="empty">未來 45 天沒有已知事件</span>';
  renderHighlights();
  $('calNote').textContent = '台股法說會來自證交所與櫃買中心的重大訊息公告，插件每天收集，公司通常在一到兩週前才公告，所以剛安裝時會比較少。美股財報日只列已有官方公告的日期，其他可以自行新增。';
}

$('calendar').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-uid]');
  if (!b) return;
  await removeCustomEvent(b.dataset.uid);
  loadCal(state.cur);
});
$('calForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const who = $('calWho').value.trim();
  await addCustomEvent({ stockId: state.cur, date: $('calDate').value, who: who || nameOf(state.cur), t: $('calTitle').value.trim() });
  e.target.reset();
  loadCal(state.cur);
});

// ---------- 今日重點 ----------
const PRI = ['跌破支撐', '突破壓力', '帶量突破', '跌破 20', '創 60', '今日除', '今日跌破', '今日站上', '轉為連', '量能'];
const pri = (t) => { const i = PRI.findIndex((k) => t.includes(k)); return i < 0 ? 99 : i; };
const tstDate = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
const daysTo = (d) => Math.round((Date.parse(d) - Date.parse(tstDate())) / 86400000);
const whenText = (n) => (n === 0 ? '今天' : n === 1 ? '明天' : `${n} 天後`);

// 今日漲跌拆解：全市場平均 ＋ 同業 ＋ 自己 ＝ 今天的漲跌（lib/decompose.js）
function dayParts(id) {
  const m = state.market;
  if (!m?.dates?.length) return null;
  state.fine ||= fineAll(state.clsOv || {});
  if (state.dayAt !== m.prices.at(-1) || state.dayFine !== state.fine) { state.day = dayStats(m, state.fine); state.dayAt = m.prices.at(-1); state.dayFine = state.fine; }
  return state.day ? decompose(state.day, id) : null;
}
const pctB = (x) => { const v = Math.abs(x) < 0.05 ? 0 : x; return x == null ? '<span class="muted">–</span>' : `<b class="num ${tone(v)}">${sPct(v, 1)}</b>`; };
function renderAttrib() {
  const id = state.cur;
  const a = state.an[id];
  const el = $('attrib');
  if (!a || a.empty) return (el.innerHTML = '');
  const p = dayParts(id);
  if (!p || p.date !== a.last.time) return (el.innerHTML = '<span class="muted small">漲跌拆解：全市場行情更新到同一天後顯示</span>');
  // 關聯美股：相關 0.2 以上、前一晚漲跌最大的一檔
  const us = (state.relM[id] || []).filter((x) => x.m && x.e.kind === 'us' && (x.m.corr ?? 0) >= 0.2).sort((x, y) => Math.abs(y.m.r1) - Math.abs(x.m.r1))[0];
  const ac = (k, v) => `<span class="ac"><span>${k}</span>${pctB(v)}</span>`;
  const tail = { own: '，先看「新聞公告」找原因', mkt: '，不用急著找個股的壞消息', peer: '，看同業的共同原因' }[p.why.k] || '';
  el.innerHTML = `<span class="muted small">今天為什麼漲跌</span><span class="ac self"><span>${md(p.date)}</span>${pctB(p.r)}</span><span class="muted">＝</span>${ac('全市場平均', p.mkt)}${p.peer == null ? '' : `<span class="muted">＋</span>${ac(`同業（${esc(p.cat)} ${p.n} 檔）`, p.peer)}`}<span class="muted">＋</span>${ac('自己', p.own)}
    <span class="verdict">→ ${p.why.t}${p.why.k === 'mkt' && p.r > 0 ? '' : tail}${us ? `<span class="muted small">　關聯美股 ${esc(us.e.name || us.e.id)} 前一晚 ${sPct(us.m.r1, 1)}</span>` : ''}</span>`;
}

// 今日訊號：技術、籌碼、營收的訊號集中在這裡（原本分散在重點摘要、今日新訊號、持續狀態、訊號歷史表與籌碼區）
const SIG_SRC = { inst: '籌碼', instBig: '籌碼', trustFirst: '籌碼', marginJump: '籌碼' };
function sigTag(s, rel) {
  const r = rel?.[s.key];
  const weak = weakSignal(rel, s);
  const badge = r && r.n ? `<small class="rel-b ${r.verdict}">${r.verdict === 'few' ? `歷史 ${r.n} 次` : `歷史 ${Math.round(r.rate * 100)}% 準`}</small>` : '';
  const title = r && r.n ? `本股過去兩年出現 ${r.n} 次，5 日後方向符合 ${Math.round(r.rate * 100)}%${weak ? '，不列入今日重點與通知' : ''}` : '';
  return `<span class="tag ${s.kind === 'event' ? tone(s.d) : 'state'}${weak ? ' weak' : ''}"${title ? ` title="${esc(title)}"` : ''}>${esc(s.t)}${badge}</span>`;
}
function renderHighlights() {
  renderAttrib();
  const id = state.cur;
  const a = state.an[id];
  const el = $('sigBox');
  if (!a || a.empty) return (el.innerHTML = '');
  const rel = relOf(id);
  const c = chipOf(id);
  const groups = { 技術: [], 籌碼: [], 營收與其他: [] };
  const srcOf = (e) => SIG_SRC[e.key] || (SIGNAL_DIR[e.key] != null || ['volume', 'alert', 'exdiv'].includes(e.key) ? '技術' : /營收/.test(e.t) ? '營收與其他' : /外資|投信|融資|融券/.test(e.t) ? '籌碼' : '營收與其他');
  for (const e of a.events) groups[srcOf(e)].push(e);
  for (const e of c?.signals || []) if (e.kind === 'event') groups.籌碼.push(e);
  // 持續狀態：融資 5 日變化在籌碼的信用交易頁有更完整的數字，不重複列
  const states = [...a.states.filter((x) => !/^融資 5 日/.test(x.t)), ...(c?.signals || []).filter((x) => x.kind !== 'event')];
  const rows = Object.entries(groups).filter(([, v]) => v.length).map(([k, v]) => {
    const extra = k === '籌碼' && c && Math.abs(c.verdict.score) >= 2 ? ` <b class="${tone(c.verdict.score)}">${c.verdict.label}</b>` : '';
    return `<div class="sig-row"><span class="muted small">${k}${extra}</span><div class="tags">${v.map((e) => sigTag(e, rel)).join('')}</div></div>`;
  }).join('');
  renderEntry();
  el.innerHTML = `<div class="row-between"><h3>今日訊號</h3><span class="muted small">「歷史 N% 準」是這檔過去兩年的回測；劃掉的在這檔不準，不列入通知</span></div>
    ${rows || '<p class="empty">今天沒有新發生的訊號</p>'}
    ${states.length ? `<details class="sig-states"><summary class="small">持續狀態 ${states.length} 項</summary><div class="tags">${states.map((x) => sigTag({ ...x, kind: 'state' }, null)).join('')}</div></details>` : ''}`;
}

// ---------- 自選股總表 ----------
async function loadOverviewCal() {
  renderSideCal();
  for (const id of state.watch) {
    if (state.cal[id] || !state.data[id]) continue;
    try {
      state.cal[id] = await loadCalendar({ id, name: nameOf(id), industries: state.info[id]?.industries }, await getRelations(id), { divs: state.data[id].div });
    } catch (e) {
      state.cal[id] = [];
    }
  }
  renderOverview();
  renderSideCal();
}

// 側欄自選股：每檔三行（名稱與漲跌／今日新訊號／距壓力支撐、外資、大戶、下個事件）
// 自選股清單：精簡模式（預設）一行一檔，有訊號的多一行原因，正在看的那檔顯示完整細節；詳細模式每檔都完整。
// 不依關注度分組（清單本來就照關注度排，分組只是多幾條標題）；只有選「依產業」時才按產業分組。
// 細分類：你改過的 > 常見大型股對照 > 主要經營業務與產業鏈 > 官方產業別（lib/classify.js）
function clsOf(id) {
  const c = state.cls?.[id] || builtinInfo(id) || {};
  return classify(id, { ...c, ind: c.ind || state.info?.[id]?.industries?.[0] || '' }, state.clsOv?.[id]);
}
const indOf = (id) => clsOf(id).cat;
// 自選股的主要業務與產業鏈：只抓沒抓過的，抓到就更新清單
async function refreshClass(ids = state.watch) {
  try {
    state.cls = { ...(state.cls || {}), ...(await readClassInfo(ids)) };
    // 內建資料沒有的（例如新上市）才去抓
    const missing = ids.filter((id) => !state.cls[id] && !builtinInfo(id) && !/^00/.test(id));
    if (!missing.length) return;
    await ensureClassInfo(missing, (id, info) => { state.cls[id] = info; });
    renderOverview();
  } catch (e) { /* 下次再抓 */ }
}
async function saveClsOverride(id, cat) {
  state.clsOv ||= {};
  if (cat) state.clsOv[id] = cat; else delete state.clsOv[id];
  await chrome.storage.sync.set({ clsOverride: state.clsOv });
  state.fine = null;
  renderOverview();
  renderRel();
}
function saveUi(k, v) { state.ui ||= {}; state.ui[k] = v; chrome.storage.local.set({ uiCollapsed: state.ui }).catch(() => {}); }
function initOverviewTools() {
  const ui = state.ui || {};
  $('ovSort').value = ui.ovSort || 'att';
  const setMode = (m) => { for (const x of $('ovMode').querySelectorAll('button')) x.setAttribute('aria-pressed', String(x.dataset.m === m)); };
  setMode(ui.ovMode || 'mini');
  $('ovSort').addEventListener('change', () => { saveUi('ovSort', $('ovSort').value); renderOverview(); });
  $('ovMode').addEventListener('click', (e) => { const b = e.target.closest('[data-m]'); if (!b) return; setMode(b.dataset.m); saveUi('ovMode', b.dataset.m); renderOverview(); });
  $('ovFilter').addEventListener('input', () => renderOverview());
}
function ovFull(id) {
  const a = state.an[id];
  const att = attention(id);
  const lv = a.levels || {};
  const fs = streak(a.inst.map((x) => x.foreign));
  const s = state.sh ? holdingSeries(state.sh, id) : [];
  const bigD = s.length > 1 ? s.at(-1).big - s.at(-2).big : null;
  const next = (state.cal[id] || []).filter((e) => daysTo(e.date) >= 0 && !(e.t === '上月營收公布期限' && daysTo(e.date) > 3))[0];
  const relI = relOf(id);
  const ev = a.events.slice().sort((x, y) => pri(x.t) - pri(y.t));
  const facts = [
    lv.res ? `壓 ${sPct((lv.res.price / a.last.close - 1) * 100, 1)}` : null,
    lv.sup ? `撐 ${sPct((lv.sup.price / a.last.close - 1) * 100, 1)}` : null,
    fs.n >= 2 ? `<span class="${tone(fs.dir)}">外資連 ${fs.n} ${fs.dir > 0 ? '買' : '賣'}</span>` : null,
    bigD != null && Math.abs(bigD) >= 0.1 ? `大戶 <span class="${tone(bigD)}">${sPct(bigD, 2).replace('%', '')}</span>` : null,
    state.pulse?.rs?.[id] ? `RS <span class="${state.pulse.rs[id].rs >= 80 ? 'up' : state.pulse.rs[id].rs <= 20 ? 'down' : ''}">${state.pulse.rs[id].rs}</span>` : null,
    (() => { const o = oddsOfStock(id); return o ? `<span title="過去條件差不多的股票，60 個交易日內曾漲超過、曾跌超過 20% 的比例">漲兩成 ${Math.round(o.up * 100)}%／跌兩成 ${Math.round(o.dn * 100)}%</span>` : null; })(),
    chipFact(id),
    (() => { const en = entryOf(id); return ['down', 'bad', 'far'].includes(en?.state) ? `<span class="${en.state === 'far' ? '' : 'down'}">${en.label}</span>` : null; })(),
    ...(state.fundSig?.[id] || []).map((x) => `<span class="down" title="${esc(x.ev)}">${x.short}</span>`),
    holdingOf(id) ? '<b>持有</b>' : null,
  ].filter(Boolean).join(' · ');
  const nextTxt = next ? `${md(next.date)}（${whenText(daysTo(next.date))}）${esc(next.who.self ? next.t : next.who.name + ' ' + next.t)}` : '';
  const cl = clsOf(id);
  const clsLine = `<div class="ov-cls" data-cls-box="${esc(id)}">分類 <b>${esc(cl.cat)}</b><span class="muted">（${esc(cl.why)}）</span><button type="button" class="link-btn" data-cls="${esc(id)}">修改</button></div>`;
  return `${att.level !== 'gray' ? `<span class="lvl-t ${att.level}">${LEVEL_TEXT[att.level]}</span>` : ''}
      ${ev.length ? `<div class="tags">${ev.map((e) => `<span class="tag ${tone(e.d)}${weakSignal(relI, e) ? ' weak' : ''}">${esc(e.t)}</span>`).join('')}</div>` : ''}
      <div class="ov-l3 num">${facts}${nextTxt ? `<br>${nextTxt}` : ''}</div>${warnBox(id)}${clsLine}`;
}
// 處置、注意股的說明（目前這檔）
function warnBox(id) {
  const x = warnOf(state.warn, id);
  const t = warnTag(x, state.warn);
  return x && (t || x.notes.length) ? `<div class="ov-warn-line ${t?.cls || ''}">${esc(warnLine(x, state.warn))}</div>` : '';
}
function renderOverview() {
  if (!state.watch.length) return ($('ovList').innerHTML = '<li class="ov-item muted small">還沒有自選股，請在上方輸入代號新增</li>');
  const ui = state.ui || {};
  const mini = (ui.ovMode || 'mini') === 'mini';
  $('ovFilter').hidden = state.watch.length < 8;
  const q = $('ovFilter').hidden ? '' : $('ovFilter').value.trim().toUpperCase();
  const sortKey = ui.ovSort || 'att';
  let ids = sortKey === 'att' ? displayOrder() : [...state.watch];
  if (sortKey === 'pct' || sortKey === 'ind') ids.sort((x, y) => (state.an[y]?.pct ?? -1e9) - (state.an[x]?.pct ?? -1e9));
  if (q) ids = ids.filter((id) => id.includes(q) || nameOf(id).toUpperCase().includes(q));
  const lvOf = (id) => (state.an[id] && !state.an[id].empty ? attention(id).level : 'gray');
  const del = (id) => `<button type="button" class="del" data-del="${esc(id)}" aria-label="從自選股移除 ${esc(nameOf(id))}">×</button>`;
  const wTag = (id) => { const t = warnTag(warnOf(state.warn, id), state.warn); return t ? `<span class="ov-warn ${t.cls}" title="${esc(warnLine(warnOf(state.warn, id), state.warn))}">${esc(t.t)}</span>` : ''; };
  const head = (id, px) => `<div class="ov-l1"><span class="ov-name">${stockLink(id, nameOf(id))}<small>${id}</small>${holdingOf(id) ? '<span class="ov-hold">持有</span>' : ''}${wTag(id)}</span>${px}</div>`;
  const item = (id) => {
    const a = state.an[id];
    const lvl = lvOf(id);
    const attr = (extra) => ` data-row="${esc(id)}" class="ov-item${extra}${id === state.cur ? ' on' : ''} lvl-${lvl}"`;
    if (!a || a.empty) return `<li${attr(' mini')}>${head(id, '<span class="muted small">載入中</span>')}${del(id)}</li>`;
    const px = `<span class="ov-px num">${fmtP(a.last.close, priceDigits(a.last.close))}<span class="small ${tone(a.chg)}">${arrow(a.chg)}${sPct(a.pct)}</span></span>`;
    if (!mini || id === state.cur) return `<li${attr('')}>${head(id, px)}${ovFull(id)}${del(id)}</li>`;
    const why = lvl !== 'gray' ? attention(id).why.slice(0, 2).join(' · ') : '';
    return `<li${attr(' mini')}>${head(id, px)}${why ? `<div class="ov-why">${esc(why)}</div>` : ''}${del(id)}</li>`;
  };
  if (!ids.length) return ($('ovList').innerHTML = '<li class="ov-item muted small">沒有符合的股票</li>');
  if (sortKey !== 'ind') return ($('ovList').innerHTML = ids.map(item).join(''));
  // 依產業：產業內照漲跌幅排，產業依檔數多到少
  // 每檔歸到自己的產業（證交所、櫃買中心的產業別），只有一檔也自成一組
  const groups = new Map();
  for (const id of ids) { const k = indOf(id); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(id); }
  const closed = ui.ovClosed || {};
  // 同一大類排在一起（半導體、電子零組件、電腦網通、傳產、生技、金融、ETF），組內照漲跌幅
  const avgOf = (g) => { const v = g.map((id) => state.an[id]?.pct).filter((x) => x != null); return v.length ? v.reduce((t, x) => t + x, 0) / v.length : null; };
  $('ovList').innerHTML = [...groups].sort((x, y) => catRank(x[0]) - catRank(y[0]) || y[1].length - x[1].length).map(([k, g]) => {
    const shut = !!closed[k] && !q;
    const m = g.length > 1 ? avgOf(g) : null; // 只有一檔時平均就是它自己，不重複顯示
    return `<li class="ov-grp"><button type="button" data-grp="${esc(k)}" aria-expanded="${!shut}">${esc(k)}<b class="num">${g.length}</b>${m == null ? '' : `<span class="num ${tone(m)}">平均 ${sPct(m)}</span>`}<span class="ov-caret">${shut ? '展開' : '收起'}</span></button></li>${shut ? '' : g.map(item).join('')}`;
  }).join('');
}

// ---------- 價位提醒 ----------
// 把自訂提醒價的穿越加進訊號（今天剛穿越 = 新訊號，仍在提醒價外 = 持續狀態）
function withAlerts(a, id) {
  if (!a || a.empty) return a;
  const base = { events: a.events.filter((x) => x.key !== 'alert'), states: a.states.filter((x) => !/提醒價/.test(x.t)) };
  const al = alertSignals(a, state.alerts[id]);
  return { ...a, events: [...al.events, ...base.events], states: [...al.states, ...base.states] };
}

function renderAlertForm() {
  const al = state.alerts[state.cur] || {};
  $('alertAbove').value = al.above || '';
  $('alertBelow').value = al.below || '';
  $('alertMsg').textContent = al.above || al.below ? '收盤更新後若穿越會通知你' : '';
}

async function saveAlert(al) {
  if (al && (al.above > 0 || al.below > 0)) state.alerts[state.cur] = al;
  else delete state.alerts[state.cur];
  await chrome.storage.sync.set({ alerts: state.alerts });
  for (const id of Object.keys(state.an)) if (state.an[id] && !state.an[id].empty) state.an[id] = withAlerts(state.an[id], id);
  renderWatch();
  renderMain();
}
$('alertForm').addEventListener('submit', (e) => {
  e.preventDefault();
  saveAlert({ above: Number($('alertAbove').value) || 0, below: Number($('alertBelow').value) || 0 });
});
$('alertClear').addEventListener('click', () => saveAlert(null));

// ---------- 訊號的歷史表現 ----------

// ---------- 訊號可信度、注意程度、今日一句話 ----------
function relOf(id) {
  const a = state.an[id];
  if (!a || a.empty) return null;
  state.relC = state.relC || {};
  const k = id + a.last.time + a.daily.length;
  if (!state.relC[k]) { try { state.relC[k] = signalReliability(a.daily); } catch (e) { state.relC[k] = {}; } }
  return state.relC[k];
}
const usefulEvents = (id) => { const a = state.an[id]; const rel = relOf(id); return a && !a.empty ? a.events.filter((e) => !weakSignal(rel, e)) : []; };
// 加權指數某一天的漲跌（%）。要指定日期：指數 14:30 就更新，個股可能還停在前一天，混在一起會誤判強弱
function mktPct(date) {
  const t = state.mkt?.taiex || [], i = t.findLastIndex((x) => x[0] === date);
  return i > 0 ? (t[i][1] / t[i - 1][1] - 1) * 100 : null;
}
// 注意程度：本股有效的看空訊號、明顯偏離大盤、貼近支撐、近期事件與公告
function attention(id) {
  const a = state.an[id];
  if (!a || a.empty) return { score: -1, level: 'gray', why: [] };
  const why = [];
  let sc = 0;
  for (const e of usefulEvents(id)) {
    if (e.key === 'ma20up' || e.key === 'ma20down') continue; // 七年全市場實測：之後 20 天只差 0.2% 到 0.4%
    if (e.key === 'alert') { sc += 3; why.push(e.t); }
    else if (e.d < 0 && SIGNAL_DIR[e.key]) { sc += 3; why.push(e.t); }
    else if (e.d > 0 && SIGNAL_DIR[e.key]) { sc += 1.5; why.push(e.t); }
    else if (e.key === 'volume' || e.key === 'inst') { sc += 0.5; }
  }
  const m = mktPct(a.last.time);
  if (m != null) {
    const gap = a.pct - m;
    if (Math.abs(gap) >= 3) { sc += 2; why.push(`${gap < 0 ? '弱' : '強'}於大盤 ${Math.abs(gap).toFixed(1)} 個百分點`); }
    else if (Math.abs(gap) >= 1.5) sc += 1;
  }
  const lv = a.levels || {};
  if (lv.sup) { const d = (1 - lv.sup.price / a.last.close) * 100; if (d >= 0 && d <= 2) { sc += 1; why.push(`離支撐 ${fmtP(lv.sup.price, priceDigits(a.last.close))} 只剩 ${d.toFixed(1)}%`); } }
  const ev = (state.cal[id] || []).find((e) => { const dd = daysTo(e.date); return dd >= 0 && dd <= 1 && !/營收公布期限|公布期限/.test(e.t); });
  if (ev) { sc += 1.5; why.push(`${whenText(daysTo(ev.date))} ${ev.who.self ? '' : ev.who.name + ' '}${ev.t}`); }
  const ann = ((state.anns || {})[id] || []).find((x) => daysTo(x.d) >= -1);
  if (ann) { sc += 2; why.push('有新公告'); }
  return { score: sc, level: sc >= 4 ? 'red' : sc >= 2 ? 'orange' : 'gray', why, ev };
}
function displayOrder() {
  return [...state.watch].map((id, i) => ({ id, i, s: attention(id).score })).sort((x, y) => y.s - x.s || x.i - y.i).map((x) => x.id);
}
const LEVEL_TEXT = { red: '需要處理', orange: '留意', gray: '照常' };


// ---------- 明天看哪些價位 ----------
// ---------- 預測（基準區間、相似走勢、Kronos、事件反應） ----------
function forecastGroupIds(id) {
  const theme = THEMES.find((t) => t.ids?.includes(id) && !isSide(t.name, id));
  if (theme?.ids?.length >= 3) return theme.ids;
  const cat = clsOf(id).cat;
  if (!cat) return [];
  return Object.keys(state.info || {}).filter((x) => x !== id && clsOf(x).cat === cat);
}
function forecastEvalKey() {
  const ev = state.pev || {};
  return ['analog', 'kronos'].map((m) => { const s = ev[m] || {}; return [m, s.n || 0, s.sessions || 0, s.independentSessions || 0, s.skill ?? ''].join(':'); }).join('|');
}
function fcOf(id) {
  state.fc ||= {};
  const a = state.an[id];
  if (!a || a.empty) return null;
  const k = [a.last.time, state.models?.kronos?.date || '', state.market?.dates?.at(-1) || '', forecastEvalKey()].join('|');
  const hit = state.fc[id];
  if (hit && hit.k === k) return hit.v;
  let v = null;
  try {
    v = stockForecast(id, a, state.data[id], state.models || {}, {
      evaluations: state.pev || {}, market: state.market || null, groupIds: forecastGroupIds(id),
    });
  } catch (e) { v = null; }
  state.fc[id] = { k, v };
  return v;
}
const ratioPct = (x) => sPct((x - 1) * 100, 1);
function forecastChange(id, f) {
  const rows = (state.predLog || []).filter((x) => x.date < f.date && x.data?.[id]?.ensemble?.p != null);
  const old = rows.at(-1)?.data?.[id]?.ensemble?.p;
  const p = f.ensemble?.pUp;
  if (old == null || p == null) return '';
  if (old >= 0.6 && p <= 0.45) return '先前偏多的綜合預測已明顯轉弱';
  if (old <= 0.4 && p >= 0.55) return '先前偏空的綜合預測已明顯轉強';
  return '';
}
function forecastHTML(id, a) {
  const f = fcOf(id);
  if (!f || !f.base) return '';
  const dg = priceDigits(a.last.close);
  const c = a.last.close;
  const b = f.base;
  const ev = state.pev || {};
  const rec = (m) => {
    const s = ev[m];
    if (!s || s.n < PRED_MIN) return `<span class="muted small">成績累積中 ${s?.n || 0}/${PRED_MIN}</span>`;
    if (m === 'base') {
      if (s.nq < PRED_MIN) return `<span class="muted small">成績累積中 ${s.nq}/${PRED_MIN}</span>`;
      return s.bandOk ? '<span class="rv ok">成績：範圍可靠</span>' : `<span class="rv bad">成績：範圍${s.cov80 < 0.8 ? '太窄' : '太寬'}</span>`;
    }
    return s.ok ? '<span class="rv ok">成績：通過歷史驗證</span>' : '<span class="rv bad">成績：尚未通過驗證</span>';
  };
  const rows = [];
  rows.push(`<div class="fc-r"><span class="fc-k">5 日後可能範圍</span><span class="fc-v num"><b>${fmtP(c * b.q[0], dg)} ～ ${fmtP(c * b.q[4], dg)}</b>（80%，${ratioPct(b.q[0])} 到 ${ratioPct(b.q[4])}）；一半機會在 ${fmtP(c * b.q[1], dg)} ～ ${fmtP(c * b.q[3], dg)}</span><span class="fc-s">${rec('base')}</span></div>`);
  const g = f.gap;
  rows.push(`<div class="fc-r"><span class="fc-k">明天正常波動</span><span class="fc-v num">${ratioPct(b.day1[0])} ～ ${ratioPct(b.day1[1])}（80%）${b.volPct >= 80 ? `，<b>波動在一年中前 ${100 - b.volPct}% 高</b>` : b.volPct <= 20 ? '，波動偏低' : ''}${g ? `；過去一年 ${Math.round(g.f3 * 100)}% 的日子開盤跳空超過 3%` : ''}</span><span class="fc-s"></span></div>`);
  if (f.analog) {
    const an = f.analog;
    rows.push(`<div class="fc-r"><span class="fc-k">相似走勢</span><span class="fc-v num">過去最像最近 20 天的 ${an.k} 段，5 日後 <b class="${an.pUp >= 0.6 ? 'up' : an.pUp <= 0.4 ? 'down' : ''}">${an.ups} 段上漲</b>，中位數 ${sPct(an.med * 100, 1)}<details class="fc-cases"><summary>看是哪幾段</summary>${an.cases.slice(0, 15).map((x) => `<span>${md(x.date)} <span class="${tone(x.f)}">${sPct(x.f * 100, 1)}</span></span>`).join('')}</details></span><span class="fc-s">${rec('analog')}</span></div>`);
  }
  if (f.kronos) {
    const k = f.kronos;
    rows.push(`<div class="fc-r"><span class="fc-k">Kronos 模型</span><span class="fc-v num">上漲機率 <b class="${k.pUp >= 0.6 ? 'up' : k.pUp <= 0.4 ? 'down' : ''}">${Math.round(k.pUp * 100)}%</b>，中位數 ${ratioPct(k.q[2])}，80% 範圍 ${ratioPct(k.q[0])} 到 ${ratioPct(k.q[4])}</span><span class="fc-s">${rec('kronos')}</span></div>`);
  } else if (f.kronosLine) {
    const k = f.kronosLine;
    rows.push(`<div class="fc-r"><span class="fc-k">Kronos 模型</span><span class="fc-v num">${md(k.date)} 收盤後算的：5 日後上漲機率 <b>${Math.round(k.pUp * 100)}%</b>，中位數 ${ratioPct(k.med.at(-1))}<span class="muted small">（今天的通常隔天清晨才算好，過期的不列入綜合方向）</span></span><span class="fc-s">${rec('kronos')}</span></div>`);
  } else if (f.kronosMiss) {
    rows.push(`<div class="fc-r"><span class="fc-k">Kronos 模型</span><span class="fc-v muted small">${esc(f.kronosMiss)}</span><span class="fc-s"></span></div>`);
  }
  const en = f.ensemble;
  if (en?.pUp != null) {
    const src = en.sources.map((x) => x.name === 'analog' ? '相似走勢' : 'Kronos').join('＋');
    rows.push(`<div class="fc-r fc-main"><span class="fc-k">綜合 5 日方向</span><span class="fc-v num"><b class="${en.direction === 'up' ? 'up' : en.direction === 'down' ? 'down' : ''}">${en.label}</b>・上漲機率 ${Math.round(en.pUp * 100)}%・${en.status === 'consensus' ? '雙模型共識' : '單一模型'}（${src}）</span><span class="fc-s">${rec('ensemble')}</span></div>`);
  } else {
    const why = en?.excluded?.map((x) => x.reason).slice(0, 2).join('；') || '需要更多預測紀錄';
    rows.push(`<div class="fc-r"><span class="fc-k">綜合 5 日方向</span><span class="fc-v muted small">尚無通過驗證的方向模型：${esc(why)}</span><span class="fc-s">${rec('ensemble')}</span></div>`);
  }
  const change = forecastChange(id, f);
  if (change) rows.push(`<div class="fc-r"><span class="fc-k">預測變化</span><span class="fc-v down">${esc(change)}</span><span class="fc-s"></span></div>`);
  const ctx = f.context;
  if (ctx?.status === 'ok') {
    const ex = ctx.excess;
    const conditionText = `${ctx.condition}；歷史 ${ctx.n} 組不重疊樣本中，${Math.round(ex.positive * 100)}% 的個股在 5 日後跑贏大盤，中位數超額報酬 ${sPct(ex.median * 100, 1)}（10–90% ${sPct(ex.q10 * 100, 1)} 至 ${sPct(ex.q90 * 100, 1)}）`;
    const groupText = ctx.groupAvailable ? `；同產業／題材相對大盤中位數 ${sPct(ctx.group.median * 100, 1)}` : '';
    rows.push(`<div class="fc-r"><span class="fc-k">市場環境對照</span><span class="fc-v">${esc(conditionText + groupText)}</span><span class="fc-s muted small">歷史條件統計</span></div>`);
  } else if (ctx?.status === 'insufficient') {
    rows.push(`<div class="fc-r"><span class="fc-k">市場環境對照</span><span class="fc-v muted small">${esc(ctx.reason)}；增加更多歷史市場資料後再判斷</span><span class="fc-s"></span></div>`);
  } else {
    const nDays = state.market?.dates?.length || 0;
    rows.push(`<div class="fc-r"><span class="fc-k">市場環境對照</span><span class="fc-v muted small">${nDays && nDays < 100 ? `全市場歷史還在分次補齊（目前 ${nDays} 天，需要 100 天以上；每次打開多補約 12 天）` : '全市場歷史資料尚未載入'}</span><span class="fc-s"></span></div>`);
  }
  if (f.divergence?.kind) rows.push(`<div class="fc-r"><span class="fc-k">外資與價格</span><span class="fc-v ${f.divergence.kind === 'distribution' ? 'down' : 'up'}">${esc(f.divergence.message)}（近 ${f.divergence.days} 日淨買賣／成交量 ${sPct(f.divergence.flowRatio * 100, 1)}）</span><span class="fc-s"></span></div>`);
  return `<div class="fc"><div class="row-between"><h4 class="r-sub">${esc(nameOf(id))}接下來 5 天的預測</h4><span class="muted small">還沒通過驗證的只放在這裡，不影響體檢與計畫</span></div>${rows.join('')}<p class="muted small">綜合方向只採用通過歷史驗證的模型；基準模型提供區間。市場環境對照是歷史條件樣本，並非獨立預測模型。日 K 圖最右邊畫的就是這些預測。</p></div>`;
}

// ---------- 進場體檢：把趨勢、價位、量價、籌碼、大盤、相對強度、事件整理成一個結論 ----------
function entryOf(id) {
  const a = state.an[id];
  if (!a || a.empty) return null;
  const c = chipOf(id);
  const hasChips = c && (c.inst || c.margin || c.broker);
  const events = (state.cal[id] || []).filter((e) => e.who?.self && daysTo(e.date) >= 0 && daysTo(e.date) <= 14);
  try {
    return entryCheck(a.daily, { id,
      levels: a.levels,
      rs: state.pulse?.rs?.[id]?.rs ?? null,
      regime: state.pulse?.regime || null,
      chips: hasChips ? c.verdict : null,
      fund: fundOf(id),
      events,
    });
  } catch (e) { return null; }
}
function entryBt(id) {
  const a = state.an[id], costs = planCosts({...planSet(), product:id});
  state.ebt ||= {};
  const k = [a.last.time, a.daily.length, costs.discount, costs.minFee].join('|');
  if (state.ebt[id]?.k !== k) {
    let v = null;
    try { v = entryBacktest(a.daily, { costs }); } catch (e) { v = null; }
    state.ebt[id] = { k, v };
  }
  return state.ebt[id].v;
}
const ST = { ok: ['✓', 'ok'], warn: ['△', 'warn'], bad: ['✗', 'bad'], na: ['–', 'na'] };

// 買點、停損、目標：整頁只有這一組，價位表、計畫、時光機都用它。預設是體檢算的；自己調整只在這次打開、這一檔有效
const planSet = () => ({ ...PLAN_SETTINGS, ...(state.ps || {}), product: state.cur });
function planOf(id) {
  const a = state.an[id];
  if (!a || a.empty) return null;
  const bars = a.daily, check = priceCheck(bars, { id, lv: a.levels });
  if (!check) return null; // 日 K 不到 70 天
  const f = { ...PLAN_FORM, ...(state.adj?.[id] || {}) }, tags = findSetups(bars.map((b) => b.close)).tags;
  const spec = { ...formSpec(f, { check, setups: tags }), product: id };
  return { id, f, mine: !isDefault(f), bars, tags, check, spec, plan: makePlan(bars, spec) };
}
// 全市場每檔近 60 日的波動，跌幅估計和勝算卡共用；要等全市場行情
function volsNow() {
  const m = state.market, k = m?.dates?.length ? m.dates.at(-1) + m.dates.length : '';
  if (k && state.mvAt !== k) { state.mv = marketVols(m); state.mvAt = k; }
  return state.mv;
}
// 接下來 20 天可能跌多深（lib/risk.js）
const riskOf = (id, stop) => dropRisk(state.an[id].daily, volsNow(), { stop });

// 勝算卡：過去條件差不多的股票，後來 60 個交易日漲跌超過兩成的比例（lib/lab.js、data/odds.json）
function oddsOfStock(id) {
  const a = state.an[id], rs = state.pulse?.rs?.[id], mv = state.odds && rs?.liquid ? volsNow() : null;
  if (!mv || !a || a.empty) return null;
  const y = (a.revenue || []).slice(-3).map((x) => (x.yoy == null ? null : Math.round(x.yoy))), ok = y.length === 3 && y.every((v) => v != null); // 取整數，和資料檔的分格一致
  return oddsOf(state.odds, oddsCell({ rs: rs.rs, y3: ok ? Math.min(...y) : null, y2: ok ? Math.max(y[1], y[2]) : null, vo: volRank(mv, mv.map[id]), fin: isFinancial((state.info[id]?.industries || []).join('、')) }));
}
function renderOdds(id) {
  const o = oddsOfStock(id), rs = state.pulse?.rs?.[id], p = (x) => `${Math.round(x * 100)}%`;
  if (!o) { $('oddsBox').innerHTML = rs && !rs.liquid && state.odds ? '<p class="muted small">勝算：這檔每天成交不到 2,000 萬元，過去沒有條件差不多的股票可以對照。</p>' : ''; return; }
  // 直線是全部股票的平均
  const bar = (k, v, base, cls) => `<div class="od"><span>${k}</span><b class="num ${cls}">${p(v)}</b><span class="od-bar ${cls}" aria-hidden="true"><i style="width:${(v * 100).toFixed(1)}%"></i><em style="left:${(base * 100).toFixed(1)}%"></em></span><small class="muted num">全部股票平均 ${p(base)}</small></div>`;
  const c = state.odds.check, gap = ['up', 'dn'].flatMap((k) => c[k].map(([e, r]) => Math.abs(e - r))), off = (gap.reduce((s, x) => s + x, 0) / gap.length) * 100;
  $('oddsBox').innerHTML = `<h4 class="entry-h">勝算 <small class="muted">過去條件差不多的股票，後來 60 個交易日怎麼了</small></h4>
    <div class="od-row">${bar('曾經漲超過兩成', o.up, o.all.up, 'up')}${bar('曾經跌超過兩成', o.dn, o.all.dn, 'down')}${bar('最後贏過一半的股票', o.half, o.all.half, '')}</div>
    <p class="muted small">這檔現在是：${cellText(o.cell)}。2019 年以來同樣條件的有 ${fmtInt(o.n)} 筆${o.n < 300 ? '，偏少，看大概就好' : ''}。拿 2022 年以前的資料估、和 2023 年以後的實際比例比，平均差 ${off.toFixed(0)} 個百分點。估得出漲跌的機會，估不出會不會贏 0050。</p>`;
}
const RISK_EV = '「九成」的價位，2023 年以後的全市場實際守住 91%；像 2026 年這種大跌的年份只有 86%，會比估的更深。';

function renderEntry() {
  const id = state.cur, a = state.an[id], head = $('entryHead');
  if (!head) return;
  const e = a && !a.empty ? entryOf(id) : null, t = e ? planOf(id) : null;
  $('planBox').hidden = !t;
  if (!e) $('entryChecks').innerHTML = $('ladder').innerHTML = $('entryBt').innerHTML = '';
  renderCond(id);
  renderBtTab();
  if (!e) $('oddsBox').innerHTML = ''; else renderOdds(id);
  if (!a || a.empty) { head.innerHTML = ''; return; }
  const dg = priceDigits(a.last.close), hd = holdingOf(id);
  const hold = hd ? `<p class="sig-hold"><span class="tag">持股</span>${fmtInt(hd.shares)} 股，成本 ${fmtP(hd.cost, dg)}，收盤損益 <b class="${tone(a.last.close - hd.cost)}">${sPct((a.last.close / hd.cost - 1) * 100, 1)}</b>（${sInt((a.last.close - hd.cost) * hd.shares)} 元）${!hd.stop ? '，還沒設停損' : a.last.close <= hd.stop ? `，<b class="down">已跌破你的停損 ${fmtP(hd.stop, dg)}</b>` : `，離你的停損 ${fmtP(hd.stop, dg)} 還有 ${sPct((a.last.close / hd.stop - 1) * 100, 1)}`}。下面的體檢可當作加碼參考。</p>` : '';
  if (!e) { head.innerHTML = `<div class="row-between"><h3>進場體檢</h3></div>${hold}<p class="empty">日 K 不到 70 天，還不能體檢</p>`; return; }
  head.innerHTML = `<div class="row-between"><h3>進場體檢</h3><span class="muted small">規則都列在下面，不是投資建議</span></div>
    ${hold}
    <div class="entry-verdict ${e.state}"><b>${e.label}</b><span>${esc(e.why)}</span><small class="muted">${e.ok}／${e.scored} 項理想</small></div>
    <p class="entry-ev small">${esc(e.ev)}</p>`;
  $('entryChecks').innerHTML = `<h4 class="entry-h">檢查清單</h4><ul class="checks">${e.items.map((x) => `<li class="ck ${ST[x.status][1]}"><span class="ck-i" aria-label="${x.status}">${ST[x.status][0]}</span><span class="ck-l">${x.label}</span><span class="ck-v num">${esc(x.value)}</span><span class="ck-w muted small">${esc(x.why)}</span></li>`).join('')}</ul>`;
  const risk = riskOf(id, t.plan.ok ? t.plan.stop : null);
  renderLadder(a, t, risk);
  renderPlan(t, risk);
  renderEntryBt(id);
}

// 價位表：目標、壓力、月線、收盤、買點、支撐、停損、20 天低點，由高到低一張表
function renderLadder(a, t, risk) {
  const id = state.cur;
  const c = a.last.close, dg = priceDigits(c);
  const rows = priceRows({ product: id, close: c, lv: a.levels || {}, ma: sma(a.daily, 20).at(-1)?.value, check: t.check, plan: t.plan, risk });
  const lb = breakouts(a.daily, PERIODS.d.look).at(-1);
  const en = fcOf(state.cur)?.ensemble;
  const notes = [
    lb ? `最近一次：<b class="${lb.type === 'up' ? 'up' : 'down'}">${md(lb.time)} ${lb.type === 'up' ? '帶量突破' : '跌破'} ${fmtP(lb.price, dg)}</b>（前 20 日${lb.type === 'up' ? '高點' : '低點'}）。` : '',
    en?.pUp != null && state.pev?.ensemble?.ok ? `通過驗證的綜合預測：5 日後上漲機率 <b>${Math.round(en.pUp * 100)}%</b>。` : '', // 沒通過驗證的只放在「訊號準不準」
  ].filter(Boolean).join('');
  $('ladder').innerHTML = `<h4 class="entry-h">價位，由高到低 <small class="muted">由支撐壓力與過去波動算出，不是預測</small></h4>
    ${priceTableHTML(rows, c, id)}
    ${notes ? `<p class="small lad-bk">${notes}</p>` : ''}${risk ? `<p class="muted small lad-bk">20 天低點只估會跌多深，不預測漲跌；想分批買，可以拿這兩個價位當參考。${RISK_EV}</p>` : ''}`;
}

// 隔日計畫（4.9 從隔日計畫頁併過來）
function renderPlan(t, risk) {
  const p = t.plan, f = fcOf(t.id), form = $('planForm'), ps = planSet();
  if (form.dataset.id !== t.id) { form.dataset.id = t.id; for (const k of Object.keys(PLAN_FORM)) form[k].value = t.f[k]; $('savePlanMsg').textContent = ''; }
  form.querySelector('[data-for=entryPrice]').hidden = t.f.entry !== 'price';
  form.querySelector('[data-for=stopVal]').hidden = !['atr', 'pct', 'price'].includes(t.f.stop);
  $('planReset').hidden = !t.mine;
  $('savePlan').disabled = $('goTM').disabled = !p.ok;
  const liq = p.ok ? liquidity(t.bars, { shares: planSize(p, ps).shares }) : null;
  $('planOut').innerHTML = planHTML(p, { ps, risk, warnings: p.ok ? planWarnings(p, { base: f?.base, gap: f?.gap, liq }) : [] });
  renderTracked();
}
function renderTracked() {
  const list = (state.trackRes?.plans || []).filter((x) => x.plan.id === state.cur && !CLOSED.has(x.cur?.state));
  const P = (x) => fmtP(x, priceDigits(state.an[state.cur]?.last?.close ?? x));
  $('planTrack').innerHTML = list.map(({ plan: p, cur }) => `<p class="small">已在追蹤：${md(p.date)} 的計畫，買點 ${P(p.entry)}、停損 ${P(p.stop)}、目標 ${P(p.target)}，${PLAN_STATE[cur?.state || 'waiting']}${cur?.R == null ? '' : `，目前 ${cur.R >= 0 ? '+' : '−'}${Math.abs(cur.R).toFixed(1)}R`}。<a href="plan.html">到計畫頁看全部</a></p>`).join('');
}
function adjustPlan() {
  const form = $('planForm');
  (state.adj ||= {})[state.cur] = Object.fromEntries(Object.keys(PLAN_FORM).map((k) => [k, form[k].value]));
  renderEntry();
}
$('planForm').addEventListener('input', adjustPlan);
$('planForm').addEventListener('submit', (e) => e.preventDefault());
$('planReset').addEventListener('click', () => { delete state.adj?.[state.cur]; $('planForm').dataset.id = ''; renderEntry(); });
$('savePlan').addEventListener('click', async () => {
  const t = planOf(state.cur), msg = $('savePlanMsg');
  if (!t?.plan.ok) return;
  const ps = planSet();
  // 時光機的預估一起存，計畫結束後對答案
  let tm = null;
  try { const r = simulate(t.bars, t.plan, { costs: planCosts(ps), volScale: volScale(t.bars) }); if (r.ok) tm = { target: r.share.target, stop: r.share.stop, neither: r.share.neither, no_entry: r.share.no_entry }; } catch (e) { /* 沒有預估也能追蹤 */ }
  try {
    await savePlan({ ...t.plan, id: t.id, name: nameOf(t.id), setups: t.tags, shares: planSize(t.plan, ps).shares, tm });
    msg.textContent = `已加入追蹤${tm ? `。時光機預估先到目標 ${Math.round(tm.target * 100)}%、先到停損 ${Math.round(tm.stop * 100)}%，結束後對答案` : ''}`;
    renderBrief();
  } catch (e) { msg.textContent = '儲存失敗：' + e.message; }
});
$('goTM').addEventListener('click', () => { openSub('bt'); $('runTM').click(); });

function renderForecast() {
  const a = state.an[state.cur];
  $('fcBox').innerHTML = a && !a.empty ? forecastHTML(state.cur, a) : '';
}
function renderEntryBt(id) {
  const bt = entryBt(id);
  if (!bt || !bt.all.n) { $('entryBt').innerHTML = ''; return; }
  const g = bt.go, al = bt.all;
  const pc = (x) => Math.round(x * 100) + '%';
  let judge = '';
  if (g.n < 8) judge = `<span class="muted">次數太少，還看不出這套規則在這檔準不準</span>`;
  else {
    const edge = g.tradeRetNet - al.tradeRetNet;
    judge = edge >= 1 ? '<b class="up">這套規則的扣成本平均結果較好</b>' : edge <= -1 ? '<b class="down">這套規則扣成本後沒有比較好，參考就好</b>' : '<b>扣成本後與每天進場差不多，參考就好</b>';
  }
  $('entryBt').innerHTML = `<p class="small">過去兩年，只用價格條件：價位符合條件 ${g.n} 次${g.n ? `：${bt.hold} 天內先到目標 ${pc(g.target)}、先碰停損 ${pc(g.stop)}；按停損／停利或到期出場，平均淨報酬 <b class="${tone(g.tradeRetNet)}">${sPct(g.tradeRetNet, 1)}</b>。對照每天進場的平均淨報酬 ${sPct(al.tradeRetNet, 1)}` : ''}。${judge}</p>
    <p class="muted small">淨報酬以一張（1,000 股）估算，已扣你設定的手續費折數、最低手續費及賣出證交稅。籌碼、大盤、相對強度沒有足夠歷史，回測沒有算進去；從現在起每天的體檢結論會記進「指標」那一格對答案。</p>`;
}


// ---------- 指標成績單 ----------
// 今天的指標：技術訊號與籌碼（itemsFromAnalysis）加上只有畫面上算得到的：強弱於大盤、關聯美股、題材排名、千張大戶
function journalExtra(id, a) {
  const out = {};
  const m = mktPct(a.last.time);
  if (m != null) {
    if (a.pct - m >= 2) out.rsUp = 1;
    else if (a.pct - m <= -2) out.rsDn = -1;
  }
  const us = (state.relM[id] || []).filter((x) => x.m && x.e.kind === 'us' && (x.m.corr ?? 0) >= 0.2 && x.m.date < a.last.time && Math.abs(x.m.r1) >= 1.5);
  if (us.length) out.usrel = Math.sign(us.sort((x, y) => Math.abs(y.m.r1) - Math.abs(x.m.r1))[0].m.r1);
  const mk = state.market;
  if (mk && mk.dates.at(-1) === a.last.time) {
    const theme = THEMES.find((t) => t.ids.includes(id));
    if (theme) {
      if (!state.themeRank || state.themeRank.date !== a.last.time) {
        const r = rankBy(sectorTable(mk, THEMES, state.info), 'r5').map((x) => x.name);
        state.themeRank = { date: a.last.time, r };
      }
      const r = state.themeRank.r;
      const pos = r.indexOf(theme.name);
      if (pos >= 0 && pos < 3) out.secTop = 1;
      else if (pos >= 0 && pos >= r.length - 3) out.secBot = -1;
    }
  }
  if (state.pulse && state.pulse.date === a.last.time) Object.assign(out, journalItems(state.pulse.rs[id], state.pulse.regime));
  const sh = state.sh ? holdingSeries(state.sh, id) : [];
  if (sh.length > 1 && daysTo(sh.at(-1).date) >= -6) {
    const d = sh.at(-1).big - sh.at(-2).big;
    if (d >= 0.3) out.bigUp = 1;
    else if (d <= -0.3) out.bigDn = -1;
  }
  const c = chipOf(id);
  if (c) Object.assign(out, chipJournal(c.signals));
  const en = entryOf(id);
  if (en?.key === 'go') out.entryGo = 1;
  else if (en?.key === 'no') out.entryNo = -1;
  return out;
}
let jrTimer = null;
function journalToday() {
  clearTimeout(jrTimer);
  jrTimer = setTimeout(async () => {
    const latest = state.market?.dates?.at(-1) || state.detail?.date;
    if (!latest) return;
    const m = mktPct(latest);
    const regime = m == null ? null : m >= 0 ? 'u' : 'd';
    const preds = {};
    for (const id of state.watch) {
      const a = state.an[id];
      if (!a || a.empty || a.last.time !== latest) continue;
      try { await recordDay(latest, id, { ...itemsFromAnalysis(a), ...journalExtra(id, a) }, regime); } catch (e) { /* 略過 */ }
      const r = recordOf(fcOf(id));
      if (r && Object.keys(r).length) preds[id] = r;
    }
    await recordPreds(latest, preds, { version: modelVersion(state.models || {}) }).catch(() => {});
    renderScore();
  }, 1500);
}
async function closesFor(ids) {
  const out = {};
  for (const id of ids) {
    let a = state.an[id];
    if (!a) { const c = await getCachedStock(id); if (c) a = analyze(patchOne(id, c)); }
    if (a && !a.empty) out[id] = a.daily;
  }
  return out;
}
async function renderScore() {
  const jr = await loadJournal();
  const cur = state.scoreCur ? state.cur : null;
  const ids = [...new Set(jr.flatMap((d) => Object.keys(d.data || {})))];
  const closes = await closesFor(cur ? [cur] : ids);
  // 已拿掉的指標（例如 1.8 以前的 AI 多空辯論）不再列出
  const sc = scorecard(jr, closes, { only: cur }).filter((x) => JKEYS[x.key]);
  renderPredScore().catch(() => {});
  const rel = cur ? relOf(cur) : null;
  $('scoreBtH').hidden = !cur;
  const days = jr.length;
  $('scoreNote').innerHTML = days
    ? `從 ${md(jr[0].date)} 開始記錄，共 ${days} 個交易日${cur ? `（${esc(nameOf(cur))}）` : `、${ids.length} 檔`}。${days < 30 ? '剛開始累積，評語要等每個指標 5 日後滿 20 次才會出現，大約需要 2 到 3 個月。' : ''}`
    : '還沒有記錄。每個交易日收盤後（打開頁面或 16:40 自動更新時）會記下當天的指標。';
  const pc = (h) => (h && h.n ? `${Math.round((h.ok / h.n) * 100)}%<small> /${h.n}</small>` : '–');
  const VERD = { good: ['可參考', 'ok'], bad: ['不準', 'bad'], flat: ['沒有方向', 'mid'], few: ['累積中', 'wait'] };
  $('scoreBody').innerHTML = sc.length
    ? sc.map((s) => {
        const v = VERD[s.verdict];
        const h5 = s.h[5];
        const bt = rel?.[s.key];
        const drift = s.drift === 'better' ? '，近 60 天變準' : s.drift === 'worse' ? '，近 60 天變差' : '';
        return `<tr><td class="l">${esc(JKEYS[s.key] || s.key)}</td><td>${s.n}</td><td>${pc(s.h[1])}</td><td><b>${pc(h5)}</b></td><td>${pc(s.h[20])}</td><td class="${tone(s.avgRet5)}">${s.avgRet5 == null ? '–' : sPct(s.avgRet5, 2)}</td><td>${s.recentRate == null ? '–' : Math.round(s.recentRate * 100) + '%'}</td><td>${pc(s.regime.u)}</td><td>${pc(s.regime.d)}</td>${cur ? `<td>${bt && bt.n ? `${Math.round(bt.rate * 100)}%<small> /${bt.n}</small>` : '–'}</td>` : ''}<td class="l"><span class="rv ${v[1]}">${v[0]}${s.verdict === 'few' ? ` ${h5?.n || 0}/${MIN_N}` : ''}</span>${drift}</td></tr>`;
      }).join('')
    : `<tr><td class="l empty" colspan="${cur ? 11 : 10}">尚無資料</td></tr>`;
}
async function renderPredScore() {
  if (!state.market?.dates?.length) return;
  const log = await loadPredLog();
  const cur = state.scoreCur ? state.cur : null;
  const lg = cur ? log.map((d) => ({ date: d.date, data: d.data[cur] ? { [cur]: d.data[cur] } : {} })) : log;
  const ev = evalPreds(lg, forwardFromMarket(state.market));
  if (!cur) {
    const oldKey = forecastEvalKey();
    state.pev = ev;
    state.predLog = log;
    const newKey = forecastEvalKey();
    // 驗證統計更新後，重新計算模型資格與綜合預測，避免舊快取繼續顯示未校準結果。
    if (oldKey !== newKey) {
      state.fc = {};
      renderEntry();
      renderForecast();
      renderBrief();
    }
  }
  $('predNote').textContent = log.length ? `從 ${md(log[0].date)} 開始記錄，共 ${log.length} 個交易日；方向模型另要求至少 8 組不重疊驗證日。` : '還沒有紀錄。每天收盤會記下各模型的預測。';
  const pc = (x) => (x == null ? '–' : Math.round(x * 100) + '%');
  $('predBody').innerHTML = Object.keys(PMODELS).map((m) => {
    const s = ev[m];
    if (!s) return `<tr><td class="l">${PMODELS[m].label}</td><td>0</td><td>0</td><td>–</td><td>–</td><td>–</td><td>–</td><td class="l muted small">還沒有紀錄</td></tr>`;
    const v = verdictOf(m, s);
    const cls = /累積中/.test(v) ? 'wait' : (m === 'base' ? s.bandOk : s.ok) ? 'ok' : 'bad';
    return `<tr><td class="l">${PMODELS[m].label}</td><td>${s.n}</td><td>${s.pending}</td><td class="${tone(s.skill)}">${s.skill == null ? '–' : s.skill.toFixed(3)}</td><td>${s.calls ? `${pc(s.hit)}<small> /${s.calls}</small>` : '–'}</td><td>${pc(s.cov50)}</td><td>${pc(s.cov80)}</td><td class="l"><span class="rv ${cls}">${esc(v)}</span></td></tr>`;
  }).join('');
}

$('scoreTab').addEventListener('click', (e) => {
  const b = e.target.closest('[data-v]');
  if (!b) return;
  const v = b.dataset.v;
  $('scoreTab').querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  $('scoreInd').hidden = v !== 'ind';
  $('scorePred').hidden = v !== 'pred';
  $('scoreRev').hidden = v !== 'rev';
  $('scoreBt').hidden = v !== 'bt';
  $('scoreMon').hidden = v !== 'mon';
  $('scoreSeg').hidden = !['ind', 'pred'].includes(v);
  state.scoreV = v;
  if (v === 'bt') renderBtTab();
  if (v === 'mon') renderMon();
});
// ---------- 體質分（基本面與估價） ----------
const COND_EV = '七年全市場實測（2019 年 7 月以來 86 個月）：最差的五分之一，60 個交易日後平均比其他股票少漲 1.7%，72% 的月份較差。高分的優勢不穩定，所以只拿來避開變差的公司。';
async function loadCond() {
  if (state.condBusy) return;
  state.condBusy = true;
  try {
    const [rev, fq] = await Promise.all([readPrefix('rev:'), readPrefix('fq:')]);
    state.cond = conditionScores(rev, fq);
  } catch (e) { state.cond = { scores: {} }; }
  state.condBusy = false;
  renderCond(state.cur);
}
const rItem = (k, v, sub = '') => `<div class="r-item"><span class="muted small">${k}</span><b class="num">${v}</b><span class="muted small num">${sub}</span></div>`;
function renderCond(id) {
  if (!state.cond) { loadCond(); return; }
  const c = state.cond.scores?.[id], f = { revMin3: '%', revAcc: ' 點', opChg: '%', gmChg: ' 點' };
  $('condBox').innerHTML = !c ? '' : `<div class="row-between"><h4>體質分：營收、毛利率、本業獲利在變好還是變差</h4><span class="muted small">和全市場 ${state.cond.n} 家比，營收到 ${state.cond.ym.replace('-', '/')}、財報到 ${c.q}</span></div><div class="r-grid">
      ${rItem('總分（1 到 99）', c.score, c.score <= 20 ? '<span class="down">最差的五分之一，先弄清楚原因</span>' : c.score >= 80 ? '前五分之一' : '中間')}
      ${Object.entries(c.parts).map(([k, x]) => rItem(COND_PARTS[k], `<span class="${tone(x.v)}">${x.v > 0 ? '+' : x.v < 0 ? '−' : ''}${Math.abs(x.v).toFixed(1)}${f[k]}</span>`, `${k === 'opChg' ? '占去年同季營收，' : ''}贏過 ${x.pct}% 的公司`)).join('')}
    </div><p class="muted small">${COND_EV}</p>`;
}

async function renderMon() {
  $('monBody').innerHTML = '<p class="muted">檢查中</p>';
  await renderMonitor($('monBody'), { market: state.market, chains: await loadChains().catch(() => ({ list: [] })) });
}
$('monRefresh').addEventListener('click', renderMon);

// ---------- 規則回測：體檢價位、時光機、突破規則 ----------
// 時光機重播的就是「走勢與體檢」那一組買點、停損、目標（自己調整過就用調整後的）
function renderBtTab() {
  if (state.scoreV !== 'bt') return;
  const t = planOf(state.cur), p = t?.plan;
  const key = [state.cur, t?.bars.at(-1).time, p?.entry, p?.stop, p?.target, p?.holdDays, p?.errors].join();
  if (state.btKey === key) return; // 價位沒變就留著已經跑好的結果
  state.btKey = key;
  $('tmOut').innerHTML = '';
  state.tm = null;
  $('labOut').innerHTML = $('labNote').textContent = '';
  const P = (x) => fmtP(x, priceDigits(t.plan.refClose)); // 小數位數和價位表一樣
  $('tmFor').textContent = !t ? '' : !t.plan.ok ? t.plan.errors.join('；') : `用${t.mine ? '你調整過' : '體檢'}的價位：買點 ${P(t.plan.entry)}、停損 ${P(t.plan.stop)}、目標 ${P(t.plan.target)}，最多抱 ${t.plan.holdDays} 天。從近兩年的日 K 隨機抽樣重播一萬次，看先碰到哪一個。`;
  $('runTM').disabled = !t?.plan.ok;
}
$('runTM').addEventListener('click', () => {
  const t = planOf(state.cur);
  if (!t?.plan.ok) return;
  $('runTM').disabled = true;
  $('tmOut').innerHTML = '<p class="empty">重播中</p>';
  setTimeout(() => {
    try { const r = renderTimeMachine($('tmOut'), { plan: t.plan, bars: t.bars, tags: t.tags, spec: t.spec, costs: planCosts(planSet()) }); state.tm = r && { r, plan: t.plan }; } catch (e) { $('tmOut').innerHTML = `<p class="empty">重播失敗：${esc(e.message)}</p>`; }
    $('runTM').disabled = false;
  }, 20);
});
window.addEventListener('resize', () => { const cv = $('tmOut').querySelector('.tm-fan'); if (state.tm && cv?.offsetParent) drawFan(cv, state.tm.r.bands, state.tm.plan); });
const labOpt = () => ({ out: $('labOut'), note: $('labNote'), nameOf });
const isCommon = (id) => /^[1-9]\d{3}$/.test(id);
$('labOne').addEventListener('click', () => { if (isCommon(state.cur)) runStrategyLab([state.cur], labOpt()); else $('labOut').innerHTML = '<p class="empty">只能測普通股。</p>'; });
$('labWatch').addEventListener('click', () => { const ids = state.watch.filter(isCommon); if (ids.length) runStrategyLab(ids, labOpt()); else $('labOut').innerHTML = '<p class="empty">自選股裡沒有可以測的普通股。</p>'; });

$('scoreSeg').addEventListener('click', (e) => {
  const b = e.target.closest('[data-v]');
  if (!b) return;
  state.scoreCur = b.dataset.v === 'cur';
  $('scoreSeg').querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  renderScore();
});


// ---------- 觀察清單與情報雷達數字 ----------
function renderObsSide() {
  const ob = state.observe || [];
  const last = state.market?.prices?.at(-1) || {};
  const from = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10);
  $('obsList').innerHTML = ob.map((id) => {
    const p = last[id], n = (state.anns?.[id] || []).filter((x) => x.d >= from).length;
    return `<li><span><button type="button" data-open="${id}">${esc(nameOf(id))}</button>${n ? ` <span class="muted small">7 天內公告 ${n} 則</span>` : ''}</span><span class="num">${p ? `${fmtP(p[0])} <span class="${tone(p[2])}">${sPct(p[2] * 100, 1)}</span>` : ''} <button type="button" class="obs-x" data-unobs="${id}" aria-label="不再觀察 ${esc(nameOf(id))}">×</button></span></li>`;
  }).join('') || '<li class="muted small">查詢股票後按「＋ 觀察」，就會列在這裡。</li>';
}
$('obsList').addEventListener('click', async (e) => {
  const u = e.target.closest('[data-unobs]');
  if (!u) return;
  state.observe = (state.observe || []).filter((x) => x !== u.dataset.unobs);
  await setObserve(state.observe);
  $('sObs').hidden = state.watch.includes(state.cur) || state.observe.includes(state.cur);
  renderObsSide();
});
$('obsList').addEventListener('click', (e) => { const b = e.target.closest('[data-open]'); if (b) openStock(b.dataset.open); });
$('sObs').addEventListener('click', async () => {
  state.observe = [...new Set([...(state.observe || []), state.cur])];
  await setObserve(state.observe);
  $('sObs').hidden = true;
  renderObsSide();
});
// 情報雷達按鈕上的數字：最新一天的重要情報
async function radarBadge() {
  try {
    const { anns = {} } = await chrome.storage.local.get('anns');
    const { qfii } = await chrome.storage.local.get('qfii');
    const shares = {};
    for (const [id, v] of Object.entries(qfii?.map || {})) shares[id] = v[2];
    const links = {};
    for (const id of [...state.watch, ...(state.observe || [])]) links[id] = ['自選股'];
    // 最新一個正常交易日（週末偶爾有零星公告，至少 10 則才算）
    const cnt = {};
    for (const a of Object.values(anns).flat()) cnt[a.d] = (cnt[a.d] || 0) + 1;
    const latest = Object.keys(cnt).filter((d) => cnt[d] >= 10).sort().at(-1);
    const items = buildIntel({ anns, market: state.market, shares, keywords: await getKeywords(), links, since: latest });
    const { intelBadge } = await chrome.storage.local.get('intelBadge');
    const n = intelBadge && intelBadge.date === latest ? intelBadge.n : items.filter((x) => x.important).length;
    $('radarBadge').textContent = n ? `${md(latest)} ${n} 則` : '';
  } catch (e) { /* 略過 */ }
}

// ---------- 自選股合併時間軸 ----------
function renderSideCal() {
  const el = $('sideCal');
  if (!el) return;
  const map = new Map();
  for (const id of state.watch) {
    for (const e of state.cal[id] || []) {
      const dd = daysTo(e.date);
      if (dd < 0 || dd > 14) continue;
      // 本股事件以「日期＋事件名稱」合併（例如四檔的財報期限）；關聯公司事件以公司合併
      const k = e.date + '|' + (e.who.self ? e.t : (e.who.id || e.who.name) + e.t);
      const x = map.get(k) || { date: e.date, t: e.who.self ? e.t : `${e.who.name} ${e.t}`, self: !!e.who.self, ids: new Set(), rel: [] };
      x.ids.add(id);
      if (!e.who.self) x.rel.push(`${nameOf(id)}的${e.who.rel}`);
      map.set(k, x);
    }
  }
  const list = [...map.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)).slice(0, 12);
  if (!list.length) return (el.innerHTML = '<li class="muted small">未來兩週沒有已知事件</li>');
  el.innerHTML = list.map((x) => {
    const ids = [...x.ids];
    const who = x.self ? (ids.length === state.watch.length && ids.length > 1 ? '自選股全部' : ids.map((i) => stockLink(i, nameOf(i))).join('、')) : [...new Set(x.rel)].map(esc).join('、');
    const dd = daysTo(x.date);
    return `<li class="${dd <= 1 ? 'soon' : ''}"><span class="tl-d num">${md(x.date)}<br><span class="muted">${whenText(dd)}</span></span><span class="tl-dot${x.self ? '' : ' tl-other'}"></span><span class="tl-b"><b>${esc(x.t)}</b><span class="muted small">${who}</span></span></li>`;
  }).join('');
}

// ---------- 對答案 ----------
function reviewOf(id) {
  const data = state.data[id];
  if (!data) return null;
  const pd = patchOne(id, data);
  const key = id + ':' + pd.price.at(-1)[0] + ':' + pd.price.length;
  if (state.rv?.[key]) return state.rv[key];
  state.rv = state.rv || {};
  try { state.rv[key] = reviewStock(pd); } catch (e) { state.rv[key] = null; }
  return state.rv[key];
}
const RES_CLS = { 應驗: 'ok', 守住: 'ok', 突破: 'ok', 未應驗: 'bad', 跌破: 'bad', 未突破: 'mid', 待觀察: 'wait' };
function renderReview() {
  const id = state.cur;
  const r = id && reviewOf(id);
  if (!r || !r.days.length) return ($('review').innerHTML = '<p class="empty">這檔近 20 個交易日沒有可以對答案的提醒</p>');
  const row = (d) => d.items.map((x, k) => `<tr>${k === 0 ? `<td rowspan="${d.items.length}" class="l num">${md(d.date)}<br><span class="muted small">收 ${fmtP(d.close)}</span></td>` : ''}<td class="l">${esc(x.t)}</td><td><span class="rv ${RES_CLS[x.res]}">${x.res}</span></td><td class="num ${tone(x.move)}">${x.done ? '' : '目前 '}${sPct(x.move, 1)}</td></tr>`).join('');
  const pct = r.total ? Math.round((r.hit / r.total) * 100) : null;
  const all = state.watch.map((w) => reviewOf(w)).filter(Boolean);
  const T = all.reduce((s2, x) => s2 + x.total, 0);
  const Hh = all.reduce((s2, x) => s2 + x.hit, 0);
  $('review').innerHTML = `
    <p class="small"><b>${esc(nameOf(id))}</b> 之前的提醒後來怎麼了（以當時看得到的資料重算）。本股近 20 個交易日的方向訊號 <b>${r.total}</b> 次，${REVIEW_H} 日後方向正確 <b>${r.hit}</b> 次${pct != null ? `（${pct}%）` : ''}${state.watch.length > 1 && T ? `；自選股合計 ${T} 次，正確 ${Hh} 次（${Math.round((Hh / T) * 100)}%）` : ''}。${r.total < 5 ? '次數還少，參考就好。' : pct != null && pct < 50 ? '低於一半，這檔的訊號最近不太可靠。' : ''}</p>
    <div class="tbl-wrap"><table class="tbl rv-tbl"><thead><tr><th class="l">提醒日</th><th class="l">當時的提醒</th><th>結果</th><th>${REVIEW_H} 日後漲跌</th></tr></thead><tbody>${r.days.slice(0, 3).map(row).join('')}</tbody></table></div>
    ${r.days.length > 3 ? `<details><summary class="small">再往前 ${r.days.length - 3} 天</summary><div class="tbl-wrap"><table class="tbl rv-tbl"><tbody>${r.days.slice(3).map(row).join('')}</tbody></table></div></details>` : ''}
    <p class="muted small">方向訊號（站上／跌破月線、突破／跌破等）看 ${REVIEW_H} 個交易日後收盤是否同方向（漲跌 0.3% 以內不算）；距壓力支撐 3% 以內時看之後 ${REVIEW_H} 天收盤有沒有穿越 1%。</p>`;
}

// ---------- 季財報 ----------
async function loadFin(id) {
  if (state.fin[id]) { if (state.cur === id) { renderFinancials(); renderFund(); } return; }
  try {
    const rows = await loadFinancials(id);
    state.fin[id] = Object.assign(quarterly(rows), { ytd: rows.ytd });
  } catch (e) {
    state.fin[id] = { error: e.message };
  }
  if (state.cur === id) { renderFinancials(); renderFund(); renderEntry(); }
}
// 自選股的季財報都先讀進來（進場體檢、總表要用基本面）；只讀本機，不連網
async function prefetchFin() {
  const ids = [...new Set([...(state.watch || []), state.cur].filter(Boolean))];
  let n = 0;
  for (const id of ids) {
    if (state.fin[id]) continue;
    try { const rows = await loadFinancials(id); state.fin[id] = Object.assign(quarterly(rows), { ytd: rows.ytd }); n++; } catch (e) { /* 下次再讀 */ }
  }
  if (!n) return;
  renderWatch();
  renderBrief();
  if (state.cur && state.an[state.cur] && !state.an[state.cur].empty) { renderFinancials(); renderFund(); renderEntry(); }
}

// ---------- 基本面一句話 ----------
function fundOf(id) {
  const a = state.an[id];
  if (!a || a.empty) return null;
  const q = state.fin[id] && !state.fin[id].error ? state.fin[id] : null;
  try { return fundCheck({ rev: a.revenue, streak: a.revenueStreak, q, val: a.valuation }); } catch (e) { return null; }
}
// ---------- 重點數字與估價 ----------
// 參考財報狗個股頁第一屏：本益比、殖利率、股價淨值比、月營收年增、近四季 EPS、ROE，加上本益比河流圖的合理價
function valueOf(id) {
  const a = state.an[id];
  if (!a || a.empty) return null;
  const q = state.fin[id] && !state.fin[id].error ? state.fin[id] : null;
  let eps4 = null;
  try { if (q) eps4 = epsYears(Array.isArray(q) ? q.all || q : [], q.ytd || null).ttm ?? null; } catch (e) { /* 沒有財報 */ }
  const yoy = (a.revenue || []).at(-1)?.yoy ?? null;
  const rv = (a.revenue || []).slice(-3).map((r) => r.yoy).filter((x) => x != null);
  const revYoy = rv.length ? rv.reduce((x, y) => x + y, 0) / rv.length : null;
  const industry = state.info[id]?.industries?.[0] || '';
  const v = valuePrices({ close: a.last.close, eps4, val: a.valuation, revYoy, industry });
  const pbr = a.per?.PBR || null;
  return { a, eps4, yoy, revYoy, v, pbr, roe: eps4 != null && pbr ? (eps4 / (a.last.close / pbr)) * 100 : null };
}
function renderKeyNums() {
  const id = state.cur;
  const x = id ? valueOf(id) : null;
  if (!x) { $('keyNums').innerHTML = ''; return; }
  const { a, eps4, yoy, v, pbr, roe } = x;
  const f2 = (n, d = 2) => (n == null ? '–' : n.toFixed(d));
  const cells = [
    ['本益比', a.per?.PER ? f2(a.per.PER, 1) : '–', ''],
    ['殖利率', a.per?.dividend_yield ? f2(a.per.dividend_yield) + '%' : '–', ''],
    ['股價淨值比', pbr ? f2(pbr) : '–', ''],
    ['月營收年增', yoy == null ? '–' : sPct(yoy, 1), tone(yoy)],
    ['近四季 EPS', eps4 == null ? '–' : f2(eps4), tone(eps4)],
    ['ROE（近四季）', roe == null ? '–' : f2(roe, 1) + '%', ''],
    ['合理價（本益比法）', v ? `${fmtP(v.fair)}・${v.zone}` : '–', v ? (v.vsFair > 0 ? 'up' : 'down') : ''],
  ];
  $('keyNums').innerHTML = cells.map(([k, val, c]) => `<div class="stat"><span class="muted small">${k}</span><b class="${c}">${esc(val)}</b></div>`).join('');
}
function renderValPrice() {
  const id = state.cur;
  const x = id ? valueOf(id) : null;
  const el = $('valPrice');
  if (!x?.v) { el.innerHTML = x ? `<p class="muted small">估價：${x.eps4 == null ? '財報還沒載入或歷史不足，' : ''}本益比、股價淨值比歷史不足半年，暫時算不出來。</p>` : ''; return; }
  const { v, a, eps4 } = x;
  const base = v.how === 'per' ? `近四季 EPS ${eps4.toFixed(2)} 元 × ${v.years ? `近 ${Math.max(0.5, v.years).toFixed(1)} 年` : '過去'}本益比` : `每股淨值約 ${v.base.toFixed(2)} 元 × ${v.years ? `近 ${Math.max(0.5, v.years).toFixed(1)} 年` : '過去'}股價淨值比`;
  const cell = (k, p, q) => `<div class="vp"><span class="muted small">${k}</span><b class="num">${fmtP(p)}</b><span class="muted small num">${q.toFixed(v.how === 'per' ? 1 : 2)} 倍・${sPct((p / a.last.close - 1) * 100, 1)}</span></div>`;
  el.innerHTML = `<div class="row-between"><h4>估價（${v.how === 'per' ? '本益比' : '股價淨值比'}河流圖）</h4><span class="muted small">現價 ${fmtP(a.last.close)}，位在<b>${v.zone}</b>區</span></div>
    <div class="vp-row">${cell('便宜價（25% 位置）', v.cheap, v.q[0])}${cell('合理價（中位數）', v.fair, v.q[1])}${cell('偏貴價（75% 位置）', v.rich, v.q[2])}</div>
    <p class="muted small">算式：${base}的 25%、50%、75% 位置。${v.how === 'pbr' ? '虧損或本益比過高，改用股價淨值比。' : ''}</p>
    ${v.growth ? `<p class="small">營收近 3 個月平均年增 ${sPct(v.growth.g, 0)}：若 EPS 照這個幅度變成 ${v.growth.eps.toFixed(2)} 元，合理價 ${fmtP(v.growth.fair)}（便宜 ${fmtP(v.growth.cheap)}、偏貴 ${fmtP(v.growth.rich)}）。</p>` : ''}
    ${v.cyclical ? '<p class="small warn-note">景氣循環股要反過來看：獲利最好時本益比常最低，用這個方法容易高估，參考就好。</p>' : ''}
    <p class="muted small">這是用歷史本益比推的價位，不是預測；公司轉型或市場評價改變時會失準，不構成投資建議。</p>`;
}

// ---------- 盈餘品質 ----------
const yi = (v) => (v == null ? '–' : `${(v / 1e8).toLocaleString('en-US', { maximumFractionDigits: Math.abs(v) >= 1e10 ? 0 : 1, minimumFractionDigits: 0 })} 億`);
async function renderQuality() {
  const el = $('earnQ');
  const id = state.cur;
  if (!id || state.tab !== 'fund' || !/^[1-9]\d{3}$/.test(id)) { if (el.dataset.id !== id) el.innerHTML = ''; return; }
  if (el.dataset.id === id && el.innerHTML) return;
  el.dataset.id = id;
  const head = (s) => `<div class="row-between"><h4>財報品質：現金、負債與本錢賺多少</h4><span class="muted small">${s}</span></div>`;
  // 有些公司的官方產業別是「其他」（例如海悅），細分類才看得出是建設業
  state.fine ||= fineAll(state.clsOv || {});
  const industry = [...(state.info[id]?.industries || []), state.fine[id] || ''].join('、');
  el.innerHTML = head('讀取財報中');
  let q;
  try { q = earningsQuality(isFinancial(industry) ? [] : await loadQuality(id), { industry }); } catch (e) {
    if (state.cur === id) { el.innerHTML = head('') + `<p class="muted small">${esc(e.message)}</p>`; el.dataset.id = ''; }
    return;
  }
  if (state.cur !== id) return;
  if (q.status === 'na') { el.innerHTML = head('') + `<p class="muted small">${esc(q.why)}。</p>`; return; }
  const pc = (v) => (v == null ? '–' : sPct(v, 0));
  const cell = (k, v, s) => `<div class="vp"><span class="muted small">${k}</span><b class="num">${v}</b><span class="muted small num">${s}</span></div>`;
  el.innerHTML = head(`截至 ${q.label}・來源 FinMind`) + `<div class="vp-row eq-row">
    ${cell('營業現金流（近四季）', yi(q.ocf), `同期淨利 ${yi(q.ni)}`)}
    ${cell('每賺 1 元收到現金', q.cashRatio == null ? '–' : `${q.cashRatio.toFixed(2)} 元`, q.cashRatio == null ? (q.ni != null && q.ni <= 0 ? '近四季虧損，不計算' : '資料不足') : '1 元左右或以上較好')}
    ${cell('自由現金流（近四季）', yi(q.fcf), `設備投資 ${yi(q.capex == null ? null : Math.abs(q.capex))}`)}
    ${cell('應收帳款年增', pc(q.arYoy), `單季營收年增 ${pc(q.revYoy)}${q.arDays == null ? '' : `・約 ${Math.round(q.arDays)} 天收款`}`)}
    ${cell('負債比', q.debtRatio == null ? '–' : `${q.debtRatio.toFixed(0)}%`, q.debtRatio == null ? '資料不足' : `${q.debtRatio0 == null ? '' : `去年同季 ${q.debtRatio0.toFixed(0)}%・`}借款 ${yi(q.debt)}`)}
    ${cell('ROIC（近四季）', q.roic == null ? '–' : `${q.roic.toFixed(1)}%`, q.roic == null ? '不適用或資料不足' : '每投入 100 元本錢，本業一年賺幾元')}
    ${cell('存貨年增', pc(q.invYoy), `單季營收年增 ${pc(q.revYoy)}`)}
  </div>
  ${q.flags.map((f) => `<p class="small warn-note">${esc(f)}。</p>`).join('')}${q.arYoy == null && q.invYoy == null ? '<p class="muted small">應收帳款與存貨這次沒查到，之後打開會再補，目前只看得到現金流。</p>' : !q.flags.length && !q.note ? '<p class="muted small">沒有看到明顯的警訊。</p>' : ''}${q.note ? `<p class="muted small">${esc(q.note)}。</p>` : ''}`;
}

// ---------- 為什麼變好或變差 ----------
// 交易所每季全市場損益表，本機就有，不另外查詢
async function renderDrivers() {
  const el = $('driverBox');
  const id = state.cur;
  if (!id || !/^[1-9]\d{3}$/.test(id)) { el.innerHTML = ''; return; }
  const fq = await readPrefix('fq:').catch(() => ({}));
  if (state.cur !== id) return;
  const d = drivers(fq, id);
  if (!d) { el.innerHTML = ''; return; }
  const sg = (v) => `${v >= 0 ? '+' : '−'}${yi(Math.abs(v))}`;
  const better = d.diff >= 0;
  const turn = d.op0 <= 0 && d.op > 0 ? '轉虧為盈' : d.op0 > 0 && d.op <= 0 ? '由盈轉虧' : d.op0 < 0 && d.op < 0 ? (better ? '虧損縮小' : '虧損擴大') : better ? '變好' : '變差';
  const max = Math.max(...d.parts.map((p) => Math.abs(p.v)), 1);
  el.innerHTML = `<div class="row-between"><h4>本業${turn}的原因</h4><span class="muted small">${d.label} 和去年同季比</span></div>
    <p>營業利益 <b class="num">${yi(d.op)}</b>，去年同季 ${yi(d.op0)}，${better ? '增加' : '減少'} ${yi(Math.abs(d.diff))}。${d.main ? `主要因為<b>${d.main.label}</b>` : ''}${d.drag ? `，但${d.drag.label}抵銷了一部分` : ''}。</p>
    <div class="drv">${d.parts.map((p) => `<span>${p.label}</span><span class="drv-bar"><i class="${p.v >= 0 ? 'pos' : 'neg'}" style="width:${Math.max(1, (Math.abs(p.v) / max) * 100).toFixed(1)}%"></i></span><b class="num ${tone(p.v)}">${sg(p.v)}</b>`).join('')}</div>
    <p class="muted small">單季毛利率：${d.gms.map((x) => `${x.label} ${x.gm.toFixed(1)}%`).join(' → ')}${d.trend === 'up' ? '，連續走升' : d.trend === 'down' ? '，<b>連續下滑</b>' : ''}。三項加起來等於營業利益的變化；費用含其他收益及費損。只看本業，不含業外與匯兌。</p>`;
}
function renderFund() {
  renderDrivers();
  renderQuality();
  const el = $('fundSum');
  const f = state.cur ? fundOf(state.cur) : null;
  if (!f || f.status === 'na') {
    el.className = 'fund-sum';
    el.innerHTML = f ? '<span class="muted">營收與財報資料累積中</span>' : '';
  } else {
    el.className = 'fund-sum ' + f.status;
    el.innerHTML = `<b>${esc(f.value)}</b><span>${esc(f.parts.join('，'))}${f.expensive ? '<span class="muted">；本益比在近三年最貴的一成，好消息可能已反映在股價</span>' : ''}</span>`;
  }
  renderFundNote();
  renderValPrice();
  renderKeyNums();
}
function renderFundNote() {
  const el = $('fundNote');
  if (el) el.textContent = state.bfMsg || state.peMsg || '';
}

// 欄位窄，年增一千以上不寫小數
const epsPct = (v) => (v == null ? '–' : sPct(v, Math.abs(v) >= 1000 ? 0 : 1));
// 年度累計 EPS 表（每季加總，或交易所公布的今年累計），對照去年同期
function epsYearsHTML(q) {
  const ey = epsYears(Array.isArray(q) ? q.all || q : [], q.ytd || null);
  if (!ey.years.length) return '';
  const a = state.an[state.cur];
  const per = ey.ttm > 0 && a && !a.empty ? a.last.close / ey.ttm : null;
  return `<table class="tbl num fin-tbl"><thead><tr><th class="l">年度累計</th><th>EPS（元）</th><th>去年同期</th><th>年增</th></tr></thead><tbody>${ey.years.map((r) => `<tr><td class="l">${r.year} ${r.full ? '全年' : `前 ${r.upTo} 季`}</td><td><b>${r.eps.toFixed(2)}</b></td><td>${r.ly == null ? '–' : r.ly.toFixed(2)}</td><td class="${tone(r.yoy)}">${epsPct(r.yoy)}</td></tr>`).join('')}</tbody></table>
    ${ey.ttm != null ? `<p class="fin-ttm num">近四季（${ey.ttmFrom}～${ey.ttmTo}）EPS 合計 <b>${ey.ttm.toFixed(2)}</b> 元${per ? `<span class="muted">，以收盤算本益比 ${per.toFixed(1)} 倍</span>` : ''}</p>` : ''}`;
}
function renderFinancials() {
  queueMicrotask(() => { renderValPrice(); renderKeyNums(); });
  const q = state.fin[state.cur];
  if (!q) return ($('financials').innerHTML = '<span class="empty">載入中</span>');
  if (q.error) return ($('financials').innerHTML = `<span class="empty">${esc(q.error)}</span>`);
  if (!q.length) {
    const y = q.ytd;
    if (!y) return ($('financials').innerHTML = '<span class="empty">交易所開放資料裡還沒有這檔的財報（第一次打開會先下載，之後每三天檢查一次）</span>');
    $('finDate').textContent = `${y.year} 前 ${y.season} 季`;
    const p = (v) => (v == null ? '–' : v.toFixed(1) + '%');
    return ($('financials').innerHTML = `${epsYearsHTML(q)}
      <div class="kv"><span>今年前 ${y.season} 季營收</span><span class="num">${y.rev ? (y.rev / 1e8).toLocaleString('en-US', { maximumFractionDigits: 1 }) + ' 億' : '–'}</span></div>
      <div class="kv"><span>毛利率（今年累計）</span><span class="num">${p(y.gm)}</span></div>
      <div class="kv"><span>營益率（今年累計）</span><span class="num">${p(y.om)}</span></div>
      <span class="muted small">交易所只公布最新一季的今年累計數字。插件從安裝後每季累積，下一季公布後就能看到單季 EPS 與去年同期比較。</span>`);
  }
  const l = q[q.length - 1];
  const max = Math.max(...q.map((x) => Math.abs(x.eps))) || 1;
  const hasNeg = q.some((x) => x.eps < 0);
  const mid = hasNeg ? 50 : 100;
  const bars = q.map((x) => {
    const h = (Math.abs(x.eps) / max) * (hasNeg ? 50 : 100);
    return `<div class="col" title="${x.label} EPS ${x.eps.toFixed(2)}"><span style="top:${x.eps >= 0 ? mid - h : mid}%;height:${h}%;background:${x === l ? 'var(--ink)' : '#B9B5AC'}"></span></div>`;
  }).join('');
  const p1 = (v) => (v == null ? '–' : v.toFixed(1) + '%');
  $('finDate').textContent = l.label;
  $('financials').innerHTML = `${epsYearsHTML(q)}
    <div class="eps-bars"><span class="mid" style="top:${mid}%"></span>${bars}</div>
    <div class="eps-labels">${q.map((x) => `<span>${x.label}</span>`).join('')}</div>
    <details class="fin-more" open><summary class="small">單季數字</summary>
    <table class="tbl num fin-tbl"><thead><tr><th class="l">季</th><th>EPS</th><th>EPS 年增</th><th>毛利率</th><th>營益率</th></tr></thead><tbody>${q.slice().reverse().map((x) => `<tr><td class="l">${x.label}</td><td><b>${x.eps.toFixed(2)}</b></td><td class="${tone(x.epsYoy)}">${epsPct(x.epsYoy)}</td><td>${p1(x.gm)}</td><td>${p1(x.om)}</td></tr>`).join('')}</tbody></table></details>`;
}

// ---------- 估值位置 ----------
function band(label, v, dg = 1) {
  if (v?.loss) return `<div class="kv"><span>${label}</span><span class="muted">${label === '本益比' ? '目前虧損，沒有本益比' : '目前為負值'}</span></div>`;
  if (!v) return `<div class="kv"><span>${label}</span><span class="muted">${state.peMsg ? '三年歷史下載中（只有第一次）' : '歷史不足半年'}</span></div>`;
  const pos = (x) => ((x - v.min) / (v.max - v.min || 1)) * 100;
  const word = v.pct >= 80 ? '偏高' : v.pct <= 20 ? '偏低' : '中間';
  return `<div class="band"><div class="kv"><span>${label} <b class="num">${v.cur.toFixed(dg)}</b></span><span class="num">${v.pct.toFixed(0)}% 位置（${word}）</span></div>
    <div class="track"><s style="left:${pos(v.q1)}%"></s><s style="left:${pos(v.med)}%"></s><s style="left:${pos(v.q3)}%"></s><i style="left:${pos(v.cur)}%"></i></div>
    <div class="row-between muted small num"><span>低 ${v.min.toFixed(dg)}</span><span>中位數 ${v.med.toFixed(dg)}</span><span>高 ${v.max.toFixed(dg)}</span></div></div>`;
}

function renderValuation(a) {
  const v = a.valuation || {};
  const ref = [v.per, v.pbr].find((x) => x && !x.loss);
  $('valSpan').textContent = ref ? `${yrsText(ref)}區間，每週一點` : '';
  $('valuation').innerHTML = band('本益比', v.per, 1) + band('股價淨值比', v.pbr, 2) +
    '<span class="muted small">位置 = 過去每週的數值有多少比例比現在低。偏高不代表會跌，只代表市場給的價格比過去貴。</span>';
}

// ---------- 大戶持股 ----------
// 集保九個級距：最新一週各占多少，和有紀錄的最早一週比
function levelsHTML(s) {
  const l = s.at(-1), o = s.slice(0, -1).find((x) => x.g); if (!l.g) return ''; const max = Math.max(...l.g, 1);
  return `<details class="cy-more"><summary>看每一級的持股</summary><table class="tbl num sh-lv"><thead><tr><th class="l">持有張數</th><th>占比</th><th class="l"></th><th>${o ? `比 ${md(o.date)}` : '變化'}</th></tr></thead><tbody>${LEVELS.map(([n], i) => `<tr><td class="l">${n}</td><td>${l.g[i].toFixed(2)}%</td><td class="l"><span class="et-bar"><i style="width:${(l.g[i] / max) * 100}%"></i></span></td><td class="${o ? tone(l.g[i] - o.g[i]) : ''}">${o ? sPct(l.g[i] - o.g[i], 2).replace('%', '') : '下週起'}</td></tr>`).reverse().join('')}</tbody></table>${l.bigN ? `<p class="muted small">千張大戶 ${fmtInt(l.bigN)} 人</p>` : ''}</details>`;
}
function renderShareholding() {
  if (!$('shareholding')) return;
  if (!state.sh) {
    $('shareholding').innerHTML = `<span class="empty">${state.shErr ? esc(state.shErr) : '集保資料載入中'}</span>`;
    return;
  }
  const s = holdingSeries(state.sh, state.cur);
  if (!s.length) {
    $('shareholding').innerHTML = '<span class="empty">查無這檔的集保資料</span>';
    $('shDate').textContent = '';
    return;
  }
  const l = s[s.length - 1];
  const p = s.length > 1 ? s[s.length - 2] : null;
  const d = (k) => (p ? l[k] - p[k] : null);
  const ch = (k) => (p ? `<span class="${tone(d(k))}">${d(k) > 0 ? '+' : d(k) < 0 ? '−' : ''}${Math.abs(d(k)).toFixed(2)}</span>` : '');
  $('shDate').textContent = '集保 ' + l.date.slice(5).replace('-', '/');
  const max = Math.max(...s.map((x) => x.big)) || 1;
  const min = Math.min(...s.map((x) => x.big));
  $('shareholding').innerHTML = `
    <div class="kv"><span>千張大戶</span><span class="num"><b>${l.big.toFixed(2)}%</b> ${ch('big')}</span></div>
    <div class="kv"><span>400 張以上</span><span class="num">${l.b400.toFixed(2)}% ${ch('b400')}</span></div>
    <div class="kv"><span>未滿 50 張</span><span class="num">${l.small.toFixed(2)}% ${ch('small')}</span></div>
    <div class="kv"><span>股東人數</span><span class="num">${fmtInt(l.people)} ${p ? `<span class="${tone(-(l.people - p.people))}">${sInt(l.people - p.people)}</span>` : ''}</span></div>
    ${s.length > 1 ? `<div class="sh-bars" title="千張大戶持股比例">${s.map((x, i) => `<span class="${i === s.length - 1 ? 'last' : ''}" style="height:${(20 + ((x.big - min) / (max - min || 1)) * 80).toFixed(0)}%"></span>`).join('')}</div>` : ''}
    <span class="muted small">${p ? '數字旁為與上週相比（百分點）。大戶增加、股東人數減少，代表籌碼往大戶集中。' : '集保公開資料只提供最新一週，之後每週自動累積，下週起就能看到變化。'}</span>
    ${levelsHTML(s)}
    ${insiderHTML(state.cur)}`;
}

// ---------- 關聯新聞 ----------
// 關聯新聞只查公司（不查指數、ETF、匯率），標題要直接提到該公司才保留
const NEWS_SKIP = new Set(['TAIEX', 'SOXX', 'USD']);
// 標題還要帶有投資或業務相關字眼，避免一般消費新聞（例如優惠活動、展覽）
const BIZ = /財報|營收|獲利|盈餘|EPS|股價|股東|訂單|出貨|供應鏈|法說|資本支出|美股|台股|投資|併購|收購|展望|財測|需求|晶片|AI|伺服器|產能|擴產|代工|客戶|大漲|大跌|上漲|下跌|漲停|跌停|買超|賣超|目標價|評等|建案|房市|推案|耳機|電競|裁員|關稅/i;
const PROMO = /優惠|折扣|特價|抽獎|開箱|限時|雙11|雙十一|促銷|團購/;
function keywords(e) {
  if (e.kw) return e.kw;
  return [e.name, e.kind === 'us' ? e.id : null].filter((x) => x && x.length >= 2);
}

async function loadRelNews(id) {
  const rels = state.rel[id] || [];
  const own = await googleNews(ownQuery(id), { days: 7, limit: 10 });
  state.gn[id] = own;
  if (state.cur === id && state.an[id] && !state.an[id].empty) renderNews(state.an[id]);
  const out = [];
  for (const r of rels) {
    if (r.e.kind === 'fx' || NEWS_SKIP.has(r.e.id) || r.e.auto) continue;
    const kw = keywords(r.e);
    const q = kw.length > 1 ? kw.map((k) => `"${k}"`).join(' OR ') : r.e.q || r.e.name || r.e.id;
    const items = await googleNews(q, { days: 10, limit: 20 });
    const ctx = r.e.ctx ? new RegExp(r.e.ctx, 'i') : BIZ;
    const hit = items.filter((it) => kw.some((k) => it.title.toLowerCase().includes(k.toLowerCase())) && ctx.test(it.title) && !PROMO.test(it.title)).slice(0, 3);
    for (const it of hit) out.push({ ...it, tag: r.e.name || r.e.id, rel: r.e.rel });
    state.relNews[id] = out.slice();
    if (state.cur === id) renderRelNews();
  }
  state.relNews[id] = out;
  if (state.cur === id) renderRelNews();
}

// 關聯公司的新聞（近期新聞的「關聯公司」）
function renderRelNews() {
  if (state.newsMode !== 'rel') return;
  $('newsNote').textContent = '近 10 天標題直接提到關聯公司的新聞（關聯對象在下方「關聯脈絡與行事曆」設定）。';
  const list = state.relNews[state.cur];
  if (!list) return ($('news').innerHTML = '<li class="empty">載入中</li>');
  const seen = new Set();
  const rows = list.filter((n) => { const k = n.title.slice(0, 24); if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 12);
  $('news').innerHTML = rows.length
    ? rows.map((n) => `<li><span><span class="ntag">${esc(n.tag)}</span><a href="${esc(n.link)}" target="_blank" rel="noopener noreferrer">${esc(n.title)}</a></span><span class="muted small num">${esc(toLocal(n.date).slice(5).replace('-', '/'))} · ${esc(n.source)} · ${esc(n.rel)}</span></li>`).join('')
    : '<li class="empty">近 10 天沒有直接提到關聯公司的新聞</li>';
}

// ---------- 啟動 ----------
async function init() {
  state.settings = await getSettings();
  // 隔日計畫的資金與單筆風險設定，體檢算「可以買幾張」用
  try { state.ps = (await chrome.storage.sync.get('planSettings')).planSettings || {}; } catch (e) { state.ps = {}; }
  applyConvention();
  // 版面：設定裡隱藏的區塊、記住的排序與切換
  const ui = (state.ui = await loadLayout());
  applyHidden(document, state.settings.hidden);
  ui.ovClosed = {};
  initOverviewTools();
  state.watch = await getWatchlist();
  try { state.clsOv = (await chrome.storage.sync.get('clsOverride')).clsOverride || {}; } catch (e) { state.clsOv = {}; }
  try { state.cls = await readClassInfo(state.watch); } catch (e) { state.cls = {}; }
  await loadBuiltin();
  state.warn = await readWarn().catch(() => null);
  setTimeout(() => ensureWarn().then((w) => { if (w && w.at !== state.warn?.at) { state.warn = w; renderOverview(); renderBrief(); } }).catch(() => {}), 3000);
  $('clsCats').innerHTML = CATEGORIES.map((c) => `<option value="${esc(c)}">`).join('');
  setTimeout(() => refreshClass(), 8000); // 等主要資料載完再抓分類資料
  const h0 = readHash();
  state.cur = h0.id || state.watch[0] || null;
  if (h0.sub) setTimeout(() => openSub(h0.sub), 0);
  renderWatch();
  try {
    state.info = await getStockInfo();
    fillStockList();
  } catch (e) {
    setStatus('股票名稱清單載入失敗：' + e.message, true);
  }
  // 先用本機快取立刻畫出來，網路資料到了再更新
  state.detail = await readDetail().catch(() => null);
  for (const id of new Set([state.cur, ...state.watch].filter(Boolean))) {
    const c = await getCachedStock(id);
    if (c) { state.data[id] = c; analyzeOne(id); }
  }
  renderWatch();
  renderMain();
  renderOverview();
  renderAsOf();
  loadMarketStrip();
  setTimeout(() => pruneCaches(state.watch).catch(() => {}), 30000);
  state.alerts = (await chrome.storage.sync.get('alerts')).alerts || {};
  state.holdings = await getHoldings().catch(() => []);
  // 預測模型（Kronos）：GitHub 每晚發布，到了就重畫
  state.fc = {};
  state.pev = null;
  loadOdds().then((o) => { state.odds = o; renderEntry(); renderOverview(); }).catch(() => {});
  getModels().then((m) => { state.models = m; state.fc = {}; const a = state.an[state.cur]; if (a && !a.empty) { renderEntry(); renderForecast(); renderChart(a); } renderOverview(); renderBrief(); }).catch((e) => console.warn('模型資料', e));
  if (state.cur) loadFin(state.cur);
  prefetchFin();
  await readCachedBrokers();
  state.observe = await getObserve().catch(() => []);
  renderObsSide();
  try { const st = await chrome.storage.local.get(['ind', 'cmp']); state.ind = st.ind || 'none'; state.cmp = st.cmp || 'none'; } catch (e) { /* 預設不顯示 */ }
  collectConferences().then((c) => { state.confs = c; }).catch(() => {});
  collectAnnouncements().then((x) => { state.anns = x; renderObsSide(); renderAnns(); renderHighlights(); renderWatch(); radarBadge(); }).catch(() => {});
  await initHolidays();
  // 全市場行情（交易所）和個股股價（Yahoo）是不同來源，同時下載
  const mk = loadMarket();
  // 從別處點進來、不在自選股的股票（在新分頁開啟時）先載入，不必等自選股全部更新完
  if (state.cur && !state.watch.includes(state.cur)) {
    setStatus('載入 ' + nameOf(state.cur));
    const err = await loadOne(state.cur, false);
    if (err) setStatus(err, true);
  }
  await refreshAll(false);
  loadRemote('insiders').then((r) => { state.ins = r?.v || null; renderShareholding(); renderAnns(); }).catch(() => {});
  loadShareholding().then((sh) => { state.sh = sh; renderShareholding(); renderOverview(); journalToday(); }).catch((e) => { state.shErr = e.message; renderShareholding(); });
  if (state.cur) ensureChips(state.cur);
  if (state.cur) await loadRelations(state.cur);
  await mk;
  preloadBrokers();
}

// ---------- 持股（計畫頁設定，這裡只讀） ----------
function holdingOf(id) {
  const list = (state.holdings || []).filter((h) => h.id === id);
  if (!list.length) return null;
  const shares = list.reduce((s, h) => s + h.shares, 0);
  return { shares, cost: list.reduce((s, h) => s + h.cost * h.shares, 0) / shares, stop: Math.max(0, ...list.map((h) => h.stop || 0)) };
}

// ---------- 整理給 AI（lib/ai-pack.js） ----------
// 只收集公開資料；持股、成本、停損、追蹤中的計畫都不放進去
function packOf(id) {
  const a = state.an[id];
  if (!a || a.empty) return null;
  const c = a.last.close, dg = priceDigits(c), P = (x) => (x ? fmtP(x, dg) : null), v = valueOf(id), o = oddsOfStock(id), ch = chipOf(id), q = state.fin[id], cd = state.cond?.scores?.[id];
  const ma = (n) => { const x = sma(a.daily, n).at(-1)?.value; return x ? (c / x - 1) * 100 : null; }, sh = state.sh ? holdingSeries(state.sh, id) : [], rs = state.pulse?.rs?.[id]?.rs ?? null;
  return {
    id, name: nameOf(id), date: a.last.time, industry: [...(state.info[id]?.industries || []), clsOf(id).cat].filter((x, i, l) => x && l.indexOf(x) === i).join('、'),
    close: fmtP(c, dg), pct: a.pct, r5: backPct(a, 5), r20: backPct(a, 20), r60: backPct(a, 60), etf60: etfChange(state.etf, a.daily?.at(-61)?.time, a.last.time), rs, bias20: ma(20), bias60: ma(60), sup: P(a.levels?.sup?.price), res: P(a.levels?.res?.price),
    odds: o, cell: o && cellText(o.cell), revenue: a.revenue || [], quarters: Array.isArray(q) ? q : [],
    val: v && { per: a.per?.PER, pbr: v.pbr, yld: a.per?.dividend_yield, eps4: v.eps4, roe: v.roe, perRank: a.valuation?.per && !a.valuation.per.loss ? a.valuation.per.pct : null },
    cond: cd && { score: cd.score, revMin3: cd.parts.revMin3.v, opChg: cd.parts.opChg.v, gmChg: cd.parts.gmChg.v },
    warns: [...(state.fundSig?.[id] || []).map((x) => x.text), rs != null && rs <= 10 && '走勢在全市場最弱的 10%', cd && cd.score <= 20 && '體質分在最差的 20%', warnTag(warnOf(state.warn, id), state.warn) && warnLine(warnOf(state.warn, id), state.warn)].filter(Boolean),
    chips: ch && { f5: ch.inst?.w5?.f, t5: ch.inst?.w5?.t, f20: ch.inst?.w20?.f, t20: ch.inst?.w20?.t, notes: ch.signals.slice(0, 5).map((x) => x.t) },
    place: [...(mainPlacesOf(id).length ? placeLines(id, state.nums) : officialLines(id, state.chains ? chartsOf(id, { chains: state.chains, fine: state.fine, industries: state.info[id]?.industries || [] }) : [])), ...sideLines(id)],
    holders: sh.length > 1 ? { big: sh.at(-1).big, chg: sh.at(-1).big - sh.at(-2).big } : null,
    events: (state.cal[id] || []).filter((e) => e.who?.self && daysTo(e.date) >= 0).map((e) => ({ date: e.date, t: e.t })),
    anns: (state.anns || {})[id] || [], news: mergeNews(newsItems(id)).map((n) => ({ date: n.date, title: n.title, source: n.srcs?.[0] || n.source })),
  };
}
let aiAsk = 'full';
function paintAi() {
  const d = packOf(state.cur);
  $('aiAsk').innerHTML = Object.entries(ASKS).map(([k, x]) => `<button type="button" data-v="${k}" aria-pressed="${k === aiAsk}">${x.label}</button>`).join('');
  $('aiText').value = d ? buildPack(d, aiAsk) : '這檔的資料還在載入，等幾秒再打開。';
  $('aiMsg').textContent = '';
  $('aiText').scrollTop = 0;
}
$('sAi').addEventListener('click', async () => { paintAi(); $('aiDlg').showModal(); if (!state.nums) { await numsNow().catch(() => null); paintAi(); } });
$('aiClose').addEventListener('click', () => $('aiDlg').close());
$('aiAsk').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) { aiAsk = b.dataset.v; paintAi(); } });
$('aiCopy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('aiText').value); } catch (e) { $('aiText').select(); document.execCommand('copy'); }
  $('aiMsg').textContent = '已複製，到 ChatGPT 或 Claude 貼上就可以。';
});

// ---------- 個股頁：和這檔有關的大事 ----------
async function renderEvBox() {
  const id = state.cur, el = $('evBox');
  if (!state.evHist) { state.evHist = await loadEventHistory(); state.evLog = await getEventLog(); state.evCache = {}; }
  if (id !== state.cur) return;
  state.fine ||= fineAll(state.clsOv || {});
  const list = eventsFor(id, activeEvents(state.evLog, state.evHist), state.fine, state.market, state.evCache);
  el.innerHTML = list.length ? `<h3>相關大事</h3><ul class="evb">${list.map((x) => {
    const g = x.side === 'hurt' ? '受傷組' : '受惠組', h = x.heads?.[0], s = x.rec.s;
    const cmp = x.since ? `從 ${md(x.since.start)} 收盤起算 ${x.since.days} 個交易日，這檔比全市場平均 ${pctB(x.since.self)}，${g}平均 ${pctB(x.since.group)}` : x.now ? `消息前一天到 ${md(x.now.last)}，這檔比全市場平均 ${pctB(x.now.self)}，${g}平均 ${pctB(x.now.group)}` : '下一個交易日收盤後開始算漲跌';
    return `<li><b>${esc(x.ev.name)}</b>（${md(x.date)}）：這檔在<b>${g}</b>，${esc(x.ev[x.side].why)}。<br><span class="small num">${cmp}。這種推論 20 個交易日後，過去 ${s.n} 次對 ${s.win} 次。</span>${h ? `<br><span class="small">新聞：${/^https:\/\//.test(h.link || '') ? `<a href="${esc(h.link)}" target="_blank" rel="noopener">${esc(h.title)}</a>` : esc(h.title)}</span>` : ''}</li>`;
  }).join('')}</ul><p class="muted small">依產業分類自動判斷，不代表公司真的受影響。<a href="radar.html#event">看完整的大事拆解</a></p>` : '';
}

// ---------- 今天要看的三件事 ----------
let briefTimer = null;
function renderBrief() {
  clearTimeout(briefTimer);
  briefTimer = setTimeout(() => { briefChain = briefChain.then(buildBriefNow, buildBriefNow); }, 400);
}
let briefChain = Promise.resolve();
async function buildBriefNow() {
  const items = [];
  const today = tstDate();
  // 計畫與持股
  try {
    const res = await evaluateAll({ commit: false,
      getData: async (id) => state.data[id] || (await loadStock(id, { lite: !state.watch.includes(id), want: state.detail?.date })),
      patch: (id, d) => patchOne(id, d), analyzeFn: analyze, anns: state.anns || {},
      names: Object.fromEntries(Object.entries(state.info).map(([k, v]) => [k, v.name])), today,
    });
    items.push(...res.todayEvents);
    state.trackRes = res;
    renderTracked();
  } catch (e) { /* 追蹤失敗不影響其他項目 */ }
  // 營收連續衰退、本業轉虧：自選股與持股自動檢查
  try {
    const { fundSeen = {} } = await chrome.storage.local.get('fundSeen');
    const fq = await readPrefix('fq:');
    state.fundSig = {};
    for (const id of new Set([...(state.holdings || []).map((h) => h.id), ...state.watch])) {
      const raw = state.data[id] || (await loadStock(id, { lite: true }).catch(() => null));
      const sg = markFresh(id, fundSignals({ revenue: raw?.revenue, quarters: singles(fq, id), financial: /金融/.test((state.info[id]?.industries || []).join()) }, today), fundSeen, today);
      if (sg.length) state.fundSig[id] = sg;
      items.push(...fundItems(id, nameOf(id), sg, { holding: !!holdingOf(id) }));
    }
    await chrome.storage.local.set({ fundSeen: trimSeen(fundSeen, today) });
  } catch (e) { /* 略過 */ }
  try {
    state.fine ||= fineAll(state.clsOv || {});
    const mine = [...new Set([...(state.holdings || []).map((h) => h.id), ...state.watch])], since = new Date(Date.parse(today) - 3 * 864e5).toISOString().slice(0, 10);
    for (const r of await loadEventResults()) {
      if (r.date < since) continue;
      const im = impactOf(r.key, mine, (x) => state.fine?.[x], r.dir);
      if (im.length) items.push({ pri: 3, kind: '大事', text: `${r.t}：${r.text}。和你有關：${im.flatMap((g) => g.ids).slice(0, 4).map(nameOf).join('、')}`, href: 'weekly.html' });
    }
  } catch (e) { /* 略過 */ }
  const p = state.pulse;
  if (p) {
    items.push(...rsItems(state.watch, p.rs, p.rsPrev, nameOf));
    const { rsLow = {} } = await chrome.storage.local.get('rsLow'), held = new Set((state.holdings || []).map((h) => h.id));
    items.push(...weakItems([...new Set([...held, ...state.watch])], p.rs, rsLow, p.date, { held, nameOf }));
    await chrome.storage.local.set({ rsLow });
    items.push(...rotationItems(p.rotation));
  }
  // 處置、注意股：持股最急，自選股次之
  for (const id of new Set([...(state.holdings || []).map((h) => h.id), ...state.watch])) {
    const x = warnOf(state.warn, id);
    const t = warnTag(x, state.warn);
    if (!t) continue;
    const hold = !!holdingOf(id);
    const pri = t.cls === 'disp' ? (hold ? 1 : 2) : t.t.startsWith('連') ? (hold ? 2 : 3) : 4;
    // 一行就好，細節在這檔的頁面和滑過去的說明
    const short = x.disp ? `${t.t}${x.disp.now ? `到 ${x.disp.end.slice(5).replace('-', '/')}` : ''}${x.disp.mins ? `，約每 ${x.disp.mins} 分鐘撮合` : ''}` : t.t;
    items.push({ pri, kind: hold ? '持股' : '自選股', id, name: nameOf(id), text: `${nameOf(id)}：${short}`, title: warnLine(x, state.warn), reasons: [{ g: short }] });
  }
  for (const id of state.watch) {
    const a = state.an[id];
    if (!a || a.empty) continue;
    const att = attention(id);
    if (att.level !== 'gray' && att.why.length) items.push({ pri: usefulEvents(id).some((e) => e.key === 'alert') ? 2 : 3, kind: '自選股', id, name: nameOf(id), text: `${nameOf(id)}：${att.why.slice(0, 2).join('、')}`, reasons: att.why.slice(0, 2).map((g) => ({ g })) });
    items.push(...forecastItems(id, nameOf(id), fcOf(id), state.pev));
    const ch = chipOf(id);
    if (ch) items.push(...chipBriefItems(id, nameOf(id), ch.signals, { holding: !!holdingOf(id) }));
    const en = entryOf(id);
    if (en?.state === 'down' && holdingOf(id)) items.push({ pri: 3, kind: '體檢', id, name: nameOf(id), text: `${nameOf(id)}：股價在下彎的季線下方，檢查停損`, reasons: [{ g: '股價在下彎的季線下方，檢查停損' }] });
    const f = fcOf(id);
    const nextRev = (state.cal[id] || []).find((e) => /營收公布/.test(e.t) && daysTo(e.date) >= 0 && daysTo(e.date) <= 3);
    if (nextRev && f?.rev && f.rev.all.n >= 8 && (f.rev.all.ups / f.rev.all.n >= 0.75 || f.rev.all.ups / f.rev.all.n <= 0.25)) {
      items.push({ pri: 4, kind: '事件', id, text: `${nameOf(id)} ${daysTo(nextRev.date) === 0 ? '今天' : daysTo(nextRev.date) + ' 天後'}前公布營收；過去 ${f.rev.all.n} 次公布前後上漲 ${f.rev.all.ups} 次，平均 ${sPct(f.rev.all.avg * 100, 1)}` });
    }
  }
  const b = buildBrief(items);
  const li = (x, i) => {
    const tt = x.title ? ` title="${esc(x.title)}"` : '';
    const link = x.parts ? `<span${tt}>${esc(x.g)}：</span>${x.parts.map((p) => `<a href="#${esc(p.id)}" data-open="${esc(p.id)}">${esc(p.name)}</a>${p.d ? `<span class="muted small">（${esc(p.d)}）</span>` : ''}`).join('、')}`
      : x.href ? `<a href="${esc(x.href)}"${tt}>${esc(x.text)}</a>` : x.id ? `<a href="#${esc(x.id)}" data-open="${esc(x.id)}"${tt}>${esc(x.text)}</a>` : esc(x.text);
    return `<li class="pri-${x.pri}">${i != null ? `<span class="n num">${i + 1}</span>` : ''}<span class="tag">${esc(x.kind)}</span><span>${link}</span></li>`;
  };
  $('briefTop').innerHTML = b.top.length ? b.top.map((x, i) => li(x, i)).join('') : '<li class="brief-empty">今天沒有需要特別處理的事。</li>';
  $('briefMore').hidden = !b.rest.length;
  $('briefMoreT').textContent = `還有 ${b.rest.length} 件`;
  $('briefRest').innerHTML = b.rest.map((x) => li(x)).join('');
  const r = p?.regime;
  $('briefPulse').innerHTML = r ? `<span class="muted small">大盤體質</span><b class="${r.tone}">${esc(r.label)}</b><span class="muted small">站上月線 ${r.last.above.toFixed(0)}%・新高 ${r.last.nh}／新低 ${r.last.nl}</span>` : '';
  const tr = state.trackRes;
  $('briefNote').textContent = tr ? `追蹤 ${tr.plans.filter((x) => !CLOSED.has(x.cur?.state)).length} 個計畫、${tr.holdings.length} 檔持股` : '';
}
$('brief').addEventListener('click', (e) => {
  const a = e.target.closest('[data-open]');
  if (!a) return;
  e.preventDefault();
  openStock(a.dataset.open);
});

init();

// 視窗大小改變時重新對齊壓力支撐標籤
new ResizeObserver(() => requestAnimationFrame(() => state.placeTags?.())).observe($('chart'));

// ---------- 名詞說明 ----------
// 畫面上出現這些詞時，滑鼠移過去顯示白話解釋（虛線底線標示）
const GLOSS = {
  '振幅': '當天最高價與最低價的差距，除以昨收。數字越大，當天上下震盪越劇烈。',
  '量比': '今天成交量除以前 20 天平均成交量。1.5 倍以上代表明顯放量，常伴隨消息或趨勢轉變。',
  '本益比': '股價除以近四季每股盈餘，等於用現在的獲利要幾年回本。同產業互相比較才有意義。',
  '殖利率': '近一年現金股利除以股價，類似存股的年利率。',
  '融資餘額': '投資人向券商借錢買股、還沒還的張數。短時間大增代表散戶追價，籌碼較不穩。',
  '融券餘額': '投資人借股票先賣出（放空）、還沒買回的張數。',
  '融資 5 日變化': '融資餘額和 5 個交易日前相比的增減幅度。',
  'KD': '看收盤價在近 9 天高低區間的位置。80 以上偏熱、20 以下偏冷；K 由下往上穿過 D 稱黃金交叉，常視為轉強。',
  'MACD': '短期與長期均線的差距。柱狀由負轉正代表短線動能轉強，由正轉負代表轉弱。',
  'RSI': '近幾天上漲幅度佔全部漲跌的比例。70 以上偏熱、30 以下偏冷。',
  '千張大戶': '持有 1,000 張以上的股東合計持股比例（集保每週公布）。上升代表籌碼往大戶集中。',
  '外資持股': '外資與陸資合計持有的張數與佔發行股數比例，交易所每天公布。',
  '相關': '近 60 個交易日兩者每日漲跌的連動程度。1 代表完全同向、0 代表沒關係、負數代表反向。0.3 以上算有明顯連動。',
  '站上 20 日線': '收盤價高於近 20 日平均價（月線），通常視為短期趨勢向上。',
  '月線': '近 20 個交易日的平均收盤價，代表大約一個月的平均成本。',
  '上方壓力': '過去多次漲到附近就回落的價位區間，測試次數越多越難突破。',
  '下方支撐': '過去多次跌到附近就反彈的價位區間，測試次數越多越重要；跌破時常加速下跌。',
  '連漲連跌': '收盤連續上漲或下跌的天數。',
  '估值位置': '目前本益比、股價淨值比在近三年資料中的百分位，越高代表相對過去越貴。',
  '股價淨值比': '股價除以每股淨值，代表市場用幾倍的帳面價值買這家公司。',
  '漲跌拆解': '把本股今天的漲跌和大盤、同族群、關聯美股前一晚比較，推估是跟著誰動。只是推估，不代表確定原因。',
  '自營商': '證券公司用自己的錢買賣，包含自行買賣與避險（多為權證避險），短線進出為主。',
  '投信': '基金公司（國內投信）的買賣，連續買超常被視為作帳或看好。',
  '外資': '外國機構投資人的買賣，金額通常最大，對權值股影響明顯。',
  '相對強度': '近 60 日漲幅（權重 2/3）加近 20 日漲幅（權重 1/3），在全市場普通股的百分位。99 最強、1 最弱；只用成交值夠的股票排名。',
  '大盤體質': '用全市場股票站上月線的比例、20 日新高與新低家數、以及 5 天來的變化判斷偏積極、中性或偏保守。只描述現在：過去偏保守之後，大盤後來沒有比較差，只是波動比較大。',
  '籌碼集中度': '期間內前 15 大買超分點合計減前 15 大賣超分點合計，除以期間成交量。正數代表買盤集中在少數分點（主力在收），負數代表在出。',
  '主力': '這裡的主力指當天前 15 大買超分點與前 15 大賣超分點，主力買賣超是兩者相減。',
  '隔日沖': '今天大買、隔天就賣掉的短線分點。它們大買的隔天常有賣壓。這裡用該分點近半年在本股的進出判斷：大買後隔天賣掉一半以上的比例六成以上才標記。',
  '短進短出': '分點在本股大買後，隔天賣掉一半以上的比例在三成五到六成之間。',
  '偏波段': '分點在本股大買後，多半沒有隔天就賣掉，持有較久。',
  '外資券商': '依券商名稱辨識的外資券商（如摩根士丹利、高盛、美林、港商、新加坡商）。外資多從這些券商下單，但也有本國客戶，只能當參考。',
  '主力買超均價': '前 15 大買超分點的買超金額除以買超張數，可視為主力的大約成本。股價低於它代表主力套牢。',
  '買超均價': '有買超的日子，以買超張數加權的收盤價，可視為大約的進場成本。',
  '券資比': '融券餘額除以融資餘額。比例高代表放空的人多，股價上漲時空方回補可能推升股價（軋空）。',
  '融資使用率': '融資餘額除以融資限額。越高代表散戶槓桿越重，下跌時斷頭賣壓越大。',
  '資券互抵': '同一天融資買進、融券賣出互相抵銷的張數，大多是當沖。佔成交量高代表短線客多。',
  '融資估計成本': '用融資增加那幾天的收盤價加權推算的融資戶平均成本，不是交易所公布的數字。',
  '融資估計維持率': '現價除以（融資估計成本 × 六成）。低於 130% 會被追繳，跌破後可能有斷頭賣壓。只是估算。',
  '估計追繳價': '融資估計維持率剛好 130% 的股價。',
  '借券賣出餘額': '向別人借股票來賣、還沒買回的張數，多為外資或法人放空與避險。增加代表看空或避險部位變大。',
  '暫停融券賣出': '股東會、除權息前交易所會暫停融券賣出，融券要在期限前強制回補，回補買盤可能推升股價。',
  '土洋': '外資（洋）與投信（土）。同一天同方向叫土洋同買或同賣，方向相反叫土洋對作。',
  '價跌資增': '股價下跌、融資卻增加：散戶在攤平或接刀，賣壓可能還沒出完，通常偏空。',
  '價漲資減': '股價上漲、融資減少：上漲不是靠散戶融資推動，籌碼較乾淨，通常偏多。',
  '價漲資增': '股價上漲、融資也增加：散戶追價，漲勢較不穩。',
  '價跌資減': '股價下跌、融資減少：融資認賠或斷頭出場，籌碼在清洗。',
  '軋空條件': '券資比 30% 以上、融券還在增加、股價上漲。空方被迫回補時可能推升股價。',
};
const GLOSS_KEYS = Object.keys(GLOSS).sort((a, b) => b.length - a.length);
function applyGloss(root) {
  for (const el of root.querySelectorAll('th, .stat > span, .kv > span:first-child, .level > span.muted, .tag, .attrib > span.muted, #indSeg button, h3')) {
    if (el.dataset.gloss) continue;
    const text = el.textContent.trim();
    const k = GLOSS_KEYS.find((key) => text === key || text.startsWith(key + ' ') || text.startsWith(key + '（') || (key.length >= 3 && text.includes(key)));
    if (!k) continue;
    el.dataset.gloss = k;
    el.title = GLOSS[k];
    el.classList.add('term');
  }
}
let glossQueued = false;
new MutationObserver(() => {
  if (glossQueued) return;
  glossQueued = true;
  requestAnimationFrame(() => { glossQueued = false; applyGloss(document.body); });
}).observe(document.body, { childList: true, subtree: true });

// 字體大小改變：圖表內的字也跟著放大（圖表本身不受整頁縮放影響，滑鼠位置才會對準）
window.addEventListener('scalechange', () => { const a = state.an[state.cur]; if (a && !a.empty) renderChart(a); if (state.ent?.rows && $('entDlg').open) drawEntity(); });

installStockSuggest();

