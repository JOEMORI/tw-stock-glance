// 族群與法人、強勢股篩選（市場頁）。原本在收盤速覽，3.0 搬到市場頁。
// initSectorsUI({ state, stockLink, saveUi }) 之後，呼叫 render() 重畫；state 要有 market、info、watch、clsOv、ui。
import { $, esc, fmtP, sPct, tone, arrow, md, segHTML } from './format.js';
import { THEMES, industryGroups, fineGroups, sectorTable, rankBy, screen, SCREEN } from './sectors.js';
import { fineAll } from './classify.js';
import { priceDigits } from './indicators.js';
import { readArchive } from './archive.js';
import { WHO, instDays, ranking, flowByGroups, streakOf as streakOfFn } from './flow.js';

export function initSectorsUI(ctx) {
const state = ctx.state;
const stockLink = ctx.stockLink;
const saveUi = ctx.saveUi || (() => {});
const nameOf = (id) => state.info?.[id]?.name || id;
state.secMode ||= 'theme';
state.secPeriod ||= 'r5';
// 漲跌儲存格：上面是漲跌（元），下面小字是百分比
function chgTd(x, n) {
  const d = x['d' + n], r = x['r' + n];
  if (r == null) return '<td>–</td>';
  const amt = d == null ? '' : (d > 0 ? '+' : d < 0 ? '−' : '') + fmtP(Math.abs(d), priceDigits(x.close));
  return `<td class="chg ${tone(r)}">${amt}<small>${sPct(r, 1)}</small></td>`;
}

// ---------- 族群強弱與強勢股 ----------
function currentGroups() {
  const m = state.market;
  if (state.secMode === 'theme') return THEMES;
  const last = m.prices[m.prices.length - 1] || {};
  state.fine ||= fineAll(state.clsOv || {});
  const fg = fineGroups(state.fine, Object.keys(last));
  return fg.length ? fg : industryGroups(state.info, Object.keys(last));
}

// 族群與法人：同一組族群（題材或細分類）用兩種角度看：漲跌、法人資金流向；另外一頁是個股的法人排行
const SEC_TABS = [{ l: '族群漲跌', v: 'price' }, { l: '法人資金流向', v: 'flow' }, { l: '法人排行', v: 'rank' }];
function renderSectors() {
  const m = state.market;
  const f = flowUi();
  $('secTab').innerHTML = segHTML(SEC_TABS, f.tab);
  $('secMode').hidden = f.tab === 'rank';
  $('flowWho').hidden = f.tab === 'price';
  $('secPrice').hidden = f.tab !== 'price';
  $('flowBody').hidden = $('flowFoot').hidden = f.tab === 'price';
  $('secMode').innerHTML = segHTML([{ l: '題材族群', v: 'theme' }, { l: '細分類', v: 'industry' }], state.secMode);
  const streakSide = f.tab === 'rank' && (f.side === 'sbuy' || f.side === 'ssell');
  $('secPeriod').hidden = streakSide;
  $('secPeriod').innerHTML = segHTML([{ l: '今日', v: 'r1' }, { l: '5 日', v: 'r5' }, { l: '20 日', v: 'r20' }], state.secPeriod);
  if (!m || m.dates.length < 2) {
    $('secList').innerHTML = '<span class="empty">全市場行情載入中，第一次約需 2 分鐘</span>';
    return;
  }
  const table = sectorTable(m, currentGroups(), state.info);
  const ranked = rankBy(table, state.secPeriod);
  const max = Math.max(1, ...ranked.map((s) => Math.abs(s[state.secPeriod])));
  if (!ranked.some((s) => s.name === state.secSel)) state.secSel = ranked[0]?.name || null;
  if (f.tab === 'price') $('secNote').textContent = `資料日期 ${md(m.dates.at(-1))} · 族群漲幅為成分股平均 · 點族群看成分股` + (m.dates.length < 21 ? ' · 資料不足 20 天，20 日排名暫缺' : '');
  $('secList').innerHTML = ranked.map((s, i) => {
    const v = s[state.secPeriod];
    const w = (Math.abs(v) / max) * 50;
    return `<button type="button" class="sec-row${s.name === state.secSel ? ' on' : ''}" data-sec="${esc(s.name)}"><span class="muted num">${i + 1}</span><span>${esc(s.name)}</span><span class="bar"><i></i><span style="left:${v >= 0 ? 50 : 50 - w}%;width:${w}%;background:var(--${v >= 0 ? 'up' : 'down'})"></span></span><span class="num ${tone(v)}" style="text-align:right">${sPct(v, 1)}</span><span class="muted small num" title="今日上漲家數">${s.up}/${s.members.length}</span></button>`;
  }).join('');
  const sel = table.find((s) => s.name === state.secSel);
  $('secSelName').textContent = sel ? sel.name + ' 成分股' : '';
  $('secMembers').innerHTML = sel
    ? sel.members.slice().sort((a, b) => (b[state.secPeriod] ?? -999) - (a[state.secPeriod] ?? -999)).map((x) => `<tr><td class="l${state.watch.includes(x.id) ? ' hold' : ''}">${stockLink(x.id, x.name)} <span class="muted small">${x.id}</span></td><td>${fmtP(x.close)}</td>${chgTd(x, 1)}${chgTd(x, 5)}${chgTd(x, 20)}<td>${x.vr == null ? '–' : x.vr.toFixed(1)}</td><td class="${tone(x.fs)}">${x.fs > 0 ? '連 ' + x.fs + ' 買' : x.fs < 0 ? '連 ' + -x.fs + ' 賣' : '–'}</td></tr>`).join('')
    : '';

  const sc = screen(table);
  $('screenNote').textContent = `條件：${state.secMode === 'theme' ? '題材' : '細分類'}族群 5 日漲幅前 ${SCREEN.topN} 名（${sc.top.join('、')}）· 站上 20 日線 · 量比 ${SCREEN.vr} 倍以上 · 外資連 ${SCREEN.fs} 日以上買超`;
  const card = (p) => `<div class="pick" data-open="${p.id}"><div class="pn">${stockLink(p.id, p.name)} <span class="muted small num">${p.id}</span></div><div class="pp num"><b>${fmtP(p.close)}</b> <span class="${tone(p.r1)}">${arrow(p.r1)}${chgTd(p, 1).replace(/<\/?td[^>]*>/g, '').replace('<small>', '（').replace('</small>', '）')}</span></div><span class="muted small">${esc(p.sector)} · 5 日 <span class="num ${tone(p.r5)}">${sPct(p.r5, 1)}</span></span><div class="tags">${p.checks.map((c) => `<span class="tag ${c.ok ? '' : 'miss'}">${esc(c.t)}</span>`).join('')}</div></div>`;
  $('picks').innerHTML = sc.picks.length ? sc.picks.map((p) => card(p)).join('') : '<span class="empty">今天沒有個股同時符合全部條件</span>';
  $('near').innerHTML = sc.near.map((p) => card(p, true)).join('');
  $('nearWrap').hidden = !sc.near.length;
  if (f.tab === 'price') return;
  if (state.flowDays) renderFlow();
  else if (!state.flowLoading) { state.flowLoading = true; loadFlow(); }
}

// ---------- 法人動向：資金流向（細分類）與排行 ----------
const FLOW_SIDE = { buy: '買超', sell: '賣超', sbuy: '連買', ssell: '連賣' };
const yi = (amt) => { const v = amt / 1e8; return `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v) >= 100 ? Math.round(Math.abs(v)) : Math.abs(v).toFixed(Math.abs(v) >= 10 ? 1 : 2)}`; };
const lotsTxt = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(Math.round(n)).toLocaleString('en-US')}`;
function flowUi() {
  return (state.flowUi ||= { tab: 'price', who: 'all', side: 'buy', sel: null, ...(state.ui?.flow || {}) });
}
async function loadFlow() {
  try { state.flowDays = instDays(await readArchive()); } catch (e) { state.flowDays = []; }
  if (flowUi().tab !== 'price') renderFlow();
}
function renderFlow() {
  const f = flowUi();
  const D = state.flowDays || [];
  const m = state.market;
  $('flowWho').innerHTML = segHTML(Object.entries(WHO).map(([v, l]) => ({ l, v })), f.who);
  const sideDays = f.tab === 'rank' && (f.side === 'sbuy' || f.side === 'ssell');
  f.n = Math.min({ r1: 1, r5: 5, r20: 20 }[state.secPeriod] || 5, Math.max(1, D.length));
  if (!D.length || !m?.dates?.length) { $('flowBody').innerHTML = '<p class="empty">全市場法人資料下載中，第一次約需幾分鐘</p>'; return; }
  state.fine ||= fineAll(state.clsOv || {});
  const catOf = (id) => state.fine[id] || '';
  const per = f.n === 1 ? md(D.at(-1).date) : `${md(D.at(-Math.min(f.n, D.length)).date)}～${md(D.at(-1).date)}`;
  $('secNote').textContent = `${WHO[f.who]} · ${sideDays ? `連續天數從 ${md(D.at(-1).date)} 往回算，最多看 ${D.length} 天` : per} · 金額單位：億元${f.tab === 'flow' ? ' · 點族群看成分股' : ''}`;
  const nm = (id) => `${stockLink(id, nameOf(id))} <span class="muted small">${id}</span>`;
  const stk = (s) => (s > 0 ? `<span class="up">連 ${s >= D.length ? s + '+' : s} 買</span>` : s < 0 ? `<span class="down">連 ${-s >= D.length ? -s + '+' : -s} 賣</span>` : '–');
  if (f.tab === 'rank') {
    const rows = ranking(D, m, { who: f.who, n: f.n, side: f.side, catOf });
    const side = `<div class="seg flow-side" role="group" aria-label="排行方式">${segHTML(Object.entries(FLOW_SIDE).map(([v, l]) => ({ l, v })), f.side)}</div>`;
    $('flowBody').innerHTML = `${side}<div class="table-box"><table class="tbl num flow-tbl"><thead><tr><th>#</th><th class="l">股票</th><th class="l">細分類</th><th>買賣超（張）</th><th>金額</th><th>占成交量</th><th>${sideDays ? '連續期間' : '期間'}漲跌</th><th>連續</th></tr></thead><tbody>${
      rows.length ? rows.map((x, i) => `<tr><td class="muted">${i + 1}</td><td class="l${state.watch.includes(x.id) ? ' hold' : ''}">${nm(x.id)}</td><td class="l small muted">${esc(x.cat || '')}</td><td class="${tone(x.lots)}">${lotsTxt(x.lots)}</td><td class="${tone(x.amt)}">${yi(x.amt)}</td><td>${x.pctVol == null ? '–' : sPct(x.pctVol * 100, 1).replace('+', '')}</td><td class="${tone(x.ret)}">${sPct(x.ret * 100, 1)}</td><td>${stk(x.streak)}</td></tr>`).join('') : '<tr><td colspan="8" class="empty">沒有符合的股票</td></tr>'
    }</tbody></table></div>${sideDays ? '<p class="muted small">連續期間累計金額不到 1,000 萬的冷門股不列。</p>' : ''}`;
    return;
  }
  const all = flowByGroups(D, m, currentGroups(), { who: f.who, n: f.n });
  const ins = all.filter((x) => x.amt > 0).slice(0, 10);
  const outs = all.filter((x) => x.amt < 0).slice(-10).reverse();
  if (!all.some((x) => x.cat === f.sel)) f.sel = ins[0]?.cat || outs[0]?.cat || null;
  const max = Math.max(1, ...[...ins, ...outs].map((x) => Math.abs(x.amt)));
  const row = (x) => {
    const w = (Math.abs(x.amt) / max) * 50;
    const mine = x.members.some((r) => state.watch.includes(r.id));
    return `<button type="button" class="sec-row flow-row${x.cat === f.sel ? ' on' : ''}" data-fcat="${esc(x.cat)}"><span class="muted small num" title="買超／賣超家數">${x.buyN}/${x.sellN}</span><span>${esc(x.cat)}${mine ? ' <span class="muted small">●</span>' : ''}</span><span class="bar"><i></i><span style="left:${x.amt >= 0 ? 50 : 50 - w}%;width:${w}%;background:var(--${x.amt >= 0 ? 'up' : 'down'})"></span></span><span class="num ${tone(x.amt)}" style="text-align:right">${yi(x.amt)}</span><span class="num small ${tone(x.ret)}" style="text-align:right" title="成分股平均漲跌">${sPct(x.ret * 100, 1)}</span></button>`;
  };
  const sel = all.find((x) => x.cat === f.sel);
  const sorted = sel ? sel.members.filter((x) => x.lots).sort((a, b) => (sel.amt >= 0 ? b.amt - a.amt : a.amt - b.amt)) : [];
  const mem = sorted.filter((x, i) => i < 15 || state.watch.includes(x.id));
  const more = sorted.length - mem.length;
  $('flowBody').innerHTML = `<div class="sec-body">
    <div class="sec-list"><div class="flow-h muted small">買超最多</div>${ins.map(row).join('') || '<span class="empty">沒有</span>'}<div class="flow-h muted small">賣超最多</div>${outs.map(row).join('') || '<span class="empty">沒有</span>'}
      <p class="muted small">左邊是買超／賣超家數，● 表示有你的自選股。族群跟「族群漲跌」同一組，可切換題材或細分類。</p></div>
    <div class="sec-members"><h3>${sel ? esc(sel.cat) + `　<span class="num ${tone(sel.amt)}">${yi(sel.amt)} 億</span>` : ''}</h3>
      <div class="table-box"><table class="tbl num"><thead><tr><th class="l">股票</th><th>買賣超（張）</th><th>金額</th><th>期間漲跌</th><th>連續</th></tr></thead><tbody>${
        mem.map((x) => `<tr><td class="l${state.watch.includes(x.id) ? ' hold' : ''}">${nm(x.id)}</td><td class="${tone(x.lots)}">${lotsTxt(x.lots)}</td><td class="${tone(x.amt)}">${yi(x.amt)}</td><td class="${tone(x.ret)}">${sPct(x.ret * 100, 1)}</td><td>${stk(streakOfFn(D, x.id, f.who))}</td></tr>`).join('')
      }</tbody></table></div>${more ? `<p class="muted small">另有 ${more} 檔，只列金額最大的 15 檔與你的自選股。</p>` : ''}</div></div>`;
}
function saveFlowUi() { const { sel, n, ...rest } = flowUi(); saveUi('flow', rest); }
$('secTab').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (!b) return; flowUi().tab = b.dataset.v; saveFlowUi(); renderSectors(); });
$('flowWho').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (!b) return; flowUi().who = b.dataset.v; saveFlowUi(); renderFlow(); });
$('flowBody').addEventListener('click', (e) => {
  const c = e.target.closest('[data-fcat]');
  if (c) { state.flowUi.sel = c.dataset.fcat; renderFlow(); return; }
  const b = e.target.closest('.flow-side [data-v]');
  if (b) { state.flowUi.side = b.dataset.v; saveFlowUi(); renderSectors(); }
});

$('secList').addEventListener('click', (e) => {
  const b = e.target.closest('[data-sec]');
  if (!b) return;
  state.secSel = b.dataset.sec;
  renderSectors();
});
$('secMode').addEventListener('click', (e) => {
  const b = e.target.closest('[data-v]');
  if (!b) return;
  state.secMode = b.dataset.v;
  state.secSel = null;
  renderSectors();
});
$('secPeriod').addEventListener('click', (e) => {
  const b = e.target.closest('[data-v]');
  if (!b) return;
  state.secPeriod = b.dataset.v;
  state.secSel = null;
  renderSectors();
});


return { render: renderSectors, loadFlow };
}
