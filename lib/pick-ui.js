// 選股台的畫面（市場頁「選股」）：選條件、看過去成績、看今天的名單。計算都在 lab.js，資料在 lab-data.js。
import { saveScan } from './subscriptions.js';
import { FIELDS, PRESETS, cleanSpec, specKey, specText, pick, runLab, verdict, openMonth, oddsCell, oddsOf, TRIED } from './lab.js';
import { loadLab, todaySnapshot, loadOdds } from './lab-data.js';
import { isFinancial } from './quality.js';
import { $, esc, sPct, tone, md, fmtP } from './format.js';
import { priceDigits } from './indicators.js';

const pc = (x, d = 0) => `${(x * 100).toFixed(d).replace('-', '−')}%`;
const times = (x) => `${x.toFixed(x < 10 ? 1 : 0)} 倍`;
const LINES = [['list', '這組條件'], ['etf', '0050'], ['avg', '全市場平均']];

// ---------- 走勢圖：1 元變成幾元（對數刻度，每一格漲幅一樣大） ----------
export function chartSVG(r, W, H = 250) {
  const L = 44, R = 132, T = 12, B = 24, n = r.list.nav.length, all = LINES.flatMap(([k]) => r[k].nav);
  const lo = Math.log(Math.min(...all) * 0.96), hi = Math.log(Math.max(...all) * 1.04);
  const x = (i) => L + ((W - L - R) * i) / (n - 1), y = (v) => T + ((H - T - B) * (hi - Math.log(v))) / (hi - lo);
  const ticks = [0.25, 0.5, 1, 2, 4, 8, 16, 32].filter((v) => Math.log(v) >= lo && Math.log(v) <= hi);
  const yr = r.dates.map((d, i) => [d, i]).filter(([d]) => d).filter(([d], k, a) => k && d.slice(0, 4) !== a[k - 1][0].slice(0, 4));
  const every = Math.max(1, Math.ceil(40 / ((W - L - R) / Math.max(1, yr.length)))); // 畫面窄時年份隔幾年標一個，免得疊在一起
  const path = (nav) => nav.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('');
  // 右端直接標名稱；太近就上下錯開
  const ends = LINES.map(([k, t]) => ({ k, t, v: r[k].nav.at(-1), y: y(r[k].nav.at(-1)) })).sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 17);
  const over = ends.at(-1).y - (H - B);
  if (over > 0) for (const e of ends) e.y -= over;
  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="1 元變成幾元：這組條件 ${times(r.list.nav.at(-1))}、0050 ${times(r.etf.nav.at(-1))}、全市場平均 ${times(r.avg.nav.at(-1))}">
    ${ticks.map((v) => `<line class="pk-g${v === 1 ? ' one' : ''}" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="pk-a" x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v} 倍</text>`).join('')}
    ${yr.map(([d, i], k) => `${(yr.length - 1 - k) % every ? '' : `<text class="pk-a" x="${x(i)}" y="${H - 6}" text-anchor="middle">${d.slice(0, 4)}</text>`}<line class="pk-g" x1="${x(i)}" x2="${x(i)}" y1="${H - B}" y2="${H - B + 4}"/>`).join('')}
    ${['avg', 'etf', 'list'].map((k) => `<path class="pk-l ${k}" d="${path(r[k].nav)}"/>`).join('')}
    ${ends.map((e) => `<rect class="pk-k ${e.k}" x="${W - R + 8}" y="${e.y - 1.5}" width="12" height="3"/><text class="pk-e" x="${W - R + 26}" y="${e.y + 4}">${e.t} ${times(e.v)}</text>`).join('')}
    <g class="pk-h" visibility="hidden"><line y1="${T}" y2="${H - B}"/>${LINES.map(([k]) => `<circle class="${k}" r="4"/>`).join('')}</g>
    <rect class="pk-hit" x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}"/></svg>`;
}
function drawChart(box, r) {
  const W = Math.max(320, box.clientWidth), H = 250;
  box.innerHTML = chartSVG(r, W, H) + '<div class="pk-tip num" hidden></div>';
  const svg = box.querySelector('svg'), g = svg.querySelector('.pk-h'), tip = box.querySelector('.pk-tip'), L = 44, R = 132, n = r.list.nav.length;
  const paths = Object.fromEntries(LINES.map(([k]) => [k, r[k].nav])), ys = (k, i) => { const p = svg.querySelector(`.pk-l.${k}`).getAttribute('d').split(/[ML]/)[i + 1]; return Number(p.split(' ')[1]); };
  svg.querySelector('.pk-hit').addEventListener('pointermove', (e) => {
    const b = svg.getBoundingClientRect(), px = ((e.clientX - b.left) / b.width) * W;
    let i = Math.round(((px - L) / (W - L - R)) * (n - 1));
    i = Math.max(0, Math.min(n - 1, i));
    let j = i; // 只在換股日有日期，取最近的一個
    for (let d = 0; d < n; d++) { if (r.dates[i - d]) { j = i - d; break; } if (r.dates[i + d]) { j = i + d; break; } }
    const x = L + ((W - L - R) * j) / (n - 1);
    g.setAttribute('visibility', 'visible');
    g.querySelector('line').setAttribute('x1', x); g.querySelector('line').setAttribute('x2', x);
    for (const [k] of LINES) { const c = g.querySelector('circle.' + k); c.setAttribute('cx', x); c.setAttribute('cy', ys(k, j)); }
    tip.hidden = false;
    tip.innerHTML = `<b>${r.dates[j].replaceAll('-', '/')}</b>${LINES.map(([k, t]) => `<span><i class="${k}"></i>${t} ${paths[k][j].toFixed(2)} 倍</span>`).join('')}`;
    tip.style.left = `${Math.min(x + 12, W - tip.offsetWidth - 4)}px`;
  });
  svg.querySelector('.pk-hit').addEventListener('pointerleave', () => { g.setAttribute('visibility', 'hidden'); tip.hidden = true; });
}

