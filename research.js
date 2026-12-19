import { initScale } from './lib/ui.js';
import { $, esc, fmtP, sPct, tone, md } from './lib/format.js';
import { getStockInfo, loadStock } from './lib/api.js';
import { getSettings, localKeys } from './lib/storage.js';
import { getHoldings, savePlan } from './lib/tracking.js';
import { analyze } from './lib/indicators.js';
import { loadChains, peerGroups } from './lib/chain.js';
import { loadBuiltin, fineAll } from './lib/classify.js';
import { yahooSymbol } from './lib/yahoo.js';
import { yahooIntradayHistory } from './lib/intraday.js';
import { analyzeShortTerm, analyzeSwing, backtestShortTerm, equalWeightReturnIndex } from './lib/trading-modes.js';
import { getModels, stockForecast, factorTrusted } from './lib/predict.js';
import { loadPredLog, evalPreds, forwardFromMarket } from './lib/predlog.js';
import { readMarket } from './lib/market.js';
import { marketDataQuality } from './lib/market-health.js';
import { initHolidays, closedName } from './lib/holidays.js';
import { lastReadyTime } from './lib/time.js';
import { portfolioRisk } from './lib/portfolio-risk.js';
import { auditDataSources, auditModels, compareModelDrift } from './lib/monitoring.js';
import { buildTradeProposal, toPlan } from './lib/trade-pipeline.js';
import { DEFAULT_COSTS } from './lib/twrules.js';
import { installStockSuggest } from './lib/stock-suggest.js';

initScale();
const state = { info: {}, mode: 'swing', chains: { list: [] }, fine: {}, market: undefined, ps: {}, seq: 0 };
const nameOf = (id) => state.info[id]?.name || id;
const setStatus = (t, err) => { $('status').textContent = t || ''; $('status').classList.toggle('err', !!err); };
const p1 = (v, d = 1) => (v == null ? '–' : `${v.toFixed(d)}%`);            // 大小，不帶正負號
const money = (v) => (v == null ? '–' : `${Math.round(Math.abs(v)).toLocaleString('en-US')} 元`);
const signed = (v, d = 1) => (v == null ? '–' : `<span class="${tone(v)}">${sPct(v, d)}</span>`);
const item = (k, v, s = '') => `<div class="r-item"><span class="muted small">${k}</span><b class="num">${v}</b><span class="muted small num">${s}</span></div>`;
const isStock = (id) => /^[1-9]\d{3}$/.test(id);
async function market() { if (state.market === undefined) state.market = await readMarket().catch(() => null); return state.market; }

$('rTabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-r-tab]');
  if (!b) return;
  for (const x of $('rTabs').children) x.setAttribute('aria-selected', String(x === b));
  for (const p of document.querySelectorAll('[data-r-panel]')) p.hidden = p.dataset.rPanel !== b.dataset.rTab;
  if (b.dataset.rTab === 'portfolio') loadPortfolio();
  if (b.dataset.rTab === 'monitor') loadMonitor();
});

// ---------------------------------------------------------------- 短線與波段
const NOTE = { swing: '還原除權息的日 K，和同環節公司、全市場平均比較', short: 'Yahoo 5 分鐘線，約延遲 20 分鐘，不適合拿來當下單依據' };
function setMode(m) {
  state.mode = m;
  document.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === m)));
  $('modeNote').textContent = NOTE[m];
}
document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => { setMode(b.dataset.mode); if ($('modeStock').value.trim()) runMode(); }));
$('modeForm').addEventListener('submit', (e) => { e.preventDefault(); runMode(); });

async function runMode() {
  const id = $('modeStock').value.trim().slice(0, 4);
  if (!isStock(id)) { $('modeResult').innerHTML = '<p class="empty">請輸入四碼股票代號。</p>'; return; }
  const seq = ++state.seq, mode = state.mode;
  $('modeResult').innerHTML = `<p class="muted">正在分析${esc(nameOf(id))}</p>`;
  try {
    const raw = await loadStock(id, { lite: true });
    const a = analyze(raw);
    if (a.empty) throw new Error('沒有足夠的日 K');
    const html = mode === 'short' ? await shortView(id, raw) : await swingView(id, raw, a);
    if (seq === state.seq) { $('modeResult').innerHTML = html; }
  } catch (e) { if (seq === state.seq) $('modeResult').innerHTML = `<p class="empty">${esc(e.message)}</p>`; }
}

