// 隔日計畫頁：全市場型態掃描 → 選一檔擬隔日計畫 → 時光機重播。
// 行情沿用收盤速覽的資料層（全市場行情、Yahoo 兩年日 K、交易所最新一天補丁），不另外查詢。
import { initScale, uiScale } from './lib/ui.js';
initScale();
import { getWatchlist, getSettings } from './lib/storage.js';
import { getStockInfo, loadStock } from './lib/api.js';
import { analyze, sma } from './lib/indicators.js';
import { readMarket, ensureMarket, readDetail } from './lib/market.js';
import { patchData } from './lib/patch.js';
import { initHolidays } from './lib/holidays.js';
import { $, esc, fmtP, fmtInt, sPct, tone, palette, md } from './lib/format.js';
import { collectAnnouncements } from './lib/announce.js';
import { sizePosition, roundTrip, DEFAULT_COSTS } from './lib/twrules.js';
import { SETUPS, LABEL, scanMarket, findSetups, makePlan, defaultStop, ENTRY_MODES, MIN_BARS } from './lib/nextday.js';
import { simulate, history } from './lib/timemachine.js';
import { pulseOf, REGIME } from './lib/pulse.js';
import { volScale, gapRisk, baseForecast } from './lib/forecast.js';
import { getModels, factorTrusted } from './lib/predict.js';
import { THEMES } from './lib/sectors.js';
import { savePlan, removePlan, getHoldings, setHoldings, getPlanLog, evaluateAll, planStats, PLAN_STATE, CLOSED } from './lib/tracking.js';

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
  const fs = S.models?.factor?.status === 'ok' ? S.models.factor.scores || {} : {};
  for (const h of S.scan.hits) { h.rs = S.pulse?.rs?.[h.id]?.rs ?? null; h.fac = fs[h.id] ?? null; }
  renderPulse();
  if (S.cur) renderPlan();
  const c = S.scan.counts;
  $('scanNote').textContent = `${S.scan.date}・${c.liquid} 檔成交值達標，${c.hits} 檔出現型態`;
  renderScan();
}

function renderScan() {
  const hits = S.scan ? S.scan.hits : [];
  const seg = $('setupSeg');
  seg.innerHTML = SETUPS.map(([k, l, d]) => {
    const n = hits.filter((h) => h.setups.includes(k)).length;
    return n ? `<button type="button" class="tag" data-k="${k}" title="${esc(d)}" aria-pressed="${S.filter === k}">${esc(l)} ${n}</button>` : '';
  }).join('');
  const rows = (S.filter ? hits.filter((h) => h.setups.includes(S.filter)) : hits).slice();
  if (S.sort === 'rs') rows.sort((a, b) => (b.rs ?? -1) - (a.rs ?? -1) || b.value - a.value);
  if (S.sort === 'factor') rows.sort((a, b) => (b.fac ?? -1) - (a.fac ?? -1) || b.value - a.value);
  if (!rows.length) {
    $('scanBody').innerHTML = `<tr><td colspan="7" class="l empty">${S.scan ? '沒有符合條件的股票' : '還沒有全市場行情'}</td></tr>`;
    return;
  }
  $('scanBody').innerHTML = rows.map((h) => `
    <tr data-id="${esc(h.id)}" class="${S.cur && S.cur.id === h.id ? 'on' : ''}">
      <td class="l"><span class="sn">${esc(h.name)}</span> <span class="muted small">${esc(h.id)} ${esc(h.market)}</span></td>
      <td>${fmtP(h.price)}</td>
      <td class="l">${h.watch ? '<span class="tag self">自選</span>' : ''}${h.setups.map((s) => `<span class="tag">${esc(LABEL[s])}</span>`).join('')}${h.atLimitUp ? '<span class="tag warn">收漲停</span>' : ''}</td>
      <td class="${h.rs >= 80 ? 'up' : h.rs != null && h.rs <= 20 ? 'down' : ''}">${h.rs ?? '–'}</td>
      <td class="${!factorTrusted(S.models?.factor) ? 'muted' : h.fac >= 80 ? 'up' : h.fac != null && h.fac <= 20 ? 'down' : ''}">${h.fac ?? '–'}</td>
      <td>${h.rsi == null ? '–' : h.rsi.toFixed(1)}</td>
      <td>${(h.value / 1e8).toFixed(1)}</td>
    </tr>`).join('');
}

$('sortSeg').addEventListener('click', (e) => {
  const b = e.target.closest('[data-v]');
  if (!b) return;
  S.sort = b.dataset.v;
  $('sortSeg').querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  renderScan();
});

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

