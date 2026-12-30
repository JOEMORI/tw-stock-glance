// 上下游圖的畫面：左到右是上游、中游、下游，公司是色塊（贏大盤、輸大盤），找的那檔標「在這裡」。純字串，可在 Node 測試。
// opt：{ esc, nameOf, mine:Set, calc(ids) 或 null, sPct, tone, focus, roles, tile(id, cls, inner, title) 沒給就連到個股頁 }。資料格式見 lib/flow-map.js。
// roles：true 時每家公司一列，直接寫出它做什麼（人工整理的族群才有）
import { inChart, segsOf, tierOf } from './flow-map.js';

const MAX = 6;       // 官方產業鏈一個環節動輒幾十家，先列成交金額最大的 6 家
const FOLD = 12;     // 環節超過這個數，沒有你要找的那檔的先收起來
const heat = (v) => (v == null || Math.abs(v) < 1 ? '' : `${v > 0 ? 'fl-u' : 'fl-d'}${Math.abs(v) < 4 ? 1 : Math.abs(v) < 10 ? 2 : 3}`);
const linkTile = (esc) => (id, cls, inner, title) => `<a href="dashboard.html#${esc(id)}" class="${cls}" title="${esc(title)}">${inner}</a>`;
const zero = (v) => (Math.abs(v) < 0.05 ? 0 : v);

