// 隔日計畫頁：選一檔擬隔日計畫、追蹤計畫與持股、持股風險。型態掃描在市場頁，時光機在收盤速覽的「訊號準不準」。
// 行情沿用收盤速覽的資料層（全市場行情、Yahoo 兩年日 K、交易所最新一天補丁），不另外查詢。
import { initScale, uiScale } from './lib/ui.js';
initScale();
import { getWatchlist, getSettings } from './lib/storage.js';
import { getStockInfo, loadStock } from './lib/api.js';
import { analyze, sma } from './lib/indicators.js';
import { readMarket, ensureMarket, readDetail } from './lib/market.js';
import { patchData } from './lib/patch.js';
import { initHolidays } from './lib/holidays.js';
import { liquidity } from './lib/market-health.js';
const fmt1 = (v) => (v >= 100 ? Math.round(v).toLocaleString('en-US') : v.toFixed(1));
import { $, esc, fmtP, fmtInt, sPct, tone, palette, md } from './lib/format.js';
import { collectAnnouncements } from './lib/announce.js';
import { sizePosition, roundTrip, DEFAULT_COSTS } from './lib/twrules.js';
import { LABEL, scanMarket, findSetups, makePlan, defaultStop, ENTRY_MODES, MIN_BARS } from './lib/nextday.js';
import { priceCheck } from './lib/entry.js';
import { simulate } from './lib/timemachine.js';
import { renderPortfolio } from './lib/portfolio-ui.js';
import { loadBuiltin, fineAll } from './lib/classify.js';
import { pulseOf, REGIME } from './lib/pulse.js';
import { volScale, gapRisk, baseForecast } from './lib/forecast.js';
import { getModels, factorTrusted } from './lib/predict.js';
import { THEMES } from './lib/sectors.js';
import { savePlan, removePlan, getHoldings, setHoldings, getPlanLog, evaluateAll, planStats, PLAN_STATE, CLOSED } from './lib/tracking.js';
import { installStockSuggest } from './lib/stock-suggest.js';

const LC = window.LightweightCharts;
const DEFAULT_PS = { minPrice: 10, minValueYi: 2, capital: 500000, maxLoss: 5000, lotMode: 'lot', discount: 0.6, minFee: 20, byRegime: true };
const S = { ps: { ...DEFAULT_PS }, info: {}, watch: [], market: null, detail: null, scan: null, filter: null, sort: 'value', cur: null, chart: null, pulse: null };
// 大盤體質調整後的單筆最大虧損
const regimeFactor = () => (S.ps.byRegime && S.pulse?.regime ? S.pulse.regime.factor : 1);

const setStatus = (t, err = false) => { $('status').textContent = t || ''; $('status').classList.toggle('err', err); };
const f2 = (v) => (v == null || Number.isNaN(v) ? '–' : Number(v).toFixed(2));
const isStockId = (s) => /^\d{4,6}[A-Z]?$/.test(s || '');
const costs = () => ({ ...DEFAULT_COSTS, discount: Number(S.ps.discount) || 1, minFee: Number(S.ps.minFee) || 0 });

// ---------------------------------------------------------------- 設定
async function loadPS() {
  try { const { planSettings } = await chrome.storage.sync.get('planSettings'); S.ps = { ...DEFAULT_PS, ...(planSettings || {}) }; } catch (e) { /* 用預設 */ }
}
const FIELDS = { setMinPrice: 'minPrice', setMinValue: 'minValueYi', setCapital: 'capital', setMaxLoss: 'maxLoss', setLot: 'lotMode', setDiscount: 'discount', setMinFee: 'minFee', setByRegime: 'byRegime' };
document.querySelector('.settings').addEventListener('toggle', (e) => {
  if (!e.target.open) return;
  for (const [el, k] of Object.entries(FIELDS)) { if (k === 'byRegime') $(el).checked = !!S.ps[k]; else $(el).value = S.ps[k]; }
});
$('saveSettings').addEventListener('click', async () => {
  for (const [el, k] of Object.entries(FIELDS)) S.ps[k] = k === 'lotMode' ? $(el).value : k === 'byRegime' ? $(el).checked : Number($(el).value);
  await chrome.storage.sync.set({ planSettings: S.ps });
  document.querySelector('.settings').open = false;
  runScan();
  if (S.cur) renderPlan();
});

