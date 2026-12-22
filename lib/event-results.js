// 大事的結果，以及影響你哪幾檔。
// 結果來自官方網頁：台灣央行新聞稿、Fed 聲明、美國勞工統計局。每晚由 scripts/build-data.mjs 整理成 data/events.json；
// 日銀聲明只有 PDF、電價沒有固定格式，畫面改列新聞標題。解析與對照是純函式，可在 Node 測試。
import { fetchWithTimeout } from './net.js';

const strip = (h) => h.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const pct = (x) => `${+x.toFixed(3)}%`;
const half = (d) => (Math.abs(d - 0.125) < 1e-6 ? '半碼' : Math.abs(d - 0.25) < 1e-6 ? ' 1 碼' : ` ${+(d / 0.25).toFixed(1)} 碼`);
const rate = (from, to) => { const d = to - from; return Math.abs(d) < 1e-6 ? { dir: 0, w: '利率不變' } : { dir: Math.sign(d), w: `${d > 0 ? '升息' : '降息'}${half(Math.abs(d))}` }; };

// 台灣央行理監事會決議新聞稿
export function parseCbc(html) {
  const t = strip(html).replace(/，/g, ',').replace(/、/g, ',');
  let m = t.match(/重貼現率[^。]{0,60}?分別由年?息?\s*([\d.]+)%[^。]{0,60}?調整為\s*([\d.]+)%/);
  if (m) { const r = rate(+m[1], +m[2]); return { dir: r.dir, text: `${r.w}，重貼現率 ${pct(+m[1])} → ${pct(+m[2])}` }; }
  m = t.match(/重貼現率[^。]{0,60}?分別維持年?息?\s*([\d.]+)%/);
  return m ? { dir: 0, text: `利率不變，重貼現率 ${pct(+m[1])}` } : null;
}
// Fed 聲明：target range ... to 4 to 4-1/4 percent
const frac = (s) => { const m = s.match(/^(\d+)(?:-(\d+)\/(\d+))?$/); return m ? +m[1] + (m[2] ? m[2] / m[3] : 0) : NaN; };
export function parseFed(html) {
  const m = strip(html).match(/decided to (raise|lower|maintain|keep) the target range for the federal funds rate (?:by ([\d/-]+) percentage points? )?(?:to|at) ([\d/-]+) to ([\d/-]+) percent/i);
  if (!m) return null;
  const lo = frac(m[3]), hi = frac(m[4]);
  if (!(lo < hi)) return null;
  const by = m[2] ? (m[2].includes('/') && !m[2].includes('-') ? m[2].split('/')[0] / m[2].split('/')[1] : frac(m[2])) : 0;
  const dir = /raise/i.test(m[1]) ? 1 : /lower/i.test(m[1]) ? -1 : 0;
  return { dir, text: `${dir ? `${dir > 0 ? '升息' : '降息'}${by ? half(by) : ''}，利率區間` : '利率不變，維持'} ${pct(lo)} 至 ${pct(hi)}` };
}
// BLS 月資料：[{ y, m, v }]（新到舊或舊到新都可以）
const at = (rows, y, m) => rows.find((r) => r.y === y && r.m === m)?.v;
export function parseCpi(all, core) {
  const l = all.slice().sort((a, b) => b.y - a.y || b.m - a.m)[0];
  if (!l) return null;
  const yoy = (rows, y, m) => { const a = at(rows, y, m), b = at(rows, y - 1, m); return a && b ? (a / b - 1) * 100 : null; };
  const p = l.m === 1 ? [l.y - 1, 12] : [l.y, l.m - 1];
  const now = yoy(all, l.y, l.m), was = yoy(all, ...p), c = yoy(core || [], l.y, l.m);
  if (now == null) return null;
  return { month: `${l.y}-${String(l.m).padStart(2, '0')}`, dir: was == null ? 0 : Math.sign(+(now - was).toFixed(1)), text: `${l.m} 月年增 ${now.toFixed(1)}%${was == null ? '' : `（前月 ${was.toFixed(1)}%）`}${c == null ? '' : `，核心 ${c.toFixed(1)}%`}` };
}
export function parseNfp(pay, un) {
  const s = pay.slice().sort((a, b) => b.y - a.y || b.m - a.m);
  if (s.length < 2) return null;
  const add = (s[0].v - s[1].v) / 10, u = at(un || [], s[0].y, s[0].m); // 單位千人 → 萬人
  return { month: `${s[0].y}-${String(s[0].m).padStart(2, '0')}`, dir: Math.sign(add), text: `${s[0].m} 月就業${add >= 0 ? '增加' : '減少'} ${Math.abs(add).toFixed(1)} 萬人${u == null ? '' : `，失業率 ${u.toFixed(1)}%`}` };
}

