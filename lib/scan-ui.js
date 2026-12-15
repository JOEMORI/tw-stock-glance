// 全市場型態掃描表（市場頁「選股」的一個分頁）。3.0 從隔日計畫頁搬過來；點股票到隔日計畫頁擬計畫。
import { esc, fmtP } from './format.js';
import { SETUPS, LABEL } from './nextday.js';
import { factorTrusted } from './predict.js';

export const SCAN_HEAD = '<thead><tr><th class="l">股票</th><th>收盤</th><th class="l">型態</th><th><span class="term" title="相對強度：近 60 日漲幅（權重 2/3）加近 20 日漲幅（權重 1/3），在全市場普通股的百分位，99 最強">RS</span></th><th><span class="term" title="多因子排名：GitHub 每晚用全市場價量特徵預測未來 20 個交易日相對強弱，99 最看好。模型驗證沒過關時只供參考">多因子</span></th><th>RSI</th><th>成交值(億)</th></tr></thead>';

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
  if (!rows.length) return '<tr><td colspan="7" class="l empty">沒有符合條件的股票</td></tr>';
  return rows.map((h) => `
    <tr data-id="${esc(h.id)}">
      <td class="l"><a href="${href(h.id)}" class="sn">${esc(h.name)}</a> <span class="muted small">${esc(h.id)} ${esc(h.market)}</span></td>
      <td>${fmtP(h.price)}</td>
      <td class="l">${h.watch ? '<span class="tag self">自選</span>' : ''}${h.setups.map((s) => `<span class="tag">${esc(LABEL[s])}</span>`).join('')}${h.atLimitUp ? '<span class="tag warn">收漲停</span>' : ''}</td>
      <td class="${h.rs >= 80 ? 'up' : h.rs != null && h.rs <= 20 ? 'down' : ''}">${h.rs ?? '–'}</td>
      <td class="${!factorTrusted(models?.factor) ? 'muted' : h.fac >= 80 ? 'up' : h.fac != null && h.fac <= 20 ? 'down' : ''}">${h.fac ?? '–'}</td>
      <td>${h.rsi == null ? '–' : h.rsi.toFixed(1)}</td>
      <td>${(h.value / 1e8).toFixed(1)}</td>
    </tr>`).join('');
}
