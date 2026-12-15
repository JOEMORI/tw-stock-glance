// 預測成績板：每天把各模型對自選股、持股的預測記下來，到期後對答案。
// 方向（上漲機率）用 Brier 分數評：(機率 − 實際)² 的平均，永遠猜 50% 是 0.25；技巧分數 = 1 − Brier ÷ 0.25，大於 0 才比擲硬幣好。
// 區間用涵蓋率評：50% 區間應該有一半的結果落在裡面、80% 區間應該有八成，差太多代表區間太窄或太寬。
// 多因子分數用高低分組比較 20 日超額報酬。參考 Alphalens 的因子評估與機率預測的校準檢查。
import { adjSeries } from './sectors.js';
import { localKeys } from './storage.js';

export const MODELS = {
  base: { label: '基準（只看波動）', h: 5 },
  analog: { label: '相似走勢', h: 5 },
  kronos: { label: 'Kronos 模型', h: 5 },
  factor: { label: '多因子排名', h: 20 },
};
export const MIN_N = 30;   // 至少幾筆才評語

const r4 = (x) => (x == null ? null : Math.round(x * 1e4) / 1e4);

// 一檔股票當天的預測紀錄（只存比例與機率，縮小體積）
export function predRecord({ base, analog, kronos, factor }) {
  const rec = {};
  if (base) rec.base = { p: r4(base.pUp), q: base.q.map(r4) };   // q 已經是比例（預測價 ÷ 今日收盤）
  if (analog) rec.analog = { p: r4(analog.pUp) };
  if (kronos) rec.kronos = { p: r4(kronos.pUp), q: kronos.q.map(r4) };
  if (factor != null) rec.factor = { s: factor };
  return rec;
}

// 對答案（純函式）。log：[{ date, data: { id: rec } }]；fwd(id, date, h) 回傳 h 個交易日後的報酬或 null（還沒到期）
export function evalPreds(log, fwd, { recentDays = 120 } = {}) {
  const st = {};
  const get = (m) => (st[m] ||= { n: 0, brier: 0, hits: 0, calls: 0, in50: 0, in80: 0, nq: 0, pending: 0, buckets: [[0, 0, 0], [0, 0, 0], [0, 0, 0]], hi: [], lo: [] });
  const cut = log.length ? log[Math.max(0, log.length - recentDays)].date : '';
  for (const { date, data } of log) {
    if (date < cut) continue;
    for (const [id, rec] of Object.entries(data || {})) {
      for (const [m, v] of Object.entries(rec)) {
        if (!MODELS[m]) continue;
        const s = get(m);
        const r = fwd(id, date, MODELS[m].h);
        if (r == null) { s.pending++; continue; }
        if (m === 'factor') {
          if (v.s >= 80) s.hi.push(r.ex); else if (v.s <= 20) s.lo.push(r.ex);
          s.n++;
          continue;
        }
        const y = r.ret > 0 ? 1 : 0;
        s.n++;
        s.brier += (v.p - y) ** 2;
        const b = v.p < 0.4 ? 0 : v.p <= 0.6 ? 1 : 2;
        s.buckets[b][0]++; s.buckets[b][1] += v.p; s.buckets[b][2] += y;
        if (v.p >= 0.6 || v.p <= 0.4) { s.calls++; if ((v.p >= 0.6) === (y === 1)) s.hits++; }
        if (v.q) {
          const x = 1 + r.ret;
          s.nq++;
          if (x >= v.q[1] && x <= v.q[3]) s.in50++;
          if (x >= v.q[0] && x <= v.q[4]) s.in80++;
        }
      }
    }
  }
  const out = {};
  const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  for (const [m, s] of Object.entries(st)) {
    if (m === 'factor') {
      const hi = avg(s.hi), lo = avg(s.lo);
      out[m] = { n: s.n, pending: s.pending, hi, lo, nHi: s.hi.length, nLo: s.lo.length, spread: hi != null && lo != null ? hi - lo : null,
        ok: s.hi.length >= 10 && s.lo.length >= 10 && hi - lo > 0.005 };
      continue;
    }
    const brier = s.n ? s.brier / s.n : null;
    const skill = brier == null ? null : 1 - brier / 0.25;
    out[m] = {
      n: s.n, pending: s.pending, brier, skill,
      hit: s.calls ? s.hits / s.calls : null, calls: s.calls,
      cov50: s.nq ? s.in50 / s.nq : null, cov80: s.nq ? s.in80 / s.nq : null, nq: s.nq,
      buckets: s.buckets.map(([n, p, y]) => (n ? { n, p: p / n, y: y / n } : null)),
      ok: s.n >= MIN_N && skill > 0.02,                          // 方向比擲硬幣好
      bandOk: s.nq >= MIN_N && Math.abs(s.in80 / s.nq - 0.8) <= 0.1, // 80% 區間真的涵蓋約八成
    };
  }
  return out;
}

