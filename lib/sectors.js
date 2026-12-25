// 族群強弱與強勢股篩選（純計算）
// 題材族群為手動整理，成分股在 lib/group-map.js 增修；產業族群直接用官方產業分類。
import { MAPS, countIds } from './group-map.js';

// 有族群圖解的從 lib/group-map.js 產生；沒有圖解的題材列在這裡
const EXTRA = [
  { name: '低軌衛星', ids: ['2313', '3491', '6285', '2314', '3138', '6271', '3105', '2312'] },
  { name: '無人機 / 國防', ids: ['2634', '8033', '2645', '4572', '5222'] },
  { name: '減重新藥', ids: ['1795', '6446', '4743', '6472', '4147'] },
];
export const THEMES = [...MAPS.map((m) => ({ name: m.name, ids: countIds(m) })), ...EXTRA];

export const SKIP_INDUSTRY = /電子工業|ETF|ETN|指數|受益|存託|權證|大盤|所有證券|創新板|其他$/;

// 產業族群：每檔取第一個具體產業分類，成分 5 檔以上才列入
export function industryGroups(info, ids) {
  const g = new Map();
  for (const id of ids) {
    const cat = (info[id]?.industries || []).find((c) => !SKIP_INDUSTRY.test(c));
    if (!cat) continue;
    if (!g.has(cat)) g.set(cat, []);
    g.get(cat).push(id);
  }
  return [...g.entries()].filter(([, v]) => v.length >= 5).map(([name, v]) => ({ name, ids: v }));
}

// 細分類族群（classify.js 的 fineAll）：同一類 4 檔以上才成一組；官方產業別太粗（資安、聲學都混在大類裡）
export function fineGroups(fine, ids, min = 4) {
  const g = new Map();
  for (const id of ids) {
    const cat = fine?.[id];
    if (!cat || /^(其他|綜合|ETF|其他電子|存託憑證|管理股票)$/.test(cat)) continue;
    if (!g.has(cat)) g.set(cat, []);
    g.get(cat).push(id);
  }
  return [...g.entries()].filter(([, v]) => v.length >= min).map(([name, v]) => ({ name, ids: v }));
}

// 由每日報酬（已排除除權息）往回推出還原收盤序列，最新一天等於實際收盤
export function adjSeries(market, id, end = market.dates.length - 1) {
  const P = market.prices;
  const last = P[end]?.[id];
  if (!last) return null;
  const out = new Array(end + 1).fill(null);
  let c = last[0];
  out[end] = c;
  for (let i = end; i > 0; i--) {
    const r = P[i][id]?.[2] ?? 0;
    c = c / (1 + r);
    out[i - 1] = c;
  }
  return out;
}

// 給關聯脈絡用的收盤序列 [[date, close], ...]
export function marketSeries(market, id) {
  const adj = adjSeries(market, id);
  return adj ? market.dates.map((d, i) => [d, adj[i]]).filter((x) => x[1] > 0) : null;
}

// 個股指標，end 為以哪一天為基準（預設最後一天），可往前推算上週
export function metrics(market, id, end = market.dates.length - 1) {
  const P = market.prices;
  const c = P[end]?.[id];
  if (!c) return null;
  const adj = adjSeries(market, id, end);
  const ret = (n) => (end - n >= 0 && adj[end - n] ? (adj[end] / adj[end - n] - 1) * 100 : null);
  let ma = null;
  let vr = null;
  if (end >= 20) {
    let s = 0;
    for (let i = end - 19; i <= end; i++) s += adj[i];
    ma = s / 20;
    let v = 0;
    let cnt = 0;
    for (let i = end - 20; i < end; i++) if (P[i]?.[id]) { v += P[i][id][1]; cnt++; }
    vr = cnt && v ? c[1] / (v / cnt) : null;
  }
  // 漲跌（元）：今日用交易所漲跌；5 日、20 日用還原價換算回目前價位
  const amt = (n) => (end - n >= 0 && adj[end - n] ? c[0] - (c[0] * adj[end - n]) / adj[end] : null);
  const d1 = Number.isFinite(c[2]) ? c[0] - c[0] / (1 + c[2]) : null;
  return { id, close: c[0], vol: c[1], r1: ret(1), r5: ret(5), r20: ret(20), d1, d5: amt(5), d20: amt(20), ma20: ma, aboveMA: ma != null ? c[0] > ma : null, vr };
}

// 外資連買天數（正數連買、負數連賣）
export function foreignStreak(market, id) {
  const v = market.inst.map((d) => d[id]).filter((x) => x != null);
  if (!v.length || v[v.length - 1] === 0) return 0;
  const dir = Math.sign(v[v.length - 1]);
  let n = 0;
  for (let i = v.length - 1; i >= 0 && Math.sign(v[i]) === dir; i--) n++;
  return n * dir;
}

