// 國際行事曆：央行會議、美國重要數據、美股休市、美股大型科技股財報。
// 前三項是各機構事先公布的年度時間表，內建在這裡，每年更新一次（下方註明來源與查證日期）。
// 財報日每晚由 GitHub Actions 從 Nasdaq（資料商 Zacks）抓，發布在 data/earnings-us.json。
//
// 時間換算：美國數據 08:30（美東）＝ 台灣 21:30（冬令）或 20:30（夏令），台股隔天反應；
// Fed 決議在第二天 14:00（美東）＝ 台灣隔天凌晨 3:00 或 2:00；日銀決議約在第二天中午（台灣上午 11 點前後，台股盤中）。

// Fed 利率會議：federalreserve.gov 2026-11-12 修訂版（2027-10 那次只討論長期策略，不做利率決議）
const FOMC = [
  ['2026-12-08', '2026-12-09'],
  ['2027-01-26', '2027-01-27'], ['2027-03-16', '2027-03-17'], ['2027-04-27', '2027-04-28'], ['2027-06-08', '2027-06-09'],
  ['2027-07-27', '2027-07-28'], ['2027-09-14', '2027-09-15'], ['2027-11-16', '2027-11-17'], ['2028-01-25', '2028-01-26'],
];
const FOMC_NO_DECISION = [['2027-10-26', '2027-10-27']];
// 美國 CPI：bls.gov 公布時程（查證 2026-12-15）
const CPI = ['2027-01-13', '2027-02-11', '2027-03-10', '2027-04-13', '2027-05-12', '2027-06-10', '2027-07-14', '2027-08-11', '2027-09-14', '2027-10-14', '2027-11-10', '2027-12-10'];
// 美國非農就業（Employment Situation）：bls.gov 與 OMB 2027 主要經濟指標時程
const NFP = ['2027-01-08', '2027-02-05', '2027-03-05', '2027-04-02', '2027-05-07', '2027-06-04', '2027-07-02', '2027-08-06', '2027-09-03', '2027-10-08', '2027-11-05', '2027-12-03'];
// 日本央行：boj.or.jp 2027 年會議日程（2026-07-31 公布）
const BOJ = [
  ['2026-12-17', '2026-12-18'], ['2027-01-21', '2027-01-22'], ['2027-03-17', '2027-03-18'], ['2027-04-27', '2027-04-28'],
  ['2027-06-10', '2027-06-11'], ['2027-07-21', '2027-07-22'], ['2027-09-21', '2027-09-22'], ['2027-10-28', '2027-10-29'], ['2027-12-16', '2027-12-17'],
];
// 台灣央行理監事會：cbc.gov.tw「116年中央銀行理監事聯席會議預定日期」（2026-12-17 公布，查證 2026-12-19）
const CBC = ['2026-12-17', '2027-03-18', '2027-06-17', '2027-09-23', '2027-12-16'];
// 經濟部電價費率審議會：每年 3 月、9 月召開（3 月決定 4 月起、9 月決定 10 月起的電價），確切日期約前一週由能源署公告，
// 所以只內建「大約在這段期間」。近年實際日期：2026-03-27、2026-09-18（另加開 2026-12-16）。日期公告後可改成單日。
const POWER = [['2026-12-16', '2026-12-16'], ['2027-03-16', '2027-03-31'], ['2027-09-13', '2027-09-30']];
// 美股休市與提早收盤：nyse.com Holidays & Trading Hours
const US_CLOSED = [
  ['2026-12-25', '聖誕節'], ['2027-01-01', '元旦'], ['2027-01-18', '馬丁路德金恩紀念日'], ['2027-02-15', '總統日'],
  ['2027-03-26', '耶穌受難日'], ['2027-05-31', '陣亡將士紀念日'], ['2027-06-18', '六月節'], ['2027-07-05', '獨立紀念日'],
  ['2027-09-06', '勞動節'], ['2027-11-25', '感恩節'], ['2027-12-24', '聖誕節'],
];
const US_HALF = [['2026-12-24', '聖誕夜'], ['2027-11-26', '感恩節隔天']];

// 內建表涵蓋到哪一天；超過就提醒要更新
export const MACRO_UNTIL = '2027-12-31';

