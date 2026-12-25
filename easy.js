// 大字版：給不想看一堆數字的人。每檔幾句話，可以唸出來。用插件已經下載的資料，不多查什麼。
import { initScale } from './lib/ui.js';
initScale();
import { getWatchlist, getSettings } from './lib/storage.js';
import { getStockInfo, getCachedStock, loadStock } from './lib/api.js';
import { readMarket, ensureMarket, readDetail, ensureDetail } from './lib/market.js';
import { ensureRevenue, ensureFinancials } from './lib/exchange.js';
import { readPrefix } from './lib/backfill.js';
import { initHolidays } from './lib/holidays.js';
import { analyze } from './lib/indicators.js';
import { adjSeries } from './lib/sectors.js';
import { rsRanks } from './lib/pulse.js';
import { dayStats, decompose } from './lib/decompose.js';
import { loadBuiltin, fineAll } from './lib/classify.js';
import { fundSignals } from './lib/fund-signals.js';
import { singles } from './lib/chain.js';
import { isFinancial } from './lib/quality.js';
import { readWarn, warnOf } from './lib/warn.js';
import { loadCalendar } from './lib/calendar.js';
import { getHoldings } from './lib/tracking.js';
import { todayOdds } from './lib/lab-data.js';
import { watchUpdate } from './lib/update-ui.js';
import { easyLines, easySummary, speech, spoken } from './lib/easy.js';
import { $, esc, fmtP, tone } from './lib/format.js';

const tw = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
const S = { info: {}, watch: [], rows: [] };

// 月營收：全市場檔裡每個月都附去年同月，拼成一條
function revOf(rev, id) {
  const by = new Map();
  for (const [k, m] of Object.entries(rev)) { const v = m[id]; if (!v) continue; const y = Number(k.slice(4, 8)), mo = Number(k.slice(9)); if (v[2] > 0 && !by.has((y - 1) * 100 + mo)) by.set((y - 1) * 100 + mo, v[2]); if (v[0] >= 0) by.set(y * 100 + mo, v[0]); }
  return [...by].map(([k, revenue]) => ({ y: Math.floor(k / 100), m: k % 100, revenue }));
}

async function build(market) {
  if (!S.watch.length) { S.rows = []; paint(null); return; }
  const today = tw(), soon = new Date(Date.parse(today) + 14 * 864e5).toISOString().slice(0, 10);
  const [rev, fq, warn, holds, detail, sync] = await Promise.all([readPrefix('rev:'), readPrefix('fq:'), readWarn().catch(() => null), getHoldings().catch(() => []), readDetail().catch(() => null), chrome.storage.sync.get(['alerts', 'clsOverride'])]);
  await loadBuiltin().catch(() => {});
  const have = market?.dates?.length >= 2, date = have ? market.dates.at(-1) : null, P = have ? market.prices.at(-1) : {};
  const st = have ? dayStats(market, fineAll(sync.clsOverride || {})) : null, rs = have ? rsRanks(market) : {}, odds = have ? await todayOdds(market, S.info).catch(() => ({})) : {};
  const rows = [];
  for (const id of S.watch) {
    const name = S.info[id]?.name || id, ind = (S.info[id]?.industries || []).join('、'), hold = holds.filter((h) => h.id === id), x = { id, name, today, date };
    const cached = await getCachedStock(id).catch(() => null);
    if (P[id]) {
      const s = adjSeries(market, id), last = s.slice(-60);
      Object.assign(x, { close: P[id][0], pct: P[id][2] * 100, parts: decompose(st, id), low60: s.length >= 60 && s.at(-1) <= Math.min(...last), high60: s.length >= 60 && s.at(-1) >= Math.max(...last) });
    } else { // ETF 等不在全市場行情裡的，用個股自己的日 K
      const a = analyze(cached || (await loadStock(id).catch(() => null)) || {});
      if (!a.empty) Object.assign(x, { close: a.last.close, pct: a.pct, date: a.last.time });
    }
    const sig = fundSignals({ revenue: revOf(rev, id), quarters: singles(fq, id), financial: isFinancial(ind) }, today), w = warnOf(warn, id);
    const ev = await loadCalendar({ id, name, industries: S.info[id]?.industries }, [], { from: today, to: soon, divs: cached?.div || [] }).catch(() => []);
    Object.assign(x, { hold: hold.length > 0, stop: Math.max(0, ...hold.map((h) => h.stop || 0)), alert: sync.alerts?.[id], warn: w?.disp?.now ? w.disp : null, rs: rs[id]?.liquid ? rs[id].rs : null, revDown: sig.find((v) => v.k === 'revDown')?.n || 0, opLoss: sig.some((v) => v.k === 'opLoss'), odds: odds[id] || null, events: ev.filter((e) => e.who.self).slice(0, 2) });
    x.lines = easyLines(x);
    rows.push(x);
  }
  // 要注意的排前面，其他照自選股順序
  S.rows = rows.sort((a, b) => (b.lines.alerts.length > 0) - (a.lines.alerts.length > 0));
  const ix = detail?.idx?.taiex, index = ix && detail.date === date && ix[0] - ix[1] > 0 ? { pct: (ix[1] / (ix[0] - ix[1])) * 100 } : null;
  paint({ index, date, today });
}

