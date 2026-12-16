import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { installChrome } from '../scripts/chrome-shim.mjs';
import { validateEvidence, evidenceOf, saveEvidence, loadEvidence, deleteEvidence } from '../lib/evidence.js';
installChrome(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tsg-')), 'store.json'));
const base = { companyId: '2330', relatedId: '2317', relation: 'customer', sourceName: '年報', sourceTitle: '114 年報', excerpt: '原文', revenueShare: '12.5' };
test('換邊看要對調：鴻海是台積電的客戶，從鴻海看台積電是供應商（4.0 會顯示相反）', () => {
  const a = evidenceOf([base], '2330')[0], b = evidenceOf([base], '2317')[0];
  assert.deepEqual([a.other, a.label], ['2317', '客戶']); assert.deepEqual([b.other, b.label, b.share], ['2330', '供應商', null]);
  assert.equal(evidenceOf([base], '2454').length, 0);
});
test('必填來源、標題與原文；已核實要有網址與說明；擋掉危險網址', () => {
  assert.ok(validateEvidence(base).valid);
  for (const bad of [{ sourceName: '' }, { excerpt: '' }, { relatedId: '2330' }, { sourceUrl: 'javascript:alert(1)' }, { status: 'verified' }, { revenueShare: 120 }]) assert.equal(validateEvidence({ ...base, ...bad }).valid, false, JSON.stringify(bad));
  assert.ok(validateEvidence({ ...base, status: 'verified', sourceUrl: 'https://a.tw', verificationNote: '第 5 頁' }).valid);
  assert.ok(validateEvidence({ ...base, relatedId: 'AMZN' }).valid);
});
test('儲存、讀取、刪除；4.0 存過的格式讀得到', async () => {
  const r = await saveEvidence(base); assert.equal((await loadEvidence())[0].revenueShare, 12.5);
  await deleteEvidence(r.id); assert.equal((await loadEvidence()).length, 0);
  await chrome.storage.local.set({ companyRelations: [{ ...base, id: 'old', direction: 'incoming' }] });
  assert.equal(evidenceOf(await loadEvidence(), '2317')[0].label, '供應商');
});
