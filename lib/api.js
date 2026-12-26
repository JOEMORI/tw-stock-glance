import { fetchWithTimeout } from './net.js';
// 資料層（2.0）：不需要任何帳號或金鑰，也沒有每小時查詢上限，自選股想加幾檔就加幾檔。
//   股價、除息：Yahoo 財經（一檔一次請求，兩年日 K）
//   法人、融資融券、本益比、借券、外資持股：證交所與櫃買中心的全市場日報（archive.js，一天一個檔，跟股票數量無關）
//   月營收、季財報、股票清單、停券：交易所開放資料（exchange.js）
//   新聞：Google 新聞（gnews.js）
// 交易所只公布最新的營收與財報，長期歷史從安裝後開始在本機累積。
// 設定裡填了 FinMind token 的話，才會額外向 FinMind 補齊長期歷史（每檔一次，失敗也不影響其他功能）。
import { getSettings, localKeys } from './storage.js';
import { isStale, isoDaysAgo } from './time.js';
import { instDaily } from './indicators.js';
import { yahooChart, yahooSymbol, yahooDivs } from './yahoo.js';
import { fillGaps } from './gaps.js';
import { readArchive, seriesOf } from './archive.js';
import { fetchStockInfo, revenueOf, revenueYtd, financialsOf, loadSuspensions } from './exchange.js';
import { indexHistory } from './indexes.js';
import { peWeekly } from './backfill.js';

const INFO_TTL = 7 * 86400000;

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

// ---------- 股票清單 ----------
export async function getStockInfo({ force = false } = {}) {
  const { stockinfo: c } = await chrome.storage.local.get('stockinfo'), stockinfo = c?.map ? c : null;
  if (!force && stockinfo && Date.now() - stockinfo.fetchedAt < INFO_TTL && stockinfo.src === 'ex') return stockinfo.map;
  try {
    const map = await fetchStockInfo();
    await chrome.storage.local.set({ stockinfo: { fetchedAt: Date.now(), map, src: 'ex' } });
    return map;
  } catch (e) {
    if (stockinfo) return stockinfo.map;
    throw new ApiError('股票清單暫時下載不到（交易所網站連不上），稍後再試', 0);
  }
}
async function typeOf(id) {
  const { stockinfo } = await chrome.storage.local.get('stockinfo');
  return stockinfo?.map?.[id]?.type || null;
}

// ---------- 個股 ----------
// 個股快取 stock:<id> 只存 Yahoo 的價格與除息；法人、融資、本益比、營收在讀取時從本機存檔組合，
// 所以晚上融資公布、存檔更新後，不必重抓個股就會反映。
async function fetchPrice(id, want) {
  const t = await typeOf(id);
  const tries = t ? [t] : ['twse', 'tpex'];
  let lastErr;
  for (const ty of tries) {
    try {
      const symbol = yahooSymbol('tw', id, ty), r = await yahooChart(symbol, { range: '2y' }), stock = /^[1-9]\d{3}$/.test(id);
      // 一般股票的最新一天由全市場明細補（patch.js），不必每檔再查一次；ETF 不在全市場檔裡，連最後一天也要補
      if (r.rows.length) return { ...await fillGaps(r, { kind: 'tw', id, type: ty, symbol }, { want: stock ? '' : want || '', tail: !stock }), type: ty };
    } catch (e) { lastErr = e; }
  }
  throw new ApiError('查無 ' + id + ' 的行情資料' + (lastErr ? `（${lastErr.message}）` : ''), 404);
}

const toRawInst = (rows) => rows.flatMap((r) => [
  { date: r.date, name: 'Foreign_Investor', buy: r.foreign * 1000, sell: 0 },
  { date: r.date, name: 'Investment_Trust', buy: r.trust * 1000, sell: 0 },
  { date: r.date, name: 'Dealer_self', buy: r.dealer * 1000, sell: 0 },
]);
function mergeBy(a, b, key = 'date') {
  const m = new Map((a || []).map((x) => [x[key], x]));
  for (const x of b || []) m.set(x[key], { ...m.get(x[key]), ...x });
  return [...m.values()].sort((x, y) => (x[key] < y[key] ? -1 : 1));
}

