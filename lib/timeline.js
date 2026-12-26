// 事件時間軸：公告（逐日收到的全文＋觀測站補的歷史主旨）、行事曆、營收與財報、你寫的筆記，照時間排在一起。純計算
export const TYPES = ['財報營收', '法說會', '股利', '投資處分', '增資籌資', '更正', '人事', '筆記', '其他', '例行買賣'];
export function typeOf(s) {
  if (/(取得|處分|買賣|交易).{0,12}(有價證券|固定收益|基金受益憑證|貨幣市場|金融商品|結構型)|(有價證券|固定收益證券).{0,6}(取得|處分)/.test(s) && !/更正|股權|普通股/.test(s)) return '例行買賣'; // 子公司拿閒錢買賣債券基金，量大又沒什麼影響，預設收起來
  if (/更正|補正|重編/.test(s)) return '更正'; if (/法人說明會|法說會|投資人說明會|投資論壇|受邀參加/.test(s)) return '法說會'; if (/股利|配息|除息|除權|盈餘分配|盈餘分派/.test(s)) return '股利'; if (/財務報告|財務報表|營業收入|營收|每股盈餘|自結|獲利/.test(s)) return '財報營收';
  if (/私募|增資|減資|公司債|買回|庫藏股|認股|限制員工權利/.test(s)) return '增資籌資'; if (/取得|處分|投資|擴廠|設備|合約|訂單|得標|資本支出|合併|收購|分割/.test(s)) return '投資處分'; if (/董事|監察|總經理|發言人|主管|會計師|辭任|異動|股東會/.test(s)) return '人事'; return '其他';
}
const core = (s) => String(s).replace(/[（(].{0,30}?[)）]/g, '').replace(/公告|更正|補正|補充|修正|重編|本公司|代子公司|代重要子公司|之?說明|[\s，、。：:「」]/g, '');
const grams = (s) => { const b = new Set(); for (let i = 0; i < s.length - 1; i++) b.add(s.slice(i, i + 2)); return b; };
// 更正公告對回原本那一則：主旨去掉「更正、公告」這些字以後夠像，而且在一年內。list 新到舊
export function linkFixes(list) {
  const out = list.map((x) => ({ ...x })), key = out.map((x) => grams(core(x.s)));
  out.forEach((x, i) => {
    if (!/更正|補正|重編/.test(x.s) || key[i].size < 4) return; let best = null, hi = 0.6;
    for (let j = i + 1; j < out.length; j++) { if (Date.parse(x.d) - Date.parse(out[j].d) > 370 * 864e5) break; if (key[j].size < 4) continue; let n = 0; for (const g of key[i]) if (key[j].has(g)) n++; const r = n / Math.min(key[i].size, key[j].size); if (r > hi) { hi = r; best = j; } }
    if (best != null) { x.fixes = { d: out[best].d, s: out[best].s }; (out[best].fixedBy ||= []).push({ d: x.d, s: x.s }); }
  });
  return out;
}
export function build({ anns = [], hist = [], cal = [], revenue = [], notes = [], today }) {
  // 同一則公告：逐日收到的有全文，歷史補的只有主旨；同一天同一時間主旨開頭一樣就是同一則
  const k = (x) => `${x.d}${x.t}${core(x.s).slice(0, 14)}`, have = new Map(anns.map((x) => [k(x), x])), all = [...anns.map((x) => ({ d: x.d, t: x.t, s: x.s, b: x.b, at: x.at })), ...hist.filter((x) => !have.has(k(x))).map((x) => ({ d: x.d, t: x.t, s: x.s, old: true }))].sort((a, b) => (b.d + b.t).localeCompare(a.d + a.t));
  const out = linkFixes(all).map((x) => ({ ...x, type: typeOf(x.s) }));
  for (const c of cal) if (c.date && !/公布期限/.test(c.t)) { const type = /法說/.test(c.t) ? '法說會' : /^除|股利/.test(c.t) ? '股利' : '其他'; if (!out.some((x) => x.d === c.date && x.type === type && !x.old && x.s === c.t)) out.push({ d: c.date, s: c.t + (c.note ? `：${c.note}` : ''), type, cal: true, next: c.date > today }); }
  for (const r of revenue) out.push({ d: r.d, s: r.s, type: '財報營收', num: r.num });
  for (const n of notes) out.push({ d: n.date, s: n.text, type: '筆記', key: n.key, due: n.due, done: n.done, b: n.done ? `檢討：${n.done}` : '' });
  return out.sort((a, b) => (b.d + (b.t || '')).localeCompare(a.d + (a.t || '')));
}
export function timelineHTML(list, { esc, md, type = '', q = '', n = 20, today }) {
  const t = q.trim(), l = list.filter((x) => (type ? x.type === type : x.type !== '例行買賣' || t) && (!t || (x.s + (x.b || '')).includes(t))), count = Object.fromEntries(TYPES.map((x) => [x, list.filter((y) => y.type === x).length]));
  const row = (x) => { const day = `<span class="muted small num">${x.d.slice(0, 4) === today.slice(0, 4) ? md(x.d) : x.d.replaceAll('-', '/')} ${x.t || ''}</span>`, tag = `<span class="tl-t ${x.type === '更正' ? 'fix' : x.type === '筆記' ? 'me' : ''}">${x.type}</span>`, more = [x.fixes ? `<p class="small">更正 ${x.fixes.d.replaceAll('-', '/')} 的公告：${esc(x.fixes.s)}</p>` : '', x.b ? `<p class="small">${esc(x.b).replace(/\r?\n/g, '<br>')}</p>` : '', x.old ? '<p class="small muted">歷史補的只有主旨，全文到公開資訊觀測站看。</p>' : ''].join(''), warn = x.fixedBy ? ` <span class="tl-f">後來有更正（${x.fixedBy.map((y) => md(y.d)).join('、')}）</span>` : '', due = x.type === '筆記' && !x.done ? ` <span class="${x.due <= today ? 'tl-f' : 'muted small'}">${x.due ? `${md(x.due)} 回頭看` : ''}</span> <button type="button" class="btn" data-done="${esc(x.key)}">寫檢討</button>` : '', del = x.type === '筆記' ? ` <button type="button" class="btn" data-ndel="${esc(x.key)}">刪除</button>` : '';
    return `<li class="${x.next ? 'next' : ''}">${more ? `<details><summary>${day} ${tag} ${esc(x.s)}${warn}</summary>${more}</details>` : `<span class="tl-r">${day} ${tag} ${esc(x.s)}${warn}</span>`}${due}${del}</li>`; };
  const next = l.filter((x) => x.next).reverse(), past = l.filter((x) => !x.next);
  return `<div class="tl-bar"><div class="cat-seg" role="group" aria-label="事件種類"><button type="button" data-ty="" aria-pressed="${!type}">全部 ${list.length - count['例行買賣']}</button>${TYPES.filter((x) => count[x]).map((x) => `<button type="button" data-ty="${x}" aria-pressed="${type === x}">${x} ${count[x]}</button>`).join('')}</div></div>
    ${next.length ? `<h4 class="tr-sub">接下來</h4><ul class="anns evl">${next.map(row).join('')}</ul>` : ''}<ul class="anns evl">${past.slice(0, n).map(row).join('') || '<li class="empty">沒有符合的事件</li>'}</ul>${past.length > n ? `<button type="button" class="btn" data-tlmore>再看 40 則（還有 ${past.length - n} 則）</button>` : ''}`;
}
