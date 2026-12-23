// 持股風險畫面（隔日計畫頁的持股下方；4.6 以前在研究中心）
import { esc } from './format.js';
import { loadStock } from './api.js';
import { getHoldings } from './tracking.js';
import { analyze } from './indicators.js';
import { equalWeightReturnIndex } from './market-index.js';
import { portfolioRisk } from './portfolio-risk.js';
import { loadEtf, etfChange } from './lab-data.js';
import { sPct, tone } from './format.js';

const p1 = (v, d = 1) => (v == null ? '–' : `${v.toFixed(d)}%`); // 大小，不帶正負號
const money = (v) => (v == null ? '–' : `${Math.round(Math.abs(v)).toLocaleString('en-US')} 元`);
const item = (k, v, s = '') => `<div class="r-item"><span class="muted small">${k}</span><b class="num">${v}</b><span class="muted small num">${s}</span></div>`;

export async function renderPortfolio(el, { info = {}, fine = {}, market = null } = {}) {
  const nameOf = (id) => info[id]?.name || id;
  el.innerHTML = '<p class="muted">讀取持股與行情</p>';
  try {
    const holdings = await getHoldings();
    if (!holdings.length) { el.innerHTML = '<p class="empty">還沒有填持股，在上面加入後這裡就會計算。</p>'; return; }
    const pos = [], miss = [];
    for (const h of holdings) {
      try {
        const a = analyze(await loadStock(h.id, { lite: true }));
        if (a.empty || !(h.shares > 0)) throw new Error('沒有行情');
        const ind = info[h.id]?.industries?.[0] || '', cat = fine[h.id] || '';
        // 官方產業別是「其他」的公司，用插件的細分類當產業
        const sector = ind && !/^其他/.test(ind) ? ind : cat || '未分類';
        pos.push({ id: h.id, name: nameOf(h.id), marketValue: a.last.close * h.shares, sector, sub: cat || sector, bars: a.daily });
      } catch (e) { miss.push(nameOf(h.id)); }
    }
    const r = portfolioRisk(pos, { marketBars: equalWeightReturnIndex(market) });
    if (r.status !== 'ok') { el.innerHTML = `<p class="empty">${esc(r.message)}</p>`; return; }
    const val = (pct) => (pct == null ? '–' : `約 ${money((r.totalValue * pct) / 100)}`);
    const st = r.stress;
    // 和 0050 比：假設這段時間股數都沒變，每檔都用同一個日期往回推
    const end = pos.map((p) => p.bars.at(-1).time).sort()[0], etf = await loadEtf(end).catch(() => []);
    const back = (n) => {
      let was = 0, now = 0;
      for (const p of pos) { let i = p.bars.length - 1; while (i > 0 && p.bars[i].time > end) i--; if (i < n) return null; const v = p.marketValue / p.bars.at(-1).close; now += v * p.bars[i].close; was += v * p.bars[i - n].close; }
      return was > 0 ? (now / was - 1) * 100 : null;
    };
    const days = pos.map((p) => p.bars).sort((a, b) => b.length - a.length)[0].filter((x) => x.time <= end);
    const cmp = [20, 60, 120, 240].map((n) => ({ n, a: back(n), b: etfChange(etf, days.at(-1 - n)?.time, end) })).filter((x) => x.a != null && x.b != null);
    el.innerHTML = `${miss.length ? `<p class="r-warn">${esc(miss.join('、'))} 讀不到行情，沒有算進去。</p>` : ''}
      ${r.warnings.length ? `<div class="r-warn">${r.warnings.map((w) => `<p>${esc(w)}。</p>`).join('')}</div>` : ''}
      <div class="r-grid">
        ${item('持股市值', money(r.totalValue), `${r.count} 檔，分散程度相當於 ${r.effective.toFixed(1)} 檔`)}
        ${item('平常較差的一天', r.var95 == null ? '–' : `跌 ${p1(r.var95)}`, `${val(r.var95)}，每 20 天大約碰到一次`)}
        ${item('更差那幾天平均', r.es95 == null ? '–' : `跌 ${p1(r.es95)}`, val(r.es95))}
        ${item('這段期間最差一天', r.worst == null ? '–' : `跌 ${p1(Math.abs(r.worst.pct))}`, r.worst ? r.worst.date.replaceAll('-', '/') : '')}
        ${item('從高點最多跌過', r.maxDrawdown == null ? '–' : p1(r.maxDrawdown), val(r.maxDrawdown))}
        ${item('年化波動', p1(r.volatility))}
      </div>
      ${cmp.length ? `<h3 class="r-sub">和 0050 比</h3>
      <div class="r-grid">${cmp.map((x) => item(`近 ${x.n} 個交易日`, `<span class="${tone(x.a)}">${sPct(x.a, 1)}</span>`, `0050 ${sPct(x.b, 1)}，${Math.abs(x.a - x.b) < 0.1 ? '差不多' : `${x.a > x.b ? '贏' : '輸'} ${Math.abs(x.a - x.b).toFixed(1)} 個百分點`}`)).join('')}</div>
      <p class="muted small">假設這段時間股數都沒變，兩邊都含股息。</p>` : ''}
      <h3 class="r-sub">如果市場下跌</h3>
      <div class="r-grid">
        ${item(`全市場平均跌 ${Math.abs(st.marketShock)}%`, `跌 ${p1(Math.abs(st.marketPct))}`, val(Math.abs(st.marketPct)))}
        ${st.sector ? item(`${esc(st.sector)}再多跌 ${Math.abs(st.sectorShock)}%`, `多跌 ${p1(Math.abs(st.sectorPct))}`, val(Math.abs(st.sectorPct))) : ''}
        ${st.sector ? item('兩件事一起發生', `跌 ${p1(Math.abs(st.totalPct))}`, val(Math.abs(st.totalPct))) : ''}
      </div>
      <div class="r-two">
        <div><h3 class="r-sub">產業集中度</h3>${r.sectors.map((s) => `<div class="r-bar"><span>${esc(s.name)}</span><span class="r-track"><i style="width:${Math.min(100, s.weight).toFixed(1)}%"></i></span><b class="num">${s.weight.toFixed(0)}%</b></div>${s.parts.length > 1 || s.parts[0].name !== s.name ? `<p class="muted small">${s.parts.map((x) => `${esc(x.name)} ${x.weight.toFixed(0)}%`).join('、')}</p>` : ''}`).join('')}</div>
        <div><h3 class="r-sub">哪些持股常一起漲跌</h3>${r.correlation.length ? `<div class="table-box"><table class="tbl r-tbl"><tbody>${r.correlation.slice(0, 10).map((x) => `<tr><td class="l">${esc(nameOf(x.a))}、${esc(nameOf(x.b))}</td><td class="num">${x.value == null ? '資料不足' : x.value.toFixed(2)}</td><td class="l muted small">${x.value == null ? '' : x.value >= 0.6 ? '幾乎同進退，分散效果小' : x.value >= 0.3 ? '有些連動' : '連動低'}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted small">只有一檔持股，不用比較。</p>'}</div>
      </div>
      <h3 class="r-sub">每檔的風險</h3>
      <div class="table-box"><table class="tbl num"><thead><tr><th class="l">股票</th><th>市值</th><th>占比</th><th>年化波動</th><th>市場跌 1% 時約跌</th><th>市場跌 ${Math.abs(st.marketShock)}% 時</th></tr></thead><tbody>${r.rows.map((x, i) => `<tr><td class="l">${esc(x.name)} <span class="muted small">${x.id}</span></td><td>${money(x.marketValue)}</td><td>${p1(x.weight, 0)}</td><td>${p1(x.volatility, 0)}</td><td>${x.beta == null ? '資料不足，以 1% 計' : `${x.beta.toFixed(2)}%`}</td><td>${st.rows[i].amount <= 0 ? '少' : '多'} ${money(st.rows[i].amount)}</td></tr>`).join('')}</tbody></table></div>
      <p class="muted small">用 ${r.from.replaceAll('-', '/')} 到 ${r.to.replaceAll('-', '/')} 共 ${r.observations} 個交易日，假設一直維持現在的比重。「市場」是全市場每檔等權平均，不是加權指數。過去沒發生過的大跌不會出現在這些數字裡，這不是最大損失的保證。</p>`;
  } catch (e) { el.innerHTML = `<p class="empty">計算失敗：${esc(e.message)}</p>`; }
}
