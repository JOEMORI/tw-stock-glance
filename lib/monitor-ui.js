// 資料與模型監控畫面（收盤速覽「訊號準不準」的一個分頁；4.6 以前在研究中心）
import { esc } from './format.js';
import { localKeys } from './storage.js';
import { getModels, factorOf, factorTrusted } from './predict.js';
import { loadPredLog, evalPreds, forwardFromMarket } from './predlog.js';
import { marketDataQuality } from './market-health.js';
import { closedName } from './holidays.js';
import { lastReadyTime } from './time.js';
import { auditDataSources, auditModels, compareModelDrift } from './monitoring.js';
import { pipelineNotice } from './freshness.js';
import { loadThemes } from './theme-ui.js';
import { loadUsEarnings } from './macro.js';
import { fetchWithTimeout } from './net.js';

const MODEL = { base: '基準價格區間', analog: '相似走勢', kronos: 'Kronos', ensemble: '綜合預測', factor: '多因子排名' };
export async function renderMonitor(el, { market: m = null, chains = { list: [] } } = {}) {
  el.innerHTML = '<p class="muted">檢查中</p>';
  try {
    const DAY = 86400e3, src = [];
    const keys = await localKeys();
    const { stockinfo, finAt } = await chrome.storage.local.get(['stockinfo', 'finAt']);
    src.push({ key: 'info', label: '上市櫃公司清單', source: '證交所、櫃買中心', updatedAt: stockinfo?.fetchedAt, count: Object.keys(stockinfo?.map || {}).length, expectedCount: 1800, staleAfterMs: 14 * DAY });
    const expected = new Date(lastReadyTime()).toISOString().slice(0, 10);
    const q = marketDataQuality(m || {}, { isClosed: (d) => !!closedName(d), expected });
    src.push({ key: 'market', label: '全市場每日行情', source: '證交所、櫃買中心', updatedAt: q.date ? `${q.date}T06:30:00Z` : null, count: m?.dates?.length || 0, staleAfterMs: 30 * DAY, errors: q.issues });
    const arc = keys.filter((k) => k.startsWith('arc:')).sort();
    src.push({ key: 'arc', label: '法人與籌碼存檔', source: '證交所、櫃買中心', updatedAt: arc.length ? `${arc.at(-1).slice(4)}T08:00:00Z` : null, count: arc.length, staleAfterMs: 12 * DAY });
    const fq = keys.filter((k) => k.startsWith('fq:')).sort();
    src.push({ key: 'fq', label: '季財報', source: '公開資訊觀測站', updatedAt: finAt, count: fq.length, staleAfterMs: 14 * DAY });
    src.push({ key: 'chains', label: '產業鏈分類', source: '櫃買中心', updatedAt: chains.generated ? `${chains.generated}T00:00:00Z` : null, count: chains.list.length, staleAfterMs: 120 * DAY });
    const models = (await getModels().catch(() => ({}))) || {};
    for (const [k, label] of [['kronos', 'Kronos 模型結果'], ['factor', '多因子模型結果']]) src.push({ key: k, label, source: 'GitHub 每晚計算', updatedAt: models[k]?.date ? `${models[k].date}T14:00:00Z` : null, count: null, staleAfterMs: 30 * DAY, errors: [pipelineNotice(models[k]?.date && `${models[k].date}T06:30:00Z`, lastReadyTime(), closedName).level && '落後 2 個交易日以上'].filter(Boolean) });
    const [themes, us] = await Promise.all([loadThemes(async (u) => { const r = await fetchWithTimeout(u, { cache: 'no-cache' }, 15_000); if (!r.ok) throw new Error(r.status); return r.json(); }).catch(() => null), loadUsEarnings().catch(() => null)]);
    src.push({ key: 'themes', label: '題材雷達', source: 'GitHub 每晚整理', updatedAt: themes?.builtAt || null, count: themes?.themes?.length ?? null, staleAfterMs: 30 * DAY, errors: [pipelineNotice(themes?.builtAt, lastReadyTime(), closedName).level && '落後 2 個交易日以上'].filter(Boolean) });
    src.push({ key: 'us', label: '美股財報日', source: 'GitHub 每晚整理', updatedAt: us?.updated || null, count: us?.rows?.length ?? null, staleAfterMs: 30 * DAY, errors: [pipelineNotice(us?.updated, lastReadyTime(), closedName).level && '落後 2 個交易日以上'].filter(Boolean) });
    const data = auditDataSources(src);
    const log = await loadPredLog();
    const fwd = m?.dates?.length ? forwardFromMarket(m) : null;
    const now = fwd && log.length ? evalPreds(log, fwd, { recentDays: 60 }) : {};
    const all = fwd && log.length ? evalPreds(log, fwd, { recentDays: 180 }) : {};
    const before = fwd && log.length > 60 ? evalPreds(log.slice(0, -60), fwd, { recentDays: 120 }) : {};
    const audit = auditModels(Object.fromEntries(Object.entries(all).filter(([k]) => k !== 'base')));
    const drift = compareModelDrift(before, now);
    const f = models.factor;
    const bad = data.rows.filter((r) => r.status !== 'ok');
    el.innerHTML = `${bad.length ? `<div class="r-warn">${bad.map((r) => `<p>${esc(r.label)}：${esc(r.issues.join('；'))}。</p>`).join('')}</div>` : '<p>資料都有跟上，沒有發現缺漏。</p>'}
      <h3 class="r-sub">資料</h3>
      <div class="table-box"><table class="tbl r-tbl"><thead><tr><th class="l">項目</th><th class="l">來源</th><th>份數</th><th>更新到</th><th class="l">狀態</th></tr></thead><tbody>${data.rows.map((r) => `<tr><td class="l">${esc(r.label)}</td><td class="l">${esc(r.source)}</td><td class="num">${r.count == null ? '–' : r.count.toLocaleString('en-US')}</td><td class="num">${r.updatedAt ? r.updatedAt.slice(0, 10).replaceAll('-', '/') : '–'}</td><td class="l"><span class="r-tag ${r.status === 'ok' ? 'ok' : 'warn'}">${r.status === 'ok' ? '正常' : '要注意'}</span></td></tr>`).join('')}</tbody></table></div>
      <h3 class="r-sub">預測模型在你的股票上準不準</h3>
      ${audit.rows.length ? `<div class="table-box"><table class="tbl r-tbl"><thead><tr><th class="l">模型</th><th>已對答案</th><th class="l">能不能用</th><th class="l">最近 60 天和之前比</th></tr></thead><tbody>${audit.rows.map((r) => { const d = drift.rows.find((x) => x.name === r.name); return `<tr><td class="l">${MODEL[r.name] || esc(r.name)}</td><td class="num">${r.n}</td><td class="l">${r.eligible ? '<span class="r-tag ok">通過</span>' : `<span class="r-tag warn">還不能用</span> <span class="muted small">${esc(r.issues.join('；'))}</span>`}</td><td class="l">${r.name === 'factor' ? '<span class="muted small">看下方的驗證成績</span>' : d?.drift ? `<span class="r-tag warn">變差</span> <span class="muted small">${esc(d.issues.join('；'))}</span>` : d?.enough ? '沒有明顯變差' : '<span class="muted small">樣本還不夠比較</span>'}</td></tr>`; }).join('')}</tbody></table></div>` : '<p class="muted small">還沒有到期的預測。每天收盤會記錄，5 個交易日後開始對答案。</p>'}
      <h3 class="r-sub">多因子模型</h3>
      <p>${esc(factorTrusted(f) ? '使用中。' : factorOf(f, '').why + '。')}</p>
      <p class="muted small">七年驗證（2021 到 2026 年，每 120 天重新訓練，約 71 個不重疊的 20 天）：預測排名和實際排名的相關性 0.079（t 5.1，六年都是正的）；最高分的一成之後 20 天平均比市場多 0.9%，也是六年都是正的。但最高分減最低分只差 0.8%，扣掉一趟約 0.6% 的交易成本後剩不多，所以只拿來在本來就想買的股票之間比較，不進「今天要看的三件事」。</p>`;
  } catch (e) { el.innerHTML = `<p class="empty">檢查失敗：${esc(e.message)}</p>`; }
}
