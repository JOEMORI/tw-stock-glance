// 統一資料與模型健康監控。所有判斷保留原始時間與樣本數，不把缺資料補成正常值。
const isDate = (x) => x != null && x !== '' && Number.isFinite(new Date(x).getTime());

export function auditDataSources(sources = [], { now = Date.now(), staleAfterMs = 36 * 3600e3, minCoverage = 0.8 } = {}) {
  const rows = sources.map((s) => {
    const updatedAt = isDate(s.updatedAt) ? new Date(s.updatedAt).getTime() : null;
    const ageMs = updatedAt == null ? null : Math.max(0, now - updatedAt);
    const coverage = Number.isFinite(s.count) && Number.isFinite(s.expectedCount) && s.expectedCount > 0 ? s.count / s.expectedCount : null;
    const issues = [...(s.errors || [])];
    if (updatedAt == null) issues.push('缺少更新時間');
    else if (ageMs > (Number.isFinite(s.staleAfterMs) ? s.staleAfterMs : staleAfterMs)) issues.push('資料已過期');
    if (coverage != null && coverage < minCoverage) issues.push(`資料覆蓋率 ${(coverage * 100).toFixed(1)}%，低於 ${(minCoverage * 100).toFixed(0)}%`);
    if (s.invalidCount > 0) issues.push(`發現 ${s.invalidCount} 筆異常資料`);
    if (s.duplicateCount > 0) issues.push(`發現 ${s.duplicateCount} 筆重複資料`);
    return { key: s.key, label: s.label || s.key, source: s.source || '未標示', updatedAt: updatedAt == null ? null : new Date(updatedAt).toISOString(), ageHours: ageMs == null ? null : ageMs / 3600e3, count: s.count ?? null, expectedCount: s.expectedCount ?? null, coverage, status: issues.length ? 'warning' : 'ok', issues };
  });
  return { status: rows.some((x) => x.status === 'warning') ? 'warning' : 'ok', count: rows.length, healthy: rows.filter((x) => x.status === 'ok').length, warning: rows.filter((x) => x.status === 'warning').length, rows };
}

export function auditModels(stats = {}, { minSamples = 30, minSessions = 20, minIndependentSessions = 8, minSkill = 0.02, maxBrier = 0.25, minFactorGroup = 10, minFactorSpread = 0.005 } = {}) {
  const rows = Object.entries(stats).map(([name, s]) => {
    const issues = [];
    if (!s) issues.push('沒有驗證結果');
    else if (name === 'factor') {
      if ((s.nHi || 0) < minFactorGroup) issues.push(`高分組樣本 ${s.nHi || 0}/${minFactorGroup}`);
      if ((s.nLo || 0) < minFactorGroup) issues.push(`低分組樣本 ${s.nLo || 0}/${minFactorGroup}`);
      if (!Number.isFinite(s.spread) || s.spread <= minFactorSpread) issues.push('高分組超額報酬未達門檻');
    } else {
      if ((s.n || 0) < minSamples) issues.push(`樣本 ${s.n || 0}/${minSamples}`);
      if ((s.sessions || 0) < minSessions) issues.push(`預測日 ${s.sessions || 0}/${minSessions}`);
      if ((s.independentSessions || 0) < minIndependentSessions) issues.push(`不重疊驗證日 ${s.independentSessions || 0}/${minIndependentSessions}`);
      if (!Number.isFinite(s.skill)) issues.push('缺少方向技巧分數');
      else if (s.skill <= minSkill) issues.push('方向技巧未高於採用門檻');
      if (!Number.isFinite(s.brier)) issues.push('缺少 Brier 分數');
      else if (s.brier > maxBrier) issues.push('Brier 分數高於隨機基準');
      if (s.ok === false && !issues.length) issues.push('模型未通過既有資格條件');
    }
    return { name, n: s?.n || 0, sessions: s?.sessions || 0, independentSessions: s?.independentSessions || 0, skill: s?.skill ?? null, brier: s?.brier ?? null, nHi: s?.nHi || 0, nLo: s?.nLo || 0, spread: s?.spread ?? null, status: issues.length ? 'monitor' : 'qualified', eligible: issues.length === 0, issues };
  });
  return { status: rows.some((x) => x.status === 'monitor') ? 'monitor' : 'ok', count: rows.length, qualified: rows.filter((x) => x.eligible).length, rows };
}


export function compareModelDrift(previous = {}, current = {}, { minSamples = 30, skillDrop = 0.05, brierRise = 0.05 } = {}) {
  const names = [...new Set([...Object.keys(previous), ...Object.keys(current)])];
  const rows = names.map((name) => {
    const old = previous[name], now = current[name];
    const enough = old && now && (old.n || 0) >= minSamples && (now.n || 0) >= minSamples;
    const deltaSkill = Number.isFinite(old?.skill) && Number.isFinite(now?.skill) ? now.skill - old.skill : null;
    const deltaBrier = Number.isFinite(old?.brier) && Number.isFinite(now?.brier) ? now.brier - old.brier : null;
    const drift = enough && ((deltaSkill != null && deltaSkill <= -skillDrop) || (deltaBrier != null && deltaBrier >= brierRise));
    const issues = [];
    if (!enough) issues.push('前後期樣本不足，無法比較漂移');
    else {
      if (deltaSkill != null && deltaSkill <= -skillDrop) issues.push(`方向技巧下降 ${(Math.abs(deltaSkill)).toFixed(3)}`);
      if (deltaBrier != null && deltaBrier >= brierRise) issues.push(`Brier 惡化 ${deltaBrier.toFixed(3)}`);
    }
    return { name, enough: !!enough, deltaSkill, deltaBrier, drift, issues };
  });
  return { status: rows.some((x) => x.drift) ? 'drift' : 'ok', rows, driftCount: rows.filter((x) => x.drift).length };
}

export function monitoringSnapshot({ sources = [], models = {}, events = [] } = {}, options = {}) {
  const data = auditDataSources(sources, options);
  const model = auditModels(models, options);
  const openEvents = events.filter((x) => x && x.resolved !== true);
  return { status: data.warning || model.rows.some((x) => x.status === 'monitor') || openEvents.length ? 'attention' : 'ok', createdAt: new Date(options.now ?? Date.now()).toISOString(), data, models: model, events: openEvents };
}
