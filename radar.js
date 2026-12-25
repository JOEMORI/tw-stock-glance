import { initScale } from './lib/ui.js';
import { fetchWithTimeout } from './lib/net.js';
initScale();
// 情報雷達頁：全市場公告篩選、觀察清單、關鍵字、各類消息的事後影響
import { getWatchlist, getObserve, setObserve, getKeywords, setKeywords, getSettings } from './lib/storage.js';
import { getStockInfo } from './lib/api.js';
import { collectAnnouncements } from './lib/announce.js';
import { readMarket, ensureMarket } from './lib/market.js';
import { loadForeignHolding } from './lib/qfii.js';
import { getRelations } from './lib/relations.js';
import { THEMES } from './lib/sectors.js';
import { googleNews } from './lib/gnews.js';
import { CATS, buildIntel, fetchInsider, impactText } from './lib/intel.js';
import { $, esc, fmtP, sPct, tone, md, ymd } from './lib/format.js';
import { loadThemes, STAGE, dots, stageHTML, clustersHTML, gapsHTML, validHTML, howHTML } from './lib/theme-ui.js';
import { THEME_DEFS } from './lib/themes.js';
import { pttThemes } from './lib/ptt.js';
import { whisperWatch } from './lib/whisper.js';
import { SKIP_INDUSTRY } from './lib/sectors.js';
import { rotation, rsRanks, QUAD, quadOf, themeGaps } from './lib/pulse.js';
import { loadBuiltin, fineAll } from './lib/classify.js';
import { initSectorsUI } from './lib/sectors-ui.js';
import { breadthSeries, regime } from './lib/pulse.js';
import { breadthSummary, marketDataQuality } from './lib/market-health.js';
import { scanAnomalies, marketDepth, KINDS } from './lib/anomaly.js';
import { loadChains, positions, posName, spreadOf, SPREAD } from './lib/chain.js';
import { readArchive } from './lib/archive.js';
import { instDays, cumulate } from './lib/flow.js';
import { initHolidays, closedName } from './lib/holidays.js';
import { lastReadyTime } from './lib/time.js';
import { pipelineNotice } from './lib/freshness.js';
import { loadGroups, groupRows, groupHTML } from './lib/groups.js';
import { MAPS, countIds, idsOf, mapOf, mapsWith, placesOf } from './lib/group-map.js';
import { mapHTML, eventMapsHTML } from './lib/group-ui.js';
import { netHTML, relHTML, mineHTML, mineCount, parseMapHash } from './lib/group-net.js';
import { installStockSuggest, rankStocks } from './lib/stock-suggest.js';
import { loadCoAnns } from './lib/co-anns.js';
import { coNums } from './lib/co-nums.js';
import { readPrefix } from './lib/backfill.js';
import { initPicker } from './lib/pick-ui.js';
import { EVENTS } from './lib/event-templates.js';
import { groupIds, measure } from './lib/event-track.js';
import { scanEvents, loadEventHistory, getEventLog, activeEvents, record, settle } from './lib/event-scan.js';

const state = { info: {}, watch: [], observe: [], kws: [], market: null, items: [], days: 1, cat: 'sell', early: {} };
const nameOf = (id) => state.info[id]?.name || id;
const setStatus = (t, err) => { $('status').textContent = t; $('status').classList.toggle('err', !!err); };
const open = (id) => { location.href = 'dashboard.html#' + id; };

// 每檔公司和你的自選股、觀察清單有什麼關係
async function buildLinks() {
  const links = {};
  const add = (id, t) => { (links[id] = links[id] || []); if (!links[id].includes(t)) links[id].push(t); };
  for (const w of state.watch) {
    add(w, '自選股');
    for (const r of await getRelations(w).catch(() => [])) if (r.kind === 'tw' && /^\d{4}$/.test(r.id)) add(r.id, `${nameOf(w)}的${r.rel}`);
    for (const t of THEMES) if (t.ids.includes(w)) for (const id of t.ids) if (id !== w) add(id, `${nameOf(w)}同題材`);
  }
  for (const o of state.observe) add(o, '觀察清單');
  return links;
}

async function build() {
  setStatus('整理公告中');
  const [anns, insider, links] = await Promise.all([collectAnnouncements().catch(() => ({})), fetchInsider().catch(() => []), buildLinks()]);
  const { qfii } = await chrome.storage.local.get('qfii');
  let q = qfii;
  if (!q && state.market?.dates?.length) q = await loadForeignHolding(state.market.dates.at(-1)).catch(() => null);
  const shares = {};
  for (const [id, v] of Object.entries(q?.map || {})) shares[id] = v[2];
  const names = Object.fromEntries(Object.entries(state.info).map(([id, v]) => [id, v.name]));
  state.items = buildIntel({ anns, insider, market: state.market, shares, names, keywords: state.kws, links });
  state.anns = anns;
  await saveLog();
  await saveCal();
  // 給速覽頁按鈕上的數字用（與這裡最新一天的重要情報一致）
  const d1 = sinceDate(1);
  chrome.storage.local.set({ intelBadge: { date: d1, n: state.items.filter((x) => x.d >= d1 && x.important).length } });
  render();
  const latest = state.items[0]?.d;
  $('asof').textContent = latest ? latest.replaceAll('-', '/') : '';
  setStatus(`全市場 ${Object.values(anns).reduce((s, l) => s + l.filter((a) => a.d === latest).length, 0)} 則公告（${md(latest)}）`);
  checkEarly();
}

// 期間：最近 N 個有公告的日子
function sinceDate(n) {
  const ds = [...new Set(state.items.map((x) => x.d))].sort().reverse();
  return ds[Math.min(n, ds.length) - 1] || '';
}

function itemHTML(it, compact = false) {
  const c = CATS[it.cat];
  const r = it.react;
  const imp = impactText(it);
  const flags = [];
  for (const l of it.links) flags.push(`<span class="flag link">${esc(l)}</span>`);
  for (const k of it.kw || []) flags.push(`<span class="flag kw">關鍵字：${esc(k)}</span>`);
  if (r?.leaked) flags.push(`<span class="flag warn">公告前 5 日已漲 ${sPct(r.pre5, 1)}，可能已反應</span>`);
  if (it.report) flags.push(`<span class="flag">預計認列於 ${it.report.label}財報（${md(it.report.deadline)} 前公布）</span>`);
  const e = state.early[key(it)];
  if (e) flags.push(`<span class="flag warn">${esc(e)}</span>`);
  const detail = [];
  if (it.cat === 'sell') {
    if (it.profit != null) detail.push(`處分${it.profit >= 0 ? '利益' : '損失'} ${it.foreign ? it.foreign + ' ' : ''}${money(Math.abs(it.profit))}`);
    if (it.total) detail.push(`交易總額 ${money(it.total)}`);
    if (it.perShare == null && it.profit != null && !it.foreign) detail.push('缺發行股數，無法換算每股');
    if (it.profit == null) detail.push('金額未能自動解析，請看原文');
    detail.push('一次性業外收入');
  } else if (it.cat === 'buyback') {
    if (it.buyShares) detail.push(`預定買回 ${Math.round(it.buyShares / 1000).toLocaleString('en-US')} 張`);
    if (it.range) detail.push(`價格區間 ${it.range}`);
  } else if (it.cat === 'capital') {
    if (it.newShares) detail.push(`${it.dir === 'dilute' ? '發行' : '減少'} ${Math.round(it.newShares / 1000).toLocaleString('en-US')} 張`);
    if (it.dir === 'cashCut') detail.push('現金減資（退還股款）' + (it.refund ? '，' + it.refund : ''));
    if (it.dir === 'dilute' && it.pctShares == null) detail.push('股數未能自動解析，請看原文');
  } else if (it.cat === 'order') {
    if (it.total) detail.push(`合約金額 ${it.foreign ? it.foreign + ' ' : ''}${money(it.total)}`);
    detail.push('屬持續性營收，實際貢獻依合約期間');
  } else if (it.cat === 'insider') {
    if (it.pctOwn != null) detail.push(`佔其持股 ${it.pctOwn.toFixed(0)}%`);
  }
  const react = r
    ? r.pending ? '公告後尚未交易' : `反應日 <span class="${tone(r.day)}">${sPct(r.day, 1)}</span>${r.vr ? `（量 ${r.vr.toFixed(1)} 倍）` : ''} · 至今 <span class="${tone(r.since)}">${sPct(r.since, 1)}</span>`
    : '';
  return `<li>
    <span><span class="cat" style="background:${c.color}">${c.name}</span>${c.nature ? `<span class="nat">${c.nature}</span>` : ''}</span>
    <span class="body">
      <span class="ttl"><button type="button" class="nm" data-open="${it.id}">${esc(it.name)}</button> <span class="muted small">${it.id} · ${md(it.d)} ${it.t || ''}</span>　${esc(it.s)}</span>
      ${detail.length ? `<span class="meta">${esc(detail.join(' · '))}</span>` : ''}
      ${flags.length ? `<span class="flags">${flags.join('')}</span>` : ''}
      ${compact ? '' : `<details><summary class="muted">公告原文</summary><pre>${esc(it.b || '')}</pre></details>`}
    </span>
    <span class="iside">
      ${imp ? `<span class="imp ${it.cat === 'sell' ? tone(it.perShare ?? it.profit) : it.cat === 'capital' && it.dir === 'dilute' ? 'down' : ''}">${esc(imp)}</span>` : ''}
      ${react ? `<span class="react num">${react}</span>` : ''}
      ${state.watch.includes(it.id) ? '<span class="muted small">自選股</span>' : state.observe.includes(it.id) ? '<span class="muted small">觀察中</span>' : `<button type="button" class="btn small" data-obs="${it.id}">＋ 觀察</button>`}
    </span></li>`;
}
const money = (v) => (v >= 1e8 ? (v / 1e8).toFixed(2) + ' 億元' : v >= 1e4 ? Math.round(v / 1e4).toLocaleString('en-US') + ' 萬元' : Math.round(v).toLocaleString('en-US') + ' 元');
const key = (it) => `${it.id}|${it.d}|${it.cat}|${it.s.slice(0, 24)}`;