// ---------- 成績 ----------
export function resultHTML(r, tried, open) {
  const tile = (k, v, s) => `<div class="health-item"><span class="muted small">${k}</span><b class="num">${v}</b><span class="muted small num">${s}</span></div>`;
  const L = r.list, z = r.etf, a = r.avg;
  return `<div class="pk-verdict">${verdict(r, tried).map((x) => `<p class="${x.k}">${esc(x.t)}</p>`).join('')}</div>
    <div class="health-grid">
      ${tile('平均一年', sPct(L.ann * 100, 1), `0050 ${sPct(z.ann * 100, 1)}・全市場平均 ${sPct(a.ann * 100, 1)}`)}
      ${tile('最深跌多少', pc(L.dd), `0050 ${pc(z.dd)}・全市場平均 ${pc(a.dd)}`)}
      ${tile('贏過 0050 的月份', `${r.vs0050.win}／${r.n}`, `贏過全市場平均 ${r.vsAvg.win}／${r.n}`)}
      ${tile('每個月幾檔', r.cnt < 10 ? r.cnt.toFixed(1) : Math.round(r.cnt), `每月換掉 ${pc(r.turn)}`)}
    </div>
    <h4 class="tr-sub">1 元變成幾元，${r.from.replaceAll('-', '/')} 到 ${r.to.replaceAll('-', '/')}，已扣成本</h4>
    <div id="pkChart" class="pk-chart"></div>
    <div class="tbl-wrap"><table class="tbl num pk-y"><thead><tr><th class="l">年度</th>${r.years.map((y, i) => `<th>${y.y}${i ? '' : ` 年 ${+r.from.slice(5, 7)} 月起`}</th>`).join('')}</tr></thead><tbody>
      ${[['這組條件', 'p'], ['0050', 'e'], ['全市場平均', 'a']].map(([t, k]) => `<tr><td class="l">${t}</td>${r.years.map((y) => `<td class="${tone(y[k])}">${sPct(y[k] * 100, 0)}</td>`).join('')}</tr>`).join('')}
    </tbody></table></div>
    ${liveHTML(r, open)}
    <p class="muted small">${tried ? `你已經試過 ${tried} 種條件，加上開發時試過的約 ${TRIED} 種。` : `開發時試過約 ${TRIED} 種組合。`}試得愈多，挑出來最好的那組愈可能只是湊巧，所以判斷標準會跟著變嚴。</p>`;
}
function liveHTML(r, o) {
  const p = (x) => (x == null ? '–' : `<span class="${tone(x)}">${sPct(x * 100, 1)}</span>`);
  const now = o ? (o.p == null ? `這個月的名單 ${md(o.d)} 收盤選出，${md(o.e)} 收盤起算，還沒有成績。`
    : `這個月到 ${md(o.to)}：名單 ${p(o.p)}，0050 ${p(o.e50)}，全市場平均 ${p(o.a)}（${md(o.e)} 收盤起算，還沒扣成本）。`) : '';
  const done = r.live.length ? `<div class="tbl-wrap"><table class="tbl num"><thead><tr><th class="l">選股日</th><th>檔數</th><th>這組條件</th><th>0050</th><th>全市場平均</th></tr></thead><tbody>${r.live.map((m) => `<tr><td class="l">${m.d.replaceAll('-', '/')}</td><td>${m.n}</td><td>${p(m.p)}</td><td>${p(m.e)}</td><td>${p(m.a)}</td></tr>`).join('')}</tbody></table></div>` : '';
  return `<h4 class="tr-sub">上線之後的成績</h4><p class="small">2026 年 12 月以前的資料在設計時都看過了，之後的才是真正的考驗。${now}</p>${done}`;
}

