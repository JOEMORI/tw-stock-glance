// 每晚由 GitHub 整理好的資料（joemori.github.io）。存在本機，一小時內不重抓；抓不到就用上次的，並說明是哪一天的。
import { fetchWithTimeout } from './net.js';
import { CLEAN } from './remote-clean.js';
export const DATA_URL = 'https://joemori.github.io/tw-stock-glance/data/';
const TTL = 3600e3, mem = {};
const OK = { world: (x) => x && typeof x === 'object' && Object.values(x).some((v) => v?.v), etf: (x) => x?.list?.length > 200, 'etf-hist': (x) => Object.keys(x?.hist || {}).length > 0, 'etf-w': (x) => Object.keys(x?.w || {}).length > 0, insiders: (x) => !!x?.d };
// 回傳 { v 內容, got 取得時間, old 這次沒抓到用上次的 }；從來沒有過就回傳 null
export function loadRemote(name, { fetchFn = fetchWithTimeout, now = Date.now(), force = false } = {}) {
  return (mem[name] ||= (async () => {
    const k = 'pg:' + name, c = (await chrome.storage.local.get(k))[k] || null;
    if (!force && c && now - c.got < TTL && now >= c.got) return c;
    try {
      const r = await fetchFn(`${DATA_URL}${name}.json`, { cache: 'no-cache' }, 20_000); if (!r.ok) throw new Error(r.status);
      const raw = await r.json(); if (!OK[name](raw)) throw new Error('內容不完整'); const v = CLEAN[name](raw); if (!OK[name](v)) throw new Error('內容不完整');
      if (name === 'etf' && c?.v?.date > (v.date || '')) throw new Error('比手上的還舊');
      if (name === 'etf-w') for (const [id, h] of Object.entries(c?.v?.w || {})) if (!v.w[id] || v.w[id].d < h.d) if (now - Date.parse(h.d) < 30 * 864e5) v.w[id] = h; // 這次少了或變舊的基金，留著上次的
      const o = { v, got: now }; await chrome.storage.local.set({ [k]: o }).catch(() => {}); return o;
    } catch (e) { return c && { ...c, old: true }; }
  })().finally(() => { setTimeout(() => { delete mem[name]; }, 0); }));
}
// 「資料日 12/24，12/26 08:06 取得，來源：…」。days：超過幾天沒更新就提醒
const two = (n) => String(n).padStart(2, '0');
export function stampOf({ d, at, days = 7, now = Date.now() }) {
  const t = at ? new Date(typeof at === 'number' ? at : Date.parse(at)) : null, day = String(d || '').length === 7 ? `${d}-28` : d;
  return { day: d ? (String(d).length === 7 ? `${d.slice(0, 4)} 年 ${+d.slice(5)} 月` : `${+d.slice(5, 7)}/${+d.slice(8, 10)}`) : '不明', at: t && !Number.isNaN(+t) ? `${t.getMonth() + 1}/${t.getDate()} ${two(t.getHours())}:${two(t.getMinutes())}` : '', stale: !!day && (now - Date.parse(day)) / 864e5 > days };
}
export function stampHTML(x, { esc }) {
  const s = stampOf(x), u = /^https:\/\//.test(x.url || '') ? `<a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${esc(x.src || '來源')}</a>` : esc(x.src || '');
  return `<span class="stamp${s.stale ? ' stale' : ''}">資料日 ${s.day}${s.stale ? '（很久沒更新）' : ''}${s.at ? `，${s.at} 取得` : ''}${u ? `，${u}` : ''}</span>`;
}