// 把價格快取、本機存檔、（選用的）FinMind 歷史組成各頁面原本使用的格式
async function assemble(id, cached) {
  const days = await readArchive();
  const s = seriesOf(days, id);
  const { ['hist:' + id]: h } = await chrome.storage.local.get('hist:' + id);
  const instRows = mergeBy((h?.inst || []).map(([date, foreign, trust, dealer]) => ({ date, foreign, trust, dealer })), s.inst);
  const margin = mergeBy(h?.margin || [], s.margin).filter((x) => x.fin != null);
  // 本益比歷史：FinMind（若有）＋過去三年每週一天（觀測站與交易所補齊）＋每日存檔
  const perRows = mergeBy(mergeBy((h?.perHist || []).map(([date, PER, PBR]) => ({ date, PER, PBR })), await peWeekly(id)), s.per);
  const revenue = mergeBy((h?.revenue || []).map((r) => ({ ...r, k: r.y * 100 + r.m })), (await revenueOf(id)).map((r) => ({ ...r, k: r.y * 100 + r.m })), 'k').map(({ y, m, revenue: v }) => ({ y, m, revenue: v }));
  const lastPer = s.per.at(-1);
  // 今年累計營收：交易所公布的數字優先；沒有時用每月營收加總（需要今年每個月都有，去年同期也一樣）
  let revYtd = await revenueYtd(id);
  const lastR = revenue.at(-1);
  if (lastR && (!revYtd || revYtd.ym < `${lastR.y}-${String(lastR.m).padStart(2, '0')}`)) {
    const pick = (y) => revenue.filter((r) => r.y === y && r.m <= lastR.m);
    const cur = pick(lastR.y), prev = pick(lastR.y - 1);
    revYtd = cur.length === lastR.m ? { ym: `${lastR.y}-${String(lastR.m).padStart(2, '0')}`, cum: cur.reduce((t, r) => t + r.revenue, 0), lyCum: prev.length === lastR.m ? prev.reduce((t, r) => t + r.revenue, 0) : null } : revYtd;
  }
  return {
    revYtd,
    ...cached,
    inst: toRawInst(instRows.slice(-100)),
    margin: margin.slice(-100),
    revenue,
    per: lastPer ? { date: lastPer.date, PER: lastPer.PER, PBR: lastPer.PBR, dividend_yield: lastPer.dividend_yield } : null,
    perHist: perRows.filter((x) => x.PER || x.PBR).map((x) => [x.date, x.PER, x.PBR]),
    news: [],
    // 存檔或歷史還太短時，畫面可以說明「累積中」
    depth: { inst: instRows.length, margin: margin.length, per: perRows.length, revenue: revenue.length },
  };
}

// 從 1.x 升級：舊快取裡 FinMind 抓過的歷史（營收兩年、本益比三年、法人融資、季財報）轉存成 hist:，升級後不會變少
async function migrateV1(id, cached) {
  if (!cached || cached.v === 2) return;
  const hk = 'hist:' + id;
  const got = await chrome.storage.local.get([hk, 'chips:' + id, 'fin:' + id]);
  if (got[hk]) return;
  const ch = got['chips:' + id];
  const inst = mergeBy((ch?.inst || []).map(([date, foreign, trust, dealer]) => ({ date, foreign, trust, dealer })), instDaily(cached.inst || []));
  const h = {
    fetchedAt: Date.now(), src: 'v1',
    inst: inst.map((r) => [r.date, r.foreign, r.trust, r.dealer]),
    margin: mergeBy(ch?.margin || [], cached.margin || []),
    revenue: cached.revenue || [],
    perHist: cached.perHist || [],
    sbl: ch?.sbl || [], hold: ch?.hold || [],
    fin: got['fin:' + id]?.rows || [],
  };
  await chrome.storage.local.set({ [hk]: h });
}

