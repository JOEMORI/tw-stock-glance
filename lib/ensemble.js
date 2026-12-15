// 多模型方向整合。只整合預測同一個 5 日方向的模型；基準波動區間與 20 日多因子不參與投票。
// 先依歷史成績決定可否採用，再用不重疊樣本外預測日的機率分桶做收縮校準；分桶樣本不足就不輸出綜合機率。
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const bucketOf = (p) => p < 0.4 ? 0 : p <= 0.6 ? 1 : 2;

export function calibrateProbability(p, evaluation, { prior = 8, minBucket = 6 } = {}) {
  if (!Number.isFinite(p) || !evaluation) return null;
  const b = evaluation.buckets?.[bucketOf(p)];
  if (b && b.n >= minBucket && Number.isFinite(b.y)) {
    return clamp((b.y * b.n + 0.5 * prior) / (b.n + prior), 0.05, 0.95);
  }
  // 沒有足夠的樣本校準這個機率區間，就不把原始模型輸出包裝成機率。
  return null;
}

export function ensembleForecast(models, evaluations, { minN = 30, minSessions = 20, minIndependentSessions = 8, minSkill = 0.02 } = {}) {
  const candidates = [
    ['analog', models?.analog, evaluations?.analog],
    ['kronos', models?.kronos, evaluations?.kronos],
  ];
  const used = [];
  const excluded = [];
  for (const [name, forecast, score] of candidates) {
    if (!forecast || !Number.isFinite(forecast.pUp)) { excluded.push({ name, reason: '沒有當日預測' }); continue; }
    if (!score || score.n < minN || (score.sessions ?? 0) < minSessions || (score.independentSessions ?? 0) < minIndependentSessions) {
      excluded.push({ name, reason: `歷史樣本不足（${score?.n || 0} 筆、${score?.sessions || 0} 個預測日、${score?.independentSessions || 0} 組不重疊樣本）` });
      continue;
    }
    if (!(score.skill > minSkill) || score.ok === false) {
      excluded.push({ name, reason: '近期樣本外方向成績未達採用門檻' });
      continue;
    }
    const p = calibrateProbability(forecast.pUp, score);
    if (p == null) { excluded.push({ name, reason: '目前機率區間的獨立校準樣本不足' }); continue; }
    const sampleFactor = Math.min(1, Math.sqrt(score.n / 100));
    const sessionFactor = Math.min(1, Math.sqrt(score.sessions / 60));
    const weight = Math.max(0, score.skill) * sampleFactor * sessionFactor;
    if (!(weight > 0)) { excluded.push({ name, reason: '有效權重為零' }); continue; }
    used.push({ name, raw: forecast.pUp, p, weight, skill: score.skill, n: score.n, sessions: score.sessions });
  }
  if (!used.length) return { status: 'uncalibrated', label: '尚無可採用模型', pUp: null, direction: 'unknown', sources: [], excluded };
  const total = used.reduce((s, x) => s + x.weight, 0);
  const pUp = used.reduce((s, x) => s + x.p * x.weight, 0) / total;
  const direction = pUp >= 0.58 ? 'up' : pUp <= 0.42 ? 'down' : 'neutral';
  return {
    status: used.length >= 2 ? 'consensus' : 'single',
    label: direction === 'up' ? '偏多' : direction === 'down' ? '偏空' : '中性',
    direction, pUp, sources: used, excluded,
    agreement: used.length >= 2 ? (used.every((x) => x.p >= 0.5) || used.every((x) => x.p < 0.5)) : null,
    sampleDays: Math.min(...used.map((x) => x.sessions)),
    methodology: '僅整合通過歷史樣本外驗證的 5 日方向模型；依 Brier 技巧分數加權，機率以歷史分桶結果收縮校準。',
  };
}
