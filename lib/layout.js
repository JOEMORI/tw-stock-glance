// 收盤速覽的版面：區塊可以收起（記住每個區塊的狀態），也可以在設定裡整個隱藏。
// 收起只影響畫面，資料照常更新；打開時就是最新的。
export const SECTIONS = [
  { id: 'secWarn', label: '自選股警訊總表' },
  { id: 'secChips', label: '籌碼分析' },
  { id: 'secFund', label: '基本面與估價' },
  { id: 'secNews', label: '公告與新聞' },
  { id: 'secRel', label: '關聯與行事曆' },
  { id: 'secPeers', label: '同業比較' },
  { id: 'secScore', label: '訊號準不準' },
];
// 使用者要求：每次打開頁面都全部展開，收起只在這次瀏覽有效（不記住）
export const DEFAULT_COLLAPSED = [];
export function isCollapsed() {
  return false;
}

export async function loadLayout() {
  const { uiCollapsed = {} } = await chrome.storage.local.get('uiCollapsed').catch(() => ({}));
  return uiCollapsed;
}

// 每個區塊的第一個子元素是標題列：在裡面加「收起／展開」，點標題文字也能切換
// 3.0 起收盤速覽改成分頁，一次只看一組，不再需要收起按鈕
export function initCollapsible(doc, saved, onChange) {
  if (doc.querySelector('.tabs')) return;
  for (const { id, label } of SECTIONS) {
    const sec = doc.getElementById(id);
    if (!sec || sec.dataset.collapsible) continue;
    sec.dataset.collapsible = '1';
    const head = sec.firstElementChild;
    if (!head) continue;
    head.classList.add('sec-head');
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = 'sec-toggle';
    btn.dataset.sec = id;
    btn.setAttribute('aria-controls', id);
    head.appendChild(btn);
    const set = (c) => {
      sec.classList.toggle('collapsed', c);
      btn.textContent = c ? '展開' : '收起';
      btn.setAttribute('aria-expanded', String(!c));
      btn.title = (c ? '展開' : '收起') + label;
    };
    set(isCollapsed(id, saved));
    btn.addEventListener('click', () => { const c = !sec.classList.contains('collapsed'); set(c); onChange?.(id, c); });
    sec.expand = () => { if (sec.classList.contains('collapsed')) { set(false); onChange?.(id, false); } };
  }
}

// 設定裡隱藏的區塊：整個不顯示，跳轉列也拿掉
export function applyHidden(doc, hidden = []) {
  const hs = new Set(hidden);
  for (const { id } of SECTIONS) {
    const sec = doc.getElementById(id);
    if (sec) sec.hidden = hs.has(id);
    const j = doc.querySelector(`[data-jump="${id}"]`);
    if (j) j.hidden = hs.has(id);
  }
  // 分頁：底下的區塊都隱藏了，分頁按鈕也拿掉
  for (const b of doc.querySelectorAll('.tabs [data-tab]')) {
    const secs = [...doc.querySelectorAll(`#main > section[data-tab="${b.dataset.tab}"]`)];
    b.hidden = secs.length > 0 && secs.every((x) => x.hidden);
  }
}