// 取得單檔股票。force 強制重抓價格；want：交易所已有的最新交易日，Yahoo 還沒有時 30 分鐘後再試。
export async function loadStock(id, { force = false, lite = false, want = null } = {}) {
  const key = 'stock:' + id;
  const { [key]: cached } = await chrome.storage.local.get(key);
  const ok = cached && cached.v === 2;
  const lag = want && ok && cached.price?.length && cached.price.at(-1)[0] < want && Date.now() - cached.fetchedAt > 30 * 60000;
  await migrateV1(id, cached);
  // 1.x 的快取（FinMind）價格格式相同，Yahoo 連不上時先拿來用
  let base = cached?.price?.length ? { ...cached, div: cached.div || [] } : null;
  if (force || !ok || isStale(cached.fetchedAt) || lag) {
    try {
      const r = await fetchPrice(id, want);
      base = { v: 2, id, fetchedAt: Date.now(), type: r.type, price: r.rows, div: yahooDivs(r.divs), lite };
      await chrome.storage.local.set({ [key]: base });
    } catch (e) {
      if (!base) throw e;
      base = { ...base, error: e.message };
    }
  }
  if (!lite) await loadHistory(id).catch(() => {});
  return assemble(id, base);
}

export async function getCachedStock(id) {
  const { ['stock:' + id]: c } = await chrome.storage.local.get('stock:' + id);
  if (c) await migrateV1(id, c);
  return c?.price?.length ? assemble(id, { ...c, div: c.div || [] }) : null;
}

// ---------- 關聯對象（美股、匯率、黃金、台股、指數） ----------
async function entityChart(e, range) {
  const type = e.kind === 'tw' ? await typeOf(e.id) : null, symbol = yahooSymbol(e.kind, e.id, type), stock = /^[1-9]\d{3}$/.test(e.id);
  const { mktDetailKey: k } = e.id === 'TAIEX' ? await chrome.storage.local.get('mktDetailKey') : {};
  return fillGaps(await yahooChart(symbol, { range, events: false }), { kind: e.kind, id: e.id, type, symbol }, { want: k ? k.slice(6) : '', tail: !(e.kind === 'tw' && stock) });
}
// 收盤序列 [[date, close]]，約半年
export async function loadEntity(e, { force = false } = {}) {
  const key = 'ent:' + e.kind + ':' + e.id;
  const { [key]: cached } = await chrome.storage.local.get(key);
  if (!force && cached && cached.v === 2 && !isStale(cached.fetchedAt)) return cached.series;
  try {
    let series;
    if (e.kind === 'tw' && e.id === 'TPEx') series = (await indexHistory('TPEx', 7)).map((r) => [r[0], r[4]]);
    else {
      const r = await entityChart(e, e.kind === 'gold' ? '1mo' : '6mo');
      series = r.rows.map((x) => [x[0], x[4]]);
    }
    if (!series.length) throw new ApiError('查無 ' + e.id + ' 的資料', 404);
    await chrome.storage.local.set({ [key]: { v: 2, fetchedAt: Date.now(), series } });
    return series;
  } catch (err) {
    if (cached) return cached.series;
    throw err;
  }
}

// 兩年走勢 [[date, open, high, low, close]]（走勢視窗與 K 線疊加比較用）
export async function loadEntityLong(e, { force = false } = {}) {
  const key = 'entL:' + e.kind + ':' + e.id;
  const { [key]: cached } = await chrome.storage.local.get(key);
  if (!force && cached && cached.v === 2 && !isStale(cached.fetchedAt)) return cached.rows;
  if (e.kind === 'gold') e = { kind: 'us', id: 'GLD' }; // 金價長期走勢用黃金 ETF（GLD）代表
  try {
    let rows;
    if (e.kind === 'tw' && e.id === 'TPEx') rows = await indexHistory('TPEx', 24);
    else {
      rows = (await entityChart(e, '2y')).rows.map((x) => x.slice(0, 5));
    }
    if (!rows.length) throw new ApiError('查無 ' + e.id + ' 的資料', 404);
    await chrome.storage.local.set({ [key]: { v: 2, fetchedAt: Date.now(), rows } });
    return rows;
  } catch (err) {
    if (cached) return cached.rows;
    throw err;
  }
}

