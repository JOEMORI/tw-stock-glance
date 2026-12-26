// 產業頁的「海外客戶」：客戶最新一季的營收、資本支出、庫存，以及哪些台股供貨給它（每一條附出處與可信度）。
import { esc, sPct, tone, md } from './format.js';
import { CLIENTS, SRC, LV } from './client-map.js';
import { stampHTML } from './remote.js';
const usdYi = (m) => `${(m / 100).toLocaleString('en-US', { maximumFractionDigits: 0 })} 億美元`;
const qName = (d) => `${d.slice(0, 4)} 年 ${+d.slice(5, 7)} 月底那一季`;
const last = (l) => (l || []).at(-1) || null;
function tile(name, r, hint = '') { return r ? `<div><small>${name}</small><b class="num">${usdYi(r[1])}</b><span class="num ${tone(r[2])}">${r[2] == null ? '還不能比' : `年增 ${sPct(r[2], 0)}`}</span>${hint ? `<small>${hint}</small>` : ''}</div>` : ''; }
// 這家客戶最近有沒有新數字：財報日在前後 10 天內就提到最前面
export function clientOrder(cal, today) {
  const at = (k) => (cal?.rows || []).find((x) => x.id === k)?.date || null, near = (d) => (d ? Math.abs(Date.parse(d) - Date.parse(today)) / 864e5 : 999);
  return CLIENTS.map((c, i) => ({ c, date: at(c.k), i })).sort((a, b) => (near(a.date) <= 10 ? near(a.date) : 99) - (near(b.date) <= 10 ? near(b.date) : 99) || a.i - b.i);
}
export function clientHTML(k, { co, cal, today, nums, r5, nameOf, mine = new Set(), stamp }) {
  const c = CLIENTS.find((x) => x.k === k) || CLIENTS[0], q = co?.[c.k], when = (cal?.rows || []).find((x) => x.id === c.k), rev = last(q?.rev), cap = last(q?.capex), inv = last(q?.inv);
  const seen = new Map(); for (const s of c.sup) { const o = seen.get(s.id); if (!o || (o.lv === 'C' && s.lv === 'A')) seen.set(s.id, s); }
  const l = [...seen.values()].sort((a, b) => (a.lv < b.lv ? -1 : a.lv > b.lv ? 1 : 0) || (mine.has(b.id) - mine.has(a.id)));
  const used = [...new Set(c.sup.map((s) => s.src))];
  return `<div class="cl-head"><div><h3>${esc(c.name)}<small>${esc(c.zh)}・${esc(c.what)}</small></h3><p class="muted small">先看：${esc(c.see)}${when ? `。下次財報約 ${md(when.date)}${when.date >= today && Date.parse(when.date) - Date.parse(today) <= 7 * 864e5 ? '，快到了' : ''}（預估，以公司公告為準）` : ''}</p></div></div>
    ${q ? `<div class="cl-tiles">${tile('營收', rev, qName(rev[0]))}${tile('資本支出', cap, c.capex ? '拿去蓋資料中心、買伺服器' : '')}${tile('庫存', inv, inv && rev && rev[2] != null && inv[2] != null ? (inv[2] > rev[2] + 20 ? '庫存增加得比營收快，留意之後少買' : '') : '')}</div>${stamp ? `<p>${stampHTML({ ...stamp, src: 'Yahoo 財經整理的季報', url: '', days: 150 }, { esc })}　<a class="small" href="https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${c.cik}&type=10-Q" target="_blank" rel="noopener noreferrer">到美國證管會看原始財報</a></p>${rev && Date.parse(today) - Date.parse(rev[0]) > 115 * 864e5 ? '<p class="small warn-t">整理的網站還沒更新到最新一季，公司可能已經公布，請看原始財報。</p>' : ''}` : ''}` : '<p class="empty">季報數字每晚整理，第一次更新後才會出現。</p>'}
    <h4 class="tr-sub">供貨給它的台股 ${l.length} 檔</h4>
    <div class="table-box"><table class="tbl num"><thead><tr><th class="l">股票</th><th class="l">供應什麼</th><th class="l">可信度</th><th>最新月營收年增</th><th>近四季毛利率</th><th>近 5 日</th><th class="l">出處</th></tr></thead><tbody>${l.map((s) => { const n = nums?.(s.id), r = r5?.(s.id); return `<tr${mine.has(s.id) ? ' class="mine"' : ''}><td class="l"><a href="dashboard.html#${s.id}">${esc(nameOf(s.id))}</a> <span class="muted small">${s.id}</span>${mine.has(s.id) ? ' <span class="cl-me">自選</span>' : ''}</td><td class="l">${esc(s.role)}</td><td class="l"><span class="cl-lv ${s.lv}" title="${LV[s.lv][1]}">${LV[s.lv][0]}</span></td><td class="${tone(n?.yoy)}">${n?.yoy == null ? '–' : sPct(n.yoy, 0)}</td><td>${n?.gm == null ? '–' : `${n.gm.toFixed(1)}%`}</td><td class="${tone(r)}">${r == null ? '–' : sPct(Math.round(r * 10) / 10 || 0, 1)}</td><td class="l small"><a href="${SRC[s.src][1]}" target="_blank" rel="noopener noreferrer">${esc(SRC[s.src][0])}</a></td></tr>`; }).join('')}</tbody></table></div>
    ${c.note ? `<p class="small">${esc(c.note)}</p>` : ''}
    <ul class="muted small pk-how"><li>客戶公布：客戶自己的年報、新聞稿或名單寫到。媒體報導：兩家公司都沒有正式說過，僅供參考。</li><li>有供貨關係不代表有新訂單，也不知道占多少營收。客戶資本支出增加，不保證每一家都受惠。</li><li>出處日期：${used.map((u) => `${esc(SRC[u][0])} ${SRC[u][2]}`).join('；')}。名單會過期，每次改版一起更新。</li></ul>`;
}
