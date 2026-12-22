import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { installChrome } from '../scripts/chrome-shim.mjs';
installChrome(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tsg-')), 'store.json'));
const { newer, checkUpdate } = await import('../lib/update.js');
test('版本比較：逐段比數字', () => {
  assert.ok(newer('4.10.0', '4.9.9')); assert.ok(newer('4.5.1', '4.5')); assert.ok(!newer('4.5.0', '4.5.0')); assert.ok(!newer('4.4.9', '4.5.0')); assert.ok(!newer(null, '1.0'));
});
test('有新版才回傳；格式不對或斷線都不亂報', async () => {
  const f = (j) => async () => ({ ok: true, json: async () => j });
  assert.equal((await checkUpdate({ current: '4.4.0', force: true, fetchFn: f({ version: '4.5.0', notes: ['a'] }) })).version, '4.5.0');
  assert.equal((await checkUpdate({ current: '4.4.0', force: true, fetchFn: async () => { throw new Error('斷線'); } })).version, '4.5.0');
  assert.equal(await checkUpdate({ current: '4.5.0' }), null);
  assert.equal(await checkUpdate({ current: '4.4.0', force: true, fetchFn: f({ version: '<b>' }) }).then((x) => x?.version), '4.5.0');
});
test('version.json：版本號和更新紀錄對得上', () => {
  const out = path.join(os.tmpdir(), 'v.json'); execFileSync('node', [new URL('../scripts/version-info.mjs', import.meta.url).pathname, out]);
  const j = JSON.parse(fs.readFileSync(out, 'utf8')); assert.match(j.date, /^\d{4}-\d{2}-\d{2}$/); assert.ok(j.notes.length >= 1);
});