// 同業：同一題材族群加上同一官方產業的所有股票，算漲跌、量比、外資與相關係數
// fine：全市場細分類 { id: 類別 }（lib/classify.js）。同一細分類有 3 檔以上時，用細分類當同業，
// 不再用官方產業別（「其他電子業」「電子零組件業」底下什麼都有，比起來沒意義）
const BROAD = /^(其他|其他電子|電子零組件|半導體|光電|金融|航運|電腦與伺服器|綜合)$/;
export function peerSet(market, info, id, fine = null) {
  const last = market.prices[market.prices.length - 1] || {};
  const ids = Object.keys(last);
  const sources = [];
  const set = new Set();
  const themed = new Set();
  for (const t of THEMES) if (t.ids.includes(id)) { sources.push(t.name); t.ids.forEach((x) => { set.add(x); themed.add(x); }); }
  const fc = fine?.[id];
  const fineIds = fc && !BROAD.test(fc) ? ids.filter((x) => fine[x] === fc) : [];
  if (fineIds.length >= 3) { sources.push(fc); fineIds.forEach((x) => set.add(x)); }
  else for (const g of industryGroups(info, ids)) if (g.ids.includes(id)) { sources.push(g.name); g.ids.forEach((x) => set.add(x)); }
  set.add(id);
  return { sources, ids: [...set], themed };
}
// 一份名單的漲跌、量比、外資與相關係數（同業、同環節、同一集團共用）
export function peerRows(market, info, id, ids, themed = new Set()) {
  // 每日報酬（已排除除權息），當天沒交易記為 null
  const ret = (pid) => {
    const out = [];
    for (let i = 1; i < market.prices.length; i++) {
      const b = market.prices[i][pid];
      out.push(b && market.prices[i - 1][pid] ? b[2] ?? null : null);
    }
    return out;
  };
  const base = ret(id);
  const corrWith = (r) => {
    const pairs = [];
    for (let i = 0; i < base.length; i++) if (base[i] != null && r[i] != null) pairs.push([base[i], r[i]]);
    if (pairs.length < 20) return null;
    const n = pairs.length;
    const mx = pairs.reduce((s, p) => s + p[0], 0) / n, my = pairs.reduce((s, p) => s + p[1], 0) / n;
    let c = 0, vx = 0, vy = 0;
    for (const [x, y] of pairs) { c += (x - mx) * (y - my); vx += (x - mx) ** 2; vy += (y - my) ** 2; }
    return vx && vy ? c / Math.sqrt(vx * vy) : null;
  };
  const rows = [...new Set([id, ...ids])].map((pid) => {
    const m = metrics(market, pid);
    if (!m) return null;
    return { ...m, name: info[pid]?.name || pid, fs: foreignStreak(market, pid), corr: pid === id ? 1 : corrWith(ret(pid)), self: pid === id, themed: themed.has(pid) };
  }).filter(Boolean);
  return { rows, days: base.filter((x) => x != null).length };
}

const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);

export function sectorTable(market, groups, info, end) {
  return groups
    .map((g) => {
      const members = g.ids.map((id) => {
        const m = metrics(market, id, end);
        return m && { ...m, name: info[id]?.name || id, fs: end == null || end === market.dates.length - 1 ? foreignStreak(market, id) : 0 };
      }).filter(Boolean);
      if (members.length < 2) return null;
      const pick = (k) => avg(members.map((m) => m[k]).filter((x) => x != null));
      return { name: g.name, members, r1: pick('r1'), r5: pick('r5'), r20: pick('r20'), up: members.filter((m) => m.r1 > 0).length };
    })
    .filter(Boolean);
}

// 族群在指定期間的平均漲跌（%），由高到低。from、to 是 market.dates 的位置，從 from 的收盤算到 to 的收盤
export function rankSpan(market, groups, from, to) {
  if (!(from >= 0) || !(to > from)) return [];
  return groups.map((g) => {
    const r = g.ids.map((id) => { const s = adjSeries(market, id, to); return s && s[from] > 0 ? (s[to] / s[from] - 1) * 100 : null; }).filter((x) => x != null);
    return r.length >= 2 ? { name: g.name, r: avg(r) } : null;
  }).filter(Boolean).sort((a, b) => b.r - a.r);
}

export function rankBy(sectors, key) {
  return sectors.filter((s) => s[key] != null).slice().sort((a, b) => b[key] - a[key]);
}
