// 按一下更新：解壓縮、核對、寫檔。用記憶體裡的假資料夾代替真的資料夾
import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { unzip, download, checkFolder, install } from '../lib/self-update.js';

function zip(files) { // [[檔名, 內容, 不壓縮?]]
  const loc = [], cen = [];
  let at = 0;
  for (const [name, text, plain] of files) {
    const n = Buffer.from(name), d = Buffer.from(text), z = plain ? d : zlib.deflateRawSync(d), h = Buffer.alloc(30), c = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(plain ? 0 : 8, 8); h.writeUInt32LE(z.length, 18); h.writeUInt32LE(d.length, 22); h.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(plain ? 0 : 8, 10); c.writeUInt32LE(z.length, 20); c.writeUInt32LE(d.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    loc.push(h, n, z); cen.push(c, n); at += 30 + n.length + z.length;
  }
  const e = Buffer.alloc(22), cd = Buffer.concat(cen); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(at, 16);
  const b = Buffer.concat([...loc, cd, e]); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
}
const manifest = (v, name = '台股收盤速覽') => JSON.stringify({ name, version: v });
// 假的 FileSystemDirectoryHandle：log 記下寫檔順序，block 裡的檔名寫不進去
function folder(init = {}, block = []) {
  const files = new Map(Object.entries(init).map(([k, v]) => [k, Buffer.from(v)])), log = [];
  const dir = (pre) => ({
    async getDirectoryHandle(n, o) { if (!o?.create && ![...files.keys()].some((k) => k.startsWith(pre + n + '/'))) throw new Error('NotFound'); return dir(pre + n + '/'); },
    async getFileHandle(n, o) {
      const k = pre + n; if (!files.has(k) && !o?.create) throw new Error('NotFound');
      return { async getFile() { return new Blob([files.get(k)]); }, async createWritable() { let v; return { async write(d) { v = Buffer.from(d); }, async close() { if (block.includes(k)) throw Object.assign(new Error('Blocked'), { name: 'AbortError' }); files.set(k, v); log.push(k); } }; } };
    },
  });
  return { ...dir(''), files, log };
}

test('解壓縮：兩種壓縮方式；壞掉的檔案和奇怪的路徑直接拒絕', async () => {
  const m = await unzip(zip([['a.txt', '內容'.repeat(500)], ['b/c.js', 'x', true], ['d/', '', true]]));
  assert.deepEqual([...m.keys()], ['a.txt', 'b/c.js']); assert.equal(Buffer.from(m.get('a.txt')).toString(), '內容'.repeat(500));
  await assert.rejects(unzip(zip([['a.txt', 'x']]).slice(0, 30)), /不完整/);
  for (const bad of ['../x', '/etc/x', 'a/../../x', 'a//b']) await assert.rejects(unzip(zip([[bad, 'x']])), /路徑/);
});
test('下載後核對雜湊值、名稱、版本，有一個不對就不更新', async () => {
  const z = zip([['manifest.json', manifest('5.1.0')], ['a.js', '1']]), sha256 = createHash('sha256').update(Buffer.from(z)).digest('hex');
  const net = (info, body = z) => async (u) => (u.endsWith('version.json') ? { ok: true, json: async () => info } : { ok: true, arrayBuffer: async () => body });
  assert.equal((await download('5.1.0', { fetchFn: net({ version: '5.1.0', sha256 }) })).version, '5.1.0');
  await assert.rejects(download('5.1.0', { fetchFn: net({ sha256: 'f'.repeat(64) }) }), /不一致/); await assert.rejects(download('5.2.0', { fetchFn: net({ sha256 }) }), /還是 5\.1\.0/);
  assert.equal((await download('5.0.9', { fetchFn: net({ sha256 }) })).version, '5.1.0', '畫面記的是上一版、網站又出了更新的：裝最新的');
  await assert.rejects(download('5.1.0', { fetchFn: async () => { throw new TypeError('Failed to fetch'); } }), /看一下網路/); await assert.rejects(download('5.1.0', { fetchFn: async () => ({ ok: false }) }), /下載失敗/);
  await assert.rejects(download('1.0', { fetchFn: net({}, zip([['manifest.json', manifest('1.0', '別的插件')]])) }), /不是這個插件/);
});
test('選到的資料夾要是正在執行的那一個', async () => {
  assert.equal(await checkFolder(folder({ 'manifest.json': manifest('5.0.0') }), '5.0.0'), '');
  assert.match(await checkFolder(folder({ 'manifest.json': manifest('4.9.0') }), '5.0.0'), /4\.9\.0 版/); assert.match(await checkFolder(folder({}), '5.0.0'), /沒有這個插件/); assert.match(await checkFolder(folder({ 'manifest.json': manifest('5.0.0', '別的') }), '5.0.0'), /沒有這個插件/);
});
test('只寫有變的檔案，manifest.json 最後寫；寫到一半失敗就還原', async () => {
  const files = await unzip(zip([['.github/workflows/x.yml', 'y'], ['manifest.json', manifest('5.1.0')], ['a.js', 'same'], ['lib/b.js', 'new'], ['lib/c.js', 'add']]));
  const f = folder({ 'manifest.json': manifest('5.0.0'), 'a.js': 'same', 'lib/b.js': 'old', '我的筆記.txt': '不要動' }), r = await install(f, files);
  assert.deepEqual(r, { total: 4, changed: 3 }); assert.deepEqual(f.log, ['lib/b.js', 'lib/c.js', 'manifest.json']); assert.equal(f.files.get('我的筆記.txt').toString(), '不要動'); assert.ok(!f.files.has('.github/workflows/x.yml'));
  const g = folder({ 'manifest.json': manifest('5.0.0'), 'lib/b.js': 'old' }, ['lib/c.js']);
  await assert.rejects(install(g, files), /lib\/c\.js 寫不進去.*已經還原.*手動更新/); assert.match(g.files.get('manifest.json').toString(), /5\.0\.0/); assert.equal(g.files.get('lib/b.js').toString(), 'old', '先寫好的檔案要換回舊的');
  const h = folder({ 'manifest.json': manifest('5.0.0'), 'lib/b.js': 'old' }, ['manifest.json']);
  await assert.rejects(install(h, files), /manifest\.json 寫不進去/); assert.equal(h.files.get('lib/b.js').toString(), 'old');
});
test('version.json 附上壓縮檔的雜湊值', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsg-')), z = path.join(dir, 'a.zip'), v = path.join(dir, 'version.json');
  fs.writeFileSync(z, 'abc'); execFileSync('node', [new URL('../scripts/version-info.mjs', import.meta.url).pathname, v, z]);
  assert.equal(JSON.parse(fs.readFileSync(v, 'utf8')).sha256, createHash('sha256').update('abc').digest('hex')); fs.rmSync(dir, { recursive: true });
});
