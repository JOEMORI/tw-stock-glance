// ETF 頁：找 ETF、看成分與調整、比較兩檔、合起來看、配息日曆。資料由 GitHub 每晚整理，插件只讀整理好的檔。
import { initScale } from './lib/ui.js';
import { initShell } from './lib/shell.js';
import { $, esc, md } from './lib/format.js';
import { getStockInfo, loadDividends } from './lib/api.js';
import { getWatchlist, getSettings } from './lib/storage.js';
import { getHoldings } from './lib/tracking.js';
import { readMarket, tstToday } from './lib/market.js';
import { loadRemote, stampHTML } from './lib/remote.js';
import { rankStocks } from './lib/stock-suggest.js';
import { row, search, merge, isEtf, creations } from './lib/etf.js';
import { findHTML, oneHTML, compareHTML, mixHTML, divHTML, reviewHTML } from './lib/etf-ui.js';
initScale(); initShell();
const S = { list: [], by: {}, w: {}, bad: {}, hist: {}, div: {}, info: {}, mine: new Set(), tab: 'find', n: 60, one: '', a: '', b: '', parts: null, base: [], dv: 'mine' };
const nameOf = (id) => S.by[id]?.name || S.info[id]?.name || id, catOf = (id) => (S.info[id]?.industries?.[0] || '').replace(/工業$|業$/, '') || (isEtf(id) ? 'ETF（未拆解）' : '');
// 輸入框：代號、名稱、「0050 元大台灣50」都可以
function resolve(q, { stock = false } = {}) {
  const t = String(q || '').trim().toUpperCase(); if (!t) return null; const code = t.split(/\s/)[0]; if (S.by[code] || (stock && S.info[code])) return code;
  const l = [...S.list.map((x) => ({ code: x.id, name: x.name })), ...(stock ? Object.entries(S.info).filter(([id]) => /^[1-9]\d{3}$/.test(id)).map(([id, x]) => ({ code: id, name: x.name })) : [])];
  return l.find((x) => x.name === t)?.code || rankStocks(l, t, 1)[0]?.code || null;
}
const say = (t) => { $('status').textContent = t || ''; };
function paintFind() {
  const f = $('fForm').elements, q = f.holds.value.trim(), h = q ? resolve(q, { stock: true }) : '';
  if (q && (!h || isEtf(h))) { $('fNote').textContent = `找不到「${q}」這檔股票`; $('fBody').innerHTML = ''; return; }
  const l = search(S.list, { q: f.q.value, kind: f.kind.value, holds: h, w: S.w, sort: f.sort.value, flow: (id) => creations(S.hist[id], 5)?.v });
  $('fNote').innerHTML = `${h ? `裡面有 ${esc(nameOf(h))} 的 ETF ${l.length} 檔（只查得到台股 ETF）` : `${l.length} 檔`}　${stampHTML({ d: S.date, at: S.at, src: '證交所', url: 'https://mis.twse.com.tw/stock/etf_nav.jsp?ex=tse' }, { esc })}`;
  $('fBody').innerHTML = findHTML(l, { n: S.n, hist: S.hist, w: S.w, holds: h, mine: S.mine });
}
async function paintOne() {
  const x = S.by[S.one]; if (!x) { $('oBody').innerHTML = '<p class="empty">選一檔 ETF。</p>'; return; }
  $('oForm').elements.id.value = `${x.id} ${x.name}`;
  const draw = (divOld) => { $('oBody').innerHTML = oneHTML({ ...x, date: S.date }, { h: S.w[x.id], bad: S.bad[x.id], hist: S.hist[x.id], div: S.div[x.id], divOld, catOf, nameOf, mine: S.mine, at: S.at }); };
  draw(S.old?.[x.id]); if (S.old?.[x.id]) return;
  const l = await loadDividends(x.id).then((d) => (d || []).map((r) => ({ date: r.cashDate || r.date, cash: r.cash })).filter((r) => r.date && r.cash > 0)).catch(() => []); (S.old ||= {})[x.id] = l; if (S.one === x.id && l.length) draw(l);
}
function paintCompare() {
  const a = S.by[S.a], b = S.by[S.b], f = $('cForm').elements; if (a) f.a.value = `${a.id} ${a.name}`; if (b) f.b.value = `${b.id} ${b.name}`;
  $('cBody').innerHTML = !a || !b ? '<p class="empty">選兩檔 ETF，看有多少是重複買的。</p>' : a === b ? '<p class="empty">兩檔一樣，換一檔。</p>' : compareHTML(a, b, S.w[a.id], S.w[b.id], { nameOf, mine: S.mine });
}
function paintMix() {
  const P = (S.parts ||= S.base.map((x) => ({ ...x }))), same = JSON.stringify(P) === JSON.stringify(S.base);
  $('mRows').innerHTML = P.length ? `<ul class="et-parts">${P.map((x, i) => `<li><span>${esc(nameOf(x.id))} <small class="muted">${esc(x.id)}</small></span><label class="sr" for="mA${i}">${esc(nameOf(x.id))} 金額</label><input id="mA${i}" data-i="${i}" type="number" min="0" step="1" value="${Math.round(x.amt)}"> 元 <button type="button" class="del" data-x="${i}" aria-label="拿掉 ${esc(nameOf(x.id))}">×</button></li>`).join('')}</ul>${S.missing?.length ? `<p class="muted small">沒有收盤價所以沒帶入：${S.missing.map((id) => esc(nameOf(id))).join('、')}</p>` : ''}` : '';
  $('mBody').innerHTML = mixHTML(merge(P, S.w), same || !S.base.length ? null : merge(S.base, S.w), { nameOf, catOf, etfName: nameOf });
}
function paintDiv() {
  $('dSeg').querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === S.dv)));
  const l = Object.entries(S.div).flatMap(([id, r]) => r.map(([d, c]) => ({ id, d, c, name: nameOf(id) }))); $('dBody').innerHTML = divHTML(l, { today: tstToday(), etfOf: (id) => S.by[id], mine: S.mine, all: S.dv === 'all' });
}
async function paintRev() { S.idx ??= (await loadRemote('world').catch(() => null))?.v?.idx || false; $('rBody').innerHTML = reviewHTML(S.idx, { today: tstToday(), list: S.list, nameOf, mine: S.mine, q: $('rForm').elements.q.value }); }
const PAINT = { find: paintFind, one: paintOne, compare: paintCompare, mix: paintMix, div: paintDiv, rev: paintRev };
function setTab(t, push = true) {
  S.tab = t; document.querySelectorAll('#etTabs [data-t]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.t === t))); document.querySelectorAll('[data-p]').forEach((p) => { p.hidden = p.dataset.p !== t; });
  if (push) history.replaceState(null, '', `#${t}${t === 'one' && S.one ? `=${S.one}` : t === 'compare' && S.a && S.b ? `=${S.a},${S.b}` : ''}`);
  if (S.list.length) PAINT[t]();
}
function route() {
  const [k, v] = decodeURIComponent(location.hash.slice(1)).split('=');
  if (isEtf(k)) { S.one = k; setTab('one'); return; }
  if (k === 'one' && v) S.one = v.toUpperCase(); if (k === 'compare' && v) [S.a, S.b] = v.toUpperCase().split(','); if (k === 'find' && v) $('fForm').elements.holds.value = v;
  setTab(PAINT[k] ? k : 'find', false);
}
const openOne = (id) => { S.one = id; setTab('one'); window.scrollTo({ top: 0 }); };
$('etTabs').addEventListener('click', (e) => { const b = e.target.closest('[data-t]'); if (b) setTab(b.dataset.t); });
$('fForm').addEventListener('input', () => { S.n = 60; if (S.list.length) paintFind(); });
$('fForm').addEventListener('submit', (e) => e.preventDefault());
document.addEventListener('click', (e) => {
  const g = e.target.closest('[data-etf]'); if (g) { openOne(g.dataset.etf); return; }
  const c = e.target.closest('[data-cmp]'); if (c) { S.a = c.dataset.cmp; if (S.b === S.a) S.b = S.a === '0050' ? '0056' : '0050'; setTab('compare'); window.scrollTo({ top: 0 }); return; }
  if (e.target.closest('[data-more]')) { S.n += 60; paintFind(); } const all = e.target.closest('[data-all]'); if (all) { all.previousElementSibling.querySelectorAll('tr[hidden]').forEach((r) => { r.hidden = false; }); all.remove(); }
  const x = e.target.closest('[data-x]'); if (x) { S.parts.splice(+x.dataset.x, 1); paintMix(); }
});
$('rForm').addEventListener('input', () => { if (S.list.length) paintRev(); }); $('rForm').addEventListener('submit', (e) => e.preventDefault());
$('oForm').addEventListener('submit', (e) => { e.preventDefault(); const id = resolve(e.target.elements.id.value); if (!id) return say('找不到這檔 ETF'); say(''); openOne(id); });
$('oForm').elements.id.addEventListener('change', (e) => { if (S.by[e.target.value.split(' ')[0]]) $('oForm').requestSubmit(); });
$('cForm').addEventListener('submit', (e) => { e.preventDefault(); const f = e.target.elements, a = resolve(f.a.value), b = resolve(f.b.value); if (!a || !b) return say('找不到這檔 ETF'); say(''); [S.a, S.b] = [a, b]; setTab('compare'); });
$('mRows').addEventListener('change', (e) => { const i = e.target.dataset.i; if (i != null) { S.parts[+i].amt = Math.max(0, +e.target.value || 0); paintMix(); } });
$('mForm').addEventListener('submit', (e) => { e.preventDefault(); const f = e.target.elements, id = resolve(f.id.value, { stock: true }), amt = +f.amt.value; if (!id) return say('找不到這檔'); if (!(amt > 0)) return say('金額要大於 0'); say(''); const o = S.parts.find((x) => x.id === id); if (o) o.amt += amt; else S.parts.push({ id, amt }); f.id.value = ''; paintMix(); });
$('mReset').addEventListener('click', () => { S.parts = null; paintMix(); });
$('dSeg').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) { S.dv = b.dataset.v; paintDiv(); } });
$('refresh').addEventListener('click', () => init(true));
window.addEventListener('hashchange', route);

