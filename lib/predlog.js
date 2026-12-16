// 預測成績板：每天把各模型對自選股、持股的預測記下來，到期後對答案。
// 方向（上漲機率）只用不重疊的到期預測日計算 Brier 分數：(機率 − 實際)² 的平均，永遠猜 50% 是 0.25；技巧分數 = 1 − Brier ÷ 0.25，大於 0 才比擲硬幣好。
// 區間用涵蓋率評：50% 區間應該有一半的結果落在裡面、80% 區間應該有八成，差太多代表區間太窄或太寬。
// 多因子分數用高低分組比較 20 日超額報酬。參考 Alphalens 的因子評估與機率預測的校準檢查。
import { adjSeries } from './sectors.js';
import { localKeys } from './storage.js';

export const MODELS = {
  base: { label: '基準（只看波動）', h: 5 },
  analog: { label: '相似走勢', h: 5 },
  kronos: { label: 'Kronos 模型', h: 5 },
  ensemble: { label: '綜合預測', h: 5 },
  factor: { label: '多因子排名', h: 20 },
};
export const MIN_N = 30;   // 至少幾筆才評語

const r4 = (x) => (x == null ? null : Math.round(x * 1e4) / 1e4);

// 一檔股票當天的預測紀錄（只存比例與機率，縮小體積）
export function predRecord({ base, analog, kronos, ensemble, factor }) {
  const rec = {};
  if (base) rec.base = { p: r4(base.pUp), q: base.q.map(r4) };   // q 已經是比例（預測價 ÷ 今日收盤）
  if (analog) rec.analog = { p: r4(analog.pUp) };
  if (kronos) rec.kronos = { p: r4(kronos.pUp), q: kronos.q.map(r4) };
  if (ensemble?.pUp != null) rec.ensemble = { p: r4(ensemble.pUp), sources: ensemble.sources?.length || 0 };
  if (factor != null) rec.factor = { s: factor };
  return rec;
}