// ---------- 畫面 ----------
export function initPicker({ market, info, watch, fine, link, open }) {
  const st = { spec: { ...PRESETS[0].spec }, sort: 'rs', tried: [], data: null, key: '', r: null };
  let busy = null, memo = {};
  const presetOf = (s) => PRESETS.find((p) => specKey(p.spec) === specKey(s));

  async function load() {
    const m = market();
    if (!m?.dates?.length) return false;
    const key = m.dates.at(-1) + ':' + m.dates.length;
    if (st.key === key) return true;
    const saved = await chrome.storage.local.get(['labSpec', 'labTried']);
    if (!st.key) { if (saved.labSpec && !st.fixed) st.spec = cleanSpec(saved.labSpec); st.tried = saved.labTried || []; }
    const [lab, today, odds] = await Promise.all([loadLab(m, info()), todaySnapshot(m, info()), loadOdds()]);
    Object.assign(st, { key, data: { ...lab, today, odds, m } });
    memo = {};
    return true;
  }
  function paintForm() {
    const on = presetOf(st.spec);
    $('pkPre').innerHTML = PRESETS.map((p) => `<button type="button" data-pre="${p.k}" aria-pressed="${p === on}">${p.name}</button>`).join('') + `<button type="button" data-pre="" aria-pressed="${!on}" ${on ? 'hidden' : ''}>自己設的</button>`;
    $('pkWhy').textContent = on ? on.why : `條件：${specText(st.spec)}。`;
    if (!$('pkForm').childElementCount) $('pkForm').innerHTML = Object.entries(FIELDS).map(([k, f]) => `<label>${f.label}<select name="${k}">${f.opts.map((o) => `<option value="${o.v}">${o.t}</option>`).join('')}</select></label>`).join('');
    for (const k of Object.keys(FIELDS)) { const el = $('pkForm').elements[k]; el.value = st.spec[k] || ''; el.classList.toggle('on', !!st.spec[k]); }
  }
  function paintResult() {
    const { months, etf, m } = st.data, k = specKey(st.spec);
    st.r = memo[k] ||= runLab(months, st.spec);
    const o = openMonth(months, m, etf, st.spec);
    $('pkOut').innerHTML = st.r ? resultHTML(st.r, st.tried.length, o) : '<p class="empty">歷史資料讀不到，重新整理看看。</p>';
    if (st.r) drawChart($('pkChart'), st.r);
    return o;
  }
  const SORT = { rs: (a) => a.rs, y3: (a) => a.y3 ?? -1e9, up: (a) => a.o?.up ?? -1, dn: (a) => -(a.o?.dn ?? 9) };
  function paintList(o) {
    const { today: t, odds } = st.data;
    if (!t) { $('pkList').innerHTML = '<p class="empty">全市場行情不足 60 天，還算不出今天的名單。</p>'; return; }
    const I = info(), F = fine() || {}, W = new Set(watch()), was = new Set(o?.ids || []);
    const rows = pick(t, st.spec).map((i) => { const id = String(t.id[i]); return { id, rs: t.rs[i], y3: t.y3[i], pe: t.pe[i], yl: t.yl[i], px: t.px[i], bi: t.bi[i], va: t.va[i], o: oddsOf(odds, oddsCell({ rs: t.rs[i], y3: t.y3[i], y2: t.y2[i], vo: t.vo[i], fin: isFinancial((I[id]?.industries || []).join('、')) })) }; });
    rows.sort((a, b) => SORT[st.sort](b) - SORT[st.sort](a));
    const gone = [...was].filter((id) => !rows.some((r) => r.id === id)), nm = (id) => I[id]?.name || id, show = rows.slice(0, 80);
    const num = (v, d, u = '') => (v == null ? '<span class="muted">–</span>' : `${v.toFixed(d)}${u}`);
    $('pkNote').textContent = `${rows.length} 檔・行情 ${md(t.d)}`;
    $('pkList').innerHTML = (rows.length ? `<div class="tbl-wrap rm-wrap"><table class="tbl num"><thead><tr><th class="l">股票</th><th class="l">產業</th><th>收盤</th><th title="近 60 日與近 20 日漲幅的全市場排名，99 最強">走勢</th><th title="近三個月營收年增裡最低的一個">營收年增至少</th><th>本益比</th><th>殖利率</th><th>離月線</th><th title="過去條件差不多的股票，60 個交易日內收盤曾經漲超過兩成的比例">漲兩成機會</th><th title="過去條件差不多的股票，60 個交易日內收盤曾經跌超過兩成的比例">跌兩成機會</th><th class="l">這個月的名單</th></tr></thead><tbody>${show.map((r) => `<tr${W.has(r.id) ? ' class="self"' : ''}><td class="l">${link(r.id, nm(r.id))} <span class="muted small">${r.id}${W.has(r.id) ? '・自選' : ''}</span></td><td class="l">${esc(F[r.id] || '')}</td><td>${fmtP(r.px, priceDigits(r.px))}</td><td>${r.rs}</td><td>${r.y3 == null ? '–' : `<span class="${tone(r.y3)}">${sPct(r.y3, 0)}</span>`}</td><td>${r.pe == null ? '<span class="muted">–</span>' : (r.pe / 10).toFixed(1)}</td><td>${num(r.yl == null ? null : r.yl / 10, 1, '%')}</td><td>${sPct(r.bi, 0)}</td><td>${r.o ? pc(r.o.up) : '–'}</td><td>${r.o ? pc(r.o.dn) : '–'}</td><td class="l small">${was.has(r.id) ? '在名單上' : '<b>新符合</b>'}</td></tr>`).join('')}</tbody></table></div>${rows.length > 80 ? `<p class="muted small">只列前 80 檔，條件再收緊一點比較好用。</p>` : ''}` : '<p class="empty">今天沒有符合的股票。</p>')
      + (gone.length ? `<p class="small">在這個月的名單上、但今天已經不符合的 ${gone.length} 檔：${gone.slice(0, 30).map((id) => link(id, nm(id))).join('、')}${gone.length > 30 ? '等' : ''}。成績是照整個月抱著算的，不會中途換。</p>` : '');
  }
  async function render() {
    if (!$('pkForm')) return;
    paintForm();
    busy = (busy || Promise.resolve()).then(load).catch((e) => { console.warn(e); return false; });
    const ok = await busy;
    if (!ok) { $('pkOut').innerHTML = '<p class="empty">全市場行情下載完成後就會出現。</p>'; return; }
    paintForm();
    paintList(paintResult());
  }
  async function change(spec, preset) {
    st.spec = cleanSpec(spec); st.fixed = true;
    const k = specKey(st.spec);
    if (!preset && k && !presetOf(st.spec) && !st.tried.includes(k)) st.tried = [...st.tried, k].slice(-500);
    await chrome.storage.local.set({ labSpec: st.spec, labTried: st.tried }).catch(() => {});
    render();
  }
  $('saveScan').addEventListener('click', async () => {
    try { await saveScan(specText(st.spec), st.spec, st.data?.today); $('scanMsg').textContent = '已訂閱，每天收盤後比對，有變化會放進通知。在「選股訂閱」看。'; } catch (e) { $('scanMsg').textContent = e.message; }
  });
  $('pkPre').addEventListener('click', (e) => { const p = PRESETS.find((x) => x.k === e.target.closest('[data-pre]')?.dataset.pre); if (p) change(p.spec, true); });
  $('pkForm').addEventListener('change', () => change(Object.fromEntries(Object.keys(FIELDS).map((k) => [k, $('pkForm').elements[k].value]))));
  $('pkSort').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (!b) return; st.sort = b.dataset.v; for (const x of $('pkSort').children) x.setAttribute('aria-pressed', String(x === b)); if (st.data) paintList(openMonth(st.data.months, st.data.m, st.data.etf, st.spec)); });
  $('pkList').addEventListener('click', (e) => { const b = e.target.closest('[data-open]'); if (b) open(b.dataset.open); });
  let w = 0;
  new ResizeObserver(() => { const c = $('pkChart'); if (c && st.r && c.clientWidth && c.clientWidth !== w) { w = c.clientWidth; drawChart(c, st.r); } }).observe($('pkOut'));
  return { render, setPreset: (k) => { const p = PRESETS.find((x) => x.k === k); if (p) { st.spec = { ...p.spec }; st.fixed = true; } }, setSpec: (spec) => { st.spec = cleanSpec(spec); st.fixed = true; } };
}
