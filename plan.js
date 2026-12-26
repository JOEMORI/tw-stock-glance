// 計畫與持股頁：追蹤中的計畫、持股、持股風險，以及資金設定。擬計畫在個股頁的「走勢與體檢」（4.9 併過去）。
// 行情沿用收盤速覽的資料層（全市場行情、Yahoo 兩年日 K、交易所最新一天補丁），不另外查詢。
import { initScale, uiScale } from './lib/ui.js';
import { initShell } from './lib/shell.js';
initScale();
initShell();
import { getWatchlist, getSettings } from './lib/storage.js';
import { getStockInfo, loadStock } from './lib/api.js';
import { analyze } from './lib/indicators.js';
import { readMarket, ensureMarket, readDetail } from './lib/market.js';
import { patchData } from './lib/patch.js';
import { initHolidays } from './lib/holidays.js';
import { $, esc, fmtP, fmtInt, sInt, sPct, tone, md } from './lib/format.js';
import { collectAnnouncements } from './lib/announce.js';
import { entryText } from './lib/nextday.js';
import { PLAN_SETTINGS } from './lib/plan-ui.js';
import { renderPortfolio } from './lib/portfolio-ui.js';
import { loadBuiltin, fineAll } from './lib/classify.js';
import { pulseOf } from './lib/pulse.js';
import { THEMES } from './lib/sectors.js';
import { removePlan, getHoldings, setHoldings, getPlanLog, evaluateAll, planStats, PLAN_STATE, CLOSED } from './lib/tracking.js';
import { installStockSuggest } from './lib/stock-suggest.js';
import { loadEtf, etfChange, stockChange, todayOdds } from './lib/lab-data.js';

const isStockId = (s) => /^\d{4,6}[A-Z]?$/.test(s || '');
const stockUrl = (id) => 'dashboard.html#' + encodeURIComponent(id);
// 舊連結 plan.html#2330：單一股票的計畫已經在個股頁
const old = decodeURIComponent(location.hash.slice(1));
if (isStockId(old)) location.replace(stockUrl(old));

const S = { ps: { ...PLAN_SETTINGS }, info: {}, watch: [], market: null, detail: null, pulse: null };
const setStatus = (t, err = false) => { $('status').textContent = t || ''; $('status').classList.toggle('err', err); };

// ---------------------------------------------------------------- 設定
async function loadPS() {
  try { const { planSettings } = await chrome.storage.sync.get('planSettings'); S.ps = { ...PLAN_SETTINGS, ...(planSettings || {}) }; } catch (e) { /* 用預設 */ }
}
const FIELDS = { setCapital: 'capital', setMaxLoss: 'maxLoss', setLot: 'lotMode', setDiscount: 'discount', setMinFee: 'minFee' };
document.querySelector('.settings').addEventListener('toggle', (e) => {
  if (!e.target.open) return;
  for (const [el, k] of Object.entries(FIELDS)) $(el).value = S.ps[k];
});
$('saveSettings').addEventListener('click', async () => {
  for (const [el, k] of Object.entries(FIELDS)) S.ps[k] = k === 'lotMode' ? $(el).value : Number($(el).value);
  delete S.ps.byRegime; // 5.0 以前的設定
  await chrome.storage.sync.set({ planSettings: S.ps });
  document.querySelector('.settings').open = false;
  renderPulse();
});