// 除息日（行事曆、週報用）：個股快取裡就有 Yahoo 的除息紀錄
export async function loadDividends(id) {
  let c = (await chrome.storage.local.get('stock:' + id))['stock:' + id];
  if (!c || !c.div) {
    try { c = { div: yahooDivs((await yahooChart(yahooSymbol('tw', id, await typeOf(id)), { range: '2y' })).divs) }; } catch (e) { return []; }
  }
  return (c.div || []).map((d) => ({ cashDate: d.cashDate, stockDate: d.stockDate || '', cash: d.cash }));
}

// 季財報：交易所公布的累計數字換算成單季（安裝後每季累積）；有 FinMind token 時另外補齊過去兩年
export async function loadFinancials(id) {
  const ex = await financialsOf(id);
  const { ['hist:' + id]: h } = await chrome.storage.local.get('hist:' + id);
  const fm = h?.fin || [];
  const have = new Set(ex.rows.map((r) => r.date + r.type));
  const rows = [...fm.filter((r) => !have.has(r.date + r.type)), ...ex.rows];
  return Object.assign(rows, { ytd: ex.ytd });
}

// 籌碼延伸資料（籌碼分析用）：法人、融資、借券、外資持股比例，加上證交所停券預告
export async function loadChips(id) {
  const days = await readArchive();
  const s = seriesOf(days, id);
  const { ['hist:' + id]: h } = await chrome.storage.local.get('hist:' + id);
  const inst = mergeBy((h?.inst || []).map(([date, foreign, trust, dealer]) => ({ date, foreign, trust, dealer })), s.inst);
  const susp = (await loadSuspensions().catch(() => [])).filter((x) => x.id === id);
  return {
    id,
    fetchedAt: Date.now(),
    inst: inst.map((r) => [r.date, r.foreign, r.trust, r.dealer]),
    margin: mergeBy(h?.margin || [], s.margin).filter((x) => x.fin != null),
    sbl: mergeBy(h?.sbl || [], s.sbl),
    hold: mergeBy(h?.hold || [], s.hold),
    susp,
  };
}