function render() {
  const since = sinceDate(state.days);
  const top = state.items.filter((x) => x.d >= since && x.important).sort((a, b) => b.score - a.score || b.d.localeCompare(a.d));
  const allN = state.items.filter((x) => x.d >= since).length;
  $('topNote').textContent = `${since ? md(since) + ' 起' : ''}分類到 ${allN} 則，篩出 ${top.length} 則重要情報，依影響大小排序。`;
  $('top').innerHTML = top.length ? top.slice(0, 40).map((x) => itemHTML(x)).join('') : '<li class="empty">這段期間沒有達到門檻的情報</li>';
  const counts = {};
  for (const x of state.items.filter((y) => y.d >= since)) counts[x.cat] = (counts[x.cat] || 0) + 1;
  $('catSeg').innerHTML = Object.entries(CATS).map(([k, c]) => `<button type="button" data-cat="${k}" aria-pressed="${k === state.cat}">${c.name} <span class="muted">${counts[k] || 0}</span></button>`).join('');
  const list = state.items.filter((x) => x.d >= since && x.cat === state.cat);
  $('catList').innerHTML = list.length ? list.slice(0, 60).map((x) => itemHTML(x, true)).join('') : '<li class="empty">這段期間沒有這類公告</li>';
  renderKws();
  renderImpact();
}

// ---------- 事後影響統計（存檔累積，開放資料只有近幾天） ----------
async function saveLog() {
  const { intelLog = {} } = await chrome.storage.local.get('intelLog');
  for (const it of state.items) {
    const k = key(it);
    const r = it.react;
    const old = intelLog[k] || { cat: it.cat, d: it.d, imp: it.important };
    if (r && !r.pending) {
      old.day = r.day; old.pre5 = r.pre5;
      if (r.r5 != null) old.r5 = r.r5;
      if (r.r20 != null) old.r20 = r.r20;
    }
    intelLog[k] = old;
  }
  const cut = new Date(Date.now() - 400 * 86400000).toISOString().slice(0, 10);
  for (const k of Object.keys(intelLog)) if (intelLog[k].d < cut) delete intelLog[k];
  state.log = intelLog;
  await chrome.storage.local.set({ intelLog });
}
function renderImpact() {
  const by = {};
  for (const x of Object.values(state.log || {})) (by[x.cat] = by[x.cat] || []).push(x);
  const avg = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
  const rows = Object.entries(CATS).filter(([k]) => by[k]).map(([k, c]) => {
    const l = by[k];
    const day = l.map((x) => x.day).filter((v) => v != null);
    const r5 = l.map((x) => x.r5).filter((v) => v != null);
    const r20 = l.map((x) => x.r20).filter((v) => v != null);
    const pre = l.filter((x) => x.pre5 != null);
    const a1 = avg(day), a5 = avg(r5), a20 = avg(r20);
    return `<tr><td class="l">${c.name}</td><td>${l.length}</td><td class="${tone(a1)}">${a1 == null ? '–' : sPct(a1, 2)}</td><td class="${tone(a5)}">${a5 == null ? '–' : sPct(a5, 2)}<small class="muted"> /${r5.length}</small></td><td>${r5.length ? Math.round((r5.filter((v) => v > 0).length / r5.length) * 100) + '%' : '–'}</td><td class="${tone(a20)}">${a20 == null ? '–' : sPct(a20, 2)}<small class="muted"> /${r20.length}</small></td><td>${pre.length ? Math.round((pre.filter((x) => x.pre5 >= 5).length / pre.length) * 100) + '%' : '–'}</td></tr>`;
  });
  $('impact').innerHTML = rows.join('') || '<tr><td class="l empty" colspan="7">尚無資料</td></tr>';
  const n5 = Object.values(state.log || {}).filter((x) => x.r5 != null).length;
  $('impactNote').textContent = n5 < 30 ? `目前 5 日後有結果的只有 ${n5} 則，至少累積 1 到 2 個月再看。` : '平均報酬已用還原股價計算，除權息不影響。';
}

// 處分利益預計認列的財報季，寫進行事曆（速覽頁與時間軸會讀取）
async function saveCal() {
  const { intelCal = {} } = await chrome.storage.local.get('intelCal');
  const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  for (const it of state.items) {
    if (!it.report || it.profit == null || Math.abs(it.perShare ?? 0) < 0.1) continue;
    const list = intelCal[it.id] || (intelCal[it.id] = []);
    const t = `${it.report.label}財報（含處分${it.profit >= 0 ? '利益' : '損失'}）`;
    if (!list.some((x) => x.date === it.report.deadline && x.t === t)) list.push({ date: it.report.deadline, t, note: `${md(it.d)} 公告${it.perShare != null ? `，每股約 ${it.perShare.toFixed(2)} 元` : ''}；法定期限，多數公司會提早公布` });
  }
  for (const id of Object.keys(intelCal)) { intelCal[id] = intelCal[id].filter((x) => x.date >= today); if (!intelCal[id].length) delete intelCal[id]; }
  await chrome.storage.local.set({ intelCal });
}

// 媒體是否比公告先報：只查最重要的 8 則
const CAT_WORD = { sell: '處分', buyback: '庫藏股', capital: '增資', order: '合約', insider: '轉讓', clarify: '', fix: '更正', kw: '' };
async function checkEarly() {
  const since = sinceDate(state.days);
  const top = state.items.filter((x) => x.d >= since && x.important && x.cat !== 'insider').sort((a, b) => b.score - a.score).slice(0, 8);
  for (const it of top) {
    const k = key(it);
    if (k in state.early) continue;
    state.early[k] = null;
    try {
      const nm = it.name.replace(/-KY$|\*$/, '');
      const news = await googleNews(`"${nm}" ${CAT_WORD[it.cat] || ''}`.trim(), { days: 10, limit: 10 });
      const annAt = Date.parse(`${it.d}T${it.t || '00:00'}:00+08:00`);
      const early = news.filter((n) => n.title.includes(nm) && n.date && Date.parse(n.date) < annAt - 2 * 3600000).sort((a, b) => (a.date < b.date ? -1 : 1))[0];
      if (early) {
        const h = Math.round((annAt - Date.parse(early.date)) / 3600000);
        state.early[k] = `媒體比公告早 ${h >= 24 ? Math.round(h / 24) + ' 天' : h + ' 小時'}報導（${early.source || '新聞'}）`;
        render();
      }
    } catch (e) { /* 略過 */ }
  }
}

// ---------- 關鍵字與加入觀察（觀察清單本身在收盤速覽的側欄） ----------
function renderKws() {
  $('kws').innerHTML = state.kws.map((k) => `<button type="button" data-kw="${esc(k)}" aria-label="移除關鍵字 ${esc(k)}">${esc(k)} ×</button>`).join('') || '<span class="muted small">尚未設定</span>';
}
async function addObserve(id) {
  if (!id || state.observe.includes(id) || state.watch.includes(id)) return;
  state.observe.push(id);
  await setObserve(state.observe);
  state.items = state.items.map((x) => (x.id === id && !x.links.includes('觀察清單') ? { ...x, links: [...x.links, '觀察清單'], important: true } : x));
  render();
  renderWatch();
}
document.addEventListener('click', async (e) => {
  const w = e.target.closest('[data-ww]');
  if (w && !e.target.closest('a, button')) { state.wwOpen = state.wwOpen === w.dataset.ww ? null : w.dataset.ww; return renderWatch(); }
  const o = e.target.closest('[data-open]');
  if (o) return open(o.dataset.open);
  const a = e.target.closest('[data-obs]');
  if (a) return addObserve(a.dataset.obs);
  const k = e.target.closest('[data-kw]');
  if (k) { state.kws = state.kws.filter((x) => x !== k.dataset.kw); await setKeywords(state.kws); return build(); }
  const c = e.target.closest('[data-cat]');
  if (c) { state.cat = c.dataset.cat; return render(); }
  const d = e.target.closest('#daySeg [data-v]');
  if (d) { state.days = Number(d.dataset.v); document.querySelectorAll('#daySeg button').forEach((x) => x.setAttribute('aria-pressed', String(x === d))); render(); checkEarly(); }
});
$('kwForm').addEventListener('submit', async (e) => { e.preventDefault(); const k = $('kwInput').value.trim(); if (!k) return; $('kwInput').value = ''; state.kws.push(k); await setKeywords(state.kws); build(); });
$('refresh').addEventListener('click', async () => {
  await chrome.storage.local.set({ annsAt: 0, insider: null });
  build();
});