async function shortView(id, raw) {
  state.plan = null;
  const s = await yahooIntradayHistory(yahooSymbol('tw', id, state.info[id]?.type || raw.type));
  if (!s.current) return '<p class="empty">Yahoo 沒有這檔的盤中資料。</p>';
  const prev = s.prevClose;
  const r = analyzeShortTerm(s.current.bars, { prevClose: prev, priorSessions: s.history.map((x) => x.bars) });
  const b = backtestShortTerm(s.history);
  const head = r.status !== 'ok' ? `<p class="muted">${md(s.current.date)} 開盤不到 30 分鐘，還不能分析。</p>` : `
    <h3 class="r-sub">${esc(nameOf(id))}　${esc(r.label)} <span class="muted small">${md(s.current.date)} ${esc(r.last.slot)}</span></h3>
    <div class="r-grid">
      ${item('最新價', fmtP(r.last.close), prev ? `比前一日收盤 ${sPct((r.last.close / prev - 1) * 100, 1)}` : '')}
      ${item('當日均價（VWAP）', fmtP(r.vwap), r.vwapSide === 'above' ? '現價在均價之上' : '現價在均價之下')}
      ${item('開盤 30 分鐘區間', `${fmtP(r.openingRange.low)} 到 ${fmtP(r.openingRange.high)}`, r.falseBreakout ? '突破後又跌回，可能是假突破' : r.breakout ? '目前在區間之上' : '還沒突破上緣')}
      ${item('近 15／30／60 分鐘', ['15m', '30m', '60m'].map((k) => signed(r.momentumHorizons[k])).join('／'))}
      ${item('同時段量比', r.rvol.value == null ? '–' : `${r.rvol.value.toFixed(2)} 倍`, r.rvol.value == null ? '完整的歷史交易日不到 5 天' : `和前 ${r.rvol.n} 個完整交易日同一時間比`)}
    </div>`;
  const few = b.trades < 30;
  return `${head}
    <h3 class="r-sub">這個做法過去有沒有用</h3>
    <p class="muted small">規則：突破開盤 30 分鐘高點，下一根開盤買，跌破區間低點停損、賺到兩倍風險停利，最多抱 30 分鐘，扣手續費、證交稅與滑價。</p>
    <div class="r-grid">
      ${item('交易次數', b.trades, `${b.sessions} 個完整交易日`)}
      ${item('賺錢比例', b.winRate == null ? '–' : `${Math.round(b.winRate * 100)}%`)}
      ${item('平均每筆', signed(b.average, 2), '已扣成本')}
      ${item('較舊／較新', `${signed(b.split.older.average, 2)}／${signed(b.split.newer.average, 2)}`, `${b.split.older.trades}／${b.split.newer.trades} 次`)}
      ${item('最慘一筆', signed(b.maxLoss, 2))}
    </div>
    <p class="${!few && b.average > 0 && b.split.older.average > 0 && b.split.newer.average > 0 ? '' : 'r-warn'}">${b.trades === 0 ? '這段期間沒有出現訊號。' : b.average <= 0 ? '扣掉成本後平均是賠錢的，這個做法在這檔上沒有優勢。' : few ? '平均有賺，但不到 30 次，還不能當真。' : b.split.older.average > 0 && b.split.newer.average > 0 ? '前後兩段平均都有賺，但只有約 60 天資料，仍要保守看。' : '前後兩段結果不一致，優勢不穩定。'}</p>
    <p class="muted small">證交稅以 0.3% 計算，當沖實際稅率可能較低。免費來源只提供約 60 天 5 分鐘線${s.dropped ? `，其中 ${s.dropped} 天資料不完整已排除` : ''}。短線沒有經過驗證的預測模型，所以不提供進場方案。</p>`;
}

