// 計畫與持股頁的另外兩個分頁：曝險與股息（#risk）、決策檢討（#review）。資料只存這台電腦
import { $, esc, sPct, tone, fmtInt, fmtP, sInt } from './lib/format.js';
import { getHoldings, getPlans, getPlanLog } from './lib/tracking.js';
import { getStockInfo } from './lib/api.js';
import { readMarket, tstToday } from './lib/market.js';
import { loadRemote } from './lib/remote.js';
import { collectExRights } from './lib/exright.js';
import { loadGroups } from './lib/groups.js';
import { merge, row, byYear, isEtf } from './lib/etf.js';
import { mixHTML } from './lib/etf-ui.js';
import { clusters, themeSets, clientSets, realized, reviewStats, upcoming } from './lib/hold.js';
const S = { edit: '', prefill: null }, L = chrome.storage.local, nameOf = (id) => S.by?.[id]?.name || S.info?.[id]?.name || id, catOf = (id) => (S.info?.[id]?.industries?.[0] || '').replace(/工業$|業$/, '');
const co = (id) => `<a href="${isEtf(id) ? 'etf.html' : 'dashboard.html'}#${esc(id)}">${esc(nameOf(id))}</a>`;
const put = (k, fn) => (navigator.locks ? navigator.locks.request(`${k}:write`, () => save(k, fn)) : save(k, fn)); async function save(k, fn) { const v = fn((await L.get(k))[k] || []); await L.set({ [k]: v }); S[k] = v; }
const DATE = /^\d{4}-\d\d-\d\d$/;
async function load() {
  const [holds, info, m, e, w, d] = await Promise.all([getHoldings().catch(() => []), S.info && Object.keys(S.info).length ? S.info : Promise.race([getStockInfo().catch(() => ({})), new Promise((r) => setTimeout(r, 4000, {}))]), readMarket().catch(() => null), loadRemote('etf').catch(() => null), loadRemote('etf-w').catch(() => null), L.get(['receipts', 'decisions'])]);
  Object.assign(S, { holds, info, by: Object.fromEntries((e?.v.list || []).map((r) => [r[0], row(r)])), w: w?.v.w || {}, receipts: d.receipts || [], decisions: d.decisions || [], px: (id) => m?.prices?.at(-1)?.[id]?.[0] || S.by[id]?.price || null });
}
const bars = (l, max) => l.slice(0, 8).map((g) => `<div class="et-ind"><span title="${g.ids.map((id) => esc(nameOf(id))).join('、')}">${esc(g.name)}</span><span class="et-bar"><i style="width:${(g.pct / max) * 100}%"></i></span><b class="num">${g.pct.toFixed(1)}%</b></div>`).join('') || '<p class="muted small">沒有。</p>';
async function paintRisk() {
  await load(); const g = {}; for (const h of S.holds) g[h.id] = (g[h.id] || 0) + +h.shares;
  const miss = Object.keys(g).filter((id) => !S.px(id)), m = merge(Object.entries(g).filter(([id]) => S.px(id)).map(([id, n]) => ({ id, amt: n * S.px(id) })), S.w), groups = await loadGroups().catch(() => null);
  const th = clusters(m.rows, themeSets()), cl = clusters(m.rows, clientSets()), gr = clusters(m.rows, (groups?.list || []).map((x) => ({ name: x.name, ids: x.members.map((y) => y.id) })).filter((x) => x.ids.length > 1));
  $('exBody').innerHTML = !S.holds.length ? '<p class="empty">還沒有填持股。到「計畫與持股」新增後，這裡會把 ETF 拆成公司一起算。</p>' : `${mixHTML(m, null, { nameOf, catOf, etfName: nameOf })}${miss.length ? `<p class="muted small">沒有收盤價，沒算進來：${miss.map(co).join('、')}</p>` : ''}<h4 class="tr-sub">會一起受影響的</h4><div class="et-3"><div><b>同一個主題</b>${bars(th, th[0]?.pct || 1)}</div><div><b>同一家海外客戶</b>${bars(cl, cl[0]?.pct || 1)}</div><div><b>同一個集團</b>${bars(gr, gr[0]?.pct || 1)}</div></div><p class="muted small">一家公司可能同時在好幾組，各組不能相加。想試加一檔會變怎樣，到 <a href="etf.html#mix">ETF 的「合起來看」</a>。</p>`;
  const exr = await collectExRights().catch(() => ({})), up = upcoming(S.holds, exr, tstToday()), yr = byYear(S.receipts), f = $('rcForm').elements.hid, was = f.value;
  $('dvNext').innerHTML = up.length ? `<ul class="rc-up">${up.map((x) => `<li><b class="num">${x.date.slice(5).replace('-', '/')}</b> ${co(x.id)} ${esc(x.type)}　${x.est ? `每股 ${x.cash} 元，照目前股數約 <b class="num">${fmtInt(x.est)}</b> 元` : '金額還沒公布'}</li>`).join('')}</ul>` : '<p class="muted small">持股裡目前沒有已公告的除息。</p>';
  f.innerHTML = S.holds.map((h) => `<option value="${esc(h.hid)}">${esc(nameOf(h.id))}（${fmtInt(h.shares)} 股）</option>`).join('') || '<option value="">先填持股</option>'; if (was) f.value = was; $('rcForm').elements.date.max = tstToday(); $('rcForm').elements.date.value ||= tstToday();
  $('dvYear').innerHTML = yr.length ? yr.map((y) => { const max = Math.max(...y.m, 1); return `<div class="rc-y"><h4>${y.y} 年實收 <span class="num">${fmtInt(y.sum)}</span> 元</h4><div class="rc-m">${y.m.map((v, i) => `<div title="${i + 1} 月 ${fmtInt(v)} 元"><small class="num">${v ? fmtInt(v) : ''}</small><i style="height:${v ? Math.max(3, (v / max) * 70) : 0}px"></i><span>${i + 1} 月</span></div>`).join('')}</div><p class="small">${Object.entries(y.ids).sort((a, b) => b[1] - a[1]).map(([id, v]) => `${co(id)} ${fmtInt(v)}`).join('、')}</p></div>`; }).join('') + `<details class="cy-more"><summary>每一筆 ${S.receipts.length}</summary><div class="table-box"><table class="tbl num"><thead><tr><th class="l">入帳日</th><th class="l">哪一檔</th><th>實收（元）</th><th></th></tr></thead><tbody>${S.receipts.slice().sort((a, b) => b.date.localeCompare(a.date)).map((r) => `<tr><td class="l">${esc(r.date)}</td><td class="l">${co(r.id)}</td><td>${fmtInt(r.cash)}</td><td><button type="button" class="del" data-rc="${esc(r.key)}" aria-label="刪除這筆">×</button></td></tr>`).join('')}</tbody></table></div></details>` : '<p class="muted small">還沒有紀錄。領到股息時記一筆，就會有每年、每月領多少的統計。</p>';
}
$('rcForm').addEventListener('submit', async (e) => {
  e.preventDefault(); const f = e.target.elements, h = S.holds.find((x) => x.hid === f.hid.value), cash = +f.cash.value; if (!h) return void ($('rcMsg').textContent = '先到「計畫與持股」填持股'); if (!(cash > 0) || !DATE.test(f.date.value) || f.date.value > tstToday()) return void ($('rcMsg').textContent = '日期或金額不對');
  await put('receipts', (l) => [{ key: crypto.randomUUID(), hid: h.hid, id: h.id, date: f.date.value, cash }, ...l]); f.cash.value = ''; $('rcMsg').textContent = '記下來了'; paintRisk();
});
$('secCash').addEventListener('click', async (e) => { const b = e.target.closest('[data-rc]'); if (!b) return; if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = '確定刪除？'; return; } await put('receipts', (l) => l.filter((x) => x.key !== b.dataset.rc)); paintRisk(); });