// ---------- 題材雷達 ----------
const trLink = (id, name) => `<button type="button" class="nm linklike" data-open="${id}">${esc(name)}</button>`;
// 三個分頁：強弱（輪動、階段、成分股與法人）、集團股、驗證與說明。圖解在 5.3.1 搬到「產業關係」
const TR_PANEL = { power: 'powerPanel', groups: 'groupPanel', check: 'checkPanel' };
function setTr(t) {
  state.trTab = t;
  $('trTabs').querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.tr === t)));
  renderThemes();
}
async function renderThemes() {
  if (state.mk === 'map') { renderMapPanel(); return; }
  const tab = (state.trTab ||= 'power');
  for (const [k, id] of Object.entries(TR_PANEL)) $(id).hidden = k !== tab;
  if (tab === 'groups') { renderGroups(); return; }
  const d = state.themes, none = '<p class="empty">題材資料尚未產生（每個交易日 17:05 由 GitHub 整理），或暫時連不上。</p>';
  if (tab === 'check') {
    // 新族群的本機部分不需要 GitHub 的資料
    $('clusterBody').innerHTML = d ? clustersHTML(d, state.info, trLink, gapsNow()) : gapsHTML(gapsNow(), state.info, trLink) || none;
    $('validBody').innerHTML = d ? validHTML(d) : none;
    $('howBody').innerHTML = howHTML();
    return;
  }
  renderRotation();
  sectorsUI.render();
  if (!d) { $('stageBody').innerHTML = none; $('trNote').textContent = ''; return; }
  const late = pipelineNotice(d.builtAt, lastReadyTime(), closedName);
  $('trNote').classList.toggle('late', !!late.level);
  $('trNote').textContent = `${late.level ? `已 ${late.behind} 個交易日沒更新・` : ''}資料日期 ${md(d.date)} · 更新於 ${new Date(d.builtAt).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`;
  const open = [...$('stageBody').querySelectorAll('details[open][data-key]')].map((x) => x.dataset.key); // 重畫時保留展開狀態
  $('stageBody').innerHTML = stageHTML(d, state.info, trLink, state.ptt, { calm: false }); // 平靜的已經在上面那張表
  $('stageBody').querySelectorAll('details[data-key]').forEach((x) => { if (open.includes(x.dataset.key)) x.open = true; });
  if (state.ptt === undefined) loadPtt();
}
// PTT 從你的瀏覽器直接讀（GitHub 那邊被擋），快取 3 小時；讀不到就只顯示搜尋連結。
async function loadPtt() {
  state.ptt = 'loading';
  renderThemes();
  try {
    // 成分股名稱用題材資料附的名稱，不必等個股資料載完
    const names = { ...(state.themes?.names || {}), ...Object.fromEntries(Object.entries(state.info || {}).map(([k, v]) => [k, v.name])) };
    state.ptt = await pttThemes(THEME_DEFS, names);
  } catch (e) { state.ptt = null; }
  if (state.trTab === 'power') renderThemes();
}
$('trTabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tr]'); if (b) setTr(b.dataset.tr); });

// ---------- 今天可以注意 ----------
async function loadWatch(force = false) {
  if (!Object.keys(state.info).length || !state.market) return;
  $('wwNote').textContent = '掃描中…';
  $('wwRefresh').disabled = true;
  try {
    state.ww = await whisperWatch({ info: state.info, market: state.market, themes: state.themes, force });
  } catch (e) { state.ww = { err: e.message }; }
  $('wwRefresh').disabled = false;
  renderWatch();
}
$('wwRefresh').addEventListener('click', () => loadWatch(true));
const pctSpan = (v, d = 1) => (v == null ? '–' : `<span class="${tone(v)}">${sPct(v, d)}</span>`);
const cut = (t, n = 46) => (t.length > n ? t.slice(0, n) + '…' : t);
function renderWatch() {
  const w = state.ww;
  if (!w) return;
  if (w.err) { $('wwNote').textContent = ''; $('wwBody').innerHTML = `<p class="empty">${esc(w.err)}，稍後按「重新掃描」再試。</p>`; return; }
  $('wwNote').textContent = `PTT ${w.nPtt} 篇 · 新聞 ${w.nNews} 則 · ${new Date(w.at).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' })}`;
  if (!w.top.length) { $('wwBody').innerHTML = '<p class="empty">近 3 天沒有明顯開始被討論的個股</p>'; return; }
  const P = state.market?.prices || [];
  const last = P[P.length - 1] || {};
  const row = (c) => {
    const m = c.m;
    const why = [
      m.pick ? `PTT 標的／情報 ${m.pick}` : '',
      m.ptt ? `PTT 討論 ${m.ptt}` : '',
      m.news ? `新聞 ${m.news}` : '',
      m.yoy != null ? `營收年增 ${Math.round(m.yoy)}%` : '',
      c.fresh ? '<b>新出現</b>' : '',
      c.fb >= 3 ? `外資 ${c.fb}/${c.fDays} 天買超` : '',
      c.p.r20 != null ? `20 日 ${sPct(c.p.r20, 0)}` : '',
    ].filter(Boolean).join(' · ');
    const th = c.themes[0];
    const isOpen = state.wwOpen === c.id;
    return `<li class="ww-row${isOpen ? ' open' : ''}" data-ww="${c.id}">
      <div class="ww-main"><span class="ww-nm"><b>${esc(c.name)}</b> <span class="muted">${c.id}</span>${th ? ` <span class="ww-th">${esc(th.name)}${th.stage !== '平靜' ? ' · ' + th.stage : ''}</span>` : ''}</span>
        <span class="num"><b>${fmtP(c.p.close)}</b> ${pctSpan(c.p.r1, 2)}</span><span class="ww-arr" aria-hidden="true">${isOpen ? '▾' : '▸'}</span></div>
      <div class="ww-why">${why}</div>
      ${isOpen ? detail(c, last) : ''}
    </li>`;
  };
  const detail = (c, last) => {
    const src = c.m.items.slice().sort((a, b) => (b.src === 'ptt' && /標的|情報/.test(b.tag)) - (a.src === 'ptt' && /標的|情報/.test(a.tag)) || (a.date < b.date ? 1 : -1)).slice(0, 3);
    const peers = [...new Set(c.themes.flatMap((t) => (THEME_DEFS.find((d) => d.name === t.name)?.ids || [])))].filter((id) => id !== c.id && last[id]).slice(0, 6);
    const us = [...new Set(c.themes.flatMap((t) => THEME_DEFS.find((d) => d.name === t.name)?.us || []))];
    const usm = c.themes.map((t) => state.themes?.themes.find((x) => x.name === t.name)?.usm?.r1).find((v) => v != null);
    const chip = (id) => `<button type="button" class="ww-chip" data-open="${id}">${esc(nameOf(id))} ${pctSpan(last[id] ? last[id][2] * 100 : null)}</button>`;
    const rel = [
      peers.length ? `<div><span class="ww-k">同題材</span>${peers.map(chip).join('')}</div>` : '',
      c.co.length ? `<div><span class="ww-k">一起被提到</span>${c.co.filter((id) => last[id]).map(chip).join('')}</div>` : '',
      us.length ? `<div><span class="ww-k">美股對照</span><span class="ww-us">${us.join('、')}${usm != null ? `（昨晚平均 ${pctSpan(usm)}）` : ''}</span></div>` : '',
    ].join('');
    return `<div class="ww-det">
      <ul class="ww-src">${src.map((x) => `<li><a href="${esc(x.url)}" target="_blank" rel="noopener" title="${esc(x.title)}">${esc(cut(x.title))}</a><span class="muted">${x.src === 'ptt' ? 'PTT' : esc(x.source || '新聞')} ${md(x.date)}</span></li>`).join('')}</ul>
      ${rel ? `<div class="ww-rel">${rel}</div>` : ''}
      <div class="ww-act"><button type="button" class="btn small" data-obs="${c.id}"${state.observe.includes(c.id) ? ' disabled' : ''}>${state.observe.includes(c.id) ? '已在觀察清單' : '加入觀察'}</button><button type="button" class="btn small" data-open="${c.id}">看個股 ›</button></div>
    </div>`;
  };
  const v = w.valid;
  const vNote = v ? `過去名單 ${v.n} 檔次，5 個交易日後平均 ${sPct(v.avg, 1)}，上漲比例 ${Math.round(v.up * 100)}%${v.base != null ? `；同期全部股票平均 ${sPct(v.base, 1)}` : ''}。` : `名單每天自動記錄（已 ${w.logDays} 天），第一批名單滿 5 個交易日後，這裡會顯示它們後來的漲跌，用來判斷準不準。`;
  $('wwBody').innerHTML = `<ul class="ww-list">${w.top.map(row).join('')}</ul><p class="muted small ww-v">${vNote}</p>`;
}