$('setupSeg').addEventListener('click', (e) => {
  const b = e.target.closest('[data-k]');
  if (!b) return;
  S.filter = S.filter === b.dataset.k ? null : b.dataset.k;
  renderScan();
});
$('scanBody').addEventListener('click', (e) => {
  const tr = e.target.closest('tr[data-id]');
  if (tr) location.hash = tr.dataset.id;
});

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
    S.cur = { id, name, a, bars, tags, plan: null, tm: null };
    $('planEmpty').hidden = true;
    $('planBox').hidden = false;
    $('secTM').hidden = false;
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
    const ds = defaultStop(tags);
    f.stop.value = ds.split(':')[0];
    f.stopVal.value = ds.startsWith('atr') ? '1.5' : '';
    for (const tr of document.querySelectorAll('#scanBody tr[data-id]')) tr.classList.toggle('on', tr.dataset.id === id);
    $('tmOut').innerHTML = '';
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
  return { entry, stop, targetR: Number(f.targetR.value), holdDays: Number(f.holdDays.value), setups: S.cur.tags };
}

function renderPlan() {
  if (!S.cur) return;
  const spec = planSpec();
  const p = makePlan(S.cur.bars, spec);
  S.cur.spec = spec;
  S.cur.plan = p.ok ? p : null;
  S.cur.tm = null;
  $('tmOut').innerHTML = '';
  drawChart(S.cur.plan);
  if (!p.ok) { $('planOut').innerHTML = p.errors.map((e) => `<p class="pnote err">${esc(e)}</p>`).join(''); return; }
  const c = costs();
  const f = regimeFactor();
  const maxLoss = Math.round(S.ps.maxLoss * f);
  const size = sizePosition({ entry: p.entry, stop: p.stop, maxLoss, capital: S.ps.capital, lotMode: S.ps.lotMode, costs: c });
  S.cur.size = size;
  const win = size.shares ? roundTrip(p.entry, p.target, size.shares, c).net : null;
  const shares = size.shares ? (size.shares % 1000 === 0 ? `${size.shares / 1000} 張` : `${fmtInt(size.shares)} 股`) : '0';
  const card = (k, v, s, cls = '') => `<div class="pcard"><span class="k">${k}</span><span class="v num ${cls}">${v}</span><span class="s num">${s}</span></div>`;
  $('planOut').innerHTML = `
    <div class="pcards">
      ${card(p.entryMode === 'open' ? '進場（以收盤估）' : '進場觸發價', fmtP(p.entry), esc(ENTRY_MODES[p.entryMode]))}
      ${card('停損', fmtP(p.stop), `−${f2(p.riskPct)}%・每股 ${fmtP(p.risk)}`, 'down')}
      ${card(`目標（${p.targetR}R）`, fmtP(p.target), sPct(((p.target - p.entry) / p.entry) * 100), 'up')}
      ${card('最長持有', p.holdDays + ' 天', '到期以收盤出場')}
      ${card('明日漲停／跌停', `<span class="up">${fmtP(p.limits.up)}</span> / <span class="down">${fmtP(p.limits.down)}</span>`, '依今日收盤計算', 'sm')}
    </div>
    <div class="pcards">
      ${card('建議部位', shares, size.shares ? '約 NT$' + fmtInt(size.cost) : esc(size.reason || ''))}
      ${card('觸停損虧損（含成本）', size.shares ? 'NT$' + fmtInt(size.lossAtStop) : '–', '上限 NT$' + fmtInt(maxLoss) + (f < 1 ? `（大盤${S.pulse.regime.label}，原上限 × ${f}）` : ''), 'down')}
      ${card('達目標獲利（含成本）', win == null ? '–' : 'NT$' + fmtInt(win), `手續費 ${c.discount} 折、證交稅 0.3%`, 'up')}
    </div>
    ${[...p.warnings, ...riskWarnings(p)].map((w) => `<p class="pnote warn">${esc(w)}</p>`).join('')}`;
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

// ---------------------------------------------------------------- 時光機
$('runTM').addEventListener('click', () => {
  if (!S.cur || !S.cur.plan) { $('tmOut').innerHTML = '<p class="pnote err">先在上面設定出有效的計畫</p>'; return; }
  $('runTM').disabled = true;
  $('tmOut').innerHTML = '<p class="empty">重播中…</p>';
  setTimeout(() => {
    try { renderTM(); } catch (e) { $('tmOut').innerHTML = `<p class="pnote err">重播失敗：${esc(e.message)}</p>`; }
    finally { $('runTM').disabled = false; }
  }, 20);
});

const OUTCOME = { target: '<span class="up">目標</span>', stop: '<span class="down">停損</span>', neither: '到期', no_entry: '<span class="muted">沒觸發</span>' };

function renderTM() {
  const { plan: p, bars, tags, spec } = S.cur;
  const vs = volScale(bars);
  const r = simulate(bars, p, { costs: costs(), volScale: vs });
  if (!r.ok) { $('tmOut').innerHTML = `<p class="pnote err">${esc(r.error)}</p>`; return; }
  const h = history(bars, spec, tags.length ? tags : null);
  S.cur.tm = r;
  S.cur.tmFor = JSON.stringify(spec);
  const sh = r.share, hc = h.counts;
  const pc = (v) => (v * 100).toFixed(1) + '%';
  const card = (k, v, s, cls = '') => `<div class="pcard"><span class="k">${k}</span><span class="v num ${cls}">${v}</span><span class="s num">${s}</span></div>`;
  const histTitle = tags.length ? `過去出現「${tags.map((t) => LABEL[t]).join('、')}」的日子` : '今天沒有型態，改用過去每一個交易日';
  $('tmOut').innerHTML = `
    <div class="tm-bar" role="img" aria-label="重播結果比例">
      <span class="t" style="width:${sh.target * 100}%"></span><span class="s" style="width:${sh.stop * 100}%"></span>
      <span class="n" style="width:${sh.neither * 100}%"></span><span class="x" style="width:${sh.no_entry * 100}%"></span>
    </div>
    <div class="tm-legend num">
      <span class="up">先到目標 ${pc(sh.target)}</span><span class="down">先到停損 ${pc(sh.stop)}</span>
      <span>持有到期 ${pc(sh.neither)}</span><span class="muted">沒觸發進場 ${pc(sh.no_entry)}</span>
    </div>
    <p class="tm-verdict">${esc(r.verdict.line)}</p>
    ${r.verdict.notes.map((n) => `<p class="note">${esc(n)}</p>`).join('')}
    <div class="pcards">
      ${card('平均 R（有進場者）', f2(r.avgR), '扣成本後 ' + f2(r.avgRNet), tone(r.avgR))}
      ${card('平均持有', (r.avgDays ?? 0).toFixed(1) + ' 天', '共 ' + fmtInt(r.triggered) + ' 次進場')}
      ${card('抽樣基礎', r.poolDays + ' 天', fmtInt(r.replays) + ' 次重播・種子 ' + r.seed + (Math.abs(vs - 1) >= 0.05 ? `・依近期波動 ×${vs.toFixed(2)}` : ''))}
    </div>
    <canvas id="tmFan" class="tm-fan"></canvas>
    <p class="note">深色帶是 25% 到 75%、淺色帶是 5% 到 95% 的收盤價範圍，中線是中位數。</p>
    <h3>歷史回測：${esc(histTitle)}，套用同一套規則</h3>
    ${h.fired ? `<p class="num">出現 ${h.fired} 次：<span class="up">到目標 ${hc.target}</span>、<span class="down">到停損 ${hc.stop}</span>、持有到期 ${hc.neither}、沒觸發 ${hc.no_entry}${h.avgR != null ? `；平均 R <span class="${tone(h.avgR)}">${f2(h.avgR)}</span>` : ''}</p>
    <div class="tbl-wrap tm-hist-wrap"><table class="tbl num">
      <thead><tr><th class="l">訊號日</th><th class="l">結果</th><th>進場</th><th>出場</th><th>天數</th><th>R</th></tr></thead>
      <tbody>${h.rows.slice().reverse().map((x) => `<tr><td class="l">${esc(x.date)}</td><td class="l">${OUTCOME[x.outcome]}</td><td>${x.entry == null ? '–' : fmtP(x.entry)}</td><td>${x.exit == null ? '–' : fmtP(x.exit)}</td><td>${x.day ?? '–'}</td><td class="${tone(x.R)}">${x.R == null ? '–' : f2(x.R)}</td></tr>`).join('')}</tbody>
    </table></div>` : '<p class="empty">兩年內沒有出現過同樣的型態</p>'}
    <p class="note">K 線已還原除權息。同一根 K 棒同時碰到停損與目標一律算停損；隔天跳空穿過停損或目標以開盤價出場。法說、財報、重大消息可能造成過去兩年沒出現過的走勢。</p>`;
  drawFan($('tmFan'), r.bands, p);
}

// 扇形圖（canvas）
function drawFan(canvas, bands, plan) {
  const css = (k) => getComputedStyle(document.documentElement).getPropertyValue(k).trim();
  const dpr = (window.devicePixelRatio || 1) * uiScale();
  const W = canvas.clientWidth, H = canvas.clientHeight;
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.font = `12px ${getComputedStyle(document.body).fontFamily}`;
  const padR = 64, top = 10, bottom = H - 24;
  const all = bands.flat().concat([plan.stop, plan.target, plan.entry]);
  let lo = Math.min(...all), hi = Math.max(...all);
  const pad = (hi - lo) * 0.06; lo -= pad; hi += pad;
  const y = (v) => bottom - ((v - lo) / (hi - lo)) * (bottom - top);
  const n = bands.length - 1;
  const x = (k) => 12 + (k / n) * (W - padR - 24);
  ctx.strokeStyle = '#F3F1EC'; ctx.fillStyle = css('--muted'); ctx.lineWidth = 1; ctx.textBaseline = 'middle';
  for (let i = 0; i <= 4; i++) {
    const v = lo + ((hi - lo) * i) / 4, yy = Math.round(y(v)) + 0.5;
    ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(W - padR, yy); ctx.stroke();
    ctx.fillText(fmtP(v), W - padR + 6, yy);
  }
  const area = (i0, i1, alpha) => {
    ctx.beginPath();
    bands.forEach((b, k) => (k ? ctx.lineTo(x(k), y(b[i1])) : ctx.moveTo(x(k), y(b[i1]))));
    for (let k = n; k >= 0; k--) ctx.lineTo(x(k), y(bands[k][i0]));
    ctx.closePath(); ctx.globalAlpha = alpha; ctx.fillStyle = css('--ma2'); ctx.fill(); ctx.globalAlpha = 1;
  };
  area(0, 4, 0.12); area(1, 3, 0.24);
  ctx.strokeStyle = css('--ma2'); ctx.lineWidth = 2; ctx.beginPath();
  bands.forEach((b, k) => (k ? ctx.lineTo(x(k), y(b[2])) : ctx.moveTo(x(k), y(b[2]))));
  ctx.stroke();
  const hline = (v, color, label) => {
    ctx.save(); ctx.strokeStyle = color; ctx.setLineDash([5, 4]); ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(0, Math.round(y(v)) + 0.5); ctx.lineTo(W - padR, Math.round(y(v)) + 0.5); ctx.stroke();
    ctx.setLineDash([]); ctx.fillStyle = color; ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
    ctx.fillText(`${label} ${fmtP(v)}`, W - padR - 4, y(v) - 2); ctx.restore();
  };
  hline(plan.target, css('--up'), '目標'); hline(plan.entry, css('--ma2'), '進場'); hline(plan.stop, css('--down'), '停損');
  ctx.fillStyle = css('--muted'); ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  for (let k = 0; k <= n; k++) ctx.fillText(k ? `第 ${k} 天` : '今天', x(k), H - 6);
}
window.addEventListener('resize', () => { if (S.cur?.tm && S.cur.plan && $('tmFan')) drawFan($('tmFan'), S.cur.tm.bands, S.cur.plan); });


// ---------------------------------------------------------------- 計畫與持股追蹤
$('savePlan').addEventListener('click', async () => {
  const c = S.cur;
  if (!c || !c.plan) { $('savePlanMsg').textContent = '先設定出有效的計畫'; return; }
  const tm = c.tm && c.tmFor === JSON.stringify(c.spec) ? { target: c.tm.share.target, stop: c.tm.share.stop, neither: c.tm.share.neither, no_entry: c.tm.share.no_entry } : null;
  try {
    await savePlan({ ...c.plan, id: c.id, name: c.name, setups: c.tags, shares: c.size?.shares || 0, tm });
    $('savePlanMsg').textContent = `已加入追蹤${tm ? '（含時光機預估，之後可以對答案）' : '。先跑時光機再加入，之後可以拿實際結果對照預估'}`;
    loadTrack();
  } catch (e) {
    $('savePlanMsg').textContent = '儲存失敗：' + e.message;
  }
});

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
  if (hd) { await setHoldings((await getHoldings()).filter((x) => x.hid !== hd.dataset.hid)); loadTrack(); }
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
});

// ---------------------------------------------------------------- 啟動
async function loadMarketData(force = false) {
  $('scan').disabled = true;
  try {
    // 追蹤不必等全市場行情補齊：先用本機已有的資料算一次，補齊後再算
    if (!force) { S.market = await readMarket(); runScan(); loadTrack(); }
    S.market = await ensureMarket({ onProgress: (t) => setStatus(t) });
    runScan();
    setStatus(S.market.incomplete ? `全市場行情已有 ${S.market.dates.length} 天，部分日期下載失敗，下次打開會自動補齊` : '');
    S.detail = await readDetail().catch(() => null);
    loadTrack();
  } catch (e) {
    setStatus('全市場行情：' + e.message, true);
    loadTrack();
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
