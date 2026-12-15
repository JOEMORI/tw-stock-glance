// 盤中頁：大盤（指數曲線、量能）、盤中族群（每 5 分鐘）、自選股盤中狀態（每分鐘，含回測支撐、五檔力道），右邊股版即時彈幕。
import { initScale } from './lib/ui.js';
initScale();
import { getWatchlist, getSettings } from './lib/storage.js';
import { getStockInfo, getCachedStock } from './lib/api.js';
import { analyze } from './lib/indicators.js';
import { getHoldings, getPlans } from './lib/tracking.js';
import { initHolidays } from './lib/holidays.js';
import { readWarn, warnOf, warnTag, warnLine } from './lib/warn.js';
import { inSession, twClock, fetchQuotes, refOf, liveBoard, planCtx, OPEN_MIN, CLOSE_MIN, yahooIntraday, misIndexCurve, addTicks, mergeCurve, sparkSVG, depthText, turnoverEst, turnoverText, parseFmtqik, turnoverRef, themeBoard } from './lib/intraday.js';
import { THEMES } from './lib/sectors.js';
import { twseJSON } from './lib/market.js';
import { yahooSymbol } from './lib/yahoo.js';
import { $, esc, fmtP, sPct, tone } from './lib/format.js';

const state = { info: {}, watch: [], holds: [], alerts: {}, refs: {}, closed: {}, rows: [], yh: {}, ticks: null, q: {} };
const nameOf = (id) => state.info[id]?.name || id;
const link = (id, name) => `<a href="dashboard.html#${esc(id)}" class="stock-link">${esc(name || nameOf(id))}</a>`;
const setStatus = (t) => { $('status').textContent = t || ''; };

// ---------- 時段 ----------
function phase(now = Date.now()) {
  const c = twClock(now);
  const trading = !(c.dow === 0 || c.dow === 6 || state.closed[c.date]);
  if (!trading) return { key: 'off', label: '今天休市，顯示最近一個交易日的收盤' };
  if (c.min < OPEN_MIN) return { key: 'pre', label: '尚未開盤（09:00 開盤）' };
  if (c.min > CLOSE_MIN) return { key: 'post', label: '已收盤，顯示今天的收盤行情' };
  return { key: 'on', label: '' };
}

// ---------- 曲線 ----------
// 前段曲線每 5 分鐘更新一次就好：Yahoo 5 分鐘線（延遲約 20 分鐘）；櫃買指數 Yahoo 沒有，改用證交所每分鐘走勢
async function refreshYahoo(ids) {
  for (const id of ids) {
    const y = state.yh[id];
    if (y && Date.now() - y.at < 5 * 60e3) continue;
    // 指數問證交所的每分鐘走勢（沒有延遲，還附成交金額）；個股用 Yahoo 5 分鐘線
    const ex = id === 't00' ? 'TSE' : id === 'o00' ? 'OTC' : null;
    const sym = ex ? null : yahooSymbol('tw', id, state.refs[id]?.type || state.info[id]?.type);
    try { state.yh[id] = { at: Date.now(), ...(await (ex ? misIndexCurve(ex) : yahooIntraday(sym))) }; } catch (e) { state.yh[id] = { at: Date.now(), pts: [], prev: null }; }
  }
}
function curveOf(id) {
  const { date } = twClock();
  const yh = (state.yh[id]?.pts || []).filter((p) => twClock(p[0]).date === date);
  return mergeCurve(yh, state.ticks?.d?.[id] || []);
}

// ---------- 自選股 ----------
async function buildRefs(ids) {
  const { ivRef = {} } = await chrome.storage.local.get('ivRef');
  for (const id of ids) {
    let r = null;
    try { const c = await getCachedStock(id); if (c) r = refOf(analyze(c), nameOf(id)); } catch (e) { /* 用背景存的 */ }
    state.refs[id] = { ...(r || ivRef[id] || { name: nameOf(id) }), name: nameOf(id), type: state.info[id]?.type || ivRef[id]?.type || '' };
  }
}
async function tickQuotes() {
  const plans = await getPlans().catch(() => []);
  const { trackState = {} } = await chrome.storage.local.get('trackState');
  const pc = planCtx(plans, trackState, twClock().date);
  const ids = [...new Set([...state.holds.map((h) => h.id), ...Object.keys(pc), ...state.watch])];
  if (!ids.length) { $('stList').innerHTML = '<li class="empty">先到收盤速覽加入自選股</li>'; return; }
  const missing = ids.filter((id) => !state.refs[id]);
  if (missing.length) await buildRefs(missing);
  const list = [{ id: 't00', type: 'twse' }, { id: 'o00', type: 'tpex' }, ...ids.map((id) => ({ id, type: state.refs[id].type }))];
  const q = await fetchQuotes(list);
  state.q = q;
  // 記下每分鐘的價（曲線在 Yahoo 延遲的那 20 分鐘用這些點補上）
  const { ivTicks } = await chrome.storage.local.get('ivTicks');
  state.ticks = addTicks(ivTicks, q);
  chrome.storage.local.set({ ivTicks: state.ticks }).catch(() => {});
  await refreshYahoo([...ids, 't00', 'o00']); // 指數走勢問證交所，排在 Yahoo 後面，跟上面的行情查詢隔開
  renderIndex(q);
  tickThemes().catch(() => {});
  state.rows = liveBoard(ids, state.refs, q, { holdings: state.holds, plans: pc, alerts: state.alerts });
  const ph = phase();
  const t = [q.t00?.time, ...state.rows.map((r) => r.time)].filter(Boolean).sort().at(-1);
  $('asof').textContent = t ? t.slice(0, 5) : '';
  $('stNote').textContent = ph.label || (t ? `${t.slice(0, 5)} 的行情` : '');
  renderStocks();
}