// ---------- 影響哪些產業 ----------
// 只寫一般的因果方向，不是預測；實際漲跌還要看市場先前有沒有反應
const FIN = ['金控', '銀行'], BUILD = ['營建房地產'], INS = ['保險', '金控'];
export const IMPACT = {
  cbc: [{ cats: FIN, up: '放款利差通常變大', down: '放款利差通常變小' }, { cats: BUILD, up: '房貸與融資成本增加；也要看房市管制有沒有調整', down: '房貸與融資成本下降；也要看房市管制有沒有調整' }],
  fed: [{ cats: INS, up: '手上的海外債券價格會下跌', down: '手上的海外債券價格會上漲' }, { cats: ['IC設計', '軟體與資訊服務', '生技醫療'], up: '高本益比的股票評價較有壓力', down: '高本益比的股票評價較有支撐' }],
  boj: [{ cats: ['機械自動化', '五金工具', '汽車與零件'], up: '日圓偏強時，和日本同業比價較有利', down: '日圓偏弱時，日本同業報價更有競爭力' }],
  power: [{ cats: ['鋼鐵', '水泥', '塑化', '化學', '造紙', '紡織', '晶圓代工', '記憶體'], up: '用電多，成本增加', down: '用電多，成本下降', flat: '用電多，成本暫時不變' }],
};
// ids：自選股與持股；fineOf：id → 細分類。回傳 [{ why, ids }]，沒有就是空的
export function impactOf(key, ids, fineOf, dir = null) {
  return (IMPACT[key] || []).map((g) => ({
    why: dir > 0 ? g.up : dir < 0 ? g.down : dir === 0 ? g.flat || '' : '',
    ids: ids.filter((id) => g.cats.includes(fineOf(id))),
  })).filter((g) => g.ids.length);
}

export const NEWS_Q = { cbc: '央行 理監事會 利率', fed: 'Fed 利率決議', boj: '日本央行 利率 決議', cpi: '美國 CPI 年增', nfp: '美國 非農就業 新增', power: '電價費率審議會 決議' };

// ---------- 讀取 ----------
export const EVENTS_URL = 'https://joemori.github.io/tw-stock-glance/data/events.json';
const merge = (a, b) => { const m = new Map(); for (const r of [...(a?.rows || []), ...(b?.rows || [])]) m.set(r.date + r.key, r); return [...m.values()].sort((x, y) => (x.date < y.date ? 1 : -1)); };
export async function loadEventResults({ fetchFn = (u, o) => fetchWithTimeout(u, o, 12_000) } = {}) {
  const KEY = 'evResults';
  const { [KEY]: c } = await chrome.storage.local.get(KEY);
  if (c && Date.now() - c.at < 6 * 3600e3) return c.rows;
  const built = await fetch(chrome.runtime.getURL('data/events.json')).then((r) => r.json()).catch(() => null);
  let live = null;
  try { const r = await fetchFn(EVENTS_URL, { cache: 'no-store' }); if (r.ok) live = await r.json(); } catch (e) { /* 用內建的 */ }
  const rows = merge({ rows: merge(built, { rows: c?.rows || [] }) }, live);
  await chrome.storage.local.set({ [KEY]: { at: live ? Date.now() : Date.now() - 5 * 3600e3, rows } });
  return rows;
}