async function swingView(id, raw, a) {
  const m = await market();
  const groups = peerGroups(state.chains, id, () => true, state.fine);
  const g = groups[0] || null;
  const s = analyzeSwing(a.daily, { marketBars: equalWeightReturnIndex(m), sectorBars: g ? equalWeightReturnIndex(m, g.ids) : [] });
  if (s.status !== 'ok') return `<p class="empty">${esc(s.reasons.join('；'))}</p>`;
  let pred = null, why = '還沒有全市場行情';
  if (m?.dates?.length) {
    const evals = evalPreds(await loadPredLog(), forwardFromMarket(m));
    const fc = stockForecast(id, a, raw, (await getModels().catch(() => ({}))) || {}, { evaluations: evals, market: m, groupIds: g?.ids || [] });
    const en = fc?.ensemble;
    if (en?.pUp != null) pred = { pUp: en.pUp, calibrated: true, source: en.sources.map((x) => (x.name === 'kronos' ? 'Kronos' : '相似走勢')).join('、'), sampleN: en.sampleDays };
    else why = (en?.excluded || []).map((x) => `${x.name === 'kronos' ? 'Kronos' : '相似走勢'}：${x.reason}`).join('；') || '沒有可用模型';
  }
  const costs = { ...DEFAULT_COSTS, discount: Number(state.ps.discount) || DEFAULT_COSTS.discount, minFee: Number(state.ps.minFee ?? DEFAULT_COSTS.minFee) || 0 };
  const acc = { capital: Number(state.ps.capital) || 500000, riskBudget: Number(state.ps.maxLoss) || 5000, lotMode: state.ps.lotMode || 'lot' };
  const p = buildTradeProposal({ id, name: nameOf(id), mode: 'swing', analysis: s, prediction: pred, account: acc, costs });
  state.plan = toPlan(p);
  const tag = p.decision === 'eligible' ? '<span class="r-tag ok">符合研究條件</span>' : `<span class="r-tag warn">${p.decision === 'avoid' ? '暫不考慮' : '先觀察'}</span>`;
  return `<h3 class="r-sub">${esc(nameOf(id))}　${esc(s.label)} <span class="muted small">${md(s.last.time)} 收盤</span></h3>
    <div class="r-grid">
      ${item('收盤', fmtP(s.last.close), `5 日 ${sPct(s.r5, 1)}`)}
      ${item('近 20 日', signed(s.r20), s.marketRet20 == null ? '' : `全市場平均 ${sPct(s.marketRet20, 1)}`)}
      ${item('同環節公司 20 日', s.sectorRet20 == null ? '–' : signed(s.sectorRet20), g ? `${esc(g.short)} ${g.ids.length} 家平均` : '找不到合適的環節')}
      ${item('20／60 日均價', `${fmtP(s.ma20)}／${fmtP(s.ma60)}`, s.ma20 > s.ma60 ? '中期趨勢向上' : '中期趨勢向下')}
      ${item('每天平均震幅', p1(s.atrPct), `ATR ${fmtP(s.atr)}`)}
    </div>
    <h3 class="r-sub">參考方案 ${tag}</h3>
    <div class="r-grid">
      ${item('進場（以收盤估）', fmtP(p.entry))}
      ${item('停損', fmtP(p.stop), `1.5 倍 ATR，${p1(p.riskPct)}`)}
      ${item('目標', fmtP(p.target), '風險的 2 倍')}
      ${item('可買股數', p.shares ? `${p.shares.toLocaleString('en-US')} 股` : '0', p.shares ? `約 ${money(p.positionValue)}` : esc(p.rationale.at(-1)))}
      ${item('碰到停損約賠', money(p.riskAtStop), `上限 ${money(acc.riskBudget)}`)}
    </div>
    <p>${pred ? `通過驗證的模型（${esc(pred.source)}）估 5 天後上漲機率 ${(pred.pUp * 100).toFixed(0)}%。` : `目前沒有通過驗證的預測，所以最多只會列「先觀察」。<span class="muted small">${esc(why)}</span>`}</p>
    <div class="r-form"><button type="button" class="btn" data-add-plan ${state.plan ? '' : 'disabled'}>加入隔日計畫追蹤</button><a href="plan.html#${id}">到隔日計畫調整價位</a><span id="planMsg" class="muted small" role="status"></span></div>
    <p class="muted small">資金、單筆上限、整張或零股沿用隔日計畫頁的設定。加入後以隔天開盤價進場、最多抱 20 天，每天收盤自動判斷。全市場與同環節平均是每檔等權，不是加權指數。想看突破策略有沒有用，到<a href="radar.html#secLab">市場頁的策略研究室</a>。</p>`;
}
$('modeResult').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-add-plan]');
  if (!b || !state.plan) return;
  b.disabled = true;
  try { await savePlan(state.plan); $('planMsg').textContent = '已加入，明天收盤後會自動更新狀態'; } catch (err) { b.disabled = false; $('planMsg').textContent = '儲存失敗：' + err.message; }
});