// ---------- 題材清單沒有的強勢族群 ----------
function gapsNow() {
  const m = state.market;
  if (!m || m.dates.length < 21 || !state.fine) return [];
  if (state.gaps?.date === m.dates.at(-1)) return state.gaps.list;
  const covered = new Set([...THEME_DEFS.flatMap((t) => t.ids), ...THEMES.flatMap((t) => t.ids)]);
  let list = [];
  const named = new Set(THEMES.map((t) => t.name)); // 和題材同名的分類，寫「其他」免得看起來像同一群
  try { list = themeGaps(m, covered, (id) => state.fine[id]).map((g) => (named.has(g.cat) ? { ...g, cat: `其他${g.cat}` } : g)); } catch (e) { /* 資料不足 */ }
  state.gaps = { date: m.dates.at(-1), list };
  return list;
}

// ---------- 題材輪動（四象限） ----------
const QCOL = { lead: '--up', weak: '--ma1', lag: '--down', improve: '--ma2' };
const stageTag = (x) => (!x ? '<span class="muted small" title="新加入名單，下次整理後才有">–</span>' : `${x.stage === '平靜' ? '<span class="muted small">平靜</span>' : `<span class="rot-s" style="--c:${STAGE[x.stage]?.c || 'var(--muted)'}" title="${esc(STAGE[x.stage]?.t || '')}">${esc(x.stage)}</span>`} ${dots(x)}`);
// 近 20 日幾檔贏過大盤；平均被一兩檔拉高時標出來，並附中位數
const wideCell = (w) => (!w ? '–' : `${w.win}/${w.n}${w.skew ? `<br><span class="rot-skew" title="平均比中位數高 ${(w.mean - w.mid).toFixed(1)} 個百分點，漲幅集中在少數幾檔">少數拉高，中位數 ${sPct(w.mid, 1)}</span>` : ''}`);
function renderRotation() {
  const m = state.healthMkt || state.market;
  if (!m || m.dates.length < 30) { $('rotList').innerHTML = '<p class="empty">全市場行情下載中，完成後才會出現。</p>'; return; }
  let rot, rs;
  try { rot = rotation(m, THEMES); rs = rsRanks(m); } catch (e) { $('rotList').innerHTML = `<p class="empty">計算失敗：${esc(e.message)}</p>`; return; }
  state.rot = rot;
  $('rotNote').textContent = `資料日期 ${md(m.dates.at(-1))}・${rot.length} 個題材`;
  const gp = gapsNow();
  $('rotGap').hidden = !gp.length;
  $('rotGap').innerHTML = gp.length ? `題材清單之外，最近也很強的族群：${gp.slice(0, 4).map((g) => `<b>${esc(g.cat)}</b>（${g.members.length} 檔）`).join('、')}。<button type="button" class="link-btn" data-gaps>看是哪些股票</button>` : '';
  // 一個題材一行：剛換狀態的排前面，其次依「領先、改善、轉弱、落後」與近 20 日超額報酬
  const RANK = { lead: 0, improve: 1, weak: 2, lag: 3 };
  const was = (t) => (t.trail?.length ? quadOf(t.trail[0].L, t.trail[0].M) : null);
  const rows = rot.map((t) => ({ t, before: was(t) })).sort((a, b) => ((b.before && b.before !== b.t.quad) - (a.before && a.before !== a.t.quad)) || RANK[a.t.quad] - RANK[b.t.quad] || (b.t.ex20 ?? 0) - (a.t.ex20 ?? 0));
  const chip = (q) => `<span class="rot-s" style="--c:var(${QCOL[q]})">${QUAD[q].label}</span>`;
  const stage = Object.fromEntries((state.themes?.themes || []).map((x) => [x.name, x])), k = state.chainCalc?.key?.startsWith(`${m.dates.at(-1)}:`) ? state.chainCalc : null;
  if (!k && !state.rotWait) { state.rotWait = true; chainCalc().then(() => { if (state.trTab === 'power') renderRotation(); }).catch(() => { /* 算不出來就不顯示 5 日與法人 */ }).finally(() => { state.rotWait = false; }); }
  const yi = (v) => (v == null ? '–' : `<span class="${tone(v)}">${v >= 0 ? '+' : '−'}${Math.abs(v / 1e8).toFixed(Math.abs(v) >= 1e9 ? 0 : 1)} 億</span>`);
  $('rotList').innerHTML = rows.map(({ t, before }) => {
    const r = k?.calc(t.ids), name = mapOf(t.name) ? `<button type="button" class="nm linklike" data-map="${esc(t.name)}" title="看它和誰有關">${esc(t.name)}</button>` : esc(t.name);
    const top = t.ids.filter((id) => rs[id]).sort((a, b) => rs[b].rs - rs[a].rs).slice(0, 3);
    const moved = before && before !== t.quad;
    return `<tr class="${moved ? 'moved' : ''}"><td class="l"><b>${name}</b></td><td class="l">${before ? (moved ? chip(before) : '<span class="muted small">相同</span>') : '–'}</td><td class="l">${moved ? '→ ' : ''}${chip(t.quad)}</td><td class="num">${r ? `<span class="${tone(r.ex5)}">${sPct(r.ex5, 1)}</span>` : '–'}</td><td class="num ${tone(t.ex20)}">${sPct(t.ex20, 1)}</td><td class="num">${wideCell(r?.wide)}</td><td class="num">${k?.flow ? yi(r?.amt) : '–'}</td><td class="l">${stageTag(stage[t.name])}</td><td class="l small">${top.map((id) => `${trLink(id, nameOf(id))} <span class="num muted">${rs[id].rs}</span>`).join('、')}</td></tr>`;
  }).join('');
}
// ---------- 今日異常 ----------
async function renderAnomaly(m = state.healthMkt || state.market) {
  if (!m?.dates?.length || m.dates.length < 30) return;
  let r;
  try {
    const days = instDays(await readArchive().catch(() => []));
    r = scanAnomalies(m, { catOf: (id) => state.fine?.[id] || '', days });
  } catch (e) { $('anoBody').innerHTML = `<p class="empty">計算失敗：${esc(e.message)}</p>`; return; }
  if (!r) return;
  $('anoNote').textContent = `資料日期 ${md(r.date)}・過去表現用最近 ${r.days} 個交易日${r.instDays < r.days ? `，法人資料目前 ${r.instDays} 天` : ''}`;
  const mine = new Set([...state.watch, ...state.observe]);
  const past = (s) => {
    const tail = s.verdict.key === 'few' ? `，目前 ${s.n} 次` : `：${s.n} 次，5 天後平均${s.ex >= 0 ? '贏' : '輸'}大盤 ${Math.abs(s.ex).toFixed(1)}%，贏的機率 ${Math.round(s.win * 100)}%`;
    return `<span class="ano-v ${s.verdict.key}">${esc(s.verdict.label)}</span><span class="muted small num">${tail}</span>`;
  };
  const why = (k, x) => k === 'volUp' || k === 'volDown' ? `量 ${x.x.toFixed(1)} 倍` : k === 'lone' ? `${esc(x.cat)} ${x.n} 檔只有 ${Math.round(x.up * 100)}% 贏大盤` : `5 日 ${sPct(x.r5 * 100, 1)}，法人${x.ratio >= 0 ? '買超' : '賣超'}占量 ${Math.abs(x.ratio * 100).toFixed(0)}%`;
  $('anoBody').innerHTML = `<div class="ano-grid">${Object.entries(KINDS).map(([k, d]) => {
    const all = r.today[k].slice().sort((a, b) => mine.has(b.id) - mine.has(a.id) || Math.abs(b.x ?? b.ratio ?? b.r1) - Math.abs(a.x ?? a.ratio ?? a.r1));
    const li = (x) => `<li>${trLink(x.id, nameOf(x.id))}${mine.has(x.id) ? ' <span class="tag small">自選</span>' : ''} <span class="num ${tone(x.r1)}">${sPct(x.r1 * 100, 1)}</span> <span class="muted small">${why(k, x)}</span></li>`;
    return `<div class="ano"><div class="row-between"><h3 class="sub-title">${esc(d.label)}</h3><b class="num">${all.length} 檔</b></div>
      <p class="muted small">${esc(d.rule)}</p><p class="ano-past">${past(r.stats[k])}</p>
      ${all.length ? `<ul>${all.slice(0, 8).map(li).join('')}</ul>${all.length > 8 ? `<details open><summary class="small">其他 ${all.length - 8} 檔</summary><ul>${all.slice(8, 60).map(li).join('')}</ul></details>` : ''}` : '<p class="muted small">今天沒有</p>'}</div>`;
  }).join('')}</div>
  <p class="muted small">過去表現：出現後隔天收盤買、再抱 5 個交易日，減掉同期全市場平均。至少要橫跨 12 段不重疊的期間、30 次以上才下結論。只列日均成交 2,000 萬元以上的股票。${r.ref.n ? `對照：突破時同類股也一起漲的有 ${r.ref.n} 次，之後平均${r.ref.ex >= 0 ? '贏' : '輸'}大盤 ${Math.abs(r.ref.ex).toFixed(1)}%。` : ''}</p>`;
}
$('anoBody').addEventListener('click', (e) => { const b = e.target.closest('[data-open]'); if (b) open(b.dataset.open); });