// 這門生意占那家公司營收多少（低軌衛星這類跨產業的題材才有）；一成以上的字比較粗
const shareTag = (s, o) => (s ? `<small${s[0] >= 10 ? ' class="big"' : ''}>${s[0] == null ? '' : `${o.esc(o.share.word)} `}${o.esc(s[1])}</small>` : '');
// none：別家都有行情、只有它沒有（剛掛牌、停止交易、下市）
function tileHTML(id, ex, o, role = '', none = false) {
  const cls = ['fl-co', heat(ex), o.mine.has(id) ? 'mine' : '', id === o.focus ? 'on' : ''].filter(Boolean).join(' ');
  const inner = `<b>${o.esc(o.nameOf(id))}</b>${ex == null ? (none ? '<small>沒有行情</small>' : '') : `<span class="num">${o.sPct(zero(ex), 1)}</span>`}${o.roles && role ? `<em>${o.esc(role)}</em>` : ''}${shareTag(o.share?.of[id], o)}${id === o.focus ? '<i>在這裡</i>' : ''}`;
  return o.tile(id, cls, inner, `${id}${o.mine.has(id) ? '，你的自選股' : ''}${ex == null ? '' : `，近 5 日比大盤 ${o.sPct(zero(ex), 1)}`}${role ? `。${role}` : ''}`);
}
function segHTML(s, o, fold) {
  const r = o.calc?.(s.ids), ex = new Map((r?.members || []).map((x) => [x.id, x.ex]));
  const ids = o.curated ? s.ids : [...(r?.members || []).map((x) => x.id), ...s.ids.filter((id) => !ex.has(id))]; // 官方的依成交金額排，人工整理的照原本順序
  const here = s.ids.includes(o.focus), keep = ids.filter((id) => id === o.focus || o.mine.has(id));
  const show = o.curated || ids.length <= o.max + 2 ? ids : [...new Set([...ids.slice(0, o.max), ...keep])], rest = ids.filter((id) => !show.includes(id));
  const head = `<span class="fl-n" title="${o.esc(s.full)}">${o.esc(s.name)}</span>${r ? `<span class="num fl-x ${o.tone(zero(r.ex5))}">${o.sPct(zero(r.ex5), 1)}</span>` : ''}`;
  const body = `<div class="fl-cos">${show.map((id) => tileHTML(id, ex.get(id), o, s.roles?.[id], !!r && !ex.has(id))).join('')}</div>${rest.length ? `<details class="fl-rest"><summary>另外 ${rest.length} 家</summary><div class="fl-cos">${rest.map((id) => tileHTML(id, ex.get(id), o, '', !!r && !ex.has(id))).join('')}</div></details>` : ''}`;
  return fold && !here && !keep.length ? `<details class="fl-seg"><summary class="fl-sh">${head}</summary>${body}</details>` : `<section class="fl-seg${here ? ' at' : ''}"><div class="fl-sh">${head}</div>${body}</section>`;
}
// 圖上沒有下游公司的族群（晶圓代工、被動元件）：下游那一格放用到它的人，能接到別的族群就連過去。上游在別的族群的（晶圓代工）也一樣
const noEnd = (chart) => chart.to && !chart.flat && !chart.cols.some((c) => c.label === '下游');
const noStart = (chart) => chart.from && !chart.flat && !chart.cols.some((c) => c.label === '上游');
function linkCol(label, say, [text, maps], o) {
  const go = (n) => { const r = o.mapCalc?.(n); return `<a href="radar.html#map=${encodeURIComponent(n)}" class="fl-co ${heat(r?.ex5)}" data-map="${o.esc(n)}"><b>${o.esc((o.short || String)(n))} →</b>${r ? `<span class="num">${o.sPct(zero(r.ex5), 1)}</span>` : ''}</a>`; };
  return `<div class="fl-col"><div class="fl-h"><b>${label}</b><span>${say}</span></div><div class="fl-segs"><section class="fl-seg fl-end"><p>${o.esc(text)}</p>${maps.length ? `<div class="fl-cos">${maps.map(go).join('')}</div>` : ''}</section></div></div>`;
}
export function flowHTML(chart, opt) {
  const o = { tile: linkTile(opt.esc), nameOf: String, ...opt, share: chart.share, curated: chart.kind === 'map', max: chart.kind === 'peer' ? MAX * 4 : MAX }, n = segsOf(chart).length, fold = n > FOLD, at = new Set(inChart(chart, o.focus).map((s) => s.col));
  const cols = chart.cols.map((c) => {
    const on = !chart.flat && at.has(c.label);
    return `<div class="fl-col${on ? ' on' : ''}">${c.label ? `<div class="fl-h${on ? ' on' : ''}"><b>${o.esc(c.label)}</b>${c.say ? `<span>${o.esc(c.say)}</span>` : ''}</div>` : ''}<div class="fl-segs">${c.segs.map((s) => segHTML(s, o, fold)).join('')}</div></div>`;
  }).join('');
  return `${chart.flat ? `<p class="muted small fl-flat">${o.esc(chart.flat)}</p>` : ''}<div class="fl${chart.flat ? ' flat' : ''}${o.roles && o.curated ? ' roles' : ''}" data-n="${chart.cols.length}">${noStart(chart) ? linkCol('上游', '從哪裡來', chart.from, o) : ''}${cols}${noEnd(chart) ? linkCol('下游', '誰會用到', chart.to, o) : ''}</div>`;
}
// 最後賣給誰，接到哪幾個族群
export const toHTML = (chart, { esc, short = String }) => (chart.to && !noEnd(chart) ? `<p class="fl-to"><b>最後賣給</b> ${esc(chart.to[0])}。${chart.to[1].map((n) => `<button type="button" class="gmap-go" data-map="${esc(n)}">${esc(short(n))} →</button>`).join(' ')}</p>` : '');
export const legendHTML = (mine, share = null) => `<p class="muted small fl-key"><span class="fl-k fl-u2"></span>近 5 日贏大盤<span class="fl-k fl-d2"></span>輸大盤，顏色越深差越多${mine ? '<span class="gnet-dot"></span>你的自選股' : ''}</p>${share ? `<p class="muted small fl-key">「${share.word} 20%」是${share.word}占那家公司營收的兩成。一成以上的才算進族群強弱。</p>` : ''}`;
// 一句話：這檔在哪裡
export function whereText(chart, id, name) {
  const l = inChart(chart, id), t = tierOf(chart, id);
  if (!l.length) return '';
  if (l.length > 3 && t.length > 2) return `${name}的生意跨${t}，官方列了 ${l.length} 段`;
  const seg = l.map((s) => `「${s.name}」`).join('、');
  return chart.kind === 'peer' ? `${name}做的是${chart.name}` : `${name}在${t ? `${t}的` : ''}${seg}`;
}
// 公司登記的主要業務常有「除許可業務外，得經營法令非禁止或限制之業務」這類套話，拿掉；太長的截斷
export function bizText(t) {
  const s = String(t || '').replace(/[、，,；;。\s]*除許可業務外.*$/, '').replace(/\s+/g, ' ').replace(/[、，,；;。．.\s]+$/, '').trim();
  return s.length > 60 ? `${s.slice(0, 59)}…` : s;
}
// 自選股按鈕上的字：晶圓代工・上游
export const tagText = (charts, id, short = String) => charts.filter((c, i) => c.kind === 'map' || i === 0).map((c) => { const t = tierOf(c, id); return `${short(c.name)}${t ? `・${t}` : ''}`; }).join('、');
export function selectHTML(groups, key, { esc }) {
  return groups.map((g) => `<optgroup label="${esc(g.label)}">${g.items.map(([v, n]) => `<option value="${esc(v)}"${v === key ? ' selected' : ''}>${esc(n)}</option>`).join('')}</optgroup>`).join('');
}
