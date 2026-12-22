// 資料有沒有跟上：分清楚「休市」和「沒抓到」，落後太多就在首頁提醒。純計算，可在 Node 測試。

const next = (iso) => new Date(Date.parse(iso + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
const md = (iso) => `${+iso.slice(5, 7)}/${+iso.slice(8, 10)}`;

// 最新資料日之後、到最近應有資料的那天：哪幾天是公告的休市，哪幾天應該有卻沒有
export function gapDays(lastDate, expectedMs, closedName = () => null) {
  const out = { closed: [], missing: [] };
  if (!lastDate) return out;
  const end = new Date(expectedMs).toISOString().slice(0, 10);
  let d = lastDate;
  for (let i = 0; i < 40; i++) {
    d = next(d);
    if (d > end) break;
    if (new Date(d + 'T00:00:00Z').getUTCDay() % 6 === 0) continue;
    const n = closedName(d);
    if (n) out.closed.push({ d, n }); else out.missing.push(d);
  }
  return out;
}
const span = (list) => (list.length <= 3 ? list.map(md).join('、') : `${md(list[0])} 到 ${md(list.at(-1))}`);

// 沒抓到不等於休市：斷線、來源晚更新、颱風假都可能，所以只說「還沒有資料」
export function marketNotice(lastDate, expectedMs, closedName) {
  const g = gapDays(lastDate, expectedMs, closedName);
  const status = g.closed.map((x) => `${md(x.d)} ${x.n}休市`).join('、');
  if (!g.missing.length) return { status, level: '', text: '' };
  if (g.missing.length === 1) return { status: [status, `還沒有 ${md(g.missing[0])} 的資料`].filter(Boolean).join('、'), level: '', text: '' };
  return { status, level: 'warn', text: `股價停在 ${md(lastDate)}，還沒有 ${span(g.missing)} 的資料。可能是網路斷線、交易所網站連不上，或臨時停市，請按「重新整理」；一直沒更新就先不要照這頁做決定。` };
}

// GitHub 每晚整理的資料（題材、美股財報日、模型、大事結果）。排程常晚半天以上，所以落後 2 個交易日才提醒
export function pipelineNotice(updated, expectedMs, closedName, { allow = 2 } = {}) {
  if (!updated) return { level: '', text: '' };
  const day = new Date(Date.parse(updated) + 8 * 3600000).toISOString().slice(0, 10);
  const g = gapDays(day, expectedMs, closedName);
  if (g.missing.length < allow) return { level: '', text: '', behind: g.missing.length };
  return { level: 'warn', behind: g.missing.length, text: `每晚在 GitHub 整理的資料停在 ${md(day)}，已經 ${g.missing.length} 個交易日沒更新：題材雷達、美股財報日、模型預測、大事結果是舊的。股價、籌碼、營收不受影響。` };
}
export const ACTIONS_URL = 'https://github.com/JOEMORI/tw-stock-glance/actions';
