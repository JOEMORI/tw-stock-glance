// 新版提醒：GitHub Pages 上的 version.json 由每次發布時產生。只比版本號，不會自動下載或安裝。
import { fetchWithTimeout } from './net.js';
export const SITE = 'https://joemori.github.io/tw-stock-glance/';
export const ZIP_URL = SITE + 'download/tw-stock-glance.zip';

export function newer(a, b) { // a 比 b 新
  const x = String(a || '').split('.').map(Number), y = String(b || '').split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0; }
  return false;
}
export async function checkUpdate({ current, force = false, fetchFn = (u, o) => fetchWithTimeout(u, o, 12_000) } = {}) {
  const KEY = 'updInfo';
  const { [KEY]: c } = await chrome.storage.local.get(KEY);
  let info = c?.info || null;
  const ttl = info && newer(info.version, current) ? 60e3 : 6 * 3600e3; // 有新版還沒裝的時候每次打開都再查，畫面上才會是最新的那一版
  if (force || !c || Date.now() - c.at > ttl) {
    try {
      const r = await fetchFn(SITE + 'version.json', { cache: 'no-store' });
      if (r.ok) { const j = await r.json(); if (/^\d+(\.\d+)+$/.test(j?.version)) info = { version: j.version, date: String(j.date || ''), notes: (j.notes || []).slice(0, 5).map(String) }; }
      await chrome.storage.local.set({ [KEY]: { at: Date.now(), info } });
    } catch (e) { /* 連不上就用上次的 */ }
  }
  return info && newer(info.version, current) ? info : null;
}