// ---------------------------------------------------------------- 大盤體質
// 大盤體質橫幅：判斷、理由、站上月線比例的走勢小圖
function renderPulse() {
  try { S.pulse = S.market?.dates?.length ? pulseOf(S.market, THEMES) : null; } catch (e) { S.pulse = null; }
  const r = S.pulse?.regime;
  const el = $('pulseBar');
  if (!r) { el.hidden = true; return; }
  el.hidden = false;
  const bs = S.pulse.breadth.slice(-30);
  el.innerHTML = `<div class="pb-l"><span class="eyebrow">大盤體質 ${esc(r.date)}</span><b class="pb-lv ${r.tone}">${esc(r.label)}</b></div>
    <ul class="pb-why">${r.why.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>
    <div class="pb-r"><canvas id="pbSpark" class="pb-spark" aria-label="站上月線比例近 30 日"></canvas><span class="muted small">站上月線比例，近 ${bs.length} 日</span></div>
<p class="pb-f muted small">只是描述現在，不用來調整部位：2019 年以來，偏保守之後 60 個交易日全市場平均漲 6.1%，其他時候約 3.5%，差別只在波動比較大。</p>`;
  drawSpark($('pbSpark'), bs.map((x) => x.above));
}
function drawSpark(cv, vals) {
  const dpr = (window.devicePixelRatio || 1) * uiScale();
  const W = cv.clientWidth || 160, H = cv.clientHeight || 36;
  cv.width = W * dpr; cv.height = H * dpr;
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const css = (k) => getComputedStyle(document.documentElement).getPropertyValue(k).trim();
  const y = (v) => H - 2 - (v / 100) * (H - 4);
  ctx.strokeStyle = css('--line'); ctx.setLineDash([3, 3]);
  for (const v of [40, 60]) { ctx.beginPath(); ctx.moveTo(0, y(v)); ctx.lineTo(W, y(v)); ctx.stroke(); }
  ctx.setLineDash([]); ctx.strokeStyle = css('--ink'); ctx.lineWidth = 1.5; ctx.beginPath();
  vals.forEach((v, i) => { const x = (i / Math.max(1, vals.length - 1)) * (W - 2) + 1; i ? ctx.lineTo(x, y(v)) : ctx.moveTo(x, y(v)); });
  ctx.stroke();
}

// ---------------------------------------------------------------- 查詢
function resolveQuery(q) {
  q = q.trim();
  if (!q) return null;
  const code = q.toUpperCase().match(/^\d{4,6}[A-Z]?/); // 00981a 也要找得到
  if (code) return code[0];
  const ents = Object.entries(S.info);
  const exact = ents.find(([, v]) => v.name === q);
  if (exact) return exact[0];
  const part = ents.find(([, v]) => v.name && v.name.includes(q));
  return part ? part[0] : null;
}
$('findForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const id = resolveQuery($('findInput').value);
  if (!id) { setStatus('找不到「' + $('findInput').value + '」', true); return; }
  location.href = stockUrl(id);
});
// 持股風險：填了持股才算
async function loadRisk() {
  await loadBuiltin().catch(() => {});
  const { clsOverride = {} } = await chrome.storage.sync.get('clsOverride').catch(() => ({}));
  await renderPortfolio($('pfBody'), { info: S.info, fine: fineAll(clsOverride), market: S.market });
}

const STATE_CLS = { waiting: '', open: 'up', target: 'up', stop: 'down', expired: '', no_entry: 'muted' };
const tw = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);

// 依序執行，避免兩次評估同時寫入追蹤狀態
let trackChain = Promise.resolve();
function loadTrack() {
  trackChain = trackChain.then(loadTrackNow, loadTrackNow);
  return trackChain;
}
async function loadTrackNow() {
  $('trackNote').textContent = '檢查中…';
  let res;
  try {
    const anns = await collectAnnouncements().catch(() => ({}));
    const names = Object.fromEntries(Object.entries(S.info).map(([k, v]) => [k, v.name]));
    res = await evaluateAll({ commit: false,
      getData: (id) => loadStock(id, { lite: !S.watch.includes(id), want: S.detail?.date }),
      patch: (id, d) => patchData(d, S.detail, id), analyzeFn: analyze, anns, names, today: tw(),
    });
  } catch (e) {
    $('trackNote').textContent = '追蹤資料讀取失敗：' + e.message;
    return;
  }
  const log = await getPlanLog();
  S.res = res;
  renderTrack(res, log);
}

// 每檔持股和 0050 比、以及勝算（lib/lab-data.js）。行情到了才算，先畫出其他欄位
const cmpCells = (id) => {
  const a = stockChange(S.market, id, 60), b = etfChange(S.etf, S.market?.dates?.at(-61), S.market?.dates?.at(-1)), o = S.odds?.[id], p = (x) => `${Math.round(x * 100)}%`;
  return `<td>${a == null ? '–' : `<span class="${tone(a)}">${sPct(a, 1)}</span>${b == null ? '' : `<span class="muted">（${sPct(b, 1)}）</span>`}`}</td><td>${o ? `<span class="up">${p(o.up)}</span>／<span class="down">${p(o.dn)}</span>` : '–'}</td>`;
};
async function loadCompare() {
  if (!S.market?.dates?.length) return;
  try { [S.etf, S.odds] = await Promise.all([loadEtf(S.market.dates.at(-1)), todayOdds(S.market, S.info)]); } catch (e) { return; }
  if (S.res) renderTrack(S.res, await getPlanLog());
}

