import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { installChrome } from '../scripts/chrome-shim.mjs';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsg-'));
installChrome(path.join(dir, 'sync.json')); const sync = chrome.storage.sync;
installChrome(path.join(dir, 'local.json')); chrome.storage.sync = sync; // 和真的 Chrome 一樣，兩邊分開存
const { makeBackup, applyBackup, checkBackup, summarize, toBlob, fromFile } = await import('../lib/backup.js');
const S = chrome.storage;
test('備份：預設不含持股、計畫、token 與可以重抓的行情', async () => {
  await S.sync.set({ watchlist: ['2330', '2317'] });
  await S.local.set({ holdings: [{ hid: 'a', id: '2330', shares: 1, cost: 2 }], plans: [{ pid: 'p' }], token: 'SECRET', 'arc:2026-12-15': { i: {} }, 'pl:2026-12-15': { 1: 2 }, 'mkt:p:2026-12-15': {}, 'stock:2330': {}, planLog: [1] });
  const b = await makeBackup();
  const txt = JSON.stringify(b);
  assert.ok(!/SECRET|holdings|"plans"|planLog|mkt:p|stock:/.test(txt.replace('withHoldings', '')));
  assert.deepEqual(Object.keys(b.local).sort(), ['arc:2026-12-15', 'pl:2026-12-15']);
  assert.match(summarize(b), /自選股 2 檔.*不含持股/);
  const h = await makeBackup({ withHoldings: true }); assert.equal(h.sync.holdings.length, 1); assert.equal(h.sync.plans.length, 1); assert.match(summarize(h), /持股 1 筆/);
});
test('壓縮檔與純文字都讀得回來；別的檔案會擋下來', async () => {
  const b = await makeBackup(); const { blob, ext } = await toBlob(b);
  assert.equal(ext, 'json.gz'); assert.deepEqual(await fromFile(blob), JSON.parse(JSON.stringify(b)));
  assert.equal((await fromFile(new Blob([JSON.stringify(b)]))).format, b.format);
  await assert.rejects(fromFile(new Blob(['abc'])));
  assert.match(checkBackup({ format: 'x' }), /不是/); assert.match(checkBackup({ ...b, v: 2 }), /更新/);
});
test('還原：自選股合併、每日紀錄只補缺的、不認識的鍵不寫入', async () => {
  const b = await makeBackup({ withHoldings: true });
  await S.sync.set({ watchlist: ['2454'] }); await S.local.set({ holdings: [{ hid: 'a', id: '2330', shares: 9, cost: 2 }, { hid: 'z', id: '1101' }], plans: [] });
  await S.local.remove('arc:2026-12-15'); await S.local.set({ 'pl:2026-12-15': { mine: 1 } });
  b.sync.evil = 1; b.local.token = 'x';
  await applyBackup(b);
  const s = await S.sync.get(null), l = await S.local.get(null);
  assert.deepEqual(s.watchlist, ['2454', '2330', '2317']); assert.equal(l.holdings.find((h) => h.hid === 'a').shares, 9); assert.equal(l.holdings.length, 2); assert.equal(l.plans.length, 1); assert.equal(s.holdings, undefined); assert.equal(s.evil, undefined);
  assert.deepEqual(l['pl:2026-12-15'], { mine: 1 }); assert.ok(l['arc:2026-12-15']); assert.equal(l.token, 'SECRET');
});
test('還原：兩邊都有紀錄時合在一起，同一筆以這台為主', async () => {
  const b = { ...(await makeBackup({ withHoldings: true })) }; b.local = { ...b.local, decisions: [{ key: 1, text: '舊' }, { key: 2, text: '只在備份' }] };
  await S.local.set({ decisions: [{ key: 1, text: '這台' }] }); await applyBackup(b);
  assert.deepEqual((await S.local.get('decisions')).decisions, [{ key: 1, text: '這台' }, { key: 2, text: '只在備份' }]);
  await applyBackup(b); assert.equal((await S.local.get('decisions')).decisions.length, 2);
});