// ---------------------------------------------------------------- 掃描
function runScan() {
  if (!S.market || !S.market.dates.length) return;
  S.scan = scanMarket(S.market, S.info, { minPrice: S.ps.minPrice, minValueYi: S.ps.minValueYi, extra: S.watch });
  try { S.pulse = pulseOf(S.market, THEMES); } catch (e) { S.pulse = null; }
  const fs = factorTrusted(S.models?.factor) ? S.models.factor.scores || {} : {};
  for (const h of S.scan.hits) { h.rs = S.pulse?.rs?.[h.id]?.rs ?? null; h.fac = fs[h.id] ?? null; }
  renderPulse();
  if (S.cur) renderPlan();
  const c = S.scan.counts;
  $('scanNote').textContent = `${S.scan.date}・全市場 ${c.hits} 檔出現型態`;
  renderScan();
}

// 自選股一列，有型態的寫在旁邊（全市場掃描在市場頁的選股）
function renderScan() {
  const hit = Object.fromEntries((S.scan?.hits || []).map((h) => [h.id, h.setups]));
  $('mine').innerHTML = S.watch.map((id) => `<button type="button" class="pill" data-id="${esc(id)}" aria-current="${id === S.cur?.id}">${esc(S.info[id]?.name || id)}${hit[id]?.length ? ` <span class="muted small">${hit[id].map((s) => esc(LABEL[s])).join('、')}</span>` : ''}</button>`).join('') || '<span class="muted small">還沒有自選股</span>';
}

// 大盤體質橫幅：判斷、理由、站上月線比例的走勢小圖
function renderPulse() {
  const r = S.pulse?.regime;
  const el = $('pulseBar');
  if (!r) { el.hidden = true; return; }
  el.hidden = false;
  const bs = S.pulse.breadth.slice(-30);
  const f = regimeFactor();
  el.innerHTML = `<div class="pb-l"><span class="eyebrow">大盤體質 ${esc(r.date)}</span><b class="pb-lv ${r.tone}">${esc(r.label)}</b></div>
    <ul class="pb-why">${r.why.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>
    <div class="pb-r"><canvas id="pbSpark" class="pb-spark" aria-label="站上月線比例近 30 日"></canvas><span class="muted small">站上月線比例，近 ${bs.length} 日</span></div>
    <div class="pb-f"><span class="muted small">建議部位</span><b>${S.ps.byRegime ? (f === 1 ? '正常' : `打 ${f * 10} 折`) : '不調整'}</b><span class="muted small">${S.ps.byRegime ? '可在設定關閉' : '設定裡已關閉'}</span></div>`;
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

$('mine').addEventListener('click', (e) => { const b = e.target.closest('[data-id]'); if (b) location.hash = b.dataset.id; });

// ---------------------------------------------------------------- 個股
function resolveQuery(q) {
  q = q.trim();
  if (!q) return null;
  const code = q.match(/^\d{4,6}[A-Z]?/);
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
  $('findInput').value = '';
  location.hash = id;
});
window.addEventListener('hashchange', () => openStock(decodeURIComponent(location.hash.slice(1))));

