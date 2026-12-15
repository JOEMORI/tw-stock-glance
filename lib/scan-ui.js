// 全市場型態掃描表（市場頁「選股」的一個分頁）。3.0 從隔日計畫頁搬過來；點股票到隔日計畫頁擬計畫。
import { esc, fmtP } from './format.js';
import { SETUPS, LABEL } from './nextday.js';
import { factorTrusted } from './predict.js';

export const SCAN_HEAD = '<thead><tr><th class="l">股票</th><th>收盤</th><th class="l">型態</th><th><span class="term" title="相對強度：近 60 日漲幅（權重 2/3）加近 20 日漲幅（權重 1/3），在全市場普通股的百分位，99 最強">RS</span></th><th><span class="term" title="多因子排名：GitHub 每晚用全市場價量特徵預測未來 20 個交易日相對強弱，99 最看好。模型驗證沒過關時只供參考">多因子</span></th><th><span class="term" title="RS 是過去相對強弱；多因子預測未來 20 日相對強弱。兩者有部分共同特徵，這裡只呈現組合狀態，不把它們當成獨立證據相加">強度對照</span></th><th>RSI</th><th>成交值(億)</th></tr></thead>';

export function setupTags(hits, filter) {
  return SETUPS.map(([k, l, d]) => {
    const n = hits.filter((h) => h.setups.includes(k)).length;
    return n ? `<button type="button" class="tag" data-k="${k}" title="${esc(d)}" aria-pressed="${filter === k}">${esc(l)} ${n}</button>` : '';
  }).join('');
}
export function scanRows(hits, { filter = null, sort = 'value', models = null, href = (id) => 'plan.html#' + encodeURIComponent(id) } = {}) {
  const rows = (filter ? hits.filter((h) => h.setups.includes(filter)) : hits).slice();
  if (sort === 'rs') rows.sort((a, b) => (b.rs ?? -1) - (a.rs ?? -1) || b.value - a.value);
  if (sort === 'factor') rows.sort((a, b) => (b.fac ?? -1) - (a.fac ?? -1) || b.value - a.value);
  const trusted = factorTrusted(models?.factor);
  const strength = (h) => {
    if (h.rs == null) return { label: '資料不足', rank: 0 };
    if (!trusted || h.fac == null) return { label: h.rs >= 70 ? '過去偏強' : h.rs <= 30 ? '過去偏弱' : '中間', rank: h.rs >= 70 ? 2 : h.rs <= 30 ? 1 : 0 };
    if (h.rs >= 70 && h.fac >= 70) return { label: '雙向偏強', rank: 4 };
    if (h.rs <= 30 && h.fac >= 70) return { label: '潛在轉強', rank: 3 };
    if (h.rs >= 70 && h.fac <= 30) return { label: '強度背離', rank: 2 };
    if (h.rs <= 30 && h.fac <= 30) return { label: '雙向偏弱', rank: 1 };
    return { label: '中性／分歧', rank: 0 };
  };
  if (sort === 'strength') rows.sort((a, b) => strength(b).rank - strength(a).rank || ((b.rs ?? 0) + (b.fac ?? 0)) - ((a.rs ?? 0) + (a.fac ?? 0)) || b.value - a.value);
  if (!rows.length) return '<tr><td colspan="8" class="l empty">沒有符合條件的股票</td></tr>';
  return rows.map((h) => `
    <tr data-id="${esc(h.id)}">
      <td class="l"><a href="${href(h.id)}" class="sn">${esc(h.name)}</a> <span class="muted small">${esc(h.id)} ${esc(h.market)}</span></td>
      <td>${fmtP(h.price)}</td>
      <td class="l">${h.watch ? '<span class="tag self">自選</span>' : ''}${h.setups.map((s) => `<span class="tag">${esc(LABEL[s])}</span>`).join('')}${h.atLimitUp ? '<span class="tag warn">收漲停</span>' : ''}</td>
      <td class="${h.rs >= 80 ? 'up' : h.rs != null && h.rs <= 20 ? 'down' : ''}">${h.rs ?? '–'}</td>
      <td class="${!trusted ? 'muted' : h.fac >= 80 ? 'up' : h.fac != null && h.fac <= 20 ? 'down' : ''}">${h.fac ?? '–'}</td>
      <td class="l small">${strength(h).label}</td>
      <td>${h.rsi == null ? '–' : h.rsi.toFixed(1)}</td>
      <td>${(h.value / 1e8).toFixed(1)}</td>
    </tr>`).join('');
}
