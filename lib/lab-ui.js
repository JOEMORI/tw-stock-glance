// 突破規則回測的畫面（收盤速覽「訊號準不準」→ 規則回測；4.6 以前是市場頁的策略研究室）
import { esc, sPct, tone } from './format.js';
import { loadStock } from './api.js';
import { toCandles, adjustDividends } from './indicators.js';
import { DEFAULT_COSTS } from './twrules.js';
import { runLab } from './strategy-lab.js';

let busy = false;
export async function runStrategyLab(ids, { out, note, nameOf = (x) => x } = {}) {
  if (busy) return;
  busy = true;
  const stocks = [];
  let done = 0, failed = 0;
  const queue = ids.slice();
  const worker = async () => {
    while (queue.length) {
      const id = queue.shift();
      try {
        const d = await loadStock(id, { lite: true });
        stocks.push({ id, bars: adjustDividends(toCandles(d.price || []), d.div || []).candles });
      } catch (e) { failed++; }
      out.innerHTML = `<p class="muted small">讀取日 K ${++done}/${ids.length}</p>`;
    }
  };
  try {
    await Promise.all([worker(), worker(), worker()]);
    const { planSettings = {} } = await chrome.storage.sync.get('planSettings');
    const costs = { ...DEFAULT_COSTS, discount: Number(planSettings.discount) || DEFAULT_COSTS.discount, minFee: Number(planSettings.minFee ?? DEFAULT_COSTS.minFee) || 0 };
    renderLab(runLab(stocks, { costs }), ids, failed, { out, note, nameOf });
  } catch (e) { out.innerHTML = `<p class="empty">計算失敗：${esc(e.message)}</p>`; } finally { busy = false; }
}
function renderLab(r, ids, failed, { out, note, nameOf }) {
  if (!r.stocks) { out.innerHTML = '<p class="empty">沒有足夠的日 K（至少要約半年）。</p>'; return; }
  const p = (v) => (v == null ? '–' : `<span class="${tone(v)}">${sPct(v, 2)}</span>`);
  const one = ids.length === 1;
  note.textContent = `${one ? nameOf(ids[0]) : `${r.stocks} 檔自選股`}・${r.from.replaceAll('-', '/')} 到 ${r.to.replaceAll('-', '/')}`;
  out.innerHTML = `<div class="table-box"><table class="tbl"><thead><tr><th class="l">規則</th><th>次數</th><th>賺錢比例</th><th>平均淨報酬</th><th>隨便買</th><th>多賺</th><th>較舊 60% 多賺</th><th>較新 40% 多賺</th><th>最慘一筆</th><th class="l">結論</th></tr></thead><tbody>${r.rows.map((x) => `<tr>
    <td class="l">突破 ${x.look} 日高，抱 ${x.hold} 天</td><td class="num">${x.n}</td><td class="num">${x.win == null ? '–' : Math.round(x.win * 100) + '%'}</td><td class="num">${p(x.ret)}</td><td class="num">${p(x.base)}</td><td class="num">${p(x.excess)}</td>
    <td class="num">${p(x.older.excess)} <span class="muted small">${x.older.n} 次</span></td><td class="num">${p(x.newer.excess)} <span class="muted small">${x.newer.n} 次</span></td><td class="num">${p(x.worst)}</td><td class="l"><span class="lab-v ${x.verdict.key}">${esc(x.verdict.label)}</span></td></tr>`).join('')}</tbody></table></div>
    <p class="muted small">「隨便買」是${r.rows[0].pooled ? '同一天買進同一批股票的平均' : '這一檔任何一天照同樣方式買賣的平均'}。前後兩段都要 30 次以上、都有多賺、而且每週結果夠穩定，才算「前後段都有效」。${one ? '單一檔兩年的突破次數通常太少，結論多半是樣本不足，建議用全部自選股測。' : '自選股是現在挑的，常常本來就是漲過的股票，「平均淨報酬」會偏高，請看「多賺」。'}${failed ? `有 ${failed} 檔讀取失敗沒算進去。` : ''}過去有效不代表以後有效。</p>`;
}