// from、to：ISO 日期（含）。回傳 [{ date, t, note, kind, scope, key }]（key 對應 event-results.js 的結果與影響產業），kind：fed、data、cb、holiday、policy；scope 'tw' 是國內
export function macroEvents(from, to) {
  const out = [];
  const add = (date, t, note, kind, scope = 'intl', key = null) => { if (date >= from && date <= to) out.push({ date, t, note, kind, scope, key }); };
  for (const [a, b] of FOMC) add(b, 'Fed 利率決議', `會議 ${md(a)}–${md(b)}，決議在台灣時間 ${md(next(b))} 凌晨公布，台股當天反應`, 'fed', 'intl', 'fed');
  for (const [a, b] of FOMC_NO_DECISION) add(b, 'Fed 會議（不做利率決議）', `會議 ${md(a)}–${md(b)}，這次只討論長期策略`, 'fed');
  for (const d of CPI) add(d, '美國 CPI（消費者物價）', '台灣時間晚上公布，台股隔天反應', 'data', 'intl', 'cpi');
  for (const d of NFP) add(d, '美國非農就業', '台灣時間晚上公布，台股下週一反應', 'data', 'intl', 'nfp');
  for (const [a, b] of BOJ) add(b, '日本央行利率決議', `會議 ${md(a)}–${md(b)}，決議約在台灣上午公布，台股盤中可能反應`, 'cb', 'intl', 'boj');
  for (const d of CBC) add(d, '台灣央行理監事會', '下午開會，會後記者會。升降息影響金融（銀行利差）、營建與高股息股；房市信用管制影響營建、資產股', 'cb', 'tw', 'cbc');
  // 期間型事件：和查詢範圍有重疊就放在重疊的第一天
  for (const [a, b] of POWER) if (a <= to && b >= from) add(a > from ? a : from, a === b ? '電價費率審議會' : '電價費率審議會（日期待公告）', `${a === b ? '' : `約在 ${md(a)}–${md(b)} 之間開會，`}決定下一期電價。影響用電大的產業：鋼鐵、水泥、化工、造紙、半導體。立法院附帶決議要求住宅與小商家低用電級距凍漲到 2028 年 1 月，工業電價仍可能調整`, 'policy', 'tw', 'power');
  for (const [d, n] of US_CLOSED) add(d, `美股休市（${n}）`, '前後幾天台股常量縮', 'holiday');
  for (const [d, n] of US_HALF) add(d, `美股提早收盤（${n}）`, '', 'holiday');
  return out.sort((a, b) => (a.date < b.date ? -1 : 1));
}
const next = (iso) => new Date(Date.parse(iso + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
const md = (iso) => `${+iso.slice(5, 7)}/${+iso.slice(8, 10)}`;

// ---- 美股財報日 ----
// 台股供應鏈相關的美股大型科技股；relations.js 裡的美股另外併入
export const US_BIG = {
  NVDA: '輝達', AAPL: '蘋果', MSFT: '微軟', GOOGL: 'Google', AMZN: 'Amazon', META: 'Meta', TSLA: '特斯拉',
  AMD: 'AMD', AVGO: '博通', MU: '美光', QCOM: '高通', INTC: '英特爾', MRVL: 'Marvell', ARM: 'Arm',
  ORCL: '甲骨文', DELL: '戴爾', HPE: 'HPE', SMCI: '美超微', CSCO: '思科', ANET: 'Arista',
  AMAT: '應材', LRCX: '科林研發', KLAC: '科磊', ASML: 'ASML', TXN: '德儀', ADI: 'ADI', CRM: 'Salesforce', NFLX: 'Netflix',
};

// Nasdaq analyst/<sym>/earnings-date 的 reportText → { date, time }；沒有日期回 null
export function parseNasdaqEarnings(json) {
  const t = json?.data?.reportText || '';
  const m = t.match(/report earnings on\s+(\d{1,2})\/(\d{1,2})\/(\d{4})/i);
  if (!m) return null;
  const date = `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  const time = /after market close/i.test(t) ? 'amc' : /before market open/i.test(t) ? 'bmo' : '';
  const q = t.match(/fiscal Quarter ending\s+([A-Za-z]{3})\s+(\d{4})/);
  return { date, time, quarter: q ? `${q[2]}-${q[1]}` : '' };
}

import { fetchWithTimeout } from './net.js';

export const EARNINGS_URL = 'https://joemori.github.io/tw-stock-glance/data/earnings-us.json';
const TIME_NOTE = { amc: '美股盤後公布，台股隔天反應', bmo: '美股盤前公布（台灣晚上），台股隔天反應', '': '公布時間未定，台股隔天反應' };

// 讀每晚更新的財報日（快取 6 小時）。回傳 { updated, rows:[{ id, name, date, time, quarter }] } 或 null
export async function loadUsEarnings({ fetchFn = (u, o) => fetchWithTimeout(u, o, 12_000) } = {}) {
  const KEY = 'usEarnings';
  let c = null;
  try {
    c = (await chrome.storage.local.get(KEY))[KEY];
    if (c?.data && Date.now() - c.at < 6 * 3600e3) return c.data;
    const r = await fetchFn(EARNINGS_URL, { cache: 'no-store' });
    const data = r.ok ? await r.json() : null;
    if (!Array.isArray(data?.rows)) return c?.data || null; // 內容不對就用上次的，也不要存
    await chrome.storage.local.set({ [KEY]: { at: Date.now(), data } });
    return data;
  } catch (e) { return c?.data || null; }
}

// 財報 rows → 行事曆事件
export function earningsEvents(data, from, to, ids = null) {
  return (data?.rows || [])
    .filter((x) => x.date >= from && x.date <= to && (!ids || ids.has(x.id)))
    .map((x) => ({ date: x.date, id: x.id, name: x.name, t: '財報（預估日期）', note: `${TIME_NOTE[x.time] || TIME_NOTE['']}。日期來自 Nasdaq（Zacks），公司正式公告前可能變動` }))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
}
