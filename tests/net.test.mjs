import assert from 'node:assert/strict';
import { fetchWithTimeout } from '../lib/net.js';

const realFetch = globalThis.fetch;
let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (error) { console.error('  FAIL ' + name + '\n       ' + (error.stack || error.message)); process.exitCode = 1; }
}

console.log('共用網路逾時');
try {
  await test('保留原始 fetch options 並傳入 AbortSignal', async () => {
    let seen;
    globalThis.fetch = async (_url, options) => { seen = options; return { ok: true, status: 200 }; };
    const result = await fetchWithTimeout('https://example.test', { cache: 'no-store' }, 100);
    assert.equal(result.status, 200);
    assert.equal(seen.cache, 'no-store');
    assert.ok(seen.signal);
  });

  await test('請求逾時會明確拒絕，不會無限等待', async () => {
    globalThis.fetch = (_url, { signal }) => new Promise((_resolve, reject) => {
      if (signal.aborted) return reject(signal.reason);
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
    // Node 的 AbortSignal.timeout 使用 unref timer，測試期間留一個 handle。
    const keepAlive = setTimeout(() => {}, 100);
    try {
      await assert.rejects(fetchWithTimeout('https://example.test/slow', {}, 20), (error) => {
        assert.equal(error.name, 'TimeoutError');
        assert.match(error.message, /逾時/);
        return true;
      });
    } finally { clearTimeout(keepAlive); }
  });

  await test('保留呼叫端主動取消的語意', async () => {
    const controller = new AbortController();
    globalThis.fetch = (_url, { signal }) => new Promise((_resolve, reject) => {
      if (signal.aborted) return reject(signal.reason);
      signal.addEventListener('abort', () => reject(signal.reason || new Error('caller abort')), { once: true });
    });
    const request = fetchWithTimeout('https://example.test/cancel', { signal: controller.signal }, 1000);
    controller.abort(new Error('caller abort'));
    await assert.rejects(request, /caller abort/);
  });
} finally {
  globalThis.fetch = realFetch;
}

console.log(`${passed} 通過，${process.exitCode ? 1 : 0} 失敗`);
