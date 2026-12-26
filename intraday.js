// 盤中頁：大盤（指數曲線、量能）、盤中族群（每 5 分鐘）、自選股盤中狀態、今天盤中記事，右邊股版即時彈幕。
// 行情和側邊欄、背景檢查共用一份（lib/live.js），更新節奏在 lib/live-page.js。
import { initScale, uiScale } from './lib/ui.js';
import { initShell } from './lib/shell.js';
initScale();
initShell();
import { getSettings } from './lib/storage.js';
import { readWarn, warnOf, warnTag, warnLine } from './lib/warn.js';
import { twClock, CLOSE_MIN, sparkSVG, depthText, turnoverEst, turnoverText, parseFmtqik, turnoverRef, themeBoard, misURLs, parseMis } from './lib/intraday.js';
import { startLive } from './lib/live-page.js';
import { ask, curveOf } from './lib/live.js';
import { whyLive, whyParts, whyText, pastText } from './lib/live-calc.js';
import { orderRows, preHTML, logHTML, pipHTML, dayText } from './lib/live-view.js';
import { pipOK, pipOpen, openPip, paintPip, closePip } from './lib/pip.js';
import { THEMES } from './lib/sectors.js';
import { twseJSON } from './lib/market.js';
import { $, esc, fmtP, sPct, tone } from './lib/format.js';

const state = { warn: null, turnRef: null, themeQ: null, convention: 'tw' };
const link = (id, name) => `<a href="dashboard.html#${esc(id)}" class="stock-link">${esc(name || id)}</a>`;

// ---------- 大盤量能 ----------
// 近 5 日成交金額（證交所每日市場成交資訊），一天查一次
async function loadTurnRef() {
  const today = twClock().date;
  const { ivTurnRef } = await chrome.storage.local.get('ivTurnRef');
  if (ivTurnRef?.date === today && ivTurnRef.ref) return ivTurnRef.ref;
  const ym = today.replaceAll('-', '').slice(0, 6);
  let rows = parseFmtqik(await twseJSON(`https://www.twse.com.tw/rwd/zh/afterTrading/FMTQIK?date=${ym}01&response=json`));
  if (rows.filter((r) => r.date < today).length < 5) {
    const d = new Date(today + 'T00:00:00Z'); d.setUTCDate(0);
    const pm = d.toISOString().slice(0, 7).replace('-', '');
    rows = [...parseFmtqik(await twseJSON(`https://www.twse.com.tw/rwd/zh/afterTrading/FMTQIK?date=${pm}01&response=json`)), ...rows];
  }
  const ref = turnoverRef(rows, today);
  if (ref) chrome.storage.local.set({ ivTurnRef: { date: today, ref } }).catch(() => {}); // 沒抓到就不存，不然今天都不會再抓
  return ref;
}
function turnLine(S, k) {
  if (k !== 't00' || S.index?.D !== S.mine.D) return '';
  const t = turnoverEst(S.index.t00?.amt, S.ph.key === 'on' ? S.ph.min : CLOSE_MIN, state.turnRef);
  return t ? `<p class="idx-turn small">${esc(turnoverText(t))}</p>` : '';
}

// ---------- 盤中族群：題材成分股今天的漲跌，每 5 分鐘 ----------
let themeAt = 0, themeBusy = false;
async function tickThemes(force = false) {
  const S = live.S, on = S.ph?.key === 'on';
  if (themeBusy || !S.snap || S.ph.key === 'pre' || (!force && Date.now() - themeAt < (on ? 5 : 360) * 60e3)) return;
  themeBusy = true;
  try {
    const ids = [...new Set(THEMES.flatMap((t) => t.ids))].filter((id) => !S.q[id]), { stockinfo } = await chrome.storage.local.get('stockinfo');
    const more = {};
    for (const u of misURLs(ids.map((id) => ({ id, type: stockinfo?.map?.[id]?.type })))) Object.assign(more, parseMis(await ask(u, { extra: true })));
    state.themeQ = more;
    themeAt = Date.now();
    renderThemes();
  } catch (e) { themeAt = Date.now() - 4 * 60e3; /* 一分鐘後再試 */ } finally { themeBusy = false; }
}
function renderThemes() {
  const { q, mine } = live.S, board = themeBoard({ ...(state.themeQ || {}), ...q }, THEMES, mine?.ids || []);
  $('thSec').hidden = !board.length || !state.themeQ;
  if ($('thSec').hidden) return;
  const row = (b) => `<li class="th${b.mine ? ' mine' : ''}"><span class="th-n">${esc(b.name)}${b.mine ? ' <span class="muted small" title="有你的自選股">●</span>' : ''}</span><span class="num ${tone(b.avg)}">${sPct(b.avg, 1)}</span><span class="muted small num">${b.up}/${b.n} 漲</span><span class="th-l small">${b.rows.slice(0, 2).map((r) => `${link(r.id, r.name)} <span class="num ${tone(r.chg)}">${sPct(r.chg, 1)}</span>`).join('　')}</span></li>`;
  $('thList').innerHTML = board.map(row).join('');
  $('thNote').textContent = `題材成分股今天平均漲跌，每 5 分鐘更新・${new Date(themeAt + 8 * 3600e3).toISOString().slice(11, 16)}`;
}