async function openStock(id) {
  if (!isStockId(id)) return;
  const name = (S.info[id] || {}).name || id;
  setStatus('載入 ' + name);
  try {
    let data = await loadStock(id, { lite: !S.watch.includes(id), want: S.detail?.date });
    data = patchData(data, S.detail, id);
    const a = analyze(data);
    if (a.empty || a.daily.length < 20) { setStatus(name + '：資料不足', true); return; }
    const bars = a.daily;
    const tags = bars.length >= MIN_BARS ? findSetups(bars.map((b) => b.close)).tags : [];
    S.cur = { id, name, a, bars, tags, plan: null, check: priceCheck(bars) };
    $('planEmpty').hidden = true;
    $('planBox').hidden = false;
    $('pName').textContent = name;
    const meta = S.info[id] || {};
    $('pMeta').textContent = `${id}・${meta.type === 'tpex' ? '上櫃' : meta.type === 'twse' ? '上市' : ''}${meta.industries?.[0] ? '・' + meta.industries[0] : ''}`;
    $('pClose').innerHTML = `${fmtP(a.last.close)} <span class="${tone(a.chg)}">${sPct(a.pct)}</span> <span class="muted small">${esc(a.last.time)}</span>`;
    $('pDash').href = 'dashboard.html#' + encodeURIComponent(id);
    const rsRow = S.pulse?.rs?.[id];
    $('pTags').innerHTML = (tags.length ? tags.map((t) => `<span class="tag">${esc(LABEL[t])}</span>`).join('') : '<span class="muted small">今天沒有掃描型態，仍可自行擬計畫</span>')
      + (rsRow ? ` <span class="tag ${rsRow.rs >= 80 ? 'up' : rsRow.rs <= 20 ? 'down' : ''}" title="近 60 日 ${sPct(rsRow.r60)}、近 20 日 ${sPct(rsRow.r20)}">相對強度 ${rsRow.rs}</span>` : '');
    $('savePlanMsg').textContent = '加入後，每天收盤自動檢查有沒有觸發、碰到停損或目標，有變化就通知你。';
    const f = $('planForm');
    // 預設用收盤速覽「進場體檢」同一組價位；K 棒不夠 70 根才用掃描型態的預設
    if (S.cur.check) { f.entry.value = 'check'; f.stop.value = 'check'; f.targetR.value = 'check'; }
    else {
      if (f.entry.value === 'check') f.entry.value = 'breakout';
      if (f.targetR.value === 'check') f.targetR.value = '2';
      const ds = defaultStop(tags);
      f.stop.value = ds.split(':')[0];
      f.stopVal.value = ds.startsWith('atr') ? '1.5' : '';
    }
    renderScan();
    setStatus(data.error ? name + '：' + data.error + '（顯示上次資料）' : '', !!data.error);
    renderPlan();
  } catch (e) {
    setStatus(name + '：' + e.message, true);
  }
}

// ---------------------------------------------------------------- 計畫
function planSpec() {
  const f = $('planForm');
  const entry = f.entry.value === 'price' ? `price:${f.entryPrice.value}` : f.entry.value;
  const sv = f.stopVal.value;
  const stop = { atr: `atr:${sv || 1.5}`, pct: `pct:${sv || 5}`, price: `price:${sv}` }[f.stop.value] || f.stop.value;
  document.querySelector('[data-for=entry-price]').hidden = f.entry.value !== 'price';
  document.querySelector('[data-for=stop-val]').hidden = !['atr', 'pct', 'price'].includes(f.stop.value);
  const tck = f.targetR.value === 'check';
  return { entry, stop, targetR: tck ? 2 : Number(f.targetR.value), target: tck ? 'check' : null, holdDays: Number(f.holdDays.value), setups: S.cur.tags, check: S.cur.check };
}

