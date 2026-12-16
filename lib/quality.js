// 盈餘品質：帳上賺的錢有沒有收到現金，應收帳款與存貨有沒有堆得比營收快。
// 資料：FinMind 的現金流量表、資產負債表、綜合損益表，不用金鑰；只在打開「基本面與估價」時查目前這一檔，每季更新一次。
// 只當參考，不影響進場體檢與基本面結論。概念來自外部改版 3.3.0 的 earningsQuality。
import { fetchDataset } from './api.js';
import { publishedQuarters } from './backfill.js';

const DAY = 86400000;
const END = { 1: '03-31', 2: '06-30', 3: '09-30', 4: '12-31' };
const NOTE = '建設公司完工交屋才認列營收，存貨多是土地與在建房屋，現金流與存貨本來就起伏大，這裡不做警示';
export const isFinancial = (industry) => /金融|金控|銀行|保險|證券/.test(industry || '');
const isBuilder = (industry) => /建材營造|營建|建設/.test(industry || '');

// 三張表壓成每季一列（元）。現金流量表是年初累計，損益表是單季，資產負債表是季底餘額。
export function compact({ cash = [], balance = [], income = [] } = {}) {
  const out = {};
  const row = (d) => (out[d] ||= { date: d });
  for (const r of cash) {
    if (r.type === 'CashFlowsFromOperatingActivities') row(r.date).ocfY = r.value;
    else if (r.type === 'PropertyAndPlantAndEquipment') row(r.date).capexY = r.value;
  }
  for (const r of income) {
    if (r.type === 'Revenue') row(r.date).rev = r.value;
    else if (r.type === 'IncomeAfterTaxes') row(r.date).ni = r.value;
  }
  const AR = new Set(['BillsReceivableNet', 'AccountsReceivableNet', 'AccountsReceivableDuefromRelatedPartiesNet']);
  for (const r of balance) {
    if (AR.has(r.type)) row(r.date).ar = (row(r.date).ar || 0) + r.value;
    else if (r.type === 'Inventories') row(r.date).inv = r.value;
  }
  return Object.values(out).sort((a, b) => (a.date < b.date ? -1 : 1));
}

// 缺欄位就是 null，不猜、不補零
export function earningsQuality(rows, { industry = '' } = {}) {
  if (isFinancial(industry)) return { status: 'na', why: '金融業的現金流與應收帳款性質不同，不適用' };
  const by = Object.fromEntries((rows || []).map((r) => [r.date, r]));
  const last = (rows || []).filter((r) => r.ocfY != null && r.ni != null).at(-1);
  if (!last) return { status: 'na', why: '這檔沒有足夠的財報資料' };
  const y = Number(last.date.slice(0, 4)), md = last.date.slice(5);
  const q = Number(Object.keys(END).find((k) => END[k] === md));
  if (!q) return { status: 'na', why: '這檔沒有足夠的財報資料' };
  const prev = by[`${y - 1}-${md}`], fy = by[`${y - 1}-12-31`];
  // 近四季 = 今年累計 + 去年全年 − 去年同期累計
  const ttm = (k) => (q === 4 ? last[k] ?? null : [last[k], fy?.[k], prev?.[k]].some((x) => x == null) ? null : last[k] + fy[k] - prev[k]);
  const four = [];
  for (let i = 0, yy = y, qq = q; i < 4; i++) { four.push(by[`${yy}-${END[qq]}`]?.ni); if (--qq === 0) { qq = 4; yy--; } }
  const ni = four.some((x) => x == null) ? null : four.reduce((s, x) => s + x, 0);
  const ocf = ttm('ocfY'), capex = ttm('capexY');
  const fcf = ocf != null && capex != null ? ocf - Math.abs(capex) : null;
  // 虧損時「現金 ÷ 淨利」沒有意義（負除以負會變成好看的正數），只在有賺錢時算
  const cashRatio = ocf != null && ni > 0 ? ocf / ni : null;
  const grow = (a, b) => (a != null && b > 0 ? (a / b - 1) * 100 : null);
  const revYoy = grow(last.rev, prev?.rev), arYoy = grow(last.ar, prev?.ar), invYoy = grow(last.inv, prev?.inv);
  const arDays = last.ar != null && last.rev > 0 ? (last.ar / last.rev) * 91 : null;
  const builder = isBuilder(industry);
  const flags = [];
  if (!builder) {
    if (ni != null && ni < 0 && fcf != null && fcf < 0) flags.push('近四季虧損，自由現金流也是負的，要靠原有現金或借款支應');
    if (ni > 0 && ocf != null && ocf < 0) flags.push('帳上有賺錢，但營業活動的現金是流出的');
    else if (cashRatio != null && cashRatio < 0.7) flags.push(`近四季每賺 1 元，只收到 ${cashRatio.toFixed(2)} 元現金`);
    // 占營收比重很小的應收、存貨，成長率再高也沒有意義
    if (arYoy != null && revYoy != null && arYoy - revYoy > 20 && last.ar > last.rev * 0.1) flags.push('應收帳款增加得比營收快很多，留意貨款有沒有收回來');
    if (invYoy != null && revYoy != null && invYoy - revYoy > 20 && last.inv > last.rev * 0.1) flags.push('存貨增加得比營收快很多，可能是備貨，也可能是賣不動');
  }
  return {
    status: flags.length ? 'warn' : 'ok', label: `${y} Q${q}`, ni, ocf, capex, fcf, cashRatio,
    revYoy, arYoy, invYoy, arDays, flags, note: builder ? NOTE : fcf != null && fcf < 0 && ocf > 0 && ni > 0 ? '自由現金流為負是因為設備投資大於營業現金，擴廠期常見' : '',
  };
}

// 讀一檔。查過且已是最新一季就用存檔；查詢上限時 1 小時內不再試。
export async function loadQuality(id, { now = Date.now() } = {}) {
  const key = 'eq:' + id;
  const { [key]: c, fmBlock = 0 } = await chrome.storage.local.get([key, 'fmBlock']);
  const q = publishedQuarters(new Date(now + 8 * 3600e3).toISOString().slice(0, 10)).at(-1);
  const want = q ? `${q.y}-${END[q.s]}` : '';
  if (c?.rows?.length && !c.part && (c.rows.at(-1).date >= want || now - c.fetchedAt < DAY)) return c.rows;
  if (now < fmBlock) { if (c?.rows?.length) return c.rows; throw new Error('免費查詢次數暫時用完，約 1 小時後再打開就會補上'); }
  const start = `${new Date(now).getUTCFullYear() - 2}-07-01`;
  const get = (ds) => fetchDataset(ds, { data_id: id, start_date: start });
  const [cash, balance, income] = await Promise.allSettled([get('TaiwanStockCashFlowsStatement'), get('TaiwanStockBalanceSheet'), get('TaiwanStockFinancialStatements')]);
  const bad = [cash, balance, income].filter((x) => x.status === 'rejected');
  const limited = bad.some((x) => x.reason?.status === 402);
  if (limited) await chrome.storage.local.set({ fmBlock: now + 3600e3 });
  // 現金流量表和損益表有了就先顯示；資產負債表缺的話記 part，之後再補
  if (cash.status === 'fulfilled' && income.status === 'fulfilled') {
    const rows = compact({ cash: cash.value, income: income.value, balance: balance.value || [] });
    await chrome.storage.local.set({ [key]: { fetchedAt: now, rows, part: bad.length > 0 } });
    return rows;
  }
  if (c?.rows?.length) return c.rows;
  throw new Error(limited ? '免費查詢次數暫時用完，約 1 小時後再打開就會補上' : '財報來源暫時連不上，下次打開再試');
}