// ---------- 產業鏈 ----------
async function chainCalc() {
  const m = state.healthMkt || state.market;
  const key = `${m.dates.at(-1)}:${m.dates.length}`;
  if (state.chainCalc?.key === key) return state.chainCalc;
  const days = instDays(await readArchive().catch(() => []));
  const flow = days.length >= 5 && days.at(-1).date === m.dates.at(-1) ? cumulate(days, m, { who: 'all', n: 5 }) : null;
  const calc = spreadOf(m, flow);
  const chains = await loadChains();
  const all = chains.list.flatMap((c) => c.segs.map((g) => ({ c, g, r: calc(g.ids) }))).filter((x) => x.r);
  state.chainCalc = { key, chains, all, calc, flow: !!flow };
  return state.chainCalc;
}
const stTag = (k) => (k ? `<span class="sp ${k}" title="${esc(SPREAD[k].hint)}">${SPREAD[k].label}</span>` : '<span class="muted small">家數太少</span>');
async function renderChain() {
  const m = state.healthMkt || state.market;
  if (!m?.dates || m.dates.length < 30) { $('chainBody').innerHTML = '<p class="empty">全市場行情下載中，完成後才會出現。</p>'; return; }
  let k;
  try { k = await chainCalc(); } catch (e) { $('chainBody').innerHTML = `<p class="empty">計算失敗：${esc(e.message)}</p>`; return; }
  if (!k.chains.list.length) { $('chainBody').innerHTML = '<p class="empty">產業鏈分類讀取失敗，請重新載入插件。</p>'; return; }
  $('chainNote').textContent = `行情 ${md(m.dates.at(-1))}・分類更新於 ${k.chains.generated.replaceAll('-', '/')}`;
  const yi = (v) => (v == null ? '–' : `${v >= 0 ? '+' : '−'}${Math.abs(v / 1e8).toFixed(Math.abs(v) >= 1e9 ? 0 : 1)} 億`);
  // 同一批公司常同時列在好幾個產業，四成以上重複的只留漲最多的那個
  const picked = [];
  const hot = k.all.filter((x) => x.r.state === 'wide' && !/^其他/.test(x.g.name)).sort((a, b) => b.r.ex5 - a.r.ex5).filter((x) => { const ids = x.r.members.map((y) => y.id); if (picked.some((p) => ids.filter((y) => p.has(y)).length >= ids.length * 0.4)) return false; picked.push(new Set(ids)); return true; }).slice(0, 10);
  $('chainHot').innerHTML = hot.length ? hot.map((x) => `<button type="button" class="chain-chip" data-chain="${x.c.code}"><b>${esc(x.g.name)}</b><span class="muted small">${esc(x.c.name)}${x.g.stage ? '・' + esc(x.g.stage) : ''}</span><span class="num up">多漲 ${x.r.ex5.toFixed(1)}%</span>${x.r.before && x.r.before !== 'wide' ? '<span class="tag small">剛轉強</span>' : ''}</button>`).join('') : '<p class="muted small">目前沒有 6 家以上、多數公司一起贏大盤的環節。</p>';
  const sel = $('chainSel');
  if (!sel.options.length) sel.innerHTML = k.chains.list.map((c) => `<option value="${c.code}">${esc(c.name)}</option>`).join('');
  const want = state.chainCode || (k.chains.list.some((c) => c.code === 'D000') ? 'D000' : k.chains.list[0].code);
  sel.value = want;
  const rows = k.all.filter((x) => x.c.code === want);
  const member = (x) => `<li>${trLink(x.id, nameOf(x.id))} <span class="num ${tone(x.r5)}">5 日 ${sPct(x.r5, 1)}</span></li>`;
  let stage = null;
  $('chainBody').innerHTML = rows.length ? `<div class="table-box"><table class="tbl chain-tbl"><thead><tr><th class="l">環節</th><th>家數</th><th>5 日比大盤</th><th>贏大盤的公司</th><th>前三名</th><th>其他公司</th><th>法人 5 日</th><th class="l">5 天前</th><th class="l">現在</th></tr></thead><tbody>${rows.map(({ g, r }) => {
    const head = g.stage !== stage && g.stage ? `<tr class="chain-stage"><td class="l" colspan="9">${esc(g.stage)}</td></tr>` : '';
    stage = g.stage;
    const ex = (v) => (v == null ? '–' : `<span class="${tone(v)}">${sPct(v, 1)}</span>`);
    const subs = (g.subs || []).filter((s) => s.name !== g.name).map((s) => ({ s, r: k.calc(s.ids) })).filter((x) => x.r && x.r.n >= 3).sort((a, b) => b.r.ex5 - a.r.ex5);
    return `${head}<tr><td class="l"><details><summary>${esc(g.name)}</summary><div class="chain-more">${subs.length ? `<p class="small">細項比大盤：${subs.slice(0, 12).map((x) => `${esc(x.s.name)} <span class="num ${tone(x.r.ex5)}">${sPct(x.r.ex5, 1)}</span>`).join('、')}</p>` : ''}<ul>${r.members.slice(0, 24).map(member).join('')}</ul>${r.members.length > 24 ? `<p class="muted small">依成交金額列前 24 家，共 ${r.members.length} 家</p>` : ''}${g.us?.length ? `<p class="muted small">國外同業（官方名單，有些已被併購）：${esc(g.us.join('、'))}</p>` : ''}</div></details></td>
      <td class="num">${r.n}</td><td class="num">${ex(r.ex5)}</td><td class="num">${Math.round(r.up * 100)}%</td><td class="num">${ex(r.leadEx)}</td><td class="num">${ex(r.restEx)}</td><td class="num ${tone(r.amt)}">${yi(r.amt)}</td><td class="l">${r.before === r.state ? '<span class="muted small">相同</span>' : stTag(r.before)}</td><td class="l">${stTag(r.state)}</td></tr>`;
  }).join('')}</tbody></table></div><p class="muted small">前三名是近 20 日成交金額最大的三家。一家公司可能同時在好幾個環節。${k.flow ? '' : '法人資料還在累積，補齊後才會出現法人欄。'}這裡描述的是已經發生的漲跌，不預測下一個輪到誰。</p>` : '<p class="empty">這個產業沒有足夠的行情。</p>';
}
$('chainSel').addEventListener('change', (e) => { state.chainCode = e.target.value; renderChain(); });
$('chainPanel').addEventListener('click', (e) => {
  const c = e.target.closest('[data-chain]');
  if (c) { state.chainCode = c.dataset.chain; renderChain().then(() => $('chainSel').scrollIntoView({ behavior: 'smooth', block: 'center' })); return; }
  const b = e.target.closest('[data-open]');
  if (b) open(b.dataset.open);
});

