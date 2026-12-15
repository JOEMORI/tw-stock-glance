// 預測整合：把基準區間、相似走勢、Kronos、多因子、事件反應湊成一份，給速覽頁、背景、隔日計畫共用。
// Kronos 與多因子由 GitHub Actions 每晚計算後發布到 GitHub Pages（只含公開的全市場資料），這裡下載並快取。
import { baseForecast, analogForecast, gapRisk, revenueReaction, exdivReaction, fromRatios } from './forecast.js';
import { predRecord } from './predlog.js';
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
  if (!doc) return { score: null, why: '模型資料還沒發布' };
  if (doc.status !== 'ok') return { score: null, why: `歷史資料累積中（${doc.days || 0}／${doc.need || 300} 天）` };
  const s = doc.scores?.[id];
  if (s == null) return { score: null, why: '不在模型範圍（成交值太低或資料不足）' };
  return { score: s, valid: doc.valid, date: doc.date };
}
export const factorTrusted = (doc) => doc?.status === 'ok' && doc.valid && doc.valid.ic > 0.02 && doc.valid.t > 2;

// a：analyze() 結果；data：原始資料（loadStock）（事件反應要用原始價）
export function stockForecast(id, a, data, models = {}) {
  if (!a || a.empty) return null;
  const d = a.daily;
  const base = baseForecast(d);
  const analog = analogForecast(d);
  const gap = gapRisk(d);
  // Kronos 只用同一天的預測（日期對不上代表模型還沒跑今天的）
  const kr = models.kronos && models.kronos.date === a.last.time ? fromRatios(models.kronos, id, a.last.close) : null;
  const fac = factorOf(models.factor, id);
  return {
    date: a.last.time, c0: a.last.close, base, analog, gap, kronos: kr,
    kronosMiss: !kr && models.kronos ? (models.kronos.date !== a.last.time ? `模型資料日期 ${models.kronos.date || '未知'}，還沒更新到今天` : '不在模型範圍（成交值前 150 名與題材成分股）') : null,
    factor: fac, factorTrusted: factorTrusted(models.factor),
    rev: data ? revenueReaction(data.revenue || [], d) : null,
    exdiv: data ? exdivReaction(data.div || [], rawBars(data), d) : null,
  };
}

// 寫進預測成績板的紀錄
export function recordOf(fc) {
  if (!fc) return null;
  return predRecord({ base: fc.base, analog: fc.analog, kronos: fc.kronos, factor: fc.factor?.score ?? null });
}

// 給「今天要看的三件事」：只用成績板認證過的模型，方向夠明確才提
export function forecastItems(id, name, fc, ev) {
  const out = [];
  if (!fc) return out;
  const pct = (p) => Math.round(p * 100);
  const strong = (p) => p >= 0.7 || p <= 0.3;
  if (fc.analog && ev?.analog?.ok && strong(fc.analog.pUp)) out.push({ pri: 4, kind: '預測', id, text: `${name} 相似走勢 ${fc.analog.k} 段中 ${fc.analog.ups} 段 5 日後上漲（成績板認證：比擲硬幣準）` });
  if (fc.kronos && ev?.kronos?.ok && strong(fc.kronos.pUp)) out.push({ pri: 4, kind: '預測', id, text: `${name} Kronos 5 日上漲機率 ${pct(fc.kronos.pUp)}%（成績板認證：比擲硬幣準）` });
  if (fc.factor?.score != null && fc.factorTrusted && ev?.factor?.ok !== false && (fc.factor.score >= 90 || fc.factor.score <= 10)) {
    out.push({ pri: 4, kind: '預測', id, text: `${name} 多因子分數 ${fc.factor.score}（${fc.factor.score >= 90 ? '全市場前 10%' : '全市場後 10%'}，預測 20 日相對強弱）` });
  }
  if (fc.base && fc.base.volPct >= 90) out.push({ pri: 4, kind: '波動', id, text: `${name} 近期波動在一年中前 10% 高，5 日 80% 區間 ${Math.round((fc.base.q[0] - 1) * 100)}% 到 +${Math.round((fc.base.q[4] - 1) * 100)}%` });
  return out;
}
