// 產業關係頁的關係圖：每個族群一格，箭頭從「會變動的一方」指向「會受影響的一方」。純字串，可在 Node 測試。
// 位置是先用程式算過的（線不穿過別的族群、交叉最少），加族群時在 AT 補一格，測試會擋住漏掉或重疊的。
import { LINKS, linksOf, mainPlacesOf } from './group-map.js';
import { linkShort } from './link-check.js';

// 族群 → [第幾欄, 第幾列]
export const AT = {
  航運: [0, 0], 耳機聲學: [1, 0], 散熱: [2, 0], 被動元件: [3, 0], 手機零組件: [4, 0],
  'ASIC / IP 設計服務': [0, 1], 重電: [1, 1], 'AI 伺服器': [2, 1], 記憶體: [3, 1], 'PCB / CCL': [4, 1],
  營建: [0, 2], 晶圓代工: [1, 2], 半導體材料與設備: [2, 2], '封測 / 先進封裝': [3, 2], 網通: [4, 2],
  金融: [0, 3], 機器人: [1, 3], '矽光子 / CPO': [2, 3], 資安: [3, 3], 低軌衛星: [4, 3],
};
const DX = 162, DY = 96, HW = 61, HH = 23, PAD = 4;
export const shortName = (n) => n.split(' / ')[0];
const xy = (n) => [AT[n][0] * DX + HW + PAD, AT[n][1] * DY + HH + PAD];
// 從 p 往 q 走，走到框邊再多退 gap
function edge(p, q, gap) {
  const dx = q[0] - p[0], dy = q[1] - p[1], k = Math.min(dx ? HW / Math.abs(dx) : Infinity, dy ? HH / Math.abs(dy) : Infinity), len = Math.hypot(dx, dy);
  return [p[0] + dx * k + (dx / len) * gap, p[1] + dy * k + (dy / len) * gap];
}
// 中間隔著別的族群時，線要彎過去：同一列往上彎，同一欄往右彎。k：0 比同一欄、1 比同一列
const between = (a, b, k) => AT[a][k] === AT[b][k] && Object.values(AT).some((v) => v[k] === AT[a][k] && v[1 - k] > Math.min(AT[a][1 - k], AT[b][1 - k]) && v[1 - k] < Math.max(AT[a][1 - k], AT[b][1 - k]));
const SIDE = 2 * HW - 6; // 往右彎多少：線走在兩欄中間的空隙，離框約 10
function path(a, b) {
  const p = xy(a), q = xy(b), f = (v) => v.map((x) => x.toFixed(1)).join(' ');
  if (between(a, b, 0)) { const m = [p[0] + SIDE, (p[1] + q[1]) / 2]; return `M${f(edge(p, m, 1))}Q${f(m)} ${f(edge(q, m, 5))}`; }
  if (!between(a, b, 1)) return `M${f(edge(p, q, 1))}L${f(edge(q, p, 5))}`;
  const m = [(p[0] + q[0]) / 2, p[1] - DY];
  return `M${f(edge(p, m, 1))}Q${f([m[0], m[1] + 4])} ${f(edge(q, m, 5))}`;
}
// sel：選中的族群（看官方產業鏈時是空的，hint 是和它重疊的族群）。calc(name) → { ex5 } 或 null。mine：族群名 → 自選股檔數
export function netHTML(sel, { esc, sPct = String, tone = () => '', calc = null, mine = {}, hint = [] }) {
  const near = new Set(!sel ? hint : LINKS.flatMap(([a, b]) => (a === sel ? [b] : b === sel ? [a] : [])));
  const kind = ([a, b]) => (b === sel ? 'in' : a === sel ? 'out' : '');
  const line = (l) => `<path class="gnet-l ${kind(l)}" d="${path(l[0], l[1])}" marker-end="url(#gnet-${kind(l) || 'x'})"></path>`;
  const node = (n) => {
    const [x, y] = xy(n), r = calc?.(n), c = n === sel ? 'on' : near.has(n) ? 'near' : '';
    const label = `${n}${r ? `，近 5 日比大盤 ${sPct(r.ex5, 1)}` : ''}${mine[n] ? `，有 ${mine[n]} 檔自選股` : ''}`;
    return `<g class="gnet-n ${c}" data-map="${esc(n)}" role="button" tabindex="0" aria-pressed="${n === sel}" aria-label="${esc(label)}"><rect x="${x - HW}" y="${y - HH}" width="${HW * 2}" height="${HH * 2}"></rect><text${shortName(n).length > 7 ? ' class="long"' : ''} x="${x}" y="${r ? y - 3 : y + 5}">${esc(shortName(n))}</text>${r ? `<text class="gnet-v num ${tone(r.ex5)}" x="${x}" y="${y + 14}">${sPct(r.ex5, 1)}</text>` : ''}${mine[n] ? `<circle class="gnet-me" cx="${x + HW - 9}" cy="${y - HH + 9}" r="4"></circle>` : ''}</g>`;
  };
  const mark = (id) => `<marker id="gnet-${id}" class="gnet-m ${id}" viewBox="0 0 8 8" refX="5" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0L8 4L0 8Z"></path></marker>`;
  const w = 4 * DX + 2 * (HW + PAD) + 14, h = 3 * DY + 2 * (HH + PAD), l = LINKS.slice().sort((a, b) => !!kind(a) - !!kind(b)); // 選中的線畫在最上面
  return `<svg class="gnet" viewBox="0 0 ${w} ${h}" role="group" aria-label="族群關係圖，按一個族群看它和誰有關"><defs>${['x', 'in', 'out'].map(mark).join('')}</defs>${l.map(line).join('')}${Object.keys(AT).map(node).join('')}</svg>`;
}
// 關係圖右邊：選中的族群受誰影響、會影響誰、為什麼
export function relHTML(sel, { esc, sPct = String, tone = () => '', calc = null, name = '', hint = [] }) {
  if (!sel) return `<h3 class="gnet-t">${esc(name)}</h3><p class="small">${hint.length ? '粗框是和它公司重疊最多的族群。' : `它和這 ${Object.keys(AT).length} 個族群沒有直接的關係。`}按一個族群，看它和誰有關。</p>`;
  const { into, out } = linksOf(sel), r = calc?.(sel);
  const list = (l, k) => `<ul class="gmap-rel">${l.map((x) => { const s = linkShort(x[0], x[1]); return `<li><button type="button" class="gmap-go" data-map="${esc(x[k])}">${esc(shortName(x[k]))}</button><span>${esc(x[2])}${s ? `<span class="gnet-ev">${esc(s)}</span>` : ''}</span></li>`; }).join('')}</ul>`;
  const block = (t, c, l, k) => (l.length ? `<h4 class="gnet-h ${c}">${t}</h4>${list(l, k)}` : '');
  const any = [...into, ...out].some((x) => linkShort(x[0], x[1]));
  return `<h3 class="gnet-t">${esc(sel)}${r ? ` <span class="num small ${tone(r.ex5)}">近 5 日比大盤 ${sPct(r.ex5, 1)}</span>` : ''}</h3>
    ${into.length || out.length ? `${block('誰會影響它', 'in', into, 0)}${block('它會影響誰', 'out', out, 1)}<p class="muted small">${any ? '藍字是用七年資料看得到的，其他的看不出誰先動。' : '用七年資料看不出誰先動。'}</p>` : '<p class="muted small">它和其他族群沒有直接的上下游關係，看上面的公司就好。</p>'}`;
}
// 自選股在哪個產業的上中下游。tag(id) 是按鈕上的小字
export function mineHTML(ids, { esc, nameOf, tag, focus = '' }) {
  return ids.map((id) => `<button type="button" class="gnet-chip${id === focus ? ' on' : ''}" data-find="${esc(id)}">${esc(nameOf(id))} <span>${esc(tag(id) || '剛掛牌，還沒有分類')}</span></button>`).join('');
}
export const mineCount = (ids) => ids.reduce((o, id) => { for (const n of new Set(mainPlacesOf(id).map((x) => x.m.name))) o[n] = (o[n] || 0) + 1; return o; }, {});
// 網址 #map=族群名、#map=族群名:股票代號，或 #map=官方產業鏈代碼:股票代號
export function parseMapHash(v) {
  let t = '';
  try { t = decodeURIComponent(v || ''); } catch (e) { /* 網址壞掉就當沒帶 */ }
  const m = t.match(/^(.*?)(?::([0-9A-Z]{4,6}))?$/);
  return { name: m[1], id: m[2] || '' };
}
