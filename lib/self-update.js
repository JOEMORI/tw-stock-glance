// 按一下更新：第一次選好插件的資料夾，之後在插件裡按一下就下載新版、覆蓋檔案、重新載入。
// 只從這個專案自己的網站下載，按了才會動；先全部下載、驗證、解開，確定沒問題才開始寫檔，manifest.json 最後寫。
import { SITE, ZIP_URL, newer } from './update.js';
import { fetchWithTimeout } from './net.js';

// ---------- 解壓縮（zip 只用到「不壓縮」和 deflate 兩種） ----------
export async function unzip(buf) {
  const u = new Uint8Array(buf), v = new DataView(u.buffer, u.byteOffset, u.byteLength), out = new Map();
  let e = u.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('下載的檔案不完整');
  const n = v.getUint16(e + 10, true);
  let p = v.getUint32(e + 16, true);
  for (let i = 0; i < n; i++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error('壓縮檔格式不對');
    const way = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), full = v.getUint32(p + 24, true), nl = v.getUint16(p + 28, true), at = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u.subarray(p + 46, p + 46 + nl));
    p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    if (name.endsWith('/')) continue;
    if (name.startsWith('/') || name.split('/').some((x) => x === '..' || x === '')) throw new Error('壓縮檔裡有不該出現的路徑');
    const s = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), raw = u.subarray(s, s + size);
    let data = raw;
    if (way === 8) data = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    else if (way !== 0) throw new Error('不支援的壓縮方式');
    if (data.length !== full) throw new Error(`${name} 解開後大小不對`);
    out.set(name, data);
  }
  return out;
}
const hex = async (buf) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((b) => b.toString(16).padStart(2, '0')).join('');
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const text = (d) => new TextDecoder().decode(d);
const stop = (t) => Object.assign(new Error(t), { cancel: true }); // 使用者自己取消，不算失敗
const APP = '台股收盤速覽';

// 下載新版並檢查：和 version.json 的雜湊值一致、真的是這個插件、版本至少是要更新的那一版。
// 比畫面上寫的還新也可以：畫面的版本號最多是幾小時前查的，中間可能又發布了一版
export async function download(want, { fetchFn = (u, o) => fetchWithTimeout(u, o, 180e3) } = {}) {
  let info, buf;
  try {
    const v = await fetchFn(SITE + 'version.json', { cache: 'no-store' }), r = await fetchFn(ZIP_URL, { cache: 'no-store' });
    if (!v.ok || !r.ok) throw new Error('HTTP');
    info = await v.json();
    buf = await r.arrayBuffer();
  } catch (e) { throw new Error('下載失敗，看一下網路，等一下再試'); }
  if (info.sha256 && (await hex(buf)) !== info.sha256) throw new Error('下載的檔案和網站公布的不一致，可能剛好在更新，等幾分鐘再試');
  const files = await unzip(buf), m = JSON.parse(text(files.get('manifest.json') || new Uint8Array()) || '{}');
  if (m.name !== APP) throw new Error('下載的不是這個插件');
  if (!m.version || (want && newer(want, m.version))) throw new Error(`網站上的檔案還是 ${m.version || '不明版本'}，新版正在上架，等幾分鐘再試`);
  return { version: m.version, files };
}

