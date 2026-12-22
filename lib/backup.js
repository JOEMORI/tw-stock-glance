// 備份與還原。只放「重新下載拿不回來」的東西：自選股與設定、買進理由、預測與指標紀錄、法人籌碼與大戶存檔、週報。
// 股價、營收、財報可以重抓，不放。持股與計畫含股數與成本，預設不放。FinMind token 一律不放。
export const FORMAT = 'tw-stock-glance-backup';
const SYNC = ['watchlist', 'observe', 'intelKw', 'settings', 'planSettings', 'alerts', 'clsOverride', 'relCustom', 'relHidden', 'calCustom', 'fontScale'];
const PRIVATE_SYNC = ['holdings', 'plans'];
const LOCAL = ['thesis', 'companyRelations', 'tdcc', 'uiCollapsed', 'sideCollapsed'];
const PRIVATE_LOCAL = ['planLog'];
const PREFIX = /^(arc|pl|plr|jr|wk|wkPred|wkMkt):/;

export async function makeBackup({ withHoldings = false, version = '', now = new Date() } = {}) {
  const all = await chrome.storage.local.get(null);
  const local = {};
  for (const [k, v] of Object.entries(all)) if (LOCAL.includes(k) || PREFIX.test(k) || (withHoldings && PRIVATE_LOCAL.includes(k))) local[k] = v;
  const sync = await chrome.storage.sync.get([...SYNC, ...(withHoldings ? PRIVATE_SYNC : [])]);
  return { format: FORMAT, v: 1, version, at: now.toISOString(), withHoldings, sync, local };
}
export function summarize(b) {
  const n = (re) => Object.keys(b.local || {}).filter((k) => re.test(k)).length;
  return [
    `自選股 ${(b.sync?.watchlist || []).length} 檔`, `買進理由 ${Object.keys(b.local?.thesis || {}).length} 檔`,
    `法人籌碼 ${n(/^arc:/)} 天`, `預測紀錄 ${n(/^pl:/)} 天`, `週報 ${n(/^wk:/)} 週`,
    b.withHoldings ? `持股 ${(b.sync?.holdings || []).length} 筆` : '不含持股',
  ].join('、');
}
export function checkBackup(b) {
  if (!b || b.format !== FORMAT || typeof b.sync !== 'object' || typeof b.local !== 'object' || !b.sync || !b.local) return '這不是本插件的備份檔';
  if (b.v > 1) return '備份檔來自更新的版本，請先更新插件';
  return '';
}
// 還原：清單取聯集；每天的紀錄只補這台沒有的；買進理由以這台為主、補上缺的；其他設定用備份檔的
export async function applyBackup(b) {
  const err = checkBackup(b);
  if (err) throw new Error(err);
  const sync = {}, curS = await chrome.storage.sync.get([...SYNC, ...PRIVATE_SYNC]);
  const allowed = new Set([...SYNC, ...PRIVATE_SYNC]);
  for (const [k, v] of Object.entries(b.sync)) {
    if (!allowed.has(k) || v == null) continue;
    const cur = curS[k];
    if (['watchlist', 'observe', 'intelKw'].includes(k)) sync[k] = [...new Set([...(cur || []), ...v])];
    else if (PRIVATE_SYNC.includes(k)) { const key = k === 'holdings' ? 'hid' : 'pid'; const have = new Set((cur || []).map((x) => x[key])); sync[k] = [...(cur || []), ...v.filter((x) => !have.has(x[key]))]; }
    else sync[k] = v;
  }
  const curL = new Set(Object.keys(await chrome.storage.local.get(null)));
  const local = {};
  let days = 0;
  for (const [k, v] of Object.entries(b.local)) {
    if (PREFIX.test(k)) { if (!curL.has(k)) { local[k] = v; days++; } }
    else if (k === 'thesis') { const { thesis = {} } = await chrome.storage.local.get('thesis'); local.thesis = { ...v, ...thesis }; }
    else if ((LOCAL.includes(k) || PRIVATE_LOCAL.includes(k)) && !curL.has(k)) local[k] = v;
  }
  for (const [k, v] of Object.entries(sync)) await chrome.storage.sync.set({ [k]: v });
  if (Object.keys(local).length) await chrome.storage.local.set(local);
  return { sync: Object.keys(sync).length, days };
}
// 壓縮成 .json.gz；瀏覽器不支援就存 .json
export async function toBlob(b) {
  const raw = new Blob([JSON.stringify(b)], { type: 'application/json' });
  if (typeof CompressionStream === 'undefined') return { blob: raw, ext: 'json' };
  return { blob: await new Response(raw.stream().pipeThrough(new CompressionStream('gzip'))).blob(), ext: 'json.gz' };
}
export async function fromFile(file) {
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  const text = head[0] === 0x1f && head[1] === 0x8b ? await new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).text() : await file.text();
  try { return JSON.parse(text); } catch (e) { throw new Error('檔案讀不出來，可能不完整'); }
}