export function verdictOf(m, s) {
  if (!s) return '還沒有紀錄';
  if (m === 'factor') {
    if (s.nHi < 10 || s.nLo < 10) return `累積中（高分 ${s.nHi}、低分 ${s.nLo} 筆，各需 10 筆）`;
    return s.ok ? `高分組比低分組多賺 ${(s.spread * 100).toFixed(1)}%，有參考價值` : '高分組沒有比低分組好，先不採用';
  }
  if (s.n < MIN_N) return `累積中（${s.n}／${MIN_N} 筆）`;
  const dir = m === 'base' ? '' : s.skill > 0.02 ? '方向比擲硬幣準' : '方向沒有比擲硬幣準';
  const band = s.nq >= MIN_N ? `80% 區間實際涵蓋 ${(s.cov80 * 100).toFixed(0)}%${Math.abs(s.cov80 - 0.8) <= 0.1 ? '，合理' : s.cov80 < 0.8 ? '，區間太窄' : '，區間太寬'}` : '';
  return [dir, band].filter(Boolean).join('；');
}

// 用全市場行情（還原後）算未來報酬；factor 另外回傳超額報酬（減全市場等權平均）
export function forwardFromMarket(market) {
  const di = new Map(market.dates.map((d, i) => [d, i]));
  const cache = {};
  const ser = (id) => (id in cache ? cache[id] : (cache[id] = adjSeries(market, id)));
  const mkt = [];
  const D = market.dates.length;
  for (let t = 0; t < D; t++) {
    let s = 0, n = 0;
    for (const v of Object.values(market.prices[t] || {})) if (Math.abs(v[2]) < 0.11) { s += v[2]; n++; }
    mkt.push(n ? s / n : 0);
  }
  return (id, date, h) => {
    const i = di.get(date);
    if (i == null || i + h >= D) return null;
    const s = ser(id);
    if (!s || !(s[i] > 0) || !(s[i + h] > 0)) return null;
    const ret = s[i + h] / s[i] - 1;
    let m = 1;
    for (let k = i + 1; k <= i + h; k++) m *= 1 + mkt[k];
    return { ret, ex: ret - (m - 1) };
  };
}

// ---------------------------------------------------------------- 儲存（chrome.storage.local，鍵 pl:日期，保留 150 天）
export async function recordPreds(date, items) {
  if (!date || !items || !Object.keys(items).length) return;
  const key = 'pl:' + date;
  const cur = (await chrome.storage.local.get(key))[key] || {};
  await chrome.storage.local.set({ [key]: { ...cur, ...items } });
}
export async function loadPredLog() {
  const keys = (await localKeys()).filter((k) => k.startsWith('pl:')).sort();
  const drop = keys.slice(0, Math.max(0, keys.length - 150));
  if (drop.length) await chrome.storage.local.remove(drop);
  const keep = keys.slice(drop.length);
  const all = keep.length ? await chrome.storage.local.get(keep) : {};
  return keep.map((k) => ({ date: k.slice(3), data: all[k] }));
}
