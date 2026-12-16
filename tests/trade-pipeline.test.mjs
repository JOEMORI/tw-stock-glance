import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { installChrome } from '../scripts/chrome-shim.mjs';
import { buildTradeProposal, toPlan } from '../lib/trade-pipeline.js';
import { savePlan, getPlans, trackPlan } from '../lib/tracking.js';

installChrome(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'twsg-trade-')), 'store.json'));
const analysis = { status: 'ok', mode: 'swing', score: 5, entry: 100, stop: 96, target: 108, last: { time: '2026-12-16' }, reasons: ['日線趨勢偏強'] };

test('只有同模式、通過校準的預測才能取得符合研究條件資格', () => {
  const calibrated = buildTradeProposal({ id: '2330', mode: 'swing', analysis, prediction: { calibrated: true, pUp: 0.68, source: 'analog', sampleN: 80 }, account: { capital: 300000, riskBudget: 5000, lotMode: 'odd' } });
  assert.equal(calibrated.status, 'ok');
  assert.equal(calibrated.decision, 'eligible');
  assert.ok(calibrated.shares > 0);
  const uncalibrated = buildTradeProposal({ id: '2330', mode: 'swing', analysis, prediction: { calibrated: false, pUp: 0.9 }, account: { lotMode: 'odd' } });
  assert.equal(uncalibrated.decision, 'observe');
  assert.equal(buildTradeProposal({ id: '2330', mode: 'short', analysis, prediction: { calibrated: true, pUp: 0.8 } }).status, 'insufficient');
});

test('轉進隔日計畫：格式正確、由同一套追蹤判斷；短線不能轉', async () => {
  const p = buildTradeProposal({ id: '2330', name: '台積電', mode: 'swing', analysis, prediction: null, account: { lotMode: 'odd' } });
  const plan = toPlan(p);
  assert.deepEqual([plan.entryMode, plan.holdDays, plan.risk, plan.targetR], ['open', 20, 4, 2]);
  const saved = await savePlan(plan);
  assert.equal((await getPlans())[0].pid, saved.pid);
  const bar = (d, o, h, l, c) => ({ time: d, open: o, high: h, low: l, close: c });
  assert.equal(trackPlan(saved, [bar('2026-12-16', 99, 101, 98, 100)]).state, 'waiting');
  assert.equal(trackPlan(saved, [bar('2026-12-17', 100, 103, 99, 102), bar('2026-12-18', 103, 109, 102, 108)]).state, 'target');
  assert.equal(toPlan({ ...p, mode: 'short' }), null);
});
