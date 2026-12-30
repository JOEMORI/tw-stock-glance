// 上下游圖的資料：一檔股票或一個產業要畫哪張圖。純計算，可在 Node 測試。
// 三種來源，依序找：人工整理的族群（lib/group-map.js）→ 官方產業鏈（櫃買中心，data/chains.json）→ 插件自己的細分類（只列同類公司）。
// 圖的格式：{ kind, key, name, flat, cols: [{ label, say, segs: [{ name, full, ids, i, roles }] }], to、from: [文字, [族群]], share }
import { MAPS, FLOW, SHARE, isSide, mainPlacesOf, mapOf, placesOf } from './group-map.js';

export const TIER = ['上游', '中游', '下游'];
const bare = (n) => String(n).replace(/\s*[（(][^（）()]*[)）]/g, '') || String(n); // 「交易撮(媒)合」→「交易撮合」

export function curatedChart(m) {
  const f = FLOW[m.name], segs = m.stages.map((s, i) => ({ name: s.name, full: s.name, ids: s.cos.map((c) => c[0]), i, roles: Object.fromEntries(s.cos) }));
  const cols = f.flat ? [{ label: '', say: '', segs }] : TIER.map((label, k) => ({ label, say: f.say[k] || '', segs: segs.filter((s) => f.t[s.i] === k) })).filter((c) => c.segs.length);
  return { kind: 'map', key: m.name, name: m.name, flat: f.flat || '', cols, to: f.to, from: f.from || null, share: SHARE[m.name] || null };
}
// 官方產業鏈：沒有上市櫃公司的環節不畫；分類不是上中下游的（資安產品、資安服務），照官方的名稱分欄、不畫箭頭
export function officialChart(c) {
  const segs = c.segs.map((g, i) => ({ name: bare(g.name), full: g.name, ids: g.ids, i, stage: g.stage || '' })).filter((s) => s.ids.length);
  const names = [...new Set(segs.map((s) => s.stage))], tiered = names.length > 1 && names.every((n) => TIER.includes(n));
  const order = tiered ? TIER.filter((t) => names.includes(t)) : names;
  return { kind: 'chain', key: c.code, name: c.name, flat: tiered ? '' : '官方分類沒有把這個產業分成上中下游。', cols: order.map((label) => ({ label, say: '', segs: segs.filter((s) => s.stage === label) })), to: null };
}
// 官方也沒有收錄的：列做同類生意的公司。fine：代號 → 細分類
export function peerChart(id, fine) {
  const cat = fine?.[id];
  if (!cat) return null;
  const ids = Object.keys(fine).filter((x) => fine[x] === cat);
  return { kind: 'peer', key: '', name: cat, flat: '官方沒有寫它在上中下游的哪裡，先列做同類生意的公司。', cols: [{ label: '', say: '', segs: [{ name: cat, full: cat, ids, i: 0 }] }], to: null };
}

export const segsOf = (chart) => chart.cols.flatMap((c) => c.segs.map((s) => ({ ...s, col: c.label })));
export const inChart = (chart, id) => segsOf(chart).filter((s) => s.ids.includes(id));

// 官方產業鏈常把一家公司列在好幾個產業：先挑和官方產業別同名的，再挑範圍小的；跨產業的主題（人工智慧、大數據、電動車）和「其他」放後面
const TOPIC = /^(5\d00|A\w\d0|4100|6000|X000)$/;
const same = (ind, name) => { const a = String(ind || '').replace(/(工業|業)$/, ''); return a.length >= 2 && (name.includes(a) || a.includes(name)); };
export function officialOf(id, chains, industries = []) {
  const small = (c) => Math.min(...c.segs.filter((g) => g.ids.includes(id)).map((g) => g.ids.length));
  const rank = (c) => [c.code === 'X000' ? 2 : TOPIC.test(c.code) ? 1 : 0, industries.some((x) => same(x, c.name)) ? 0 : 1, c.code === 'D000' ? 0 : 1, small(c)]; // 都不同名的多半是設備、材料、通路商，先看半導體
  return (chains?.list || []).filter((c) => c.segs.some((g) => g.ids.includes(id))).map((c) => ({ c, r: rank(c) }))
    .sort((a, b) => a.r[0] - b.r[0] || a.r[1] - b.r[1] || a.r[2] - b.r[2] || a.r[3] - b.r[3]).map((x) => x.c);
}
// 一檔股票可以看的圖，最合適的排第一。人工整理的族群裡有的就不再列官方的，免得同一件事兩張圖。
// 例外是只占它一小部分生意的題材（仁寶的低軌衛星）：先放主業那張，題材排後面
export function chartsOf(id, { chains = null, fine = null, industries = [] } = {}) {
  const maps = (l) => [...new Set(l.map((p) => p.m))].map(curatedChart), own = maps(mainPlacesOf(id)), side = maps(placesOf(id).filter((p) => isSide(p.m.name, id)));
  if (own.length) return [...own, ...side];
  const cat = fine?.[id], all = officialOf(id, chains, [...industries, cat]).filter((c) => !(side.length && SAME[c.code]?.some((n) => side.some((x) => x.key === n)))), off = all.filter((c) => c.code !== 'X000').map(officialChart);
  if (off.length) return [...off, ...side];
  const p = cat && !/^(其他|綜合)/.test(cat) ? peerChart(id, fine) : null; // 官方只歸在「其他」的，一百多家混在一起沒有意義，先看同類公司
  return [...(p ? [p] : all.length ? all.map(officialChart) : [peerChart(id, fine)].filter(Boolean)), ...side];
}
const SAME = { 4100: ['低軌衛星'] }; // 官方的太空衛星科技和低軌衛星是同一件事，已經有詳細的就不列官方那張
// key：族群名或官方產業鏈代碼
export function chartBy(key, chains) {
  const m = mapOf(key), c = !m && (chains?.list || []).find((x) => x.code === key);
  return m ? curatedChart(m) : c ? officialChart(c) : null;
}
// 「上游」「上、中游」；沒有上下游的回傳空字串
export function tierOf(chart, id) {
  const l = chart.flat ? [] : [...new Set(inChart(chart, id).map((s) => s.col))];
  return l.length > 1 ? `${l.map((x) => x[0]).join('、')}游` : l[0] || '';
}
// 選單用：人工整理的族群和官方的產業
export const chartList = (chains) => [{ label: `${MAPS.length} 個族群（有詳細說明）`, items: MAPS.map((m) => [m.name, m.name]) }, { label: '其他產業（官方分類）', items: (chains?.list || []).map((c) => [c.code, c.name]) }].filter((g) => g.items.length);
// 官方產業鏈和哪幾個族群重疊最多：關係圖用來提示
export function mapsIn(chart) {
  if (chart.kind === 'map') return [chart.key];
  const ids = new Set(segsOf(chart).flatMap((s) => s.ids));
  return MAPS.map((m) => { const l = [...new Set(m.stages.flatMap((s) => s.cos.map((c) => c[0])))]; return [m.name, l.filter((x) => ids.has(x)).length / l.length]; }).filter((x) => x[1] >= 0.5).map((x) => x[0]);
}
