// 備份與還原。只放「重新下載拿不回來」的東西：自選股與設定、預測與指標紀錄、法人籌碼與大戶存檔、週報。
// 股價、營收、財報可以重抓，不放。持股與計畫含股數與成本，預設不放。FinMind token 一律不放。
import { getPlans, setPlans, getHoldings, setHoldings } from './tracking.js';
export const FORMAT = 'tw-stock-glance-backup';
const SYNC = ['watchlist', 'observe', 'intelKw', 'settings', 'planSettings', 'alerts', 'clsOverride', 'relCustom', 'relHidden', 'calCustom', 'fontScale'];
// 4.8.0 起存在這台電腦，備份檔裡的位置不變（b.sync），新舊版的備份檔可以互相還原
const PRIVATE = { holdings: ['hid', getHoldings, setHoldings], plans: ['pid', getPlans, setPlans] };
const LOCAL = ['companyRelations', 'evLog', 'tdcc', 'uiCollapsed', 'sideCollapsed', 'labx', 'labSpec', 'labTried', 'easyFirst', 'easyRate']; // labx：選股台上線後每個月的快照，過期就重算不出來
const PRIVATE_LOCAL = ['planLog', 'decisions', 'receipts', 'theses', 'scans', 'fundHistory', 'navBook', 'signalsRead', 'manualRefs', 'filings'];
const LISTS = ['decisions', 'receipts', 'theses', 'scans', 'signalsRead'];
const PREFIX = /^(arc|pl|plr|jr|wk|wkPred|wkMkt):/;

export async function makeBackup({ withHoldings = false, version = '', now = new Date() } = {}) {
  const all = await chrome.storage.local.get(null);
  const local = {};
  for (const [k, v] of Object.entries(all)) if (LOCAL.includes(k) || PREFIX.test(k) || (withHoldings && PRIVATE_LOCAL.includes(k))) local[k] = v;
  const sync = await chrome.storage.sync.get(SYNC);
  if (withHoldings) for (const [k, [, get]] of Object.entries(PRIVATE)) sync[k] = await get();
  return { format: FORMAT, v: 1, version, at: now.toISOString(), withHoldings, sync, local };
}
export function summarize(b) {
  const n = (re) => Object.keys(b.local || {}).filter((k) => re.test(k)).length;
  return [
    `自選股 ${(b.sync?.watchlist || []).length} 檔`,
    `法人籌碼 ${n(/^arc:/)} 天`, `預測紀錄 ${n(/^pl:/)} 天`, `週報 ${n(/^wk:/)} 週`,
    b.withHoldings ? `持股 ${(b.sync?.holdings || []).length} 筆` : '不含持股',
  ].join('、');
}
export function checkBackup(b) {
  if (!b || b.format !== FORMAT || typeof b.sync !== 'object' || typeof b.local !== 'object' || !b.sync || !b.local) return '這不是本插件的備份檔';
  if (b.v > 1) return '備份檔來自更新的版本，請先更新插件';
  return '';
}
// 還原：清單取聯集；每天的紀錄只補這台沒有的；其他設定用備份檔的
export async function applyBackup(b) {
  const err = checkBackup(b);
  if (err) throw new Error(err);
  const sync = {}, curS = await chrome.storage.sync.get(SYNC);
  const allowed = new Set([...SYNC, ...Object.keys(PRIVATE)]);
  let priv = 0;
  for (const [k, v] of Object.entries(b.sync)) {
    if (!allowed.has(k) || v == null) continue;
    const cur = curS[k];
    if (['watchlist', 'observe', 'intelKw'].includes(k)) sync[k] = [...new Set([...(cur || []), ...v])];
    else if (PRIVATE[k]) { // 以這台為主，只補沒有的
      if (!Array.isArray(v)) continue;
      const [key, get, set] = PRIVATE[k], mine = await get(), have = new Set(mine.map((x) => x[key])), add = v.filter((x) => x && !have.has(x[key]));
      if (add.length) await set([...mine, ...add]);
      priv++;
    }
    else sync[k] = v;
  }
  const here = await chrome.storage.local.get(null), curL = new Set(Object.keys(here));
  const local = {};
  let days = 0;
  for (const [k, v] of Object.entries(b.local)) {
    if (PREFIX.test(k)) { if (!curL.has(k)) { local[k] = v; days++; } }
    else if (LISTS.includes(k) && Array.isArray(v) && Array.isArray(here[k])) { // 兩邊都有紀錄：合在一起，同一筆以這台為主
      const key = (x) => x?.key ?? JSON.stringify(x), have = new Set(here[k].map(key)), add = v.filter((x) => x && !have.has(key(x)));
      if (add.length) local[k] = [...here[k], ...add];
    }
    else if ((LOCAL.includes(k) || PRIVATE_LOCAL.includes(k)) && !curL.has(k)) local[k] = v;
  }
  for (const [k, v] of Object.entries(sync)) await chrome.storage.sync.set({ [k]: v });
  if (Object.keys(local).length) await chrome.storage.local.set(local);
  return { sync: Object.keys(sync).length + priv, days };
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
