// 每一頁共用的頁首：同一個搜尋框（股票、ETF、產業、功能都找得到）和通知中心。
import { esc, md } from './format.js';
import { getStockInfo } from './api.js';
import { rankStocks, installStockSuggest, setExtras } from './stock-suggest.js';
import { MAPS } from './group-map.js';
import { inbox, extra, markRead } from './inbox.js';
import { ownIds, myAnnouncements } from './announce.js';
import { tstToday } from './market.js';

// 功能在哪裡：[名稱, 別的叫法, 網址, 在哪一頁]
export const FEATURES = [
  ['有什麼變了', '每日變化 昨天 上週 上個月 比較 變化', 'radar.html#diff', '市場'], ['營運轉折', '回溫 轉正 轉盈 毛利連升 背離 加速', 'radar.html#pick=turn', '市場'], ['指數調整', '成分股 換股 納入 刪除 定期審核 生效', 'etf.html#rev', 'ETF'],
  ['大盤體質', '大盤 今日異常 市場', 'radar.html#market', '市場'], ['國際與總經', '匯率 台幣 美元 利率 美債 殖利率 外銷訂單 出口 貨幣 M1B M2 燈號 工業生產 期貨 未平倉 選擇權 籌碼 景氣', 'radar.html#macro', '市場'],
  ['大事拆解', '事件 影響 關稅 降息 地震', 'radar.html#event', '市場'], ['題材強弱', '族群 強弱 新聞 法人', 'radar.html#theme', '市場'],
  ['選股台', '條件 篩選 本益比 殖利率', 'radar.html#pick', '市場'], ['選股訂閱', '新進 退出 通知', 'radar.html#pick=sub', '市場'], ['多重訊號', '同時轉強 基本面 籌碼 技術 交叉', 'radar.html#pick=multi', '市場'], ['公告與情報', '重大訊息 關鍵字 內部人', 'radar.html#news', '市場'],
  ['上下游圖', '供應鏈 產業鏈 族群', 'radar.html#map', '產業'], ['產業景氣', '溫度圖 熱力圖 景氣 轉折 毛利率 營收 擴張 衰退', 'radar.html#cycle', '產業'], ['資金輪動', '資金 流向 成交比重 哪一段在漲', 'radar.html#chain', '產業'],
  ['海外客戶', '輝達 NVIDIA 微軟 Microsoft Meta 蘋果 Apple AMD 超微 美光 Micron Google Amazon 供應鏈 資本支出', 'radar.html#client', '產業'], ['集團股', '集團 母公司 子公司', 'radar.html#group', '產業'],
  ['找 ETF', 'ETF 基金 淨值 折價 溢價 規模', 'etf.html#find', 'ETF'], ['ETF 重疊率', '重疊 比較 重複', 'etf.html#compare', 'ETF'], ['ETF 合起來看', '前十大 合併 集中度 模擬', 'etf.html#mix', 'ETF'], ['配息日曆', '除息 股利 配息 領息', 'etf.html#div', 'ETF'],
  ['每週報告', '下週 大事 行事曆', 'weekly.html', '每週報告'], ['盤中即時', '即時 試撮 五檔', 'intraday.html', '盤中・持股'], ['計畫與持股', '停損 持股 計畫 成績單', 'plan.html', '盤中・持股'], ['曝險與股息', '曝險 集中 股息 收入 領多少', 'plan.html#risk', '盤中・持股'], ['決策檢討', '檢討 紀錄 為什麼買', 'plan.html#review', '盤中・持股'],
];
const norm = (s) => String(s || '').normalize('NFKC').replace(/臺/g, '台').replace(/\s+/g, '').toUpperCase();
export function findFeatures(q, limit = 4) {
  const t = norm(q); if (!t || /^\d/.test(t)) return [];
  const of = (words, x) => { const l = words.map(norm); return l.some((w) => w === t) ? 3 : l.some((w) => w.startsWith(t)) ? 2 : t.length >= 2 && l.some((w) => w.includes(t)) ? 1 : 0; };
  const f = FEATURES.map(([name, alt, href, page]) => ({ name, href, tag: page, s: Math.max(of([name]) && of([name]) + 0.5, of(alt.split(' '))) }));
  const g = MAPS.map((m) => ({ name: `${m.name} 上下游`, href: `radar.html#map=${encodeURIComponent(m.name)}`, tag: '產業', s: Math.max(of([m.name]), of([...m.stages.map((x) => x.name), ...(m.aka || [])]) - 0.4) })); // 分段的名稱也找得到：矽晶圓、IC 載板
  return [...f, ...g].filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, limit);
}
setExtras(findFeatures);