function renderTrack(res, log) {
  const nm = (id, fallback) => (S.info[id] || {}).name || fallback || id;
  const ev = res.todayEvents || [];
  $('trackEvents').innerHTML = ev.length
    ? `<ul class="brief-list">${ev.map((e) => `<li class="pri-${e.pri}"><span class="tag">${esc(e.kind)}</span>${esc(e.text)}</li>`).join('')}</ul>` : '';
  const rows = res.plans.slice().reverse();
  // 今天剛結束的計畫也列出來（已移到紀錄）
  const today = tw();
  const justClosed = log.filter((p) => p.result?.closedOn && p.result.closedOn >= (S.market?.dates?.at(-1) || today)).slice(-5);
  const all = [...rows.filter((r) => !justClosed.some((x) => x.pid === r.plan.pid)).map((r) => ({ ...r, closed: CLOSED.has(r.cur?.state) })), ...justClosed.map((p) => ({ plan: p, cur: p.result, closed: true }))];
  $('planBody').innerHTML = all.length ? all.map(({ plan: p, cur, err, closed }) => {
    const st = cur?.state || 'waiting';
    let note = '';
    if (err) note = '資料讀取失敗，下次再試';
    else if (st === 'waiting') note = entryText(p, fmtP);
    else if (st === 'open') note = `收 ${fmtP(cur.last)}，離停損 ${cur.toStop.toFixed(1)}%、離目標 ${cur.toTarget.toFixed(1)}%，還剩 ${cur.left} 天`;
    else if (st === 'no_entry') note = '隔天沒碰到買點';
    else note = `${cur.closedOn ? md(cur.closedOn) + ' ' : ''}以 ${fmtP(cur.exit)} 出場，持有 ${cur.days} 天`;
    return `<tr${closed ? ' class="done"' : ''}><td class="l"><a class="stock-link" href="${stockUrl(p.id)}">${esc(nm(p.id, p.name))}</a> <span class="muted small">${esc(p.id)}</span></td>
      <td>${md(p.date)}</td><td>${fmtP(p.entry)}</td><td class="down">${fmtP(p.stop)}</td><td class="up">${fmtP(p.target)}</td>
      <td class="l"><span class="st ${STATE_CLS[st]}">${PLAN_STATE[st]}</span></td>
      <td class="${tone(cur?.R)}">${cur?.R == null ? '–' : (cur.R >= 0 ? '+' : '−') + Math.abs(cur.R).toFixed(2)}</td>
      <td class="l small">${esc(note)} <a href="#review=${encodeURIComponent(p.pid)}">寫下理由</a></td>
      <td>${closed ? '' : `<button type="button" class="del" data-pid="${esc(p.pid)}" aria-label="停止追蹤 ${esc(nm(p.id))}">×</button>`}</td></tr>`;
  }).join('') : '<tr><td colspan="9" class="l empty">還沒有追蹤中的計畫。打開一檔股票，在「走勢與體檢」的隔日計畫按「加入追蹤」。</td></tr>';
  const st = planStats(log);
  $('planStats').innerHTML = st.n
    ? `已結束 ${st.n} 個計畫：到目標 ${st.counts.target}、停損 ${st.counts.stop}、到期 ${st.counts.expired}、沒觸發 ${st.counts.no_entry}。`
      + (st.entered ? `有進場的平均 <b class="${tone(st.avgR)}">${(st.avgR >= 0 ? '+' : '−') + Math.abs(st.avgR).toFixed(2)}R</b>。` : '')
      + (st.hitRate != null ? `碰到停損或目標的計畫中，先到目標 ${(st.hitRate * 100).toFixed(0)}%` : '')
      + (st.predicted != null ? `；下單前時光機預估 ${(st.predicted * 100).toFixed(0)}%（${st.predictedN} 筆有預估）。${st.n < 20 ? '樣本還少，至少累積 20 筆再比較。' : ''}` : '。')
    : '計畫結束後會累積成績，和時光機的預估對答案。';
  const hs = res.holdings;
  $('holdBody').innerHTML = hs.length ? hs.map((r) => {
    const h = r.h;
    const al = (r.alerts || []).map((a) => `<span class="tag ${a.pri <= 1 ? 'danger' : a.pri === 2 ? 'warn' : ''}">${esc(a.text.replace(nm(h.id) + ' ', ''))}</span>`).join('');
    return `<tr><td class="l"><a class="stock-link" href="${stockUrl(h.id)}">${esc(nm(h.id, h.name))}</a> <span class="muted small">${esc(h.id)}</span></td>
      <td>${fmtInt(h.shares)}</td><td>${fmtP(h.cost)}</td><td>${h.stop ? fmtP(h.stop) : '<span class="muted">未設</span>'}</td>
      <td>${r.close == null ? '–' : fmtP(r.close)}</td>
      <td class="${tone(r.pnl)}">${sInt(r.pnl)}</td>
      <td class="${tone(r.pnlPct)}">${r.pnlPct == null ? '–' : sPct(r.pnlPct)}</td>
      ${cmpCells(h.id)}
      <td class="l">${r.err ? '<span class="muted small">資料讀取失敗</span>' : al || '<span class="muted small">沒有需要處理的事</span>'}</td>
      <td><button type="button" class="del" data-hid="${esc(h.hid)}" aria-label="移除持股 ${esc(nm(h.id))}">×</button></td></tr>`;
  }).join('') : '<tr><td colspan="11" class="l empty">還沒有持股。填入後，每天收盤會檢查停損、月線、外資連賣、新公告、營收轉弱，以及走勢是不是掉到全市場最弱的 10%。</td></tr>';
  const open = res.plans.filter((x) => x.cur?.state === 'open').length;
  const active = res.plans.filter((x) => !CLOSED.has(x.cur?.state)).length;
  $('trackNote').textContent = `${active} 個計畫追蹤中（${open} 個持有中）、${hs.length} 檔持股・${S.market?.dates?.at(-1) ? '資料日期 ' + S.market.dates.at(-1) : ''}`;
}