// ---------- 大盤量能 ----------
// 近 5 日成交金額（證交所每日市場成交資訊），一天查一次
async function loadTurnRef() {
  const today = twClock().date;
  const { ivTurnRef } = await chrome.storage.local.get('ivTurnRef');
  if (ivTurnRef?.date === today) return ivTurnRef.ref;
  const ym = today.replaceAll('-', '').slice(0, 6);
  let rows = parseFmtqik(await twseJSON(`https://www.twse.com.tw/rwd/zh/afterTrading/FMTQIK?date=${ym}01&response=json`));
  if (rows.filter((r) => r.date < today).length < 5) {
    const d = new Date(today + 'T00:00:00Z'); d.setUTCDate(0);
    const pm = d.toISOString().slice(0, 7).replace('-', '');
    rows = [...parseFmtqik(await twseJSON(`https://www.twse.com.tw/rwd/zh/afterTrading/FMTQIK?date=${pm}01&response=json`)), ...rows];
  }
  const ref = turnoverRef(rows, today);
  chrome.storage.local.set({ ivTurnRef: { date: today, ref } }).catch(() => {});
  return ref;
}
function turnLine(k) {
  if (k !== 't00') return '';
  const amt = state.yh.t00?.amt;
  const ph = phase();
  const min = ph.key === 'post' ? CLOSE_MIN : twClock().min;
  const t = turnoverEst(amt, min, state.turnRef);
  return t ? `<p class="idx-turn small">${esc(turnoverText(t))}</p>` : '';
}

// ---------- 盤中族群：題材成分股今天的漲跌，每 5 分鐘 ----------
let themeAt = 0;
async function tickThemes(force = false) {
  if (!force && Date.now() - themeAt < 5 * 60e3) return;
  themeAt = Date.now();
  const have = state.q || {};
  const ids = [...new Set(THEMES.flatMap((t) => t.ids))].filter((id) => !have[id]);
  // 分批、每批隔 1.5 秒，避免一次打太多被證交所擋
  const more = ids.length ? await fetchQuotes(ids.map((id) => ({ id, type: state.info[id]?.type })), Date.now(), { gap: 1500 }) : {};
  state.themeQ = { ...more, ...state.q };
  renderThemes();
}
function renderThemes() {
  const board = themeBoard(state.themeQ || {}, THEMES, [...state.watch, ...state.holds.map((h) => h.id)]);
  $('thSec').hidden = !board.length;
  if (!board.length) return;
  const row = (b) => `<li class="th${b.mine ? ' mine' : ''}"><span class="th-n">${esc(b.name)}${b.mine ? ' <span class="muted small" title="有你的自選股">●</span>' : ''}</span><span class="num ${tone(b.avg)}">${sPct(b.avg, 1)}</span><span class="muted small num">${b.up}/${b.n} 漲</span><span class="th-l small">${b.rows.slice(0, 2).map((r) => `${link(r.id, r.name)} <span class="num ${tone(r.chg)}">${sPct(r.chg, 1)}</span>`).join('　')}</span></li>`;
  $('thList').innerHTML = board.map(row).join('');
  $('thNote').textContent = `題材成分股今天平均漲跌，每 5 分鐘更新・${new Date(themeAt + 8 * 3600e3).toISOString().slice(11, 16)}`;
}