const go = (href) => { const [p, h] = href.split('#'), here = location.pathname.split('/').pop(); if (p === here) { if (location.hash === '#' + (h || '')) window.dispatchEvent(new Event('hashchange')); else location.hash = h || ''; } else location.href = href; };
async function bell(box, limit = 40) {
  const data = await chrome.storage.local.get(['trackEvents', 'scans', 'theses', 'decisions', 'signalsRead', 'stockinfo', 'pg:etf', 'pg:etf-hist', 'pg:etf-w', 'pg:world']), ids = await ownIds(), today = tstToday();
  const info = data.stockinfo?.map || {}, pg = (k) => data['pg:' + k]?.v, fund = Object.fromEntries((pg('etf')?.list || []).map((x) => [x[0], x[1]])), nameOf = (id) => info[id]?.name || fund[id] || id;
  data.anns = await myAnnouncements(); data.extra = extra(ids, { hist: pg('etf-hist')?.hist, w: pg('etf-w')?.w, co: pg('world')?.co?.v, date: pg('etf')?.date, today, nameOf });
  const l = inbox(data, ids, { today, nameOf }), un = l.filter((x) => !x.read);
  box.querySelector('summary').innerHTML = `通知${un.length ? ` <b class="bell-n num">${un.length > 99 ? '99+' : un.length}</b>` : ''}`;
  box.querySelector('summary').setAttribute('aria-label', `通知中心，${un.length} 則還沒看`);
  box.querySelector('.bell-body').innerHTML = `<div class="row-between"><b>通知中心</b>${un.length ? '<button type="button" class="btn" data-readall>全部看過了</button>' : ''}</div>${l.length ? `<ol>${l.slice(0, limit).map((x) => `<li class="${x.read ? 'read' : ''}"><a href="${esc(x.href)}" data-key="${esc(x.key)}"><small class="num">${md(x.date)}　${esc(x.kind)}</small>${esc(x.text)}</a></li>`).join('')}</ol>${l.length > limit ? `<button type="button" class="btn" data-bellmore>再看 40 則（還有 ${l.length - limit} 則）</button>` : ''}` : '<p class="muted small">最近七天沒有需要看的。自選股與持股的重要公告、停損提醒、選股訂閱都會放在這裡。</p>'}`;
  return un.map((x) => x.key);
}
export async function initShell() {
  const top = document.querySelector('.top-right'); if (!top) return;
  let form = document.getElementById('findForm'); const own = !!form;
  if (!own) {
    form = document.createElement('form'); form.id = 'findForm'; form.className = 'find'; form.setAttribute('role', 'search');
    form.innerHTML = '<label for="findInput" class="sr">搜尋</label><input id="findInput" type="search" list="stockList" autocomplete="off">';
    top.querySelector('#status')?.after(form) ?? top.prepend(form);
    if (!document.getElementById('stockList')) { const d = document.createElement('datalist'); d.id = 'stockList'; form.after(d); }
  }
  const input = document.getElementById('findInput'), list = document.getElementById('stockList'); input.placeholder = '找股票、ETF、產業、功能';
  const box = document.createElement('details'); box.className = 'bell'; box.innerHTML = '<summary>通知</summary><div class="bell-body"></div>'; form.after(box);
  let keys = [], limit = 40; const paint = () => bell(box, limit).then((k) => { keys = k; }).catch(() => {});
  box.addEventListener('click', async (e) => {
    if (e.target.closest('[data-bellmore]')) { limit += 40; paint(); return; }
    if (e.target.closest('[data-readall]')) { await markRead(keys); paint(); return; }
    const a = e.target.closest('a[data-key]'); if (a) { e.preventDefault(); await markRead([a.dataset.key]).catch(() => {}); box.open = false; go(a.getAttribute('href')); paint(); }
  });
  document.addEventListener('click', (e) => { if (box.open && !box.contains(e.target)) box.open = false; });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && box.open) { box.open = false; box.querySelector('summary').focus(); } });
  paint();
  chrome.storage.onChanged.addListener((c, a) => { if (a === 'local' && (c.signalsRead || c.annsMine || c['pg:etf-hist'] || c['pg:world'] || c.trackEvents || c.scans || c.theses || c.decisions)) paint(); });
  if (own) return;
  form.addEventListener('submit', (e) => {
    e.preventDefault(); const q = input.value.trim(); if (!q) return;
    const all = [...list.options].map((x) => { const i = x.value.indexOf(' '); return { code: x.value.slice(0, i), name: x.value.slice(i + 1) }; }), hit = rankStocks(all, q, 1)[0], f = findFeatures(q, 1)[0];
    input.value = ''; if (hit && !(hit.near && f)) location.href = `dashboard.html#${hit.code}`; else if (f) go(f.href); else { const s = document.getElementById('status'); if (s) s.textContent = `找不到「${q}」`; }
  });
  document.addEventListener('keydown', (e) => { if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.target.closest('input, textarea, select')) { e.preventDefault(); input.focus(); } });
  if (!list.options.length) { const info = await getStockInfo().catch(() => ({})); if (!list.options.length) list.innerHTML = Object.keys(info).filter((id) => /^\d{4,6}[A-Z]?$/.test(id)).map((id) => `<option value="${id} ${esc(info[id].name)}"></option>`).join(''); }
  installStockSuggest();
}
