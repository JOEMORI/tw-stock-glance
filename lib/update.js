// 新版提醒：GitHub Pages 上的 version.json 由每次發布時產生。只比版本號，不會自動下載或安裝。
import { fetchWithTimeout } from './net.js';
export const SITE = 'https://joemori.github.io/tw-stock-glance/';
export const ZIP_URL = SITE + 'download/tw-stock-glance.zip';

export function newer(a, b) { // a 比 b 新
  const x = String(a || '').split('.').map(Number), y = String(b || '').split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0; }
  return false;
}
const KEY = 'updInfo', AGAIN = 60e3; // 每次打開都查，一分鐘內不重查。version.json 只有幾百個位元組；以前沒有新版時記 6 小時，剛發布的版本會一直看不到
// 回傳 { info, ok }：info 是比較新的版本或 null；ok 為 false 表示這次連不上，info 是上次查到的
export async function lookUpdate({ current, force = false, fetchFn = (u, o) => fetchWithTimeout(u, o, 12_000) } = {}) {
  const { [KEY]: c } = await chrome.storage.local.get(KEY);
  let info = c?.info || null, ok = true;
  if (force || !c || !(Math.abs(Date.now() - c.at) < AGAIN)) { // 電腦時間往回調過也要重查
    ok = false;
    try {
      const r = await fetchFn(SITE + 'version.json', { cache: 'no-store' }), j = r.ok ? await r.json() : null;
      if (/^\d+(\.\d+)+$/.test(j?.version)) { info = { version: j.version, date: String(j.date || ''), notes: (j.notes || []).slice(0, 5).map(String) }; ok = true; await chrome.storage.local.set({ [KEY]: { at: Date.now(), info } }); }
    } catch (e) { /* 連不上就用上次的，下次打開再查 */ }
  }
  return { info: info && newer(info.version, current) ? info : null, ok };
}
export const checkUpdate = async (o) => (await lookUpdate(o)).info;
// 資料夾裡的檔案是哪一版。插件的網頁檔是直接從資料夾讀的，所以檔案換了、還沒重新載入時，會和正在用的版本不同
export async function diskVersion() {
  try { const j = await (await fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' })).json(); return /^\d+(\.\d+)+$/.test(j?.version) ? j.version : null; } catch (e) { return null; }
}