// ---------- 選用：FinMind 補齊長期歷史（只有在設定填了 token 才會用） ----------
const FM_BASE = 'https://api.finmindtrade.com/api/v4/data';
async function fmToken() {
  try { return (await getSettings()).token || ''; } catch (e) { return ''; }
}
export async function fetchDataset(dataset, params = {}, token = null) {
  const tk = token ?? (await fmToken());
  const url = new URL(FM_BASE);
  url.searchParams.set('dataset', dataset);
  for (const [k, v] of Object.entries(params)) if (v != null) url.searchParams.set(k, v);
  const res = await fetchWithTimeout(url, { headers: tk ? { Authorization: 'Bearer ' + tk } : {} }, 20_000);
  const body = await res.json().catch(() => ({}));
  if (res.status === 402 || body.status === 402) throw new ApiError('FinMind 查詢上限', 402);
  if (!res.ok || body.status !== 200) throw new ApiError(body.msg || 'HTTP ' + res.status, res.status);
  return Array.isArray(body.data) ? body.data : [];
}
// 每檔一次（30 天更新一次），失敗 1 小時內不重試。沒有 token 就完全不碰 FinMind。
export async function loadHistory(id) {
  const token = await fmToken();
  if (!token) return null;
  const key = 'hist:' + id;
  const { [key]: h, fmBlock = 0 } = await chrome.storage.local.get([key, 'fmBlock']);
  if (h && Date.now() - h.fetchedAt < 30 * 86400000) return h;
  if (Date.now() < fmBlock || (h?.failAt && Date.now() - h.failAt < 3600e3)) return h || null;
  const q = (ds, days) => fetchDataset(ds, { data_id: id, start_date: isoDaysAgo(days) }, token);
  try {
    const [inst, margin, revenue, per, fin] = await Promise.all([
      q('TaiwanStockInstitutionalInvestorsBuySell', 400),
      q('TaiwanStockMarginPurchaseShortSale', 400),
      q('TaiwanStockMonthRevenue', 800),
      q('TaiwanStockPER', 1100),
      q('TaiwanStockFinancialStatements', 800),
    ]);
    const data = {
      fetchedAt: Date.now(),
      inst: instDaily(inst.map((r) => ({ date: r.date, name: r.name, buy: r.buy, sell: r.sell }))).map((r) => [r.date, r.foreign, r.trust, r.dealer]),
      margin: margin.map((r) => ({ date: r.date, fin: r.MarginPurchaseTodayBalance, short: r.ShortSaleTodayBalance, lim: r.MarginPurchaseLimit || null, off: r.OffsetLoanAndShort ?? null })),
      revenue: revenue.map((r) => ({ y: r.revenue_year, m: r.revenue_month, revenue: r.revenue })),
      perHist: per.map((r) => [r.date, r.PER, r.PBR]),
      fin: fin.map((r) => ({ date: r.date, type: r.type, name: r.origin_name || '', value: r.value })),
    };
    await chrome.storage.local.set({ [key]: data });
    return data;
  } catch (e) {
    if (e.status === 402) await chrome.storage.local.set({ fmBlock: Date.now() + 3600e3 });
    await chrome.storage.local.set({ [key]: { ...(h || { fetchedAt: 0 }), failAt: Date.now() } });
    return h || null;
  }
}

// ---------- 快取清理 ----------
// 不在自選股且 14 天沒看的個股、30 天前的關聯、舊版（1.x）留下的 FinMind 快取與 AI 金鑰
export async function pruneCaches(watch) {
  const keys = (await localKeys()).filter((k) => /^(stock|hist|eq|intraday5m|gn|ent|entL|gap|div|fin|ern|mops|chips|brk|ai|rev|fq|annh):/.test(k) || ['aiKey', 'aiModel', 'fmCalls', 'thesis', 'tmSpec', 'md:factor'].includes(k));
  const all = await chrome.storage.local.get(keys);
  const now = Date.now();
  const drop = [];
  const revKeys = keys.filter((k) => k.startsWith('rev:')).sort();
  const fqKeys = keys.filter((k) => k.startsWith('fq:')).sort();
  for (const [k, v] of Object.entries(all)) {
    const id = k.split(':')[1];
    if ((k.startsWith('stock:') || k.startsWith('hist:') || k.startsWith('eq:')) && !watch.includes(id) && now - (v?.fetchedAt || 0) > 14 * 86400000) drop.push(k);
    else if (k.startsWith('annh:') && !watch.includes(id) && now - Math.max(0, ...Object.values(v?.y || {})) > 60 * 86400000) drop.push(k);
    else if (k.startsWith('gn:') && now - (v?.at || 0) > 3 * 86400000) drop.push(k);
    else if (k.startsWith('gap:') && now - (v?.at || 0) > 60 * 86400000) drop.push(k);
    else if ((k.startsWith('ent:') || k.startsWith('entL:')) && now - (v?.fetchedAt || 0) > 30 * 86400000) drop.push(k);
    else if (/^(div|fin|ern|mops|chips|ai|intraday5m):/.test(k) || ['aiKey', 'aiModel', 'fmCalls', 'thesis', 'tmSpec', 'md:factor'].includes(k)) drop.push(k);
    else if (k.startsWith('brk:') && now - (v?.fetchedAt || 0) > 7 * 86400000) drop.push(k);
  }
  drop.push(...revKeys.slice(0, Math.max(0, revKeys.length - 30)), ...fqKeys.slice(0, Math.max(0, fqKeys.length - 12)));
  if (drop.length) await chrome.storage.local.remove(drop);
  return drop.length;
}