async function init(force = false) {
  if (force) { S.idx = null; await loadRemote('world', { force }).catch(() => null); }
  document.documentElement.dataset.convention = (await getSettings()).convention;
  // 股票名稱第一次要向交易所下載，可能要十幾秒：先畫，名稱到了再補一次
  const names = getStockInfo().catch(() => ({})), quick = await Promise.race([names, new Promise((r) => setTimeout(r, 600, null))]);
  const [e, h, w, watch, holds, market] = await Promise.all([loadRemote('etf', { force }), loadRemote('etf-hist', { force }), loadRemote('etf-w', { force }), getWatchlist(), getHoldings().catch(() => []), readMarket().catch(() => null)]);
  S.info = quick || {}; if (!quick) names.then((x) => { S.info = x || {}; if (S.list.length) PAINT[S.tab](); });
  if (!e) { document.querySelectorAll('#fBody, #oBody, #cBody, #mBody, #dBody').forEach((x) => { x.innerHTML = '<p class="empty">ETF 資料暫時連不上，等一下按「重新整理」。</p>'; }); route(); return; }
  Object.assign(S, { list: e.v.list.map(row), date: e.v.date, at: e.v.at, hist: h?.v.hist || {}, div: h?.v.div || {}, w: w?.v.w || {}, bad: w?.v.bad || {} }); S.by = Object.fromEntries(S.list.map((x) => [x.id, x]));
  S.mine = new Set([...watch, ...holds.map((x) => x.id)]); $('asof').textContent = S.date.replaceAll('-', '/'); if (e.old) say(`這次沒連上，用 ${md(S.date)} 的資料`);
  $('etfList').innerHTML = S.list.map((x) => `<option value="${esc(x.id)} ${esc(x.name)}"></option>`).join('');
  const px = (id) => S.by[id]?.price || market?.prices?.at(-1)?.[id]?.[0], g = {}; for (const x of holds) g[x.id] = (g[x.id] || 0) + +x.shares; S.missing = Object.keys(g).filter((id) => !(px(id) > 0)); S.base = Object.entries(g).filter(([id]) => px(id) > 0).map(([id, n]) => ({ id, amt: Math.round(n * px(id)) }));
  const own = [...S.mine].filter((id) => S.by[id] && S.w[id]); S.one ||= own[0] || '0050'; S.a ||= own[0] || '0050'; S.b ||= own[1] || (S.a === '0056' ? '0050' : '0056');
  route();
}
init().catch((e) => say(`載入失敗：${e.message}`));
