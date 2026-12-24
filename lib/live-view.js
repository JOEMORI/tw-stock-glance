// 盤中的畫面片段：側邊欄、浮動小窗、盤中頁共用，三個地方的說法才會一樣。只回傳 HTML 字串，可在 Node 測試。
import { esc, fmtP, sPct, tone, md } from './format.js';
import { sparkSVG } from './intraday.js';
import { whyLive, whyParts, whyText, pastText, nightText } from './live-calc.js';

const hm = (t) => new Date(t + 8 * 3600e3).toISOString().slice(11, 16);
const link = (id, name) => `<a href="dashboard.html#${esc(id)}" data-go="${esc(id)}">${esc(name)}</a>`;
const chg = (v, dg = 2) => `<span class="lv-chg ${tone(v)}">${v > 0 ? '▲' : v < 0 ? '▼' : ''} ${sPct(v, dg).replace(/^[+−]/, '')}</span>`;
const pctOf = (q) => (q?.price && q.prev ? (q.price / q.prev - 1) * 100 : null);

// ---------- 大盤 ----------
export function indexHTML(q = {}, fut = null) {
  const one = (label, price, pct, sub = '') => (price == null ? '' : `<div class="lv-ix"><span class="lv-ixl">${label}${sub ? ` <span class="muted">${sub}</span>` : ''}</span><b class="num">${price.toLocaleString('en-US', { maximumFractionDigits: price > 5000 ? 0 : 2 })}</b>${chg(pct)}</div>`);
  return one('加權', q.t00?.price, pctOf(q.t00)) + one('櫃買', q.o00?.price, pctOf(q.o00)) + (fut?.price ? one('台指期', fut.price, fut.pct, fut.night ? '夜盤' : '') : '');
}

// ---------- 一檔 ----------
export const orderRows = (rows) => rows.slice().sort((a, b) => (a.events?.[0]?.pri ?? 9) - (b.events?.[0]?.pri ?? 9) || (b.holding ? 1 : 0) - (a.holding ? 1 : 0) || Math.abs(b.chgPct ?? 0) - Math.abs(a.chgPct ?? 0));
export function rowHTML(r, { base = null, idx = null, pts = [], past = true } = {}) {
  const head = `<div class="lv-h"><span class="lv-n">${link(r.id, r.name)} <span class="muted small num">${esc(r.id)}${r.holding ? '・持股' : ''}</span></span>`;
  if (r.wait) return `<li class="lv-r">${head}<span class="muted small">尚未成交</span></div></li>`;
  const w = whyLive(r.chgPct, base, r.id, idx), ev = r.events || [], pri = ev[0]?.pri;
  const curve = pts.length >= 2 ? `<span class="lv-c">${sparkSVG(pts, { prev: r.prev, w: 90, h: 26 })}</span>` : '';
  const why = w ? `<span class="lv-w num">${whyParts(w).map((x) => `<span>${x}</span>`).join(' ')}${whyText(w) ? `<br>${esc(whyText(w))}` : ''}</span>` : '';
  const hint = past ? ev.map(pastText).find(Boolean) || '' : '';
  const msg = ev.length ? `<div class="lv-e p${Math.min(pri, 4)}">${ev.map((e) => esc(e.t)).join('、')}${hint ? `<span class="lv-p">${esc(hint)}</span>` : ''}</div>` : r.pos ? `<div class="lv-pos num">${esc(r.pos)}</div>` : '';
  return `<li class="lv-r${pri <= 2 ? ' hot' + pri : ''}">${head}<span class="lv-px num"><b>${fmtP(r.price)}</b>${chg(r.chgPct)}</span></div>${curve || why ? `<div class="lv-m">${curve}${why}</div>` : ''}${msg}</li>`;
}

// ---------- 開盤前 ----------
// 全部股票的試撮：會碰到你的價位的排前面
export function preHTML(rows, fut) {
  const live = orderRows(rows.filter((r) => !r.wait)), hit = live.filter((r) => r.events.length), n = rows.length - live.length;
  const head = fut?.pct != null ? `台指期${fut.night ? '夜盤' : ''} ${sPct(fut.pct, 2)}。${fut.night ? nightText(fut.pct) + '。' : ''}` : '';
  if (!live.length) return `<p class="lv-say">${esc(head)}</p><p class="muted small">還沒有試撮價。8 點 30 分起，交易所每幾秒公布一次。</p>`;
  const li = (r) => `<li><span class="lv-n">${link(r.id, r.name)}${r.holding ? ' <span class="muted small">持股</span>' : ''}</span><span class="num">${fmtP(r.price)}</span>${chg(r.chgPct, 1)}${r.events.length ? `<span class="lv-e p${Math.min(r.events[0].pri, 4)}">${r.events.map((e) => esc(e.t)).join('、')}</span>` : ''}</li>`;
  return `<p class="lv-say">${esc(head)}${hit.length ? `照試撮價開盤的話，${hit.length} 檔會碰到支撐、壓力或你設的價位。` : '照試撮價開盤的話，都不會碰到你的價位。'}</p><ul class="lv-pre">${live.map(li).join('')}</ul><p class="muted small">${n ? `${n} 檔還沒有試撮價。` : ''}試撮會變，掛單在 9 點前都可能抽掉，以開盤價為準。</p>`;
}

// ---------- 盤中記事 ----------
export function logHTML(log, { head = true } = {}) {
  const l = log?.items || [], say = head && log?.summary ? `<p class="lv-say">${esc(log.summary)}</p>` : '';
  if (!l.length) return say || '<p class="muted small">還沒有紀錄。</p>';
  return `${say}<ol class="lv-log">${l.map((x) => `<li class="p${Math.min(x.pri, 4)}"><time class="num">${hm(x.t)}</time><span>${x.id === 't00' ? `<b>${esc(x.name)}</b>` : link(x.id, x.name)} ${esc(x.text)}</span></li>`).join('')}</ol>`;
}

// ---------- 浮動小窗 ----------
// 只放一眼要看的：大盤、台指期、最該看的幾檔、最新一則記事
export function pipHTML({ q = {}, fut, rows = [], base, idx, log, time = '', note = '' }, max = 6) {
  const li = orderRows(rows.filter((r) => !r.wait)).slice(0, max).map((r) => {
    const w = whyText(whyLive(r.chgPct, base, r.id, idx)), e = r.events?.[0];
    return `<li><div class="lv-h"><span class="lv-n">${esc(r.name)}</span><span class="lv-px num"><b>${fmtP(r.price)}</b>${chg(r.chgPct)}</span></div>${e || w ? `<div class="lv-e${e ? ' p' + Math.min(e.pri, 4) : ''}">${esc(e ? e.t : w)}</div>` : ''}</li>`;
  }).join('');
  const x = log?.items?.[0];
  return `<div class="pip-ix">${indexHTML(q, fut)}</div><ul class="pip-l">${li}</ul>${x ? `<p class="pip-x"><time class="num">${hm(x.t)}</time> ${esc(x.name)} ${esc(x.text)}</p>` : ''}<p class="pip-t muted num">${esc(note || time)}</p>`;
}
export const dayText = (D) => md(D);