// ---------- 資料夾 ----------
const DB = 'tsg-update';
const db = () => new Promise((ok, no) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore('h'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const store = async (mode, f) => { const d = await db(); return new Promise((ok, no) => { const t = d.transaction('h', mode), q = f(t.objectStore('h')); t.oncomplete = () => { d.close(); ok(q.result); }; t.onerror = () => { d.close(); no(t.error); }; }); };
export const savedFolder = () => store('readonly', (s) => s.get('dir')).catch(() => null);
export const forgetFolder = () => store('readwrite', (s) => s.delete('dir')).catch(() => {});
export const canUpdate = () => typeof showDirectoryPicker === 'function';
async function readAt(dir, name) { try { return new Uint8Array(await (await (await dir.getFileHandle(name)).getFile()).arrayBuffer()); } catch (e) { return null; } }
// 選到的資料夾要真的是正在執行的這個插件：名稱相同，而且版本和現在用的一樣（免得選到下載資料夾裡的舊備份）
export async function checkFolder(dir, running) {
  let m = null;
  try { m = JSON.parse(text(await readAt(dir, 'manifest.json'))); } catch (e) { m = null; }
  if (m?.name !== APP) return '這個資料夾裡沒有這個插件。請選當初在 chrome://extensions 載入的那一個，裡面看得到 manifest.json。';
  if (running && m.version !== running) return `這個資料夾是 ${m.version} 版，正在用的是 ${running} 版，看起來不是同一個資料夾。`;
  return '';
}
export async function chooseFolder(running) {
  let dir;
  try { dir = await showDirectoryPicker({ id: 'tsg', mode: 'readwrite' }); } catch (e) { if (e?.name === 'AbortError') throw stop('沒有選資料夾，什麼都沒改。'); throw e; }
  const bad = await checkFolder(dir, running);
  if (bad) throw new Error(bad);
  await store('readwrite', (s) => s.put(dir, 'dir'));
  return dir;
}
// 回傳原本的內容（原本沒有這個檔就是 null）；內容一樣、沒有寫就回傳 undefined
async function writeAt(root, name, data) {
  const parts = name.split('/'), file = parts.pop();
  let d = root;
  for (const p of parts) d = await d.getDirectoryHandle(p, { create: true });
  const old = await readAt(d, file);
  if (old && same(old, data)) return undefined;
  try {
    const w = await (await d.getFileHandle(file, { create: true })).createWritable();
    await w.write(data);
    await w.close();
  } catch (e) { console.warn(name, e); throw new Error(`${name} 寫不進去。`); }
  return old;
}
// 寫檔：內容一樣的跳過，寫完逐檔讀回來比對，manifest.json 最後寫。
// 中途失敗就把改過的檔案寫回舊內容：新舊檔案混在一起時頁面可能打不開，連再按一次的機會都沒有
export async function install(dir, files, onProgress = () => {}) {
  const names = [...files.keys()].filter((n) => n !== 'manifest.json' && !n.startsWith('.github/')).concat('manifest.json'), undo = [];
  let done = 0;
  try {
    for (const n of names) {
      const old = await writeAt(dir, n, files.get(n));
      if (old !== undefined) undo.push([n, old]);
      onProgress(++done, names.length);
    }
    for (const n of names) {
      const parts = n.split('/'), f = parts.pop();
      let d = dir;
      for (const p of parts) d = await d.getDirectoryHandle(p);
      const now = await readAt(d, f);
      if (!now || !same(now, files.get(n))) throw new Error(`${n} 沒有寫成功。`);
    }
  } catch (e) {
    let ok = true;
    for (const [n, old] of undo.reverse()) if (old) { try { await writeAt(dir, n, old); } catch (x) { ok = false; } }
    throw new Error(`${e.message}${ok ? '已經還原成原本的版本，可以再按一次，或改用下面的手動更新。' : '有些檔案沒辦法還原，請用下面的手動更新蓋過去。'}`);
  }
  return { total: names.length, changed: undo.length };
}
// 整個流程。要在使用者按下按鈕時呼叫，瀏覽器才會讓我們問資料夾的權限
export async function updateNow({ want, running, onStep = () => {} }) {
  let dir = await savedFolder();
  if (dir) {
    if ((await dir.queryPermission({ mode: 'readwrite' })) !== 'granted' && (await dir.requestPermission({ mode: 'readwrite' })) !== 'granted') throw stop('沒有取得修改檔案的權限，什麼都沒改。');
    if (await checkFolder(dir, null)) dir = null; // 資料夾搬走或改名了
  }
  if (!dir) dir = await chooseFolder(running);
  onStep('下載新版中');
  const { version, files } = await download(want);
  onStep('寫入檔案中');
  const r = await install(dir, files, (i, n) => { if (i % 20 === 0 || i === n) onStep(`寫入檔案中 ${i}／${n}`); });
  return { version, ...r };
}
