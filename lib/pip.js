// 浮動小窗：Chrome 的子母畫面視窗，會浮在其他軟體上面。
// 只能從分頁開（側邊欄開不出來），一定要使用者按一下，而且那個分頁關掉小窗也會關。
let win = null, root = null;
export const pipOK = () => 'documentPictureInPicture' in globalThis;
export const pipOpen = () => !!win;
export async function openPip(html, { convention = 'tw', scale = 1, onClose = () => {} } = {}) {
  if (win) { win.focus(); return win; }
  const w = await documentPictureInPicture.requestWindow({ width: Math.round(320 * scale), height: Math.round(440 * scale) });
  const d = w.document;
  d.documentElement.lang = 'zh-Hant';
  d.documentElement.dataset.convention = convention;
  d.title = '盤中';
  for (const f of ['styles/base.css', 'styles/live.css']) { const l = d.createElement('link'); l.rel = 'stylesheet'; l.href = chrome.runtime.getURL(f); d.head.append(l); }
  d.body.className = 'pip';
  d.body.style.zoom = String(scale); // 跟頁面用同一個字體大小
  root = d.createElement('main');
  d.body.append(root);
  win = w;
  w.addEventListener('pagehide', () => { win = root = null; onClose(); });
  paintPip(html);
  return w;
}
export function paintPip(html) { if (root && root.dataset.h !== html) { root.innerHTML = html; root.dataset.h = html; } }
export function closePip() { win?.close(); }