function renderPlan() {
  if (!S.cur) return;
  const spec = planSpec();
  const p = makePlan(S.cur.bars, spec);
  S.cur.spec = spec;
  S.cur.plan = p.ok ? p : null;
  drawChart(S.cur.plan);
  if (!p.ok) { $('planOut').innerHTML = p.errors.map((e) => `<p class="pnote err">${esc(e)}</p>`).join(''); return; }
  const c = costs();
  const f = regimeFactor();
  const maxLoss = Math.round(S.ps.maxLoss * f);
  const size = sizePosition({ entry: p.entry, stop: p.stop, maxLoss, capital: S.ps.capital, lotMode: S.ps.lotMode, costs: c });
  S.cur.size = size;
  const liq = liquidity(S.cur.bars, { shares: size.shares });
  const win = size.shares ? roundTrip(p.entry, p.target, size.shares, c).net : null;
  const shares = size.shares ? (size.shares % 1000 === 0 ? `${size.shares / 1000} 張` : `${fmtInt(size.shares)} 股`) : '0';
  const card = (k, v, s, cls = '') => `<div class="pcard"><span class="k">${k}</span><span class="v num ${cls}">${v}</span><span class="s num">${s}</span></div>`;
  $('planOut').innerHTML = `
    <div class="pcards">
      ${card(p.entryMode === 'open' ? '進場（以收盤估）' : p.entryMode === 'limit' ? '拉回買價' : '進場觸發價', fmtP(p.entry), esc(ENTRY_MODES[p.entryMode]))}
      ${card('停損', fmtP(p.stop), `−${f2(p.riskPct)}%・每股 ${fmtP(p.risk)}`, 'down')}
      ${card(`目標（${p.targetR}R）`, fmtP(p.target), sPct(((p.target - p.entry) / p.entry) * 100), 'up')}
      ${card('最長持有', p.holdDays + ' 天', '到期以收盤出場')}
      ${card('明日漲停／跌停', `<span class="up">${fmtP(p.limits.up)}</span> / <span class="down">${fmtP(p.limits.down)}</span>`, '依今日收盤計算', 'sm')}
    </div>
    <div class="pcards">
      ${card('建議部位', shares, size.shares ? '約 NT$' + fmtInt(size.cost) : esc(size.reason || ''))}
      ${card('觸停損虧損（含成本）', size.shares ? 'NT$' + fmtInt(size.lossAtStop) : '–', '上限 NT$' + fmtInt(maxLoss) + (f < 1 ? `（大盤${S.pulse.regime.label}，原上限 × ${f}）` : ''), 'down')}
      ${card('達目標獲利（含成本）', win == null ? '–' : 'NT$' + fmtInt(win), `手續費 ${c.discount} 折、證交稅 0.3%`, 'up')}
      ${liq ? card('平均每日成交', liq.avgValue >= 1e8 ? `${fmt1(liq.avgValue / 1e8)} 億` : `${fmtInt(liq.avgValue / 1e4)} 萬`, liq.share == null ? `近 ${liq.days} 日` : `建議部位佔 ${(liq.share * 100) < 0.01 ? '不到 0.01' : (liq.share * 100).toFixed(2)}%`) : ''}
    </div>
    ${[...p.warnings, ...riskWarnings(p), ...(liq?.warnings || [])].map((w) => `<p class="pnote warn">${esc(w)}</p>`).join('')}`;
}
// 波動與跳空：停損是不是比明天的正常波動還窄、這檔是不是常跳空
function riskWarnings(p) {
  const out = [];
  const bars = S.cur.bars;
  if (!S.cur.risk || S.cur.risk.date !== bars.at(-1).time) S.cur.risk = { date: bars.at(-1).time, base: baseForecast(bars, { N: 2000 }), gap: gapRisk(bars) };
  const { base, gap } = S.cur.risk;
  if (base) {
    const down = (1 - base.day1[0]) * 100;
    const stopDist = (1 - p.stop / p.refClose) * 100;
    if (stopDist < down) out.push(`停損離今日收盤 ${stopDist.toFixed(1)}%，比這檔明天的正常下跌幅度 ${down.toFixed(1)}%（10% 機率會跌超過）還近，容易被一般波動洗出場`);
    if (base.volPct >= 85) out.push(`近期波動在一年中前 ${100 - base.volPct}% 高，時光機已依目前波動放大抽樣`);
  }
  if (gap && gap.f3 >= 0.08) out.push(`過去一年 ${Math.round(gap.f3 * 100)}% 的交易日開盤跳空超過 3%（向下 ${Math.round(gap.dn3 * 100)}%），停損可能以更差的價格成交`);
  return out;
}

$('planForm').addEventListener('input', renderPlan);
$('planForm').addEventListener('change', renderPlan);

