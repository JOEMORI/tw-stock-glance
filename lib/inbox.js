// 通知中心：把散在各頁的提醒收在一起。自選股、持股、觀察清單的重要公告，停損與計畫，選股訂閱，到期要回頭看的筆記。
import { classify } from './intel.js';
import { premium } from './etf.js';
import { CLIENTS } from './client-map.js';
import { sPct } from './format.js';
const KIND = { sell: '處分資產', buyback: '買回股票', capital: '增資減資', order: '接單合約', clarify: '澄清報導', fix: '更正財報' };
// 哪些公告值得放進來：情報分類有的，加上法說、營收、獲利、配息、更正。其他例行公告在個股頁看得到，不放進來吵人
export function annKind(a) {
  const c = classify(a)?.cat; if (KIND[c]) return KIND[c]; const s = String(a.s || '');
  if (/更正|補正/.test(s)) return '更正'; if (/法人說明會|法說會/.test(s)) return '法說會'; if (/自結|營業收入|營收/.test(s)) return '營收獲利';
  if (/(董事會.*(通過|決議).*(財務報告|財務報表))|每股盈餘/.test(s)) return '財報'; if (/股利|配息|現金.*分派/.test(s) && !/基準日.*更|代/.test(s)) return '股利';
  return null;
}
// 自己有的 ETF：折溢價偏離平常、成分新增或剔除；海外客戶剛公布財報而且你有它的供應商
export function extra(ids, { hist = {}, w = {}, co = {}, date, today, nameOf = (x) => x }) {
  const out = [], own = new Set(ids);
  for (const id of own) { const p = premium(hist[id]); if (p?.odd && date >= back(today, 3)) out.push({ key: `prem-${id}-${date}`, date, id, kind: '折溢價', text: `${nameOf(id)} 折溢價 ${sPct(p.now, 2)}，平常約 ${sPct(p.avg, 2)}，${p.odd === 'hi' ? '現在買比平常貴' : '現在賣比平常吃虧'}`, href: `etf.html#one=${id}`, pri: 2 });
    const l = (w[id]?.log || [])[0]; if (l && l.d >= back(today, 7) && (l.new?.length || l.out?.length)) out.push({ key: `comp-${id}-${l.d}`, date: l.d, id, kind: 'ETF 換股', text: `${nameOf(id)}：${[l.new?.length ? `新增 ${l.new.slice(0, 4).map((x) => nameOf(x[0])).join('、')}` : '', l.out?.length ? `剔除 ${l.out.slice(0, 4).map((x) => nameOf(x[0])).join('、')}` : ''].filter(Boolean).join('，')}`, href: `etf.html#one=${id}`, pri: 3 }); }
  for (const c of CLIENTS) { const q = co[c.k], s = q?.since; if (!s || s < back(today, 7)) continue; const hit = [...new Set(c.sup.map((x) => x.id))].filter((id) => own.has(id)), r = q.rev.at(-1), g = c.capex ? q.capex?.at(-1) : null; if (hit.length) out.push({ key: `co-${c.k}-${r[0]}`, date: s, kind: '海外客戶', text: `${c.name} 公布新一季財報，營收年增 ${sPct(r[2], 0)}${g?.[2] != null ? `、資本支出年增 ${sPct(g[2], 0)}` : ''}。你的 ${hit.map(nameOf).join('、')} 供貨給它`, href: `radar.html#client=${c.k}`, pri: 2 }); }
  return out;
}
const back = (d, n) => new Date(Date.parse(d) - n * 864e5).toISOString().slice(0, 10);
export function inbox(data, ids, { today, nameOf = (x) => x, days = 7 } = {}) {
  const out = [], push = (x) => out.push(x), nm = (id) => (nameOf(id) === id ? id : `${nameOf(id)} ${id}`);
  const te = data.trackEvents; for (const x of te?.list || []) if (te.date >= back(today, days)) push({ key: te.date + x.text, date: te.date, id: x.id, kind: '持股計畫', text: x.text, href: 'plan.html', pri: 1 });
  for (const id of new Set(ids)) for (const a of data.anns?.[id] || []) { if (a.d < back(today, days) || a.d > today) continue; const k = annKind(a); if (k) push({ key: `${id}-${a.at}-${a.t}-${a.s}`, date: a.d, time: a.t, id, kind: k, text: `${nm(id)}：${a.s}`, href: `dashboard.html#${id}/news`, pri: 3 }); }
  for (const s of data.scans || []) if (s.date && s.date >= back(today, days) && (s.added?.length || s.left?.length)) push({ key: `scan-${s.key}-${s.date}`, date: s.date, kind: '選股訂閱', text: `${s.name}：新進 ${s.added.length} 檔、退出 ${s.left.length} 檔`, href: 'radar.html#pick=sub', pri: 2 });
  for (const t of data.theses || []) if (!t.done && t.due && t.due <= today) push({ key: 'thesis-' + t.key, date: t.due, id: t.id, kind: '該回頭看', text: `${nm(t.id)}：${t.text}`, href: `dashboard.html#${t.id}/news`, pri: 2 });
  for (const t of data.decisions || []) if (!t.review && t.due && t.due <= today) push({ key: 'dec-' + t.key, date: t.due, id: t.id, kind: '該檢討', text: `${nm(t.id)}：${t.text}`, href: 'plan.html#review', pri: 2 });
  for (const x of data.extra || []) push(x);
  const seen = new Set(data.signalsRead || []), uniq = new Map(); for (const x of out) if (!uniq.has(x.key)) uniq.set(x.key, { ...x, read: seen.has(x.key) });
  return [...uniq.values()].sort((a, b) => a.read - b.read || b.date.localeCompare(a.date) || a.pri - b.pri || String(b.time || '').localeCompare(String(a.time || '')));
}
export async function markRead(keys) { const { signalsRead = [] } = await chrome.storage.local.get('signalsRead'); await chrome.storage.local.set({ signalsRead: [...new Set([...signalsRead, ...keys])].slice(-800) }); }