// 對答案（純函式）。log：[{ date, data: { id: rec } }]；fwd(id, date, h) 回傳 h 個交易日後的報酬或 null（還沒到期）
export function evalPreds(log, fwd, { recentDays = 120 } = {}) {
  const st = {};
  const get = (m) => (st[m] ||= { n: 0, brier: 0, hits: 0, calls: 0, in50: 0, in80: 0, nq: 0, pending: 0, sessions: new Set(), sessionPositions: new Map(), dayBrier: new Map(), dayBuckets: new Map(), hi: [], lo: [] });
  const cut = log.length ? log[Math.max(0, log.length - recentDays)].date : '';
  for (const [logIndex, { date, data }] of log.entries()) {
    if (date < cut) continue;
    for (const [id, rec] of Object.entries(data || {})) {
      for (const [m, v] of Object.entries(rec)) {
        if (!MODELS[m]) continue;
        const s = get(m);
        const r = fwd(id, date, MODELS[m].h);
        if (r == null) { s.pending++; continue; }
        s.sessions.add(date);
        s.sessionPositions.set(date, logIndex);
        if (m === 'factor') {
          if (v.s >= 80) s.hi.push(r.ex); else if (v.s <= 20) s.lo.push(r.ex);
          s.n++;
          continue;
        }
        const y = r.ret > 0 ? 1 : 0;
        s.n++;
        const loss = (v.p - y) ** 2;
        s.brier += loss;
        const day = s.dayBrier.get(date) || { sum: 0, n: 0 };
        day.sum += loss; day.n++; s.dayBrier.set(date, day);
        const b = v.p < 0.4 ? 0 : v.p <= 0.6 ? 1 : 2;
        const db = s.dayBuckets.get(date) || [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
        db[b][0]++; db[b][1] += v.p; db[b][2] += y; s.dayBuckets.set(date, db);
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
      out[m] = { n: s.n, pending: s.pending, sessions: s.sessions.size, hi, lo, nHi: s.hi.length, nLo: s.lo.length, spread: hi != null && lo != null ? hi - lo : null,
        ok: s.hi.length >= 10 && s.lo.length >= 10 && hi - lo > 0.005 };
      continue;
    }
    // 先按日期位置挑選不重疊驗證日；Brier 技巧分數與機率校準都只用這些日期，
    // 避免同一段 5 日行情被連續預測重複計算，讓模型看起來過度可靠。
    const positions = [...s.sessionPositions.entries()].sort((a, b) => a[1] - b[1]);
    const independentDates = [];
    let lastPosition = -Infinity;
    for (const [date, position] of positions) {
      if (position - lastPosition >= MODELS[m].h) { independentDates.push(date); lastPosition = position; }
    }
    const independentSessions = independentDates.length;
    const dailyLoss = independentDates.map((date) => {
      const x = s.dayBrier.get(date);
      return x ? x.sum / x.n : null;
    }).filter(Number.isFinite);
    const brier = dailyLoss.length ? dailyLoss.reduce((a, b) => a + b, 0) / dailyLoss.length : null;
    const skill = brier == null ? null : 1 - brier / 0.25;
    // 校準分桶同樣只看不重疊日期；每個樣本代表一個預測日的平均結果。
    const bucketDays = [[], [], []];
    for (const date of independentDates) {
      const day = s.dayBuckets.get(date);
      if (!day) continue;
      for (let i = 0; i < 3; i++) {
        const [n, p, y] = day[i];
        if (n) bucketDays[i].push({ p: p / n, y: y / n });
      }
    }
    const buckets = bucketDays.map((rows) => rows.length ? {
      n: rows.length, p: rows.reduce((a, x) => a + x.p, 0) / rows.length,
      y: rows.reduce((a, x) => a + x.y, 0) / rows.length,
    } : null);
    out[m] = {
      n: s.n, pending: s.pending, sessions: s.sessions.size, independentSessions, brier, skill,
      hit: s.calls ? s.hits / s.calls : null, calls: s.calls,
      cov50: s.nq ? s.in50 / s.nq : null, cov80: s.nq ? s.in80 / s.nq : null, nq: s.nq,
      buckets,
      ok: s.n >= MIN_N && s.sessions.size >= 20 && independentSessions >= 8 && skill > 0.02, // 方向技巧與校準只用至少 8 個不重疊預測日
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
  if (s.n < MIN_N || (s.sessions ?? 0) < 20 || (s.independentSessions ?? 0) < 8) return `累積中（${s.n} 筆、${s.sessions || 0} 個預測日、${s.independentSessions || 0} 組不重疊樣本；至少 ${MIN_N} 筆、20 日、8 組）`;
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

// ---------------------------------------------------------------- 儲存（chrome.storage.local，鍵 pl:日期）
// 預測一寫下就鎖定：同一天重算不會蓋掉，只補上當時還沒有的模型（例如晚一點才產生的 Kronos）。
// 每筆附上模型版本 _v 與記錄時間 _at，之後改了模型才分得出是哪一版的成績。
export const KEEP_PREDS = 750; // 約三年
export function lockPreds(cur = {}, items = {}, { version = '', at = Date.now() } = {}) {
  const out = { ...cur };
  for (const [id, rec] of Object.entries(items)) {
    const old = out[id];
    const add = Object.fromEntries(Object.entries(rec).filter(([m]) => MODELS[m] && !old?.[m]));
    if (!Object.keys(add).length) continue;
    out[id] = { ...(old || {}), ...add, _v: old?._v && old._v !== version ? `${old._v}；${version}` : version || old?._v || '', _at: old?._at || at };
  }
  return out;
}
export async function recordPreds(date, items, { version = '' } = {}) {
  if (!date || !items || !Object.keys(items).length) return;
  const key = 'pl:' + date;
  const cur = (await chrome.storage.local.get(key))[key] || {};
  const next = lockPreds(cur, items, { version });
  if (JSON.stringify(next) !== JSON.stringify(cur)) await chrome.storage.local.set({ [key]: next });
}
// 成績只需要最近的紀錄（全市場行情也只留 180 天），預設讀 180 天；更早的留著不刪
export async function loadPredLog({ days = 180 } = {}) {
  const keys = (await localKeys()).filter((k) => k.startsWith('pl:')).sort();
  const drop = keys.slice(0, Math.max(0, keys.length - KEEP_PREDS));
  if (drop.length) await chrome.storage.local.remove(drop);
  const keep = keys.slice(drop.length).slice(-days);
  const all = keep.length ? await chrome.storage.local.get(keep) : {};
  return keep.map((k) => ({ date: k.slice(3), data: all[k] }));
}
// 到期的預測把實際結果一起存下來（鍵 plr:日期），行情過期被清掉之後仍查得到
export async function settlePreds(log, fwd) {
  const keys = new Set((await localKeys()).filter((k) => k.startsWith('plr:')));
  const put = {};
  for (const { date, data } of log) {
    if (keys.has('plr:' + date)) continue;
    const ids = Object.keys(data || {});
    const row = {};
    for (const id of ids) { const a = fwd(id, date, 5), b = fwd(id, date, 20); if (a && b) row[id] = { r5: r4(a.ret), r20: r4(b.ret), ex20: r4(b.ex) }; }
    if (Object.keys(row).length) put['plr:' + date] = row; // 20 日到期才算結束
  }
  if (Object.keys(put).length) await chrome.storage.local.set(put);
  return Object.keys(put).length;
}
