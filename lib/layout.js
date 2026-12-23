// 收盤速覽的版面：不看的區塊可以在設定裡整個隱藏。只影響畫面，資料照常更新。
export const SECTIONS = [
  { id: 'secChips', label: '籌碼分析' },
  { id: 'secFund', label: '基本面與估價' },
  { id: 'secNews', label: '公告與新聞' },
  { id: 'secRel', label: '關聯與行事曆' },
  { id: 'secPeers', label: '同業與集團' },
  { id: 'secScore', label: '訊號準不準' },
];
// 記住的畫面選擇（自選股排序、族群與法人的切換等）。使用者要求每次打開都全部展開，所以沒有「收起」這種狀態
export async function loadLayout() {
  const { uiCollapsed = {} } = await chrome.storage.local.get('uiCollapsed').catch(() => ({}));
  return uiCollapsed;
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
