import test from 'node:test';
import assert from 'node:assert/strict';
import { auditDataSources, auditModels, monitoringSnapshot } from '../lib/monitoring.js';

const now = Date.UTC(2026, 11, 16);

test('資料監控偵測過期、缺少更新時間、覆蓋率不足及重複異常', () => {
  const result = auditDataSources([
    { key: 'fresh', updatedAt: new Date(now - 1000).toISOString(), count: 100, expectedCount: 100 },
    { key: 'stale', updatedAt: new Date(now - 10 * 86400000).toISOString(), staleAfterMs: 86400000, count: 2, expectedCount: 10, invalidCount: 1 },
    { key: 'missing', updatedAt: null, duplicateCount: 2 },
  ], { now, staleAfterMs: 86400000, minCoverage: 0.8 });
  assert.equal(result.healthy, 1);
  assert.equal(result.warning, 2);
  assert.ok(result.rows[1].issues.some((x) => x.includes('過期')));
  assert.ok(result.rows[1].issues.some((x) => x.includes('覆蓋率')));
  assert.ok(result.rows[2].issues.some((x) => x.includes('缺少更新時間')));
});

test('方向模型必須具備有效 Brier／Skill 和獨立樣本；多因子採用自身高低分組驗證', () => {
  const result = auditModels({
    analog: { n: 50, sessions: 30, independentSessions: 12, skill: 0.08, brier: 0.23 },
    kronos: { n: 50, sessions: 30, independentSessions: 12, skill: null, brier: null },
    factor: { n: 120, nHi: 20, nLo: 18, spread: 0.02 },
  });
  assert.equal(result.rows.find((x) => x.name === 'analog').eligible, true);
  assert.equal(result.rows.find((x) => x.name === 'kronos').eligible, false);
  assert.equal(result.rows.find((x) => x.name === 'factor').eligible, true);
});

test('總監控會把資料、模型和未解決事件彙總', () => {
  const result = monitoringSnapshot({
    sources: [{ key: 'x', updatedAt: new Date(now).toISOString(), count: 1, expectedCount: 1 }],
    models: { analog: { n: 50, sessions: 30, independentSessions: 12, skill: 0.08, brier: 0.2 } },
    events: [{ id: 'e1', resolved: false }, { id: 'e2', resolved: true }],
  }, { now });
  assert.equal(result.status, 'attention');
  assert.equal(result.events.length, 1);
});

test('模型漂移比較要求前後期都有足夠樣本，並能辨識技巧下降或 Brier 惡化', async () => {
  const { compareModelDrift } = await import('../lib/monitoring.js');
  const result = compareModelDrift(
    { analog: { n: 50, skill: 0.12, brier: 0.18 }, small: { n: 10, skill: 0.15, brier: 0.18 } },
    { analog: { n: 45, skill: 0.05, brier: 0.25 }, small: { n: 15, skill: 0.02, brier: 0.29 } },
  );
  assert.equal(result.driftCount, 1);
  assert.equal(result.rows.find((x) => x.name === 'analog').drift, true);
  assert.equal(result.rows.find((x) => x.name === 'small').drift, false);
  assert.ok(result.rows.find((x) => x.name === 'small').issues[0].includes('樣本不足'));
});
