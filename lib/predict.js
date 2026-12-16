// 預測整合：同時提供價格區間、5 日方向綜合預測、條件式歷史對照與事件反應。
// Kronos 與多因子由 GitHub Actions 每晚計算後發布到 GitHub Pages（只含公開的全市場資料）。
import { baseForecast, analogForecast, gapRisk, revenueReaction, exdivReaction, fromRatios } from './forecast.js';
import { predRecord } from './predlog.js';
import { ensembleForecast } from './ensemble.js';
import { marketContextForecast, foreignPriceDivergence } from './market-context.js';
import { rawBars } from './tracking.js';

export const MODEL_URL = 'https://joemori.github.io/tw-stock-glance/data/';
const TTL = 2 * 3600e3;

// 下載 forecast.json / factor.json，快取 2 小時；連不上時用上次的
export async function getModelDoc(name, { fetchFn = fetch } = {}) {
  const key = 'md:' + name;
  const hit = (await chrome.storage.local.get(key))[key];
  if (hit && Date.now() - hit.at < TTL) return hit.doc;
  try {
    const r = await fetchFn(MODEL_URL + name + '.json', { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const doc = await r.json();
    await chrome.storage.local.set({ [key]: { at: Date.now(), doc } });
    return doc;
  } catch (e) {
    return hit?.doc || null;
  }
}
export async function getModels() {
  const [kronos, factor] = await Promise.all([getModelDoc('forecast'), getModelDoc('factor')]);
  return { kronos, factor };
}

// 多因子分數：模型有效（驗證期 IC 為正）才給分；否則回傳 null 並說明原因
export function factorOf(doc, id) {
  // 驗證沒過關就停用：不顯示分數，也不記進成績板；每晚重新驗證，過關會自動恢復
  if (doc?.valid && !factorTrusted(doc)) return { score: null, why: `目前停用，驗證沒過關：${factorFails(doc.valid).join('；')}`, valid: doc.valid, date: doc.date, disabled: true };
  if (!doc) return { score: null, why: '模型資料還沒發布' };
  if (doc.status !== 'ok') return { score: null, why: `歷史資料累積中（${doc.days || 0}／${doc.need || 300} 天）` };
  const s = doc.scores?.[id];
  if (s == null) return { score: null, why: '不在模型範圍（成交值太低或資料不足）' };
  return { score: s, valid: doc.valid, date: doc.date };
}
// 列出實際沒過的條件，門檻同 factorTrusted
export const factorFails = (v) => {
  const out = [];
  if (!(v.ic > 0.02)) out.push(`排名相關性（IC）${v.ic}，要大於 0.02`);
  if (!(v.t > 2)) out.push(`t 值 ${v.t ?? '沒有資料'}，要大於 2，表示還分不出是有效還是運氣`);
  if (Array.isArray(v.periods) && v.periods.length >= 3 && v.periods.filter((x) => x.ic > 0).length < 2) out.push('三段驗證期只有不到兩段有效');
  return out.length ? out : ['資料不足'];
};
export const factorTrusted = (doc) => {
  if (!(doc?.status === 'ok' && doc.valid && doc.valid.ic > 0.02 && doc.valid.t > 2)) return false;
  // 新版因子模型會提供分段驗證。若至少三段中有兩段 IC 為正才採用；舊版文件維持舊門檻相容。
  const periods = doc.valid.periods;
  if (Array.isArray(periods) && periods.length >= 3) return periods.filter((x) => x.ic > 0).length >= 2;
  return true;
};

// a：analyze() 結果；data：原始資料（loadStock）；options 由 UI 提供市場與歷史驗證統計。
export function stockForecast(id, a, data, models = {}, options = {}) {
  if (!a || a.empty) return null;
  const d = a.daily;
  const base = baseForecast(d);
  const analog = analogForecast(d);
  const gap = gapRisk(d);
  // Kronos 只用同一天的預測（日期對不上代表模型還沒跑今天的）
  const kr = models.kronos && models.kronos.date === a.last.time ? fromRatios(models.kronos, id, a.last.close) : null;
  const fac = factorOf(models.factor, id);
  const ensemble = ensembleForecast({ analog, kronos: kr }, options.evaluations || {});
  let context = null, divergence = null;
  if (options.market && options.market.dates?.at(-1) === a.last.time) {
    try { context = marketContextForecast(options.market, id, options.groupIds || []); } catch (e) { context = null; }
    try { divergence = foreignPriceDivergence(options.market, id); } catch (e) { divergence = null; }
  }
  return {
    date: a.last.time, c0: a.last.close, base, analog, gap, kronos: kr, ensemble, context, divergence,
    kronosMiss: !kr && models.kronos ? (models.kronos.date !== a.last.time ? `模型資料日期 ${models.kronos.date || '未知'}，還沒更新到今天` : '不在模型範圍（成交值前 150 名與題材成分股）') : null,
    factor: fac, factorTrusted: factorTrusted(models.factor),
    rev: data ? revenueReaction(data.revenue || [], d) : null,
    exdiv: data ? exdivReaction(data.div || [], rawBars(data), d) : null,
  };
}

// 這次預測用的是哪一版：插件版本＋GitHub 上模型的資料日期
export function modelVersion(models = {}) {
  let app = '';
  try { app = chrome.runtime.getManifest().version; } catch (e) { /* 測試環境 */ }
  return [app, models.kronos?.model && `${models.kronos.model} ${models.kronos.date}`, models.factor?.date && `factor ${models.factor.date}`].filter(Boolean).join(' / ');
}

// 寫進預測成績板的紀錄。綜合預測也單獨留存，之後獨立驗證它是否真的優於單一模型。
export function recordOf(fc) {
  if (!fc) return null;
  return predRecord({ base: fc.base, analog: fc.analog, kronos: fc.kronos, ensemble: fc.ensemble, factor: fc.factor?.score ?? null });
}

// 給「今天要看的三件事」：方向模型必須通過預測成績單，避免重複把每個底層模型都當成獨立證據。
export function forecastItems(id, name, fc, ev) {
  const out = [];
  if (!fc) return out;
  const pct = (p) => Math.round(p * 100);
  const e = fc.ensemble;
  if (e?.pUp != null && ev?.ensemble?.ok && (e.pUp >= 0.7 || e.pUp <= 0.3)) {
    out.push({ pri: 4, kind: '預測', id, text: `${name} 綜合預測 5 日上漲機率 ${pct(e.pUp)}%（${e.sources.length} 個模型通過驗證）` });
  }
  if (fc.factor?.score != null && fc.factorTrusted && ev?.factor?.ok !== false && (fc.factor.score >= 90 || fc.factor.score <= 10)) {
    out.push({ pri: 4, kind: '相對強度', id, text: `${name} 多因子分數 ${fc.factor.score}（全市場${fc.factor.score >= 90 ? '前' : '後'} 10%，預測 20 日相對強弱）` });
  }
  if (fc.base && fc.base.volPct >= 90) out.push({ pri: 4, kind: '波動', id, text: `${name} 近期波動在一年中前 10% 高，5 日 80% 區間 ${Math.round((fc.base.q[0] - 1) * 100)}% 到 +${Math.round((fc.base.q[4] - 1) * 100)}%` });
  return out;
}