// K 線：沿用收盤速覽的 Lightweight Charts 樣式，計畫三條價格線
function drawChart(plan) {
  const el = $('pChart');
  if (S.chart) { S.chart.remove(); S.chart = null; }
  const col = palette();
  const c = S.cur.bars.slice(-120);
  const dg = c.at(-1).close >= 1000 ? 0 : c.at(-1).close >= 100 ? 1 : 2;
  const priceFormat = { type: 'price', precision: dg, minMove: Math.pow(10, -dg) };
  const chart = LC.createChart(el, {
    autoSize: true,
    layout: { background: { type: 'solid', color: '#FFFFFF' }, textColor: '#5C5C5C', fontFamily: getComputedStyle(document.body).fontFamily, fontSize: Math.round(12 * uiScale()) },
    grid: { vertLines: { color: '#F3F1EC' }, horzLines: { color: '#F3F1EC' } },
    rightPriceScale: { borderColor: '#E2E0DA' },
    timeScale: { borderColor: '#E2E0DA', rightOffset: 4 },
    crosshair: { mode: LC.CrosshairMode.Normal },
    localization: { locale: 'zh-TW', dateFormat: 'yyyy/MM/dd' },
  });
  S.chart = chart;
  // 價格軸範圍要包含停損與目標，否則目標價常在圖外
  const autoscaleInfoProvider = plan ? (orig) => {
    const r = orig();
    if (r && r.priceRange) {
      r.priceRange.minValue = Math.min(r.priceRange.minValue, plan.stop);
      r.priceRange.maxValue = Math.max(r.priceRange.maxValue, plan.target);
    }
    return r;
  } : undefined;
  const candle = chart.addSeries(LC.CandlestickSeries, { upColor: col.up, downColor: col.down, wickUpColor: col.up, wickDownColor: col.down, borderVisible: false, priceFormat, priceLineVisible: false, ...(autoscaleInfoProvider ? { autoscaleInfoProvider } : {}) });
  candle.setData(c.map((x) => ({ time: x.time, open: x.open, high: x.high, low: x.low, close: x.close })));
  candle.priceScale().applyOptions({ scaleMargins: { top: 0.06, bottom: 0.22 } });
  const vol = chart.addSeries(LC.HistogramSeries, { priceScaleId: 'vol', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false });
  chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
  vol.setData(c.map((x) => ({ time: x.time, value: x.volume, color: (x.close >= x.open ? col.up : col.down) + '73' })));
  const ma = chart.addSeries(LC.LineSeries, { color: col.ma[0], lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, priceFormat });
  const maAll = sma(S.cur.bars, 20);
  const first = c[0].time;
  ma.setData(maAll.filter((d) => d.time >= first));
  if (plan) {
    const line = (price, color, title, style) => candle.createPriceLine({ price, color, lineWidth: 1, lineStyle: style, axisLabelVisible: true, title });
    line(plan.target, col.up, '目標', LC.LineStyle.Dashed);
    line(plan.entry, col.ma[1], '進場', LC.LineStyle.Solid);
    line(plan.stop, col.down, '停損', LC.LineStyle.Dashed);
  }
  chart.timeScale().fitContent();
}

// ---------------------------------------------------------------- 計畫與持股追蹤
$('savePlan').addEventListener('click', async () => {
  const c = S.cur;
  if (!c || !c.plan) { $('savePlanMsg').textContent = '先設定出有效的計畫'; return; }
  // 時光機的預估一起存，計畫結束後對答案
  let tm = null;
  try { const r = simulate(c.bars, c.plan, { costs: costs(), volScale: volScale(c.bars) }); if (r.ok) tm = { target: r.share.target, stop: r.share.stop, neither: r.share.neither, no_entry: r.share.no_entry }; } catch (e) { /* 沒有預估也能追蹤 */ }
  try {
    await savePlan({ ...c.plan, id: c.id, name: c.name, setups: c.tags, shares: c.size?.shares || 0, tm });
    $('savePlanMsg').textContent = `已加入追蹤${tm ? `。時光機預估先到目標 ${Math.round(tm.target * 100)}%、先到停損 ${Math.round(tm.stop * 100)}%，結束後對答案` : ''}`;
    loadTrack();
  } catch (e) {
    $('savePlanMsg').textContent = '儲存失敗：' + e.message;
  }
});