const FIELDS = ['date', 'due', 'entry', 'stop', 'target', 'planned', 'bought', 'buy', 'shares', 'sold', 'sell', 'fees', 'cash'], NUM = new Set(['entry', 'stop', 'target', 'planned', 'buy', 'shares', 'sell', 'fees', 'cash']);
const plus = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
function fill(d) { const f = $('dcForm').elements; f.code.value = d?.id ? `${d.id} ${nameOf(d.id)}` : ''; f.text.value = d?.text || ''; f.review.value = d?.review || ''; for (const k of FIELDS) f[k].value = d?.[k] ?? ''; if (!d?.date) f.date.value = tstToday(); if (!d?.due && !d?.review) f.due.value = plus(tstToday(), 30); $('dcTitle').textContent = S.edit ? '補上結果與檢討' : '記一個新的決定'; $('dcAfter').open = !!S.edit; $('dcMsg').textContent = ''; }
async function paintReview() {
  await load(); const plans = [...await getPlans().catch(() => []), ...(await getPlanLog().catch(() => [])).slice(-30)].reverse(), st = reviewStats(S.decisions), today = tstToday();
  $('dcPlan').innerHTML = `<option value="">不用，自己填</option>${plans.map((p) => `<option value="${esc(p.pid)}">${esc(p.date)} ${esc(nameOf(p.id))}，買點 ${fmtP(p.entry)}</option>`).join('')}`;
  if (S.prefill) { const p = plans.find((x) => x.pid === S.prefill); S.prefill = null; if (p) { S.edit = ''; $('dcPlan').value = p.pid; fill({ id: p.id, entry: p.entry, stop: p.stop, target: p.target, planned: p.shares }); } else fill(); } else if (!$('dcForm').elements.date.value) fill();
  $('dcStats').innerHTML = st.closed ? `<div class="cl-tiles"><div><small>賣掉的</small><b class="num">${st.closed} 筆</b></div><div><small>賺錢的比例</small><b class="num">${st.win.toFixed(0)}%</b>${st.closed < 20 ? '<small>不到 20 筆，還看不出好壞</small>' : ''}</div><div><small>賺的時候平均</small><b class="num up">${st.gain == null ? '–' : sPct(st.gain, 1)}</b></div><div><small>賠的時候平均</small><b class="num down">${st.loss == null ? '–' : sPct(st.loss, 1)}</b></div></div>${st.late ? `<p class="et-warn">有 ${st.late} 筆賣價比原本設的停損低 1% 以上，沒有照計畫停損。</p>` : ''}` : '';
  $('dcList').innerHTML = S.decisions.length ? S.decisions.slice().sort((a, b) => (b.due && b.due <= today && !b.review) - (a.due && a.due <= today && !a.review) || b.date.localeCompare(a.date)).map((d) => { const r = realized(d), late = !d.review && d.due && d.due <= today; return `<article class="dc"><div class="row-between"><h4>${co(d.id)} <span class="muted small num">${esc(d.date)}</span></h4><span class="st">${r ? '已賣出' : +d.buy > 0 ? '持有中' : '還沒買'}</span></div><p>${esc(d.text)}</p>${+d.entry > 0 ? `<p class="small">原本打算 ${fmtP(+d.entry)} 買，${+d.stop > 0 ? `停損 ${fmtP(+d.stop)}` : '沒設停損'}${+d.target > 0 ? `，目標 ${fmtP(+d.target)}` : ''}</p>` : ''}${+d.buy > 0 ? `<p class="small">實際 ${esc(d.bought || '')} ${fmtP(+d.buy)} 買 ${fmtInt(+d.shares)} 股${r ? `，${esc(d.sold || '')} ${fmtP(+d.sell)} 賣，<b class="num ${tone(r.net)}">${sInt(r.net)} 元（${sPct(r.ret, 1)}）</b>${r.r == null ? '' : `，是停損距離的 ${r.r.toFixed(1)} 倍`}` : ''}</p>` : ''}${d.review ? `<p class="dc-r"><b>檢討</b>　${esc(d.review)}</p>` : `<p class="small ${late ? 'warn-t' : 'muted'}">${d.due ? `${esc(d.due)} ${late ? '到期了，回頭看看當初的理由還在不在' : '回頭看'}` : '沒設檢討日'}</p>`}<p><button type="button" class="btn" data-ed="${esc(d.key)}">${d.review ? '修改' : '補上結果與檢討'}</button> <button type="button" class="btn" data-dl="${esc(d.key)}">刪除</button></p></article>`; }).join('') : '<p class="empty">還沒有紀錄。買賣之前先寫下理由，之後才知道是看對還是運氣好。</p>';
}
const findId = (q) => { const t = String(q).trim().toUpperCase(), c = t.split(/\s/)[0]; if (S.info[c] || S.by[c]) return c; return Object.keys(S.info).find((id) => S.info[id].name === t) || Object.keys(S.by).find((id) => S.by[id].name === t) || null; };
$('dcPlan').addEventListener('change', (e) => { S.prefill = e.target.value || null; if (S.prefill) paintReview(); });
$('dcForm').addEventListener('submit', async (e) => {
  e.preventDefault(); const f = e.target.elements, id = findId(f.code.value), msg = (t) => { $('dcMsg').textContent = t; }; if (!id) return msg('找不到這檔股票'); if (!f.text.value.trim()) return msg('寫一下理由'); if (!DATE.test(f.date.value) || f.date.value > tstToday()) return msg('日期不對');
  const old = S.decisions.find((x) => x.key === S.edit), d = { ...(old || {}), key: old?.key || crypto.randomUUID(), id, text: f.text.value.trim().slice(0, 2000), review: f.review.value.trim().slice(0, 2000) }; for (const k of FIELDS) d[k] = f[k].value === '' ? (NUM.has(k) ? null : '') : NUM.has(k) ? +f[k].value : f[k].value;
  if (d.sell > 0 && !(d.buy > 0 && d.shares > 0)) return msg('有填賣價的話，買價和股數也要填'); if (d.sold && d.bought && d.sold < d.bought) return msg('賣出日不能早於買進日');
  await put('decisions', (l) => [d, ...l.filter((x) => x.key !== d.key)]); S.edit = ''; $('dcPlan').value = ''; fill(); await paintReview(); $('dcMsg').textContent = '存好了';
});
$('dcClear').addEventListener('click', () => { S.edit = ''; $('dcPlan').value = ''; fill(); });
$('dcList').addEventListener('click', async (e) => {
  const a = e.target.closest('[data-ed]'), x = e.target.closest('[data-dl]'); if (a) { S.edit = a.dataset.ed; fill(S.decisions.find((d) => d.key === S.edit)); $('secReview').scrollIntoView({ block: 'start' }); $('dcForm').elements.review.focus({ preventScroll: true }); }
  if (x) { if (!x.dataset.sure) { x.dataset.sure = 1; x.textContent = '再按一次確定刪除'; return; } await put('decisions', (l) => l.filter((d) => d.key !== x.dataset.dl)); paintReview(); }
});
function route() {
  const [k, v] = location.hash.slice(1).split('='), t = ['risk', 'review'].includes(k) ? k : 'plan'; document.querySelectorAll('[data-hp]').forEach((p) => { p.hidden = p.dataset.hp !== t; });
  document.querySelectorAll('.subpages a').forEach((a) => { if ((a.dataset.h || '') === t) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }); document.querySelector('h1').firstChild.textContent = `${{ plan: '計畫與持股', risk: '曝險與股息', review: '決策檢討' }[t]} `;
  if (t === 'risk') paintRisk().catch((e) => { $('exBody').textContent = `讀取失敗：${e.message}`; }); if (t === 'review') { if (v) S.prefill = decodeURIComponent(v); paintReview(); }
}
window.addEventListener('hashchange', route); route();
