import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { installChrome } from '../scripts/chrome-shim.mjs';
installChrome(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tsg-')), 'store.json'));
const { newer, checkUpdate, lookUpdate } = await import('../lib/update.js');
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
test('剛發布的新版一打開就看得到：上次查是沒有新版也一樣，只有一分鐘內不重查', async () => {
  let n = 0; const f = (v) => async () => { n++; return { ok: true, json: async () => ({ version: v }) }; }, put = (sec, v) => chrome.storage.local.set({ updInfo: { at: Date.now() - sec * 1e3, info: { version: v, notes: [] } } });
  await put(120, '5.3.1'); assert.equal((await checkUpdate({ current: '5.3.0', fetchFn: f('5.3.2') })).version, '5.3.2'); assert.equal(n, 1);
  await put(120, '5.3.3'); assert.equal((await checkUpdate({ current: '5.3.3', fetchFn: f('5.4.0') })).version, '5.4.0'); assert.equal(n, 2); // 5.3.3 真的發生過：查過一次沒有新版，之後 6 小時都看不到 5.4.0
  await put(20, '5.3.3'); assert.equal(await checkUpdate({ current: '5.3.3', fetchFn: f('5.4.0') }), null); assert.equal(n, 2);
  await put(-7200, '5.3.3'); assert.equal((await checkUpdate({ current: '5.3.3', fetchFn: f('5.4.0') })).version, '5.4.0'); // 電腦時間調回來過
});
test('分得出「已經最新」和「連不上」；連不上時不記成查過了', async () => {
  await chrome.storage.local.set({ updInfo: { at: 0, info: { version: '5.4.0', notes: [] } } });
  assert.deepEqual(await lookUpdate({ current: '5.4.0', fetchFn: async () => { throw new Error('斷線'); } }), { info: null, ok: false }); assert.equal((await chrome.storage.local.get('updInfo')).updInfo.at, 0);
  for (const r of [{ ok: false }, { ok: true, json: async () => null }]) assert.equal((await lookUpdate({ current: '5.4.0', force: true, fetchFn: async () => r })).ok, false);
  assert.deepEqual(await lookUpdate({ current: '5.4.0', fetchFn: async () => ({ ok: true, json: async () => ({ version: '5.4.0' }) }) }), { info: null, ok: true });
});
test('version.json：版本號和更新紀錄對得上', () => {
  const out = path.join(os.tmpdir(), 'v.json'); execFileSync('node', [new URL('../scripts/version-info.mjs', import.meta.url).pathname, out]);
  const j = JSON.parse(fs.readFileSync(out, 'utf8')); assert.match(j.date, /^\d{4}-\d{2}-\d{2}$/); assert.ok(j.notes.length >= 1);
});