$('goTM').addEventListener('click', async () => {
  const c = S.cur;
  if (!c?.plan) { $('savePlanMsg').textContent = '先設定出有效的計畫'; return; }
  const { check, setups, ...spec } = c.spec; // 體檢與型態到那一頁用同一份 K 線重算
  await chrome.storage.local.set({ tmSpec: { id: c.id, spec, at: Date.now() } });
  location.href = `dashboard.html#${encodeURIComponent(c.id)}/bt`;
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
    res = await evaluateAll({
      getData: (id) => loadStock(id, { lite: !S.watch.includes(id), want: S.detail?.date }),
      patch: (id, d) => patchData(d, S.detail, id), analyzeFn: analyze, anns, names, today: tw(),
    });
  } catch (e) {
    $('trackNote').textContent = '追蹤資料讀取失敗：' + e.message;
    return;
  }
  const log = await getPlanLog();
  renderTrack(res, log);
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
    else if (st === 'waiting') note = `明天${p.entryMode === 'open' ? '開盤買進' : `碰到 ${fmtP(p.entry)} 才進場`}`;
    else if (st === 'open') note = `收 ${fmtP(cur.last)}，離停損 ${cur.toStop.toFixed(1)}%、離目標 ${cur.toTarget.toFixed(1)}%，還剩 ${cur.left} 天`;
    else if (st === 'no_entry') note = '隔天沒碰到觸發價';
    else note = `${cur.closedOn ? md(cur.closedOn) + ' ' : ''}以 ${fmtP(cur.exit)} 出場，持有 ${cur.days} 天`;
    return `<tr${closed ? ' class="done"' : ''}><td class="l"><a class="stock-link" href="#${esc(p.id)}">${esc(nm(p.id, p.name))}</a> <span class="muted small">${esc(p.id)}</span></td>
      <td>${md(p.date)}</td><td>${fmtP(p.entry)}</td><td class="down">${fmtP(p.stop)}</td><td class="up">${fmtP(p.target)}</td>
      <td class="l"><span class="st ${STATE_CLS[st]}">${PLAN_STATE[st]}</span></td>
      <td class="${tone(cur?.R)}">${cur?.R == null ? '–' : (cur.R >= 0 ? '+' : '') + cur.R.toFixed(2)}</td>
      <td class="l small">${esc(note)}</td>
      <td>${closed ? '' : `<button type="button" class="del" data-pid="${esc(p.pid)}" aria-label="停止追蹤 ${esc(nm(p.id))}">×</button>`}</td></tr>`;
  }).join('') : '<tr><td colspan="9" class="l empty">還沒有追蹤中的計畫。在上方擬好計畫後按「加入追蹤」。</td></tr>';
  const st = planStats(log);
  $('planStats').innerHTML = st.n
    ? `已結束 ${st.n} 個計畫：到目標 ${st.counts.target}、停損 ${st.counts.stop}、到期 ${st.counts.expired}、沒觸發 ${st.counts.no_entry}。`
      + (st.entered ? `有進場的平均 <b class="${tone(st.avgR)}">${(st.avgR >= 0 ? '+' : '') + st.avgR.toFixed(2)}R</b>。` : '')
      + (st.hitRate != null ? `碰到停損或目標的計畫中，先到目標 ${(st.hitRate * 100).toFixed(0)}%` : '')
      + (st.predicted != null ? `；下單前時光機預估 ${(st.predicted * 100).toFixed(0)}%（${st.predictedN} 筆有預估）。${st.n < 20 ? '樣本還少，至少累積 20 筆再比較。' : ''}` : '。')
    : '計畫結束後會累積成績，和時光機的預估對答案。';
  const hs = res.holdings;
  $('holdBody').innerHTML = hs.length ? hs.map((r) => {
    const h = r.h;
    const al = (r.alerts || []).map((a) => `<span class="tag ${a.pri <= 1 ? 'danger' : a.pri === 2 ? 'warn' : ''}">${esc(a.text.replace(nm(h.id) + ' ', ''))}</span>`).join('');
    return `<tr><td class="l"><a class="stock-link" href="#${esc(h.id)}">${esc(nm(h.id, h.name))}</a> <span class="muted small">${esc(h.id)}</span></td>
      <td>${fmtInt(h.shares)}</td><td>${fmtP(h.cost)}</td><td>${h.stop ? fmtP(h.stop) : '<span class="muted">未設</span>'}</td>
      <td>${r.close == null ? '–' : fmtP(r.close)}</td>
      <td class="${tone(r.pnl)}">${r.pnl == null ? '–' : (r.pnl >= 0 ? '+' : '') + fmtInt(r.pnl)}</td>
      <td class="${tone(r.pnlPct)}">${r.pnlPct == null ? '–' : sPct(r.pnlPct)}</td>
      <td class="l">${r.err ? '<span class="muted small">資料讀取失敗</span>' : al || '<span class="muted small">沒有需要處理的事</span>'}</td>
      <td><button type="button" class="del" data-hid="${esc(h.hid)}" aria-label="移除持股 ${esc(nm(h.id))}">×</button></td></tr>`;
  }).join('') : '<tr><td colspan="9" class="l empty">還沒有持股。填入後，每天收盤會檢查停損、月線、外資連賣、新公告與營收轉弱。</td></tr>';
  const open = res.plans.filter((x) => x.cur?.state === 'open').length;
  const active = res.plans.filter((x) => !CLOSED.has(x.cur?.state)).length;
  $('trackNote').textContent = `${active} 個計畫追蹤中（${open} 個持有中）、${hs.length} 檔持股・${S.market?.dates?.at(-1) ? '資料日期 ' + S.market.dates.at(-1) : ''}`;
}

