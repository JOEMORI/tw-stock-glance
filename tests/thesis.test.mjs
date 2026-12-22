import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { installChrome } from '../scripts/chrome-shim.mjs';
installChrome(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tsg-')), 'store.json'));
const { cleanRules, checkRules, updateHits, evaluateTheses, saveThesis, getTheses } = await import('../lib/thesis.js');
const rev = (yoys) => { const out = []; for (let m = 1; m <= 12; m++) out.push({ y: 2025, m, revenue: 100 }); yoys.forEach((v, i) => out.push({ y: 2026, m: i + 1, revenue: 100 + v })); return out; };
const by = (r, k) => r.find((x) => x.k === k);
test('營收連續為負：只數最近連續的月份', () => {
  assert.equal(by(checkRules({ rev: 2 }, { revenue: rev([5, -3, -8]) }), 'rev').status, 'hit');
  assert.equal(by(checkRules({ rev: 2 }, { revenue: rev([-5, 3, -8]) }), 'rev').status, 'ok');
  assert.equal(by(checkRules({ rev: 2 }, { revenue: [] }), 'rev').status, 'na');
});
test('毛利率、本業虧損、收盤價、本益比、檢討日', () => {
  const ctx = { quarters: [{ label: '2026 Q3', rev: 100, gp: 24, op: -2 }], close: 99, pe: 31, today: '2026-12-22' };
  const r = checkRules({ gm: 25, op: true, price: 100, pe: 30, date: '2026-12-22' }, ctx);
  assert.deepEqual(r.map((x) => x.status), ['hit', 'hit', 'hit', 'hit', 'hit']);
  assert.deepEqual(checkRules({ gm: 20, price: 90, pe: 40, date: '2027-01-01' }, ctx).map((x) => x.status), ['ok', 'ok', 'ok', 'ok']);
  assert.equal(by(checkRules({ pe: 30 }, { ...ctx, pe: null }), 'pe').status, 'na');
});
test('季線下連續天數', () => {
  const d = Array.from({ length: 80 }, (_, i) => ({ close: i < 76 ? 100 : 90 }));
  assert.equal(checkRules({ ma60: 4 }, { daily: d })[0].status, 'hit');
  assert.equal(checkRules({ ma60: 5 }, { daily: d })[0].status, 'ok');
});
test('表單：不合理的數字擋下來', () => {
  assert.deepEqual(cleanRules({ rev: '2', gm: 'x', op: true, price: '0', date: '2027-03-31' }), { rules: { rev: 2, op: true, date: '2027-03-31' }, errors: ['單季毛利率低於', '收盤價低於'] });
});
test('第一次發生才算新的；資料暫時讀不到不當作解除', () => {
  const hit = [{ k: 'rev', status: 'hit' }];
  assert.deepEqual(updateHits({}, hit, 'd1').hit, { rev: 'd1' });
  assert.equal(updateHits({ rev: 'd1' }, hit, 'd2').fresh.length, 0);
  assert.deepEqual(updateHits({ rev: 'd1' }, [{ k: 'rev', status: 'na' }], 'd2').hit, { rev: 'd1' });
  assert.deepEqual(updateHits({ rev: 'd1' }, [{ k: 'rev', status: 'ok' }], 'd2').hit, {});
});
test('每天評估：當天最急，隔天降為一般提醒；讀不到的股票略過', async () => {
  await saveThesis('2330', { why: 'x', rules: { price: 100 } });
  await saveThesis('2317', { why: 'y', rules: { price: 1 } });
  const run = (today) => evaluateTheses({ today, nameOf: (x) => x, getCtx: async (id) => { if (id === '2317') throw new Error('斷線'); return { close: 99 }; } });
  const a = await run('2026-12-22'); assert.equal(a.items[0].pri, 1); assert.ok(a.items[0].fresh);
  assert.equal((await run('2026-12-22')).items[0].pri, 1);
  assert.equal((await run('2026-12-23')).items[0].pri, 4);
  assert.deepEqual((await getTheses())['2330'].hit, { price: '2026-12-22' });
  await saveThesis('2330', { why: '', rules: {} }); assert.equal((await getTheses())['2330'], undefined);
});