function paint(m) {
  const sum = easySummary({ index: m?.index, rows: S.rows, date: m?.date || tw(), today: tw() });
  S.sum = sum;
  $('ezDate').textContent = m?.date ? m.date.replaceAll('-', '/') + ' 收盤' : '';
  $('ezSum').innerHTML = sum.map((t) => `<p>${esc(t)}</p>`).join('');
  $('ezList').innerHTML = S.rows.map((r) => `<article class="ez-card${r.lines.alerts.length ? ' hot' : ''}" data-id="${esc(r.id)}">
      <div class="ez-h"><h2>${esc(r.name)}${r.name === r.id ? '' : ` <small class="num">${esc(r.id)}</small>`}${r.hold ? '<em>持有</em>' : ''}</h2>${r.close == null ? '' : `<span class="ez-px num ${tone(Math.abs(r.pct) < 0.05 ? 0 : r.pct)}">${fmtP(r.close)}　${r.pct >= 0.05 ? '▲' : r.pct <= -0.05 ? '▼' : ''} ${Math.abs(r.pct).toFixed(1)}%</span>`}</div>
      ${r.close == null || r.date !== m.date ? `<p>${esc(r.lines.price)}</p>` : ''}${r.lines.why ? `<p>${esc(r.lines.why)}</p>` : ''}
      ${r.lines.alerts.length ? `<ul class="ez-warn">${r.lines.alerts.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
      ${r.lines.notes.map((t) => `<p>${esc(t)}</p>`).join('')}
      ${r.lines.odds ? `<p class="ez-odds">${esc(r.lines.odds)}</p>` : ''}
      <div class="ez-foot"><button type="button" class="ez-btn" data-say="${esc(r.id)}">唸這檔</button><a class="ez-btn" href="dashboard.html#${esc(r.id)}">看詳細</a></div>
    </article>`).join('');
  if (S.on) mark(S.on); // 唸到一半重畫時，標示還在同一檔
}

// ---------- 語音：用電腦內建的中文語音，不用連線 ----------
let rate = 0.95, run = 0;
const talking = new Set(); // 留著正在唸的那一句，被瀏覽器回收的話就等不到唸完的通知
// 剛打開頁面時語音清單可能還沒到，等一下
const voicesReady = () => new Promise((ok) => { if (speechSynthesis.getVoices().length) { ok(); return; } const t = setTimeout(ok, 1500); speechSynthesis.addEventListener('voiceschanged', () => { clearTimeout(t); ok(); }, { once: true }); });
function voice() {
  const zh = speechSynthesis.getVoices().filter((v) => /^zh|^cmn/i.test(v.lang)), tw2 = zh.filter((v) => /tw|hant/i.test(v.lang));
  return tw2.find((v) => v.localService) || tw2[0] || zh.find((v) => v.localService) || zh[0] || null;
}
const mark = (id) => { S.on = id; document.querySelectorAll('.ez-card').forEach((c) => c.classList.toggle('on', c.dataset.id === id)); };
function stop() { run++; speechSynthesis.cancel(); mark(''); $('ezStop').hidden = true; }
// jobs：[{ id: 哪一檔，總結是空的, t: 一句話 }]。一句一句唸，長段落在某些語音會唸到一半停掉
async function say(jobs) {
  stop();
  const me = run;
  await voicesReady();
  if (me !== run) return;
  const v = voice();
  if (!v) { $('ezStatus').textContent = '這台電腦沒有中文語音，沒辦法唸。Windows 可以在「設定、時間與語言、語音」加裝中文（台灣）。'; return; }
  $('ezStop').hidden = false;
  let k = 0, at = null;
  const next = () => {
    if (me !== run) return;
    if (k >= jobs.length) { stop(); return; }
    const { id, t } = jobs[k++], u = new SpeechSynthesisUtterance(t), done = () => { talking.delete(u); next(); };
    talking.add(u);
    u.voice = v; u.lang = v.lang; u.rate = rate;
    if (id !== at) { at = id; mark(id); if (id) document.querySelector(`.ez-card[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    u.onend = done; u.onerror = done;
    speechSynthesis.speak(u);
  };
  setTimeout(next, 80); // 剛停止就馬上唸，有些電腦會沒聲音
}
const jobsOf = (r) => speech(r).map((t) => ({ id: r.id, t }));
$('ezAll').addEventListener('click', () => say([...(S.sum || []).map((t) => ({ id: '', t: spoken(t) })), ...S.rows.flatMap(jobsOf)]));
$('ezStop').addEventListener('click', stop);
$('ezList').addEventListener('click', (e) => { const b = e.target.closest('[data-say]'); const r = b && S.rows.find((x) => x.id === b.dataset.say); if (r) say([...jobsOf(r), ...(r.lines.odds ? [{ id: r.id, t: spoken(r.lines.odds) }] : [])]); });
$('ezRate').addEventListener('click', (e) => { const b = e.target.closest('[data-r]'); if (!b) return; rate = Number(b.dataset.r); chrome.storage.local.set({ easyRate: rate }); paintRate(); });
const paintRate = () => { for (const b of $('ezRate').children) b.setAttribute('aria-pressed', String(Number(b.dataset.r) === rate)); };
$('ezFirst').addEventListener('change', () => chrome.storage.local.set({ easyFirst: $('ezFirst').checked }));
window.addEventListener('pagehide', stop);

async function init() {
  watchUpdate($('updBar'), { page: 'easy.html' }).catch(() => {});
  document.documentElement.dataset.convention = (await getSettings()).convention;
  const c = await chrome.storage.local.get(['easyFirst', 'easyRate']);
  $('ezFirst').checked = !!c.easyFirst;
  rate = c.easyRate || 0.95;
  paintRate();
  speechSynthesis.getVoices(); // 有些瀏覽器第一次拿是空的，先叫一次
  S.watch = await getWatchlist();
  try { S.info = await getStockInfo(); } catch (e) { S.info = {}; }
  await refresh();
}
// 先用上次的資料畫，再補今天的
let busy = false, last = 0;
async function refresh() {
  if (busy) return;
  busy = true;
  try {
    let m = await readMarket().catch(() => null);
    const old = (m?.dates?.length || 0) >= 60;
    if (old) await build(m); else $('ezStatus').textContent = '第一次打開要先下載資料，大約 5 分鐘，請不要關掉這一頁。';
    await initHolidays().catch(() => {});
    const n = await ensureMarket({ onProgress: (t) => { $('ezStatus').textContent = old ? '更新資料中' : `第一次打開要先下載資料，請不要關掉這一頁。${t}`; } });
    // 大盤指數、營收、財報：和完整版共用，一天最多查一次。只開這一頁的人也要有最新的
    await Promise.all([ensureDetail(n.dates.at(-1)), ensureRevenue(), ensureFinancials()].map((p) => p.catch(() => {})));
    await build(n);
    $('ezStatus').textContent = '';
    last = Date.now();
  } catch (e) { $('ezStatus').textContent = S.rows.length ? '現在連不上交易所，先顯示上次的資料。' : '現在連不上交易所，晚一點再打開看看。'; } finally { busy = false; }
}
// 這一頁常常整天開著：切回來時補新的資料；在完整版改了自選股也跟著變
document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - last > 20 * 60e3) refresh(); });
chrome.storage.onChanged.addListener(async (ch, area) => { if (area === 'sync' && ch.watchlist) { S.watch = await getWatchlist(); last = 0; refresh(); } });
init();
