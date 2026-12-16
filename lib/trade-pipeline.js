// 預測 → 交易方案 → 部位風險 → 可追蹤紀錄。只整合訊號，不下單，也不記成交價與損益；要追蹤就轉進隔日計畫。
import { sizePosition, DEFAULT_COSTS, roundTrip, roundTick } from './twrules.js';

export function buildTradeProposal({ id, name = id, mode, analysis, prediction = null, account = {}, costs = DEFAULT_COSTS } = {}) {
  const errors = [];
  if (!/^\d{4,6}[A-Z]?$/.test(String(id || ''))) errors.push('股票代號不正確');
  if (!['short', 'swing'].includes(mode)) errors.push('操作模式必須是 short 或 swing');
  if (!analysis || analysis.status !== 'ok') errors.push('分析資料不足');
  if (analysis?.status === 'ok' && analysis.mode !== mode) errors.push('分析模式與交易方案模式不一致，請重新分析');
  if (errors.length) return { status: 'insufficient', errors, id, mode };
  const pUp = Number.isFinite(prediction?.pUp) ? Math.max(0, Math.min(1, prediction.pUp)) : null;
  const calibrated = prediction?.calibrated === true;
  const entry = analysis.mode === 'short' ? (analysis.last?.close || null) : analysis.entry;
  const atrStop = analysis.mode === 'short'
    ? (analysis.last?.close && analysis.vwap ? Math.min(analysis.last.close * 0.985, analysis.vwap * 0.995) : null)
    : analysis.stop;
  // 停損、目標都對齊升降單位，才是真的掛得出去的價格
  const stop = Number.isFinite(account.stop) && account.stop > 0 ? account.stop : atrStop > 0 ? roundTick(atrStop, 'down') : null;
  const risk = entry != null && stop != null ? entry - stop : null;
  const target = risk > 0 ? roundTick(entry + risk * (Number(account.targetR) > 0 ? Number(account.targetR) : 2), 'near') : null;
  const riskBudget = Number(account.riskBudget) > 0 ? Number(account.riskBudget) : 5000;
  const capital = Number(account.capital) > 0 ? Number(account.capital) : 300000;
  const lotMode = account.lotMode === 'odd' ? 'odd' : 'lot';
  const sizing = entry > 0 && stop > 0 && entry > stop ? sizePosition({ entry, stop, maxLoss: riskBudget, capital, lotMode, costs }) : { shares: 0, reason: '進場價與停損價不足以計算部位' };
  const score = Number(analysis.score) || 0;
  const forecastOk = calibrated && pUp != null;
  const technicalOk = mode === 'short' ? score >= 2 : score >= 4;
  const technicalBad = mode === 'short' ? score <= -2 : score <= 1;
  let decision = 'observe', label = '先觀察';
  if (technicalBad || (forecastOk && pUp < 0.42)) { decision = 'avoid'; label = '暫不考慮'; }
  else if (technicalOk && forecastOk && pUp >= 0.58 && sizing.shares > 0) { decision = 'eligible'; label = '符合研究條件'; }
  else if (technicalOk && !forecastOk) { decision = 'observe'; label = '技術條件偏強，但預測尚未校準'; }
  const rationale = [
    ...((analysis.reasons || []).slice(0, 5)),
    forecastOk ? `已校準預測上漲機率 ${(pUp * 100).toFixed(1)}%` : '沒有達到最低樣本與校準要求的方向預測，不以未校準機率產生交易資格',
    sizing.shares > 0 ? `依你在隔日計畫設定的單筆上限，可買 ${sizing.shares.toLocaleString('en-US')} 股` : sizing.reason,
  ];
  const targetNet = sizing.shares > 0 && target ? roundTrip(entry, target, sizing.shares, costs).net : null;
  const stopNet = sizing.shares > 0 ? roundTrip(entry, stop, sizing.shares, costs).net : null;
  return {
    status: 'ok', id, name, mode, asOf: analysis.last?.time || null,
    decision, label, score, prediction: { pUp, calibrated, source: prediction?.source || null, sampleN: prediction?.sampleN ?? null },
    entry, stop, target, riskPct: risk != null && entry > 0 ? risk / entry * 100 : null,
    shares: sizing.shares, positionValue: sizing.cost ?? 0, riskAtStop: sizing.lossAtStop ?? (stopNet == null ? null : -stopNet),
    targetNet, rationale, requiresManualConfirmation: true,
    caveats: [
      mode === 'short' ? '盤中行情來源為 Yahoo 5 分鐘 K，延遲約 20 分鐘；此方案不等於即時下單訊號。' : '波段分析以日線收盤資料為基礎，盤中價格仍可能偏離。',
      '系統不會自動下單；成交價格、交易限制與滑價需由使用者確認。',
    ],
  };
}

// 轉成隔日計畫的格式（tracking.savePlan），之後由同一套追蹤判斷觸發、停損、目標與到期。只有波段能轉：追蹤用日 K 判定
export function toPlan(p, { holdDays = 20 } = {}) {
  if (p?.status !== 'ok' || p.mode !== 'swing' || !(p.entry > p.stop) || !(p.target > p.entry)) return null;
  const risk = p.entry - p.stop;
  return { id: p.id, name: p.name, date: p.asOf, entry: p.entry, entryMode: 'open', stop: p.stop, target: p.target, targetR: Math.round(((p.target - p.entry) / risk) * 100) / 100, holdDays, risk, setups: [], shares: p.shares || 0, tm: null };
}
