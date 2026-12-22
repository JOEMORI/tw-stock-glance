// 集團股：哪些上市櫃公司背後是同一個集團。純計算與 HTML，可在 Node 測試。
// 名單：scripts/build_groups.py 用證交所、櫃買中心公布的大股東與董事持股整理成 data/groups.json，每季更新。
import { esc, sPct, tone } from './format.js';

let cache = null;
export async function loadGroups() {
  if (cache) return cache;
  try { cache = await (await fetch(chrome.runtime.getURL('data/groups.json'))).json(); } catch (e) { return { list: [] }; }
  return cache;
}
export const groupOf = (doc, id) => (doc?.list || []).find((g) => g.members.some((m) => m.id === id)) || null;

// 這家公司為什麼算在集團裡
export function relText(m, group, nameOf) {
  if (m.why) return m.why;
  if (m.id === group.id) return '母公司';
  const who = m.p ? nameOf(m.p) : m.via || '共同大股東';
  return `${who}${m.p && m.via ? '（投資公司）' : ''}持股 ${m.pct >= 10 ? Math.round(m.pct) : m.pct}%`;
}

// calc：spreadOf(market, flow) 的計算器，行情還沒下載完時為 null，只顯示名單
export function groupRows(doc, calc, { minSize = 3, query = '', sort = 'size', nameOf = (x) => x } = {}) {
  const q = query.trim().replace(/臺/g, '台').toUpperCase();
  const rows = (doc?.list || [])
    .filter((g) => (q ? `${g.name} ${g.members.map((m) => `${m.id} ${nameOf(m.id)}`).join(' ')}`.toUpperCase().includes(q) : g.members.length >= minSize))
    .map((g) => ({ g, r: calc ? calc(g.members.map((m) => m.id)) : null }));
  const by = { size: (x) => x.g.members.length, up: (x) => x.r?.ex5 ?? -Infinity, amt: (x) => x.r?.amt ?? -Infinity }[sort];
  return rows.sort((a, b) => (by(b) === by(a) ? b.g.members.length - a.g.members.length : by(b) - by(a)));
}

const yi = (v) => (v == null ? '–' : `${v >= 0 ? '+' : '−'}${Math.abs(v / 1e8).toFixed(Math.abs(v) >= 1e9 ? 0 : 1)} 億`);
const pct = (v) => (v == null ? '' : `<span class="num ${tone(v)}">${sPct(v, 1)}</span>`);

function memberHTML(m, g, r, { nameOf, kindOf, mine, self }) {
  const x = r?.members.find((y) => y.id === m.id);
  const cls = [m.id === self ? 'self' : '', mine?.has(m.id) ? 'mine' : ''].filter(Boolean).join(' ');
  const kind = kindOf(m.id);
  return `<button type="button" class="gm ${cls}" data-open="${m.id}"><span class="gm-n"><b>${esc(nameOf(m.id))}</b> <span class="num muted">${m.id}</span></span>
    <span class="gm-r"><span class="gm-rel${m.id === g.id ? ' head' : ''}">${esc(relText(m, g, nameOf))}</span>${kind ? `<span class="muted">${esc(kind)}</span>` : ''}</span>
    ${x ? `<span class="gm-p"><span class="muted">當日</span> ${pct(x.r1) || '–'}　<span class="muted">5 日</span> ${pct(x.r5) || '–'}</span>` : ''}</button>`;
}
export function groupHTML({ g, r }, opt) {
  return `<section class="gc"><header><h4>${esc(g.name)}</h4><span class="gc-c num">${g.members.length} 檔</span>
    ${r ? `<span class="gc-s"><span class="muted">5 日比大盤</span> ${pct(r.ex5)}${r.amt == null ? '' : `　<span class="muted">法人 5 日</span> <span class="num ${tone(r.amt)}">${yi(r.amt)}</span>`}</span>` : ''}</header>
    <div class="gc-m">${g.members.map((m) => memberHTML(m, g, r, opt)).join('')}</div></section>`;
}