function renderIndex(S) {
  const ix = (v) => (v ? v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '–');
  const one = (k, label) => {
    const x = S.q[k];
    if (!x?.price || !x.prev) return '';
    const ch = x.price - x.prev, pct = (ch / x.prev) * 100, pts = curveOf(S, k);
    const curve = pts.length >= 2 ? sparkSVG(pts, { prev: x.prev, w: 600, h: 90 }) : `<p class="muted small idx-wait">曲線載入中</p>`;
    return `<div class="idx-i"><div class="idx-top"><span class="idx-l">${label}</span><b>${ix(x.price)}</b><span class="${tone(ch)}">${ch > 0 ? '+' : ch < 0 ? '−' : ''}${Math.abs(ch).toFixed(2)}　${sPct(pct, 2)}</span></div><div class="idx-curve">${curve}</div><div class="idx-axis muted small num"><span>09:00</span><span>平盤 ${ix(x.prev)}・高 ${ix(x.high)}・低 ${ix(x.low)}</span><span>13:30</span></div>${turnLine(S, k)}</div>`;
  };
  const f = S.fut?.price ? `<p class="idx-fut num">台指期${S.fut.night ? '夜盤' : ''} <b>${S.fut.price.toLocaleString('en-US')}</b> <span class="${tone(S.fut.pct)}">${sPct(S.fut.pct, 2)}</span>　<span class="muted">${esc(S.fut.time || '')}</span></p>` : '';
  $('idx').innerHTML = one('t00', '加權指數') + one('o00', '櫃買指數');
  $('fut').innerHTML = f;
}

// 一列一檔：名稱｜今天的走勢曲線（虛線是平盤，淡線是支撐、壓力）｜現價與漲跌；下面是發生什麼、為什麼、過去怎樣
function renderStocks(S) {
  if (!S.mine.ids.length) { $('stList').innerHTML = '<li class="empty">先到收盤速覽加入自選股</li>'; return; }
  if (!S.snap) return; // 第一次還沒拿到報價，留著「載入中」
  $('stList').innerHTML = orderRows(S.rows).map((r) => {
    const wx = warnOf(state.warn, r.id), wt = warnTag(wx, state.warn);
    const warn = wt ? `<span class="warn-tag ${wt.cls}" title="${esc(warnLine(wx, state.warn))}">${esc(wt.t)}</span>` : '';
    const idc = `<div class="st-id">${link(r.id, r.name)}<span class="muted small">${r.id}${r.holding ? '・持股' : ''}</span>${warn}</div>`;
    if (r.wait) return `<li class="st">${idc}<div class="st-curve"></div><div class="st-px"><span class="muted">尚未成交</span></div></li>`;
    const pts = curveOf(S, r.id);
    const curve = pts.length >= 2 ? sparkSVG(pts, { prev: r.prev, sup: r.sup, res: r.res }) : '<span class="muted small">曲線資料累積中</span>';
    const dg = (fmtP(r.price).split('.')[1] || '').length;
    const px = `<b>${fmtP(r.price)}</b><span class="pill ${tone(r.chg)}">${r.chg == null ? '' : (r.chg > 0 ? '▲' : r.chg < 0 ? '▼' : '') + Math.abs(r.chg).toFixed(dg)}　${sPct(r.chgPct, 2)}</span>`;
    const meta = [r.sup ? '支撐 ' + fmtP(r.sup) : '', r.res ? '壓力 ' + fmtP(r.res) : '', r.volRatio == null ? '' : '預估量 ' + r.volRatio.toFixed(1) + ' 倍', r.high ? `今高 ${fmtP(r.high)}・今低 ${fmtP(r.low)}` : '', depthText(r.depth)].filter(Boolean).join('　');
    const ev = r.events || [], w = whyLive(r.chgPct, S.base, r.id, S.idx), hint = S.ph.key === 'on' ? ev.map(pastText).find(Boolean) : ''; // 收盤後結果已經知道，不用再寫過去的比例
    const why = w ? `<div class="st-why num">${whyParts(w).join('　')}${whyText(w) ? `　<b>${esc(whyText(w))}</b>` : ''}</div>` : '';
    const msg = `<div class="st-msg">${ev.map((e, i) => `<span class="ev${i ? '' : ' p' + Math.min(e.pri, 3)}">${esc(e.t)}</span>`).join('')}${hint ? `<span class="ev">${esc(hint)}</span>` : ''}<span class="st-meta num">${meta}</span></div>${why}`;
    const pri = ev[0]?.pri;
    return `<li class="st${pri === 1 ? ' p1' : pri === 2 ? ' p2' : ''}">${idc}<div class="st-curve">${curve}</div><div class="st-px num">${px}</div>${msg}</li>`;
  }).join('');
}