function renderIndex(q) {
  const one = (k, label) => {
    const x = q[k];
    if (!x?.price || !x.prev) return '';
    const ch = x.price - x.prev, pct = (ch / x.prev) * 100;
    const pts = curveOf(k);
    const curve = pts.length >= 2 ? sparkSVG(pts, { prev: x.prev, w: 600, h: 90 }) : `<p class="muted small idx-wait">曲線載入中</p>`;
    return `<div class="idx-i"><div class="idx-top"><span class="idx-l">${label}</span><b>${x.price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</b><span class="${tone(ch)}">${ch > 0 ? '+' : ch < 0 ? '−' : ''}${Math.abs(ch).toFixed(2)}　${sPct(pct, 2)}</span></div><div class="idx-curve">${curve}</div><div class="idx-axis muted small num"><span>09:00</span><span>平盤 ${x.prev.toLocaleString('en-US', { maximumFractionDigits: 2 })}・高 ${x.high?.toFixed(2) ?? '–'}・低 ${x.low?.toFixed(2) ?? '–'}</span><span>13:30</span></div>${turnLine(k)}</div>`;
  };
  $('idx').innerHTML = one('t00', '加權指數') + one('o00', '櫃買指數');
}

// 一列一檔：名稱｜今天的走勢曲線（虛線是平盤，淡線是支撐、壓力）｜現價與漲跌；下面一行是價位與提醒
function renderStocks() {
  const order = (r) => (r.events?.[0]?.pri ?? 9) * 10 + (r.holding ? 0 : 1);
  const rows = state.rows.slice().sort((a, b) => order(a) - order(b) || Math.abs(b.chgPct ?? 0) - Math.abs(a.chgPct ?? 0));
  $('stList').innerHTML = rows.map((r) => {
    const wx = warnOf(state.warn, r.id), wt = warnTag(wx, state.warn);
    const warn = wt ? `<span class="warn-tag ${wt.cls}" title="${esc(warnLine(wx, state.warn))}">${esc(wt.t)}</span>` : '';
    const idc = `<div class="st-id">${link(r.id, r.name)}<span class="muted small">${r.id}${r.holding ? '・持股' : ''}</span>${warn}</div>`;
    if (r.wait) return `<li class="st">${idc}<div class="st-curve"></div><div class="st-px"><span class="muted">尚未成交</span></div></li>`;
    const pts = curveOf(r.id);
    const curve = pts.length >= 2 ? sparkSVG(pts, { prev: r.prev, sup: r.sup, res: r.res }) : '<span class="muted small">曲線資料累積中</span>';
    const dg = (fmtP(r.price).split('.')[1] || '').length;
    const px = `<b>${fmtP(r.price)}</b><span class="pill ${tone(r.chg)}">${r.chg == null ? '' : (r.chg > 0 ? '▲' : r.chg < 0 ? '▼' : '') + Math.abs(r.chg).toFixed(dg)}　${sPct(r.chgPct, 2)}</span>`;
    const meta = [r.sup ? '支撐 ' + fmtP(r.sup) : '', r.res ? '壓力 ' + fmtP(r.res) : '', r.volRatio == null ? '' : '預估量 ' + r.volRatio.toFixed(1) + ' 倍', r.high ? `今高 ${fmtP(r.high)}・今低 ${fmtP(r.low)}` : '', depthText(r.depth)].filter(Boolean).join('　');
    const ev = r.events || [];
    const msg = `<div class="st-msg">${ev.map((e, i) => `<span class="ev${i ? '' : ' p' + Math.min(e.pri, 3)}">${esc(e.t)}</span>`).join('')}<span class="st-meta num">${meta}</span></div>`;
    const pri = ev[0]?.pri;
    return `<li class="st${pri === 1 ? ' p1' : pri === 2 ? ' p2' : ''}">${idc}<div class="st-curve">${curve}</div><div class="st-px num">${px}</div>${msg}</li>`;
  }).join('');
}

// ---------- 排程：頁面看得到時才查 ----------
let qTimer = null;
async function loopQuotes() {
  clearTimeout(qTimer);
  if (!document.hidden) {
    try { await tickQuotes(); setStatus(''); } catch (e) { setStatus(e.message); }
  }
  qTimer = setTimeout(loopQuotes, phase().key === 'on' ? 60e3 : 10 * 60e3);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) loopQuotes(); });
$('refresh').addEventListener('click', () => { themeAt = 0; loopQuotes(); });

async function init() {
  const { convention } = await getSettings();
  document.documentElement.dataset.convention = convention;
  try { state.closed = (await initHolidays()) || {}; } catch (e) { /* 只看週末 */ }
  try { state.info = await getStockInfo(); } catch (e) { const { stockinfo } = await chrome.storage.local.get('stockinfo'); state.info = stockinfo?.map || {}; }
  state.watch = await getWatchlist();
  state.holds = await getHoldings().catch(() => []);
  state.alerts = (await chrome.storage.sync.get('alerts')).alerts || {};
  state.warn = await readWarn().catch(() => null);
  loadTurnRef().then((r) => { state.turnRef = r; if (state.q?.t00) renderIndex(state.q); }).catch(() => {});
  loopQuotes();
}
init();