// ---------------------------------------------------------------- 持股風險
async function loadPortfolio() {
  const el = $('pfBody');
  el.innerHTML = '<p class="muted">讀取持股與行情</p>';
  try {
    const holdings = await getHoldings();
    if (!holdings.length) { el.innerHTML = '<p class="empty">還沒有填持股。到<a href="plan.html#secTrack">隔日計畫頁</a>下方的持股加入後，這裡就會計算。</p>'; return; }
    const pos = [], miss = [];
    for (const h of holdings) {
      try {
        const a = analyze(await loadStock(h.id, { lite: true }));
        if (a.empty || !(h.shares > 0)) throw new Error('沒有行情');
        const ind = state.info[h.id]?.industries?.[0] || '', fine = state.fine[h.id] || '';
        // 官方產業別是「其他」的公司，用插件的細分類當產業
        const sector = ind && !/^其他/.test(ind) ? ind : fine || '未分類';
        pos.push({ id: h.id, name: nameOf(h.id), marketValue: a.last.close * h.shares, sector, sub: fine || sector, bars: a.daily });
      } catch (e) { miss.push(nameOf(h.id)); }
    }
    const r = portfolioRisk(pos, { marketBars: equalWeightReturnIndex(await market()) });
    if (r.status !== 'ok') { el.innerHTML = `<p class="empty">${esc(r.message)}</p>`; return; }
    const val = (pct) => (pct == null ? '–' : `約 ${money((r.totalValue * pct) / 100)}`);
    const st = r.stress;
    el.innerHTML = `${miss.length ? `<p class="r-warn">${esc(miss.join('、'))} 讀不到行情，沒有算進去。</p>` : ''}
      ${r.warnings.length ? `<div class="r-warn">${r.warnings.map((w) => `<p>${esc(w)}。</p>`).join('')}</div>` : ''}
      <div class="r-grid">
        ${item('持股市值', money(r.totalValue), `${r.count} 檔，分散程度相當於 ${r.effective.toFixed(1)} 檔`)}
        ${item('平常較差的一天', r.var95 == null ? '–' : `跌 ${p1(r.var95)}`, `${val(r.var95)}，每 20 天大約碰到一次`)}
        ${item('更差那幾天平均', r.es95 == null ? '–' : `跌 ${p1(r.es95)}`, val(r.es95))}
        ${item('這段期間最差一天', r.worst == null ? '–' : `跌 ${p1(Math.abs(r.worst.pct))}`, r.worst ? r.worst.date.replaceAll('-', '/') : '')}
        ${item('從高點最多跌過', r.maxDrawdown == null ? '–' : p1(r.maxDrawdown), val(r.maxDrawdown))}
        ${item('年化波動', p1(r.volatility))}
      </div>
      <h3 class="r-sub">如果市場下跌</h3>
      <div class="r-grid">
        ${item(`全市場平均跌 ${Math.abs(st.marketShock)}%`, `跌 ${p1(Math.abs(st.marketPct))}`, val(Math.abs(st.marketPct)))}
        ${st.sector ? item(`${esc(st.sector)}再多跌 ${Math.abs(st.sectorShock)}%`, `多跌 ${p1(Math.abs(st.sectorPct))}`, val(Math.abs(st.sectorPct))) : ''}
        ${st.sector ? item('兩件事一起發生', `跌 ${p1(Math.abs(st.totalPct))}`, val(Math.abs(st.totalPct))) : ''}
      </div>
      <div class="r-two">
        <div><h3 class="r-sub">產業集中度</h3>${r.sectors.map((s) => `<div class="r-bar"><span>${esc(s.name)}</span><span class="r-track"><i style="width:${Math.min(100, s.weight).toFixed(1)}%"></i></span><b class="num">${s.weight.toFixed(0)}%</b></div>${s.parts.length > 1 || s.parts[0].name !== s.name ? `<p class="muted small">${s.parts.map((x) => `${esc(x.name)} ${x.weight.toFixed(0)}%`).join('、')}</p>` : ''}`).join('')}</div>
        <div><h3 class="r-sub">哪些持股常一起漲跌</h3>${r.correlation.length ? `<div class="table-box"><table class="tbl r-tbl"><tbody>${r.correlation.slice(0, 10).map((x) => `<tr><td class="l">${esc(nameOf(x.a))}、${esc(nameOf(x.b))}</td><td class="num">${x.value == null ? '資料不足' : x.value.toFixed(2)}</td><td class="l muted small">${x.value == null ? '' : x.value >= 0.6 ? '幾乎同進退，分散效果小' : x.value >= 0.3 ? '有些連動' : '連動低'}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted small">只有一檔持股，不用比較。</p>'}</div>
      </div>
      <h3 class="r-sub">每檔的風險</h3>
      <div class="table-box"><table class="tbl num"><thead><tr><th class="l">股票</th><th>市值</th><th>占比</th><th>年化波動</th><th>市場跌 1% 時約跌</th><th>市場跌 ${Math.abs(st.marketShock)}% 時</th></tr></thead><tbody>${r.rows.map((x, i) => `<tr><td class="l">${esc(x.name)} <span class="muted small">${x.id}</span></td><td>${money(x.marketValue)}</td><td>${p1(x.weight, 0)}</td><td>${p1(x.volatility, 0)}</td><td>${x.beta == null ? '資料不足，以 1% 計' : `${x.beta.toFixed(2)}%`}</td><td>${st.rows[i].amount <= 0 ? '少' : '多'} ${money(st.rows[i].amount)}</td></tr>`).join('')}</tbody></table></div>
      <p class="muted small">用 ${r.from.replaceAll('-', '/')} 到 ${r.to.replaceAll('-', '/')} 共 ${r.observations} 個交易日，假設一直維持現在的比重。「市場」是全市場每檔等權平均，不是加權指數。過去沒發生過的大跌不會出現在這些數字裡，這不是最大損失的保證。</p>`;
  } catch (e) { el.innerHTML = `<p class="empty">計算失敗：${esc(e.message)}</p>`; }
}
$('pfRefresh').addEventListener('click', loadPortfolio);

// ---------------------------------------------------------------- 資料與模型監控
const MODEL = { base: '基準價格區間', analog: '相似走勢', kronos: 'Kronos', ensemble: '綜合預測', factor: '多因子排名' };
async function loadMonitor() {
  const el = $('monBody');
  el.innerHTML = '<p class="muted">檢查中</p>';
  try {
    const DAY = 86400e3, src = [];
    const keys = await localKeys();
    const { stockinfo, finAt } = await chrome.storage.local.get(['stockinfo', 'finAt']);
    src.push({ key: 'info', label: '上市櫃公司清單', source: '證交所、櫃買中心', updatedAt: stockinfo?.fetchedAt, count: Object.keys(stockinfo?.map || {}).length, expectedCount: 1800, staleAfterMs: 14 * DAY });
    const m = await market();
    const expected = new Date(lastReadyTime()).toISOString().slice(0, 10);
    const q = marketDataQuality(m || {}, { isClosed: (d) => !!closedName(d), expected });
    src.push({ key: 'market', label: '全市場每日行情', source: '證交所、櫃買中心', updatedAt: q.date ? `${q.date}T06:30:00Z` : null, count: m?.dates?.length || 0, staleAfterMs: 30 * DAY, errors: q.issues });
    const arc = keys.filter((k) => k.startsWith('arc:')).sort();
    src.push({ key: 'arc', label: '法人與籌碼存檔', source: '證交所、櫃買中心', updatedAt: arc.length ? `${arc.at(-1).slice(4)}T08:00:00Z` : null, count: arc.length, staleAfterMs: 12 * DAY });
    const fq = keys.filter((k) => k.startsWith('fq:')).sort();
    src.push({ key: 'fq', label: '季財報', source: '公開資訊觀測站', updatedAt: finAt, count: fq.length, staleAfterMs: 14 * DAY });
    src.push({ key: 'chains', label: '產業鏈分類', source: '櫃買中心', updatedAt: state.chains.generated ? `${state.chains.generated}T00:00:00Z` : null, count: state.chains.list.length, staleAfterMs: 120 * DAY });
    const models = (await getModels().catch(() => ({}))) || {};
    for (const [k, label] of [['kronos', 'Kronos 模型結果'], ['factor', '多因子模型結果']]) src.push({ key: k, label, source: 'GitHub 每晚計算', updatedAt: models[k]?.date ? `${models[k].date}T14:00:00Z` : null, count: null, staleAfterMs: 12 * DAY });
    const data = auditDataSources(src);
    const log = await loadPredLog();
    const fwd = m?.dates?.length ? forwardFromMarket(m) : null;
    const now = fwd && log.length ? evalPreds(log, fwd, { recentDays: 60 }) : {};
    const all = fwd && log.length ? evalPreds(log, fwd, { recentDays: 180 }) : {};
    const before = fwd && log.length > 60 ? evalPreds(log.slice(0, -60), fwd, { recentDays: 120 }) : {};
    const audit = auditModels(Object.fromEntries(Object.entries(all).filter(([k]) => k !== 'base')));
    const drift = compareModelDrift(before, now);
    const f = models.factor;
    const bad = data.rows.filter((r) => r.status !== 'ok');
    el.innerHTML = `${bad.length ? `<div class="r-warn">${bad.map((r) => `<p>${esc(r.label)}：${esc(r.issues.join('；'))}。</p>`).join('')}</div>` : '<p>資料都有跟上，沒有發現缺漏。</p>'}
      <h3 class="r-sub">資料</h3>
      <div class="table-box"><table class="tbl r-tbl"><thead><tr><th class="l">項目</th><th class="l">來源</th><th>份數</th><th>更新到</th><th class="l">狀態</th></tr></thead><tbody>${data.rows.map((r) => `<tr><td class="l">${esc(r.label)}</td><td class="l">${esc(r.source)}</td><td class="num">${r.count == null ? '–' : r.count.toLocaleString('en-US')}</td><td class="num">${r.updatedAt ? r.updatedAt.slice(0, 10).replaceAll('-', '/') : '–'}</td><td class="l"><span class="r-tag ${r.status === 'ok' ? 'ok' : 'warn'}">${r.status === 'ok' ? '正常' : '要注意'}</span></td></tr>`).join('')}</tbody></table></div>
      <h3 class="r-sub">預測模型在你的股票上準不準</h3>
      ${audit.rows.length ? `<div class="table-box"><table class="tbl r-tbl"><thead><tr><th class="l">模型</th><th>已對答案</th><th class="l">能不能用</th><th class="l">最近 60 天和之前比</th></tr></thead><tbody>${audit.rows.map((r) => { const d = drift.rows.find((x) => x.name === r.name); return `<tr><td class="l">${MODEL[r.name] || esc(r.name)}</td><td class="num">${r.n}</td><td class="l">${r.eligible ? '<span class="r-tag ok">通過</span>' : `<span class="r-tag warn">還不能用</span> <span class="muted small">${esc(r.issues.join('；'))}</span>`}</td><td class="l">${r.name === 'factor' ? '<span class="muted small">看下方的驗證成績</span>' : d?.drift ? `<span class="r-tag warn">變差</span> <span class="muted small">${esc(d.issues.join('；'))}</span>` : d?.enough ? '沒有明顯變差' : '<span class="muted small">樣本還不夠比較</span>'}</td></tr>`; }).join('')}</tbody></table></div>` : '<p class="muted small">還沒有到期的預測。每天收盤會記錄，5 個交易日後開始對答案。</p>'}
      ${f?.valid ? `<h3 class="r-sub">多因子模型的驗證成績</h3><p>${factorTrusted(f) ? '' : '<b>目前停用。</b>'}在沒看過的 ${f.valid.days} 天裡，預測排名和實際排名的相關性是 <b class="num">${f.valid.ic}</b>（0 代表沒有用），最看好的一成比最不看好的一成${f.valid.spread >= 0 ? '多賺' : '少賺'} <b class="num">${Math.abs(f.valid.spread)}%</b>。${factorTrusted(f) ? '' : '沒有通過門檻，所以不顯示分數；每晚會重新驗證，過關就自動恢復。'}</p>` : ''}
      <p class="muted small">詳細的成績在<a href="dashboard.html">收盤速覽</a>的「訊號準不準」分頁。</p>`;
  } catch (e) { el.innerHTML = `<p class="empty">檢查失敗：${esc(e.message)}</p>`; }
}
$('monRefresh').addEventListener('click', () => { state.market = undefined; loadMonitor(); });

// ---------------------------------------------------------------- 初始化
async function init() {
  setMode('swing');
  const { convention } = await getSettings();
  document.documentElement.dataset.convention = convention;
  initHolidays().catch(() => {});
  const [info, chains, ps] = await Promise.all([getStockInfo().catch(() => ({})), loadChains(), chrome.storage.sync.get(['planSettings', 'clsOverride']), loadBuiltin().catch(() => {})]);
  state.info = info; state.chains = chains; state.ps = ps.planSettings || {}; state.fine = fineAll(ps.clsOverride || {});
  $('stockList').innerHTML = Object.keys(info).filter(isStock).map((id) => `<option value="${id} ${esc(info[id].name)}"></option>`).join('');
  const tab = location.hash.match(/^#(modes|portfolio|monitor)$/)?.[1];
  const id = location.hash.slice(1);
  if (tab) $('rTabs').querySelector(`[data-r-tab="${tab}"]`).click();
  else if (isStock(id)) { $('modeStock').value = id; runMode(); }
}
init().catch((e) => setStatus(e.message, true));

installStockSuggest();