const pipNow = (S) => pipHTML({ q: S.q, fut: S.fut, rows: S.rows, base: S.base, idx: S.idx, log: S.log, note: $('status').textContent });

const live = startLive({
  index: true,
  visible: () => !document.hidden || pipOpen(),
  onStatus: (t) => { $('status').textContent = t || ''; if (pipOpen()) paintPip(pipNow(live.S)); },
  onDraw: (S) => {
    const today = ['on', 'pre', 'post'].includes(S.ph.key), t = [S.q.t00?.time, ...S.rows.map((r) => r.time)].filter(Boolean).sort().at(-1);
    $('asof').textContent = today ? (S.ph.key === 'pre' ? '' : t?.slice(0, 5) || '') : dayText(S.ph.D);
    $('stNote').textContent = t ? `${today ? '' : dayText(S.ph.D) + ' '}${t.slice(0, 5)} 的行情` : '';
    $('logH').textContent = today ? '今天盤中記事' : `${dayText(S.ph.D)} 盤中記事`;
    renderIndex(S);
    // 開盤前只看試撮；9 點以後才有個股狀態和記事
    const pre = S.ph.key === 'pre';
    $('preSec').hidden = !pre;
    $('stSec').hidden = $('logSec').hidden = pre;
    $('iv').classList.toggle('one', pre);
    if (pre) {
      $('pre').innerHTML = preHTML(S.rows, S.fut);
    } else {
      renderStocks(S);
      $('log').innerHTML = logHTML(S.log);
    }
    renderThemes();
    if (pipOpen()) paintPip(pipNow(S));
    tickThemes().catch(() => {});
  },
});
setInterval(live.tick, 1000);
$('refresh').addEventListener('click', () => { live.refresh(); tickThemes(true).catch(() => {}); });

// ---------- 側邊欄與浮動小窗 ----------
const pipBtn = $('pip'), pipBar = $('pipBar');
function pipLabel() { pipBtn.textContent = pipOpen() ? '關掉小窗' : '浮動小窗'; pipBar.hidden = pipOpen() || location.hash !== '#pip'; }
async function togglePip() {
  if (pipOpen()) return closePip();
  try { await openPip(pipNow(live.S), { convention: state.convention, scale: uiScale(), onClose: pipLabel }); } catch (e) { $('status').textContent = '小窗打不開，請再按一次'; }
  pipLabel();
}
if (!pipOK()) pipBtn.hidden = true;
pipBtn.addEventListener('click', togglePip);
$('pipGo').addEventListener('click', togglePip);
window.addEventListener('hashchange', pipLabel);
pipLabel();
if (!chrome.sidePanel?.open) $('side').hidden = true;
$('side').addEventListener('click', async () => { try { await chrome.sidePanel.open({ windowId: (await chrome.windows.getCurrent()).id }); } catch (e) { $('status').textContent = '側邊欄打不開，請按工具列的插件圖示，再按「側邊欄」'; } });

getSettings().then(({ convention }) => { state.convention = convention; document.documentElement.dataset.convention = convention; });
readWarn().then((w) => { state.warn = w; live.draw(); }).catch(() => {});
loadTurnRef().then((r) => { state.turnRef = r; live.draw(); }).catch(() => {});