// ---------- 產業關係：關係圖（lib/group-net.js）、族群圖解（lib/group-map.js、group-ui.js）與官方產業鏈 ----------
// focus：從股票找過來的，圖解裡會標出來。換族群時網址跟著換，重新整理或存書籤都回得來
function mapOpen(name, focus = '') {
  state.mapMode = 'map'; state.mapName = name; state.mapFocus = focus; state.mapAuto = !mapOf(name); // 沒指定族群就看第一檔自選股的
  if (mapOf(name)) history.replaceState(null, '', `#map=${encodeURIComponent(name)}${focus ? `:${focus}` : ''}`);
  setMk('map');
}
// 找一檔股票：有圖解就跳到那一段，沒有就列官方產業鏈的位置
async function mapFind(id) {
  const l = placesOf(id), hit = $('mapHit'), nm = esc(nameOf(id));
  if (l.length) { $('mapQ').value = ''; state.mapJump = true; mapOpen((l.find((x) => x.m.name === state.mapName) || l[0]).m.name, id); return; }
  const seen = new Set(), pos = positions(await loadChains().catch(() => ({ list: [] })), id).filter((p) => !seen.has(posName(p)) && seen.add(posName(p)));
  hit.innerHTML = `${nm} 不在 ${MAPS.length} 個族群圖解裡。${pos.length ? `官方產業鏈的位置：${pos.slice(0, 4).map((p) => `<button type="button" class="link-btn" data-code="${esc(p.code)}">${esc(posName(p))}</button>`).join('、')}` : '官方產業鏈也沒有收錄它。'}`;
  hit.hidden = false; state.mapFocus = id;
  $('mapBody').querySelector('.find')?.classList.remove('find');
  paintMine();
}
// 找過來的那檔在哪幾張圖的哪一段
function paintHit() {
  const id = state.mapFocus, l = id ? placesOf(id) : [];
  $('mapHit').hidden = !l.length;
  if (l.length) $('mapHit').innerHTML = `${esc(nameOf(id))} 在${l.map((x) => `<button type="button" class="link-btn" data-map="${esc(x.m.name)}" data-id="${esc(id)}">${esc(x.m.name)} 第 ${x.i + 1} 段「${esc(x.stage.name)}」</button>`).join('，也在')}`;
}
function paintMine() {
  const ids = state.watch.filter((id) => state.info[id]);
  $('mapMine').innerHTML = ids.length ? `<span class="muted small">你的自選股</span>${mineHTML(ids, { esc, nameOf, focus: state.mapFocus })}` : '';
}
function renderMapPanel() {
  const mode = (state.mapMode ||= 'map');
  $('mapMode').querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.v === mode)));
  $('mapView').hidden = mode !== 'map';
  $('chainPanel').hidden = $('chainNote').hidden = mode !== 'chain';
  $('mapNote').hidden = mode !== 'map';
  if (mode === 'chain') renderChain(); else renderMap();
}
$('mapMode').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) { state.mapMode = b.dataset.v; renderMapPanel(); } });
// 大事拆解每種範本的過去成績，以及近 45 天有沒有發生。只讀已經存下來的，不另外抓新聞
async function eventInfo() {
  state.evHist ||= await loadEventHistory();
  state.evLog ||= await getEventLog();
  const act = activeEvents(state.evLog, state.evHist), out = {};
  for (const ev of EVENTS) out[ev.id] = { rec: record(ev, state.evHist, state.evLog), active: act.find((x) => x.ev.id === ev.id) || null };
  return out;
}
// 公司的月營收年增與近四季毛利率：只讀已經存下來的財報，不另外抓
async function numsNow() {
  const [rev, fq] = await Promise.all([readPrefix('rev:'), readPrefix('fq:')]);
  if (state.numsRev !== rev || state.numsFq !== fq || state.numsInfo !== state.info) { state.nums = coNums(rev, fq, (id) => (state.info[id]?.industries || []).join('、')); state.numsRev = rev; state.numsFq = fq; state.numsInfo = state.info; }
  return state.nums;
}
async function renderMap() {
  const mine = new Set(state.watch), count = mineCount(state.watch);
  const m = (!state.mapAuto && mapOf(state.mapName)) || state.watch.map((id) => mapsWith(id)[0]).find(Boolean) || mapOf('AI 伺服器');
  state.mapName = m.name;
  const mk = state.healthMkt || state.market;
  const top = (k) => {
    const o = { esc, sPct, tone, mine: count, calc: k ? (n) => k.calc(countIds(mapOf(n))) : null };
    const at = $('mapNet').contains(document.activeElement) ? document.activeElement.dataset.map : ''; // 用鍵盤選的，重畫後焦點留在同一格
    $('mapNet').innerHTML = netHTML(m.name, o);
    if (at) $('mapNet').querySelector(`[data-map="${at}"]`)?.focus();
    $('mapRel').innerHTML = relHTML(m.name, o);
  };
  $('mapPick').innerHTML = MAPS.map((x) => `<button type="button" data-map="${esc(x.name)}" aria-pressed="${x === m}">${esc(x.name)}</button>`).join('');
  $('mapDot').hidden = !Object.keys(count).length;
  $('mapName').textContent = `${m.name}：公司之間的上下游`;
  paintMine();
  paintHit();
  top(state.chainCalc?.calc ? state.chainCalc : null); // 關係圖先畫，不等行情
  const [k, events, nums, anns] = await Promise.all([mk?.dates?.length >= 30 ? chainCalc().catch(() => null) : null, eventInfo().catch(() => null), numsNow().catch(() => null), loadCoAnns([...new Set(MAPS.flatMap(idsOf))]).catch(() => null)]); // 行情還沒下載完就先只看文字
  if (state.mapName !== m.name || state.mk !== 'map') return; // 等行情時又換了族群
  if (k) top(k);
  $('mapNote').textContent = k ? `行情 ${md(mk.dates.at(-1))}` : '行情下載完會加上近 5 日強弱';
  $('mapBody').innerHTML = mapHTML(m, { esc, sPct, tone, md, mine, events, calc: k?.calc, nums, anns, focus: state.mapFocus, link: (id) => trLink(id, nameOf(id)) });
  if (state.mapJump) { state.mapJump = false; $('mapBody').querySelector('.find')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
}
$('trCard').addEventListener('click', (e) => {
  const g = e.target.closest('[data-map]');
  if (g) { mapOpen(g.dataset.map); window.scrollTo({ top: 0 }); }
});
$('mapCard').addEventListener('click', (e) => {
  const f = e.target.closest('[data-find]');
  if (f) { mapFind(f.dataset.find); return; }
  const g = e.target.closest('[data-map]');
  if (g) { const id = g.dataset.id || ''; if (id) state.mapJump = true; mapOpen(g.dataset.map, id); return; }
  const c = e.target.closest('[data-code]');
  if (c) { state.chainCode = c.dataset.code; state.mapMode = 'chain'; renderMapPanel(); $('chainPanel').scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
  if (e.target.closest('[data-goto-event]')) { e.preventDefault(); setMk('event'); history.replaceState(null, '', '#event'); window.scrollTo({ top: 0 }); }
});
$('mapNet').addEventListener('keydown', (e) => {
  const g = e.target.closest('[data-map]');
  if (!g || (e.key !== 'Enter' && e.key !== ' ')) return;
  e.preventDefault();
  mapOpen(g.dataset.map);
});
$('mapFind').addEventListener('submit', (e) => {
  e.preventDefault();
  const q = $('mapQ').value.trim(), s = q && rankStocks(Object.entries(state.info).map(([code, v]) => ({ code, name: v.name })), q, 1)[0];
  if (s) mapFind(s.code);
  else if (q) { $('mapHit').textContent = '找不到這檔股票，請輸入代號或名稱。'; $('mapHit').hidden = false; }
});

// ---------- 集團股 ----------
async function renderGroups() {
  const doc = await loadGroups();
  if (!doc.list.length) { $('grpBody').innerHTML = '<p class="empty">集團名單讀取失敗，請重新載入插件。</p>'; return; }
  const m = state.healthMkt || state.market;
  const k = m?.dates?.length >= 30 ? await chainCalc().catch(() => null) : null; // 行情還沒下載完就先只看名單
  const g = (state.grp ||= { sort: 'size', q: '', two: false });
  const rows = groupRows(doc, k?.calc, { minSize: g.two ? 2 : 3, query: g.q, sort: g.sort, nameOf });
  $('grpNote').textContent = `${rows.length} 個集團・持股資料 ${ymd(doc.asOf)}${k ? `・行情 ${md(m.dates.at(-1))}` : ''}`;
  const opt = { nameOf, mine: new Set(state.watch), kindOf: (id) => state.fine?.[id] || (state.info[id]?.industries || []).find((c) => !SKIP_INDUSTRY.test(c)) || '' };
  $('grpBody').innerHTML = rows.length ? rows.map((x) => groupHTML(x, opt)).join('') : '<p class="empty">找不到。這檔可能沒有上市櫃的同集團公司。</p>';
  $('grpSort').querySelector('[data-v="amt"]').disabled = !k?.flow;
}
$('grpQ').addEventListener('input', (e) => { (state.grp ||= { sort: 'size', two: false }).q = e.target.value; renderGroups(); });
$('grpTwo').addEventListener('change', (e) => { (state.grp ||= { sort: 'size', q: '' }).two = e.target.checked; renderGroups(); });
$('grpSort').addEventListener('click', (e) => {
  const b = e.target.closest('[data-v]');
  if (!b) return;
  (state.grp ||= { q: '', two: false }).sort = b.dataset.v;
  $('grpSort').querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  renderGroups();
});

// ---------- 選股台（lib/pick-ui.js） ----------
const picker = initPicker({ market: () => state.healthMkt || state.market, info: () => state.info, watch: () => state.watch, fine: () => state.fine, link: (id, name) => trLink(id, name), open });

// ---------- 大事拆解 ----------
const EV_LABEL = { good: '對的比較多，可能是運氣', few: '次數太少', bad: '沒用' };
const evPct = (v) => (v == null ? '<span class="muted">–</span>' : `<span class="${tone(v)}">${sPct(v, 1)}</span>`);
async function renderEvents({ scan = true, force = false } = {}) {
  state.evHist ||= await loadEventHistory();
  state.evLog = await getEventLog();
  await settle(state.evLog, evMeasure);
  paintEvents();
  paintEvTpl();
  if (!scan) return;
  $('evScan').disabled = true;
  try {
    const r = await scanEvents({ force, onStep: (i, n) => { $('evNote').textContent = `抓新聞中 ${i}／${n}`; } });
    state.evLog = r.log;
    const t = new Date(r.at);
    $('evNote').textContent = `${t.getMonth() + 1}/${t.getDate()} ${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')} 更新${r.failed ? `，有 ${r.failed} 種大事這次沒抓到，半小時後再試` : ''}`;
  } catch (e) { $('evNote').textContent = '這次抓不到新聞，晚點會再試'; }
  $('evScan').disabled = false;
  paintEvents();
}
function evMeasure(ev, date) {
  const m = state.healthMkt || state.market;
  if (!m?.dates || m.dates.length < 25 || !state.fine) return null;
  return measure(m, date, groupIds(ev.hurt, state.fine), groupIds(ev.help, state.fine));
}
const evHas = (side) => side.cats.length || side.ids?.length;
const evSide = (k, side, r, mine) => {
  const list = r?.members?.[k] || [], own = list.filter((x) => mine.has(x.id));
  const show = [...own, ...list.filter((x) => !mine.has(x.id))].slice(0, 10), moved = r && r.now;
  return `<div class="ev-side"><h4>${k === 'hurt' ? '誰直接受傷' : '誰間接受惠'}</h4><p>${esc(side.why)}</p>${evHas(side) ? `${moved?.[k] == null ? '' : `<p class="small">${r.n[k]} 檔平均比全市場 <b>${evPct(moved[k])}</b>（消息前一天到 ${md(r.last)}）</p>`}
    <ul class="ev-stocks">${show.map((x) => `<li>${trLink(x.id, nameOf(x.id))}${mine.has(x.id) ? '<span class="muted small">（自選）</span>' : ''}${moved ? ` <span class="num ${tone(x.r)}">${sPct(x.r, 1)}</span>` : ''}</li>`).join('')}</ul>${list.length > show.length ? `<p class="muted small">另有 ${list.length - show.length} 檔。先列自選股，再列成交金額大的。</p>` : ''}` : ''}</div>`;
};
const evScore = (r) => {
  if (!r) return '<p class="muted small">行情資料不夠，補齊後才能算。</p>';
  if (!r.start) return '<p class="muted small">從下一個交易日的收盤開始算，5 天和 20 天後看結果。</p>';
  const one = (h) => { const x = r['d' + h]; return x ? `${h} 天後：受傷組 ${evPct(x.hurt)}、受惠組 ${evPct(x.help)}，推論<b>${x.spread > 0 ? '正確' : '錯誤'}</b>` : `${h} 天後：還差 ${h - (r.soFar?.days || 0)} 個交易日`; };
  const now = r.soFar && r.soFar.days < 20 ? `<br>到目前 ${r.soFar.days} 天：受傷組 ${evPct(r.soFar.hurt)}、受惠組 ${evPct(r.soFar.help)}` : '';
  return `<p class="small num">從 ${md(r.start)} 收盤起算，和全市場平均比。${now}<br>${one(5)}<br>${one(20)}</p>`;
};
const evRec = (h) => (h.s.n ? `20 天後：過去 ${h.s.n} 次對 ${h.s.win} 次` : '沒有過去成績');
const evNews = (l) => `<ul class="ev-news">${l.map((h) => `<li><a href="${/^https:\/\//.test(h.link || '') ? esc(h.link) : `https://news.google.com/search?q=${encodeURIComponent(h.title)}&hl=zh-TW&gl=TW`}" target="_blank" rel="noopener">${esc(h.title)}</a>${h.source ? ` <span class="muted small">${esc(h.source)}・${md(h.date)}</span>` : ''}</li>`).join('')}</ul>`;
function paintEvents() {
  const all = activeEvents(state.evLog || {}, state.evHist || { templates: {} }), mine = new Set(state.watch);
  const list = all.filter((x) => x.rec.verdict !== 'bad'), off = all.filter((x) => x.rec.verdict === 'bad');
  const was = new Set([...$('evBody').querySelectorAll('details.ev[open]')].map((x) => x.dataset.key)), first = !$('evBody').querySelector('details.ev');
  $('evBody').innerHTML = (list.length ? list.map((x, i) => {
    const { ev } = x, r = evMeasure(ev, x.date), key = ev.id + x.date;
    const own = r ? ['hurt', 'help'].flatMap((k) => r.members[k].filter((y) => mine.has(y.id)).map((y) => `${nameOf(y.id)}（${k === 'hurt' ? '受傷組' : '受惠組'}）`)) : [];
    return `<details class="ev" data-key="${key}"${(first ? i === 0 : was.has(key)) ? ' open' : ''}><summary><b>${esc(ev.name)}</b><span class="muted small num">${md(x.date)}・${x.n} 家媒體</span>${own.length ? '<span class="small">有你的自選股</span>' : ''}<span class="ev-tag">${evRec(x.rec)}</span></summary>
      ${evNews([...(x.heads || []), ...(x.latest || [])].slice(0, 5))}
      ${own.length ? `<p class="small"><b>你的自選股：</b>${esc(own.join('、'))}</p>` : ''}
      <p><b>卡住哪個環節：</b>${esc(ev.stuck)}</p>${eventMapsHTML(ev.id, { esc })}
      <div class="ev-sides">${evSide('hurt', ev.hurt, r, mine)}${evSide('help', ev.help, r, mine)}
        <div class="ev-side"><h4>什麼情況代表推論錯了</h4><ul class="ev-wrong">${ev.wrong.map((w) => `<li>${esc(w)}</li>`).join('')}</ul></div>
        <div class="ev-side"><h4>對答案</h4>${evScore(r)}</div></div>
    </details>`;
  }).join('') : '<p class="empty">近 45 天沒有符合的大事。</p>') + (off.length ? `<h3 class="tr-sub">也發生了，但推論過去沒用</h3><p class="muted small">20 天後的結果沒有比亂猜好，所以只留新聞，不列股票。族群按鈕是讓你看產業關係，不是推論。</p>${off.map((x) => `<div class="ev-off"><p><b>${esc(x.ev.name)}</b> <span class="muted small num">${md(x.date)}・${x.n} 家媒體・${evRec(x.rec)}</span></p>${evNews((x.heads || []).slice(0, 2))}${eventMapsHTML(x.ev.id, { esc })}</div>`).join('')}` : '');
}
function paintEvTpl() {
  const h = state.evHist;
  if (!h?.from) { $('evTplNote').textContent = ''; return; }
  const a = h.total.now, b = h.total.d20, pc = (x) => Math.round((x.win / x.n) * 100);
  $('evWarn').innerHTML = `<b>用來看懂新聞，不要當買進訊號：</b>過去 ${a.n} 次大事，推論方向在消息當下對了 ${pc(a)}%，但看到新聞隔天才買，20 個交易日後只對 ${pc(b)}%。`;
  $('evTplNote').innerHTML = `用 ${h.from.slice(0, 4)} 年以來真的發生過的 ${a.n} 次大事檢查。從消息前一天到隔天收盤，推論方向對了 <b>${a.win} 次（${pc(a)}%）</b>；但等到下一個交易日收盤才買，20 個交易日後只對 <b>${b.win}／${b.n} 次（${pc(b)}%）</b>，和丟銅板差不多。報酬都是和全市場平均比，沒扣交易成本。點名稱看推論和每一次的結果。`;
  const ord = { good: 0, few: 1, bad: 2 };
  $('evTpl').innerHTML = EVENTS.map((ev) => ({ ev, ...record(ev, h, state.evLog) })).sort((x, y) => ord[x.verdict] - ord[y.verdict] || (y.s.mean ?? -99) - (x.s.mean ?? -99)).map(({ ev, s, s0, verdict: v }) => `<tr data-ev="${ev.id}"${state.evOne === ev.id ? ' class="self"' : ''}><td class="l"><button type="button" class="nm linklike">${esc(ev.name)}</button></td><td>${s0.n ? `${s0.win}／${s0.n}` : '–'}</td><td>${s.n ? `${s.win}／${s.n}` : '–'}</td><td>${evPct(s.hurt)}</td><td>${evPct(s.help)}</td><td>${evPct(s.n ? s.mean : null)}</td><td class="l">${EV_LABEL[v]}</td></tr>`).join('');
  const ev = EVENTS.find((x) => x.id === state.evOne);
  if (!ev) { $('evOne').innerHTML = ''; return; }
  const t = record(ev, h, state.evLog), side = (s) => `${esc(s.why)}${evHas(s) ? `（${esc([...s.cats, ...(s.ids || []).slice(0, 6).map(nameOf)].join('、'))}${(s.ids || []).length > 6 ? '等' : ''}）` : ''}`;
  $('evOne').innerHTML = `<h3 class="tr-sub">${esc(ev.name)}</h3><p><b>卡住：</b>${esc(ev.stuck)}<br><b>受傷：</b>${side(ev.hurt)}<br><b>受惠：</b>${side(ev.help)}<br><b>推論錯了的情況：</b>${esc(ev.wrong.join('；'))}<br><b>哪些日子算：</b>${esc(t.how)}</p>
    <div class="tbl-wrap"><table class="tbl num"><thead><tr><th class="l">日期</th><th class="l">發生什麼</th><th>當下相差</th><th>20 天受傷組</th><th>20 天受惠組</th><th>20 天相差</th></tr></thead><tbody>${t.events.slice().reverse().map((e) => `<tr><td class="l">${e.date.replaceAll('-', '/')}</td><td class="l ev-title">${esc(e.what)}</td><td>${evPct(e.now?.spread)}</td><td>${evPct(e.d20?.hurt)}</td><td>${evPct(e.d20?.help)}</td><td>${evPct(e.d20?.spread)}</td></tr>`).join('')}</tbody></table></div>`;
}
$('evScan').addEventListener('click', () => renderEvents({ force: true }));
$('evTpl').addEventListener('click', (e) => { const tr = e.target.closest('[data-ev]'); if (tr) { state.evOne = state.evOne === tr.dataset.ev ? null : tr.dataset.ev; paintEvTpl(); if (state.evOne) $('evOne').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } });
$('evBody').addEventListener('click', (e) => { const g = e.target.closest('[data-map]'); if (g) { mapOpen(g.dataset.map); window.scrollTo({ top: 0 }); return; } const b = e.target.closest('[data-open]'); if (b) open(b.dataset.open); });

// ---------- 大盤體質明細與資料品質 ----------
function renderHealth(m = state.healthMkt || state.market) {
  if (!m?.dates?.length) return;
  state.healthMkt = m;
  const bs = breadthSeries(m);
  const b = breadthSummary(bs);
  const r = regime(bs);
  let d = null;
  try { d = marketDepth(m); } catch (e) { /* 只少三格 */ }
  const expected = new Date(lastReadyTime()).toISOString().slice(0, 10);
  const q = marketDataQuality(m, { isClosed: (d) => !!closedName(d), expected });
  $('healthDate').textContent = `資料日期 ${md(q.date)}`;
  const item = (k, v, s) => `<div class="health-item"><span class="muted small">${k}</span><b class="num">${v}</b><span class="muted small num">${s}</span></div>`;
  $('healthBody').innerHTML = !b || !r ? '<p class="muted small">至少要 21 個交易日的行情才能計算。</p>' : [
    item('大盤體質', `<span class="${r.tone}">${esc(r.label)}</span>`, '看月線、新高新低、5 日變化'),
    item('站上月線', `${b.above.toFixed(0)}%`, b.change5 == null ? '還不能和 5 天前比' : `比 5 天前${b.change5 >= 0 ? '多' : '少'} ${Math.abs(b.change5).toFixed(0)} 個百分點`),
    item('上漲／下跌', `<span class="up">${b.adv}</span>／<span class="down">${b.dec}</span>`, `平盤 ${b.flat} 檔`),
    d ? item('站上 5 日／60 日線', `${d.above5 == null ? '–' : d.above5.toFixed(0) + '%'}／${d.above60 == null ? '–' : d.above60.toFixed(0) + '%'}`, d.above5 != null && d.above60 != null ? (d.above5 - d.above60 > 15 ? '短線比中線強，反彈中' : d.above60 - d.above5 > 15 ? '短線比中線弱，拉回中' : '短線和中線差不多') : '天數不足') : '',
    d?.top10 != null ? item('成交集中度', `前 10 檔 ${d.top10.toFixed(0)}%`, `前 50 檔 ${d.top50.toFixed(0)}%・近期平均 ${d.usual10.toFixed(0)}%`) : '',
    d?.vol != null ? item('市場波動', d.volPct == null ? '歷史不足' : d.volPct >= 80 ? '偏高' : d.volPct <= 20 ? '偏低' : '普通', `年化 ${d.vol.toFixed(0)}%${d.volPct == null ? '' : `，高於近 ${d.volDays} 天的 ${Math.round(d.volPct)}%`}`) : '',
    item('創 20 日新高／新低', `<span class="up">${b.nh}</span>／<span class="down">${b.nl}</span>`, `共計算 ${b.n} 檔`),
  ].join('');
  $('healthNote').className = q.status === 'warning' ? 'health-note warn' : 'health-note muted small';
  $('healthNote').textContent = q.status === 'warning'
    ? `資料有缺：${q.issues.join('；')}。下次打開會自動重抓，補齊前上面的數字可能不準。`
    : `資料完整：最近 ${q.days} 個交易日都有，最新一天 ${q.stocks} 檔。`;
}

async function init() {
  loadThemes(async (u) => { const r = await fetchWithTimeout(u, { cache: 'no-cache' }, 15_000); if (!r.ok) throw new Error(r.status); return r.json(); }).then((d) => { state.themes = d; renderThemes(); if (state.ww && !state.ww.err) loadWatch(); });
  const { convention } = await getSettings();
  document.documentElement.dataset.convention = convention;
  [state.watch, state.observe, state.kws] = await Promise.all([getWatchlist(), getObserve(), getKeywords()]);
  try { state.info = await getStockInfo(); } catch (e) { state.info = {}; }
  $('stockList').innerHTML = Object.keys(state.info).filter((id) => /^\d{4}$/.test(id)).map((id) => `<option value="${id} ${esc(state.info[id].name)}"></option>`).join('');
  installStockSuggest();
  renderThemes();
  state.market = await readMarket();
  try { await loadBuiltin(); state.fine = fineAll((await chrome.storage.sync.get('clsOverride')).clsOverride || {}); } catch (e) { state.fine = null; }
  state.clsOv = (await chrome.storage.sync.get('clsOverride')).clsOverride || {};
  state.ui = (await chrome.storage.local.get('uiCollapsed')).uiCollapsed || {};
  renderHealth();
  initHolidays().then(() => { renderHealth(); renderThemes(); }).catch(() => { /* 沒有休市表就只看週末 */ });
  renderAnomaly();
  renderRotation();
  sectorsUI.render();
  renderThemes();
  if (!$('secPick').hidden) picker.render(); // 從連結直接開「選股」時，行情這時才讀到
  loadWatch();
  await build();
  // 全市場行情若不是最新，背景補齊後重算股價反應
  ensureMarket().then((m) => { renderHealth(m); renderAnomaly(m); if (m.dates.at(-1) !== state.market?.dates?.at(-1)) { state.market = m; state.gaps = null; build(); renderRotation(); sectorsUI.render(); renderThemes(); if (!$('secPick').hidden) picker.render(); } }).catch(() => {});
}
init();

// 題材輪動下方的提示：跳到題材雷達的「可能的新族群」
$('rotGap').addEventListener('click', (e) => {
  if (!e.target.closest('[data-gaps]')) return;
  setTr('check');
  $('trCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
});

// ---------- 族群與法人（3.0 從收盤速覽搬來） ----------
const sectorsUI = initSectorsUI({
  state,
  stockLink: (id, name) => `<a href="dashboard.html#${esc(id)}" class="stock-link">${esc(name || id)}</a>`,
  saveUi: (k, v) => { state.ui ||= {}; state.ui[k] = v; chrome.storage.local.set({ uiCollapsed: state.ui }).catch(() => {}); },
});

// ---------- 選股：選股台、今天可以注意 ----------
$('pickTabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-pk]');
  if (!b) return;
  $('pickTabs').querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  document.querySelectorAll('[data-pk-panel]').forEach((p) => { p.hidden = p.dataset.pkPanel !== b.dataset.pk; });
  if (b.dataset.pk === 'lab') picker.render();
});
// ---------- 分頁：市場（大盤與異常、大事拆解、題材與集團、選股、公告）與產業關係 ----------
const HEAD = { market: ['MARKET', '市場'], map: ['INDUSTRY', '產業關係'] };
function setMk(t) {
  state.mk = t;
  const map = t === 'map';
  document.querySelectorAll('[data-mk-panel]').forEach((p) => { p.hidden = p.dataset.mkPanel !== t; });
  document.querySelectorAll('#mkTabs [data-mk]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.mk === t)));
  // 產業關係是主要頁面之一，只是和市場共用同一份行情與程式
  $('mkTabs').hidden = map;
  document.querySelectorAll('.pages a[data-page="radar"], .pages a[data-page="map"]').forEach((a) => { if ((a.dataset.page === 'map') === map) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  $('asof').hidden = $('status').hidden = map; // 這兩個是公告的日期和則數，產業關係自己有行情日期
  const [eye, name] = HEAD[map ? 'map' : 'market'];
  document.querySelector('.eyebrow').textContent = eye;
  document.querySelector('h1').firstChild.textContent = `${name} `;
  document.title = `${name}・台股收盤速覽`;
  if (t === 'event') renderEvents();
  if (t === 'pick') picker.render();
  if (map) renderMapPanel();
  if (t === 'theme') { renderThemes(); window.dispatchEvent(new Event('resize')); } // 藏起來時寬度是 0，切過來再畫
}
$('mkTabs').addEventListener('click', (e) => { const b = e.target.closest('[data-mk]'); if (b) { setMk(b.dataset.mk); history.replaceState(null, '', '#' + b.dataset.mk); } });
document.querySelector('.pages').addEventListener('click', (e) => { // 市場和產業關係之間直接切換，不重新載入
  const a = e.target.closest('a[data-page="radar"], a[data-page="map"]');
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  if (a.dataset.page === 'map') { mapOpen(state.mapName || ''); if (!state.mapName) history.replaceState(null, '', '#map'); } else { setMk('market'); history.replaceState(null, '', 'radar.html'); }
  window.scrollTo({ top: 0 });
});
// 從別頁連過來：#map（=族群名稱，可再加 :股票代號）、#chain=產業鏈代碼、#group=股票代號、#pick=選股分頁，或分頁名稱
function route() {
  const [hk, hv] = location.hash.slice(1).split('=');
  if (hk === 'chain' && /^[0-9A-Z]{4}$/.test(hv || '')) { state.chainCode = hv; state.mapMode = 'chain'; setMk('map'); }
  else if (hk === 'map') { const p = parseMapHash(hv); state.mapJump = !!p.id; mapOpen(p.name, p.id); }
  else if (hk === 'group' && /^[0-9A-Z]{4,6}$/.test(hv || '')) { state.grp = { sort: 'size', two: false, q: hv }; $('grpQ').value = hv; setMk('theme'); setTr('groups'); }
  else if (hk === 'pick' || hk === 'secPick') { if (hv && hv !== 'ww') picker.setPreset(hv); setMk('pick'); if (hv === 'ww') $('pickTabs').querySelector('[data-pk="ww"]').click(); } // #pick=plan、rev、cheap、avoid 直接開那組條件；以前的選股方式一律開選股台
  else if (hk === 'impactSec') { setMk('news'); $('impactSec').scrollIntoView({ block: 'start' }); }
  else if (['market', 'theme', 'news', 'event'].includes(hk)) setMk(hk);
}
setTimeout(route, 0);
window.addEventListener('hashchange', route);