$('secTrack').addEventListener('click', async (e) => {
  const a = e.target.closest('a.stock-link');
  if (a) { e.preventDefault(); location.hash = a.getAttribute('href').slice(1); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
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
    if (!force) { S.market = await readMarket(); runScan(); loadTrack(); loadRisk(); }
    S.market = await ensureMarket({ onProgress: (t) => setStatus(t) });
    runScan();
    setStatus(S.market.incomplete ? `全市場行情已有 ${S.market.dates.length} 天，部分日期下載失敗，下次打開會自動補齊` : '');
    S.detail = await readDetail().catch(() => null);
    loadTrack();
    loadRisk();
  } catch (e) {
    setStatus('全市場行情：' + e.message, true);
    loadTrack();
    loadRisk();
  } finally {
    $('scan').disabled = false;
    if (!S.scan) renderScan();
  }
}
$('scan').addEventListener('click', () => loadMarketData(true));

async function init() {
  const settings = await getSettings();
  document.documentElement.dataset.convention = settings.convention;
  await loadPS();
  S.watch = await getWatchlist();
  renderScan();
  getModels().then((m) => { S.models = m; if (S.market) runScan(); }).catch(() => {});
  try {
    S.info = await getStockInfo();
    $('stockList').innerHTML = Object.entries(S.info).filter(([id]) => /^[1-9]\d{3}$/.test(id)).map(([id, v]) => `<option value="${esc(id)} ${esc(v.name)}">`).join('');
  } catch (e) { setStatus('股票名稱清單載入失敗：' + e.message, true); }
  S.detail = await readDetail().catch(() => null);
  try { await initHolidays(); } catch (e) { /* 沒有休市資料也能下載，只是會多試幾天 */ }
  const fromHash = decodeURIComponent(location.hash.slice(1));
  if (isStockId(fromHash)) openStock(fromHash);
  await loadMarketData(false);
}
init();

installStockSuggest();
