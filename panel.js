// 側邊欄：固定在 Chrome 右邊，換分頁也還在。
import { initScale } from './lib/ui.js';
initScale();
import { getSettings } from './lib/storage.js';
import { startLive } from './lib/live-page.js';
import { indexHTML, orderRows, rowHTML, preHTML, logHTML, dayText } from './lib/live-view.js';
import { curveOf } from './lib/live.js';
import { openTab } from './lib/open-tab.js';
import { $, esc } from './lib/format.js';

const put = (el, html) => { if (el.dataset.h !== html) { el.innerHTML = html; el.dataset.h = html; } };

const live = startLive({
  onStatus: (t, bad) => { $('status').textContent = t || ''; $('status').classList.toggle('bad', !!bad); },
  onDraw: (S) => {
    const { ph, mine, q, base, idx, fut } = S, today = ph.key === 'on' || ph.key === 'pre' || ph.key === 'post';
    $('title').textContent = today ? '盤中' : `盤中（${dayText(ph.D)}）`;
    $('logH').textContent = today ? '今天盤中記事' : `${dayText(ph.D)} 盤中記事`;
    put($('idx'), indexHTML(q, fut) || '<p class="muted small">載入中…</p>');
    const pre = ph.key === 'pre', n = S.log?.items?.length || 0;
    $('preSec').hidden = !pre;
    $('stSec').hidden = $('logSec').hidden = pre;
    put($('sum'), !pre && S.log?.summary ? `${esc(S.log.summary)}${n ? ` <a href="#logH">看 ${n} 則記事</a>` : ''}` : '');
    if (!mine.ids.length) { $('stSec').hidden = false; return put($('list'), '<li class="muted small">先到收盤速覽加入自選股。</li>'); }
    if (pre) return put($('pre'), preHTML(S.rows, fut));
    if (!S.snap) return; // 第一次還沒拿到報價，留著「載入中」
    put($('list'), orderRows(S.rows).map((r) => rowHTML(r, { base, idx, pts: curveOf(S, r.id), past: ph.key === 'on' })).join('')); // 收盤後結果已經知道，不用再寫過去的比例
    put($('log'), logHTML(S.log, { head: false }));
  },
});
setInterval(live.tick, 1000);

document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-go]');
  if (!a || !chrome.tabs?.create) return;
  e.preventDefault();
  openTab('dashboard.html#' + a.dataset.go);
});
$('full').addEventListener('click', () => openTab('intraday.html'));
$('pip').addEventListener('click', () => openTab('intraday.html#pip'));
getSettings().then(({ convention }) => { document.documentElement.dataset.convention = convention; });