$('secTrack').addEventListener('click', async (e) => {
  const pd = e.target.closest('[data-pid]');
  if (pd) { await removePlan(pd.dataset.pid); loadTrack(); return; }
  const hd = e.target.closest('[data-hid]');
  if (hd) { await setHoldings((await getHoldings()).filter((x) => x.hid !== hd.dataset.hid)); loadTrack(); loadRisk(); }
});

$('holdForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const id = resolveQuery(f.code.value);
  const shares = Math.round(Number(f.shares.value));
  const cost = Number(f.cost.value);
  const stop = Number(f.stop.value) || 0;
  if (!id || !S.info[id]) { $('holdMsg').textContent = '找不到這檔股票'; return; }
  if (!(shares > 0 && cost > 0)) { $('holdMsg').textContent = '請填股數與成本'; return; }
  if (stop && stop >= cost * 1.5) { $('holdMsg').textContent = '停損價看起來不對，請確認'; return; }
  const list = await getHoldings();
  list.push({ hid: id + '-' + Date.now().toString(36), id, name: S.info[id].name, shares, cost, stop, at: Date.now() });
  await setHoldings(list);
  f.reset();
  $('holdMsg').textContent = `已新增 ${S.info[id].name}`;
  loadTrack();
  loadRisk();
});

// ---------------------------------------------------------------- 啟動
async function loadMarketData(force = false) {
  $('scan').disabled = true;
  try {
    // 追蹤不必等全市場行情補齊：先用本機已有的資料算一次，補齊後再算
    if (!force) { S.market = await readMarket(); renderPulse(); loadTrack(); loadRisk(); loadCompare(); }
    S.market = await ensureMarket({ onProgress: (t) => setStatus(t) });
    renderPulse();
    setStatus(S.market.incomplete ? `全市場行情已有 ${S.market.dates.length} 天，部分日期下載失敗，下次打開會自動補齊` : '');
    S.detail = await readDetail().catch(() => null);
    loadTrack();
    loadRisk();
    loadCompare();
  } catch (e) {
    setStatus('全市場行情：' + e.message, true);
    loadTrack();
    loadRisk();
  } finally {
    $('scan').disabled = false;
  }
}
$('scan').addEventListener('click', () => loadMarketData(true));

async function init() {
  const settings = await getSettings();
  document.documentElement.dataset.convention = settings.convention;
  await loadPS();
  S.watch = await getWatchlist();
  try {
    S.info = await getStockInfo();
    $('stockList').innerHTML = Object.entries(S.info).filter(([id]) => /^[1-9]\d{3}$/.test(id)).map(([id, v]) => `<option value="${esc(id)} ${esc(v.name)}">`).join('');
  } catch (e) { setStatus('股票名稱清單載入失敗：' + e.message, true); }
  S.detail = await readDetail().catch(() => null);
  try { await initHolidays(); } catch (e) { /* 沒有休市資料也能下載，只是會多試幾天 */ }
  await loadMarketData(false);
}
if (!isStockId(old)) init();

installStockSuggest();
